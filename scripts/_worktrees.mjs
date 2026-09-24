#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readlinkSync } from 'node:fs'
import path from 'node:path'

import { parseEnvFile } from './env-file.mjs'
import { deleteBranch, registerWorktree, removeWorktree, setLocalEnvValue } from './_worktree-git.mjs'

// Worktree setup, dev-file carry-over, and process lifecycle on top of the git
// accessor in `_worktree-git.mjs`. Every git accessor is re-exported so
// consumers keep importing from this one entry point.
export * from './_worktree-git.mjs'

// Processes whose current working directory lies inside `worktreePath`.
// Deleting a worktree out from under a running process half-removes it: the
// checkout is unregistered but its files, branch, and server are left behind
// (observed with a dev server running inside the target). Delete flows refuse
// guarded targets and name the PIDs instead. Linux-only (`/proc` cwd scan,
// self excluded); returns null where /proc is unavailable, and callers treat
// null as unsafe (refuse or fail the target) rather than proceeding unguarded.
export function findProcessesInPath(worktreePath) {
  const root = path.resolve(worktreePath)
  let entries
  try {
    entries = readdirSync('/proc')
  } catch {
    return null
  }
  const found = []
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue
    const pid = Number(entry)
    if (pid === process.pid) continue
    let cwd
    try {
      cwd = readlinkSync(`/proc/${pid}/cwd`)
    } catch {
      continue // exited, or another user's process
    }
    if (cwd === root || cwd.startsWith(root + path.sep)) {
      found.push({ pid, cmd: readProcessCmd(pid) })
    }
  }
  return found
}

function readProcessCmd(pid) {
  try {
    const parts = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean)
    if (parts.length === 0) return null
    parts[0] = path.basename(parts[0])
    // Strip control characters (including ESC): argv renders raw into the
    // TUI status line, so embedded escapes would act as terminal injection.
    const cmd = parts.join(' ').replace(/[\0-\x1F\x7F]/g, '')
    return cmd.length > 80 ? `${cmd.slice(0, 80)}\u2026` : cmd
  } catch {
    return null
  }
}

// PIDs that must never be signaled: this process plus every ancestor up to
// init (PID 1). A shell running the delete flow from inside the target would
// otherwise match `findProcessesInPath` and terminating it would kill the
// invoker's own session. Linux-only; an unreadable chain fails closed (the
// set then holds only what was resolved, and callers treat unknown PIDs as
// unkillable because identity cannot be verified either).
export function listProtectedPids() {
  const guarded = new Set([process.pid])
  let pid = process.pid
  for (;;) {
    const ppid = readParentPid(pid)
    if (ppid === null || ppid <= 1 || guarded.has(ppid)) break
    guarded.add(ppid)
    pid = ppid
  }
  return guarded
}

// Parent PID from /proc stat. `comm` (the 2nd field) may itself contain
// spaces or parens, so the fields are read after the last ')' instead.
function readParentPid(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    const fields = stat
      .slice(stat.lastIndexOf(')') + 1)
      .trim()
      .split(/\s+/)
    const ppid = Number(fields[1])
    return Number.isFinite(ppid) ? ppid : null
  } catch {
    return null
  }
}

function processAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // ESRCH: exited. EPERM: alive but owned by another user — still guarding.
    return error?.code !== 'ESRCH'
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// Grace period between SIGTERM and SIGKILL when terminating guarding
// processes: a dev server shuts down cleanly on TERM within this window, and
// only survivors take KILL. Tunable per caller without code edits.
export const TERMINATE_GRACE_MS = 2000

// Explicit terminate-and-delete step shared by the manager TUI and
// delete-worktrees.mjs: SIGTERM every process rooted in `worktreePath`, then
// SIGKILL the survivors. Only ever signals individual PIDs (never a process
// group — a foreign process may share its group with the invoker's shell),
// never touches the invoker's own process chain, and re-verifies PID identity
// (cwd + command) immediately before signaling so a recycled PID is never
// killed. Fail-closed: anything unverifiable, unkillable, or still running
// lands in `skipped` and the caller must not delete that target.
export async function terminateProcessesInPath(worktreePath, { graceMs = TERMINATE_GRACE_MS } = {}) {
  const root = path.resolve(worktreePath)
  const found = findProcessesInPath(root)
  if (found === null) {
    return { killed: [], skipped: [{ pid: null, cmd: null, reason: 'process status unreadable' }] }
  }
  const forbidden = listProtectedPids()
  const killed = []
  const skipped = []
  const candidates = []
  for (const proc of found) {
    if (forbidden.has(proc.pid)) {
      skipped.push({ ...proc, reason: 'own process chain — stop it manually' })
      continue
    }
    // Re-verify identity: the PID may have been recycled since the scan, or
    // the process may have left the worktree (in which case it no longer
    // guards anything, but a changed command means the PID is not what was
    // listed, so it is never signaled).
    let cwd = null
    try {
      cwd = readlinkSync(`/proc/${proc.pid}/cwd`)
    } catch {
      continue // exited between scan and kill: already resolved
    }
    if (cwd !== root && !cwd.startsWith(root + path.sep)) {
      skipped.push({ ...proc, reason: 'left the worktree during terminate' })
      continue
    }
    if (readProcessCmd(proc.pid) !== proc.cmd) {
      skipped.push({ ...proc, reason: 'process changed during terminate' })
      continue
    }
    candidates.push(proc)
  }
  const signaled = []
  for (const proc of candidates) {
    try {
      process.kill(proc.pid, 'SIGTERM')
      signaled.push(proc)
    } catch (error) {
      if (error?.code === 'ESRCH') continue // exited first: resolved
      skipped.push({ ...proc, reason: error?.code === 'EPERM' ? 'permission denied' : 'signal failed' })
    }
  }
  await sleep(graceMs)
  const survivors = []
  for (const proc of signaled) {
    if (processAlive(proc.pid)) {
      survivors.push(proc)
    } else {
      killed.push(proc)
    }
  }
  for (const proc of survivors) {
    try {
      process.kill(proc.pid, 'SIGKILL')
    } catch {
      // ESRCH (exited) and EPERM (denied) both resolve below: the alive
      // check decides, and a denied survivor lands in `skipped`.
    }
  }
  if (survivors.length > 0) {
    await sleep(graceMs)
  }
  for (const proc of survivors) {
    if (processAlive(proc.pid)) {
      skipped.push({ ...proc, reason: 'still running after SIGKILL' })
    } else {
      killed.push(proc)
    }
  }
  return { killed, skipped }
}

// Create a worktree and run the standard post-create setup shared by
// scripts/create-worktree.mjs and the worktree-manager TUI: register the
// branch, copy gitignored dev files, write DEV_TAG, and carry the main
// checkout's uncommitted work. Throws with `phase: 'register' | 'setup'` so
// callers can report the failing step; a setup failure leaves the partial
// worktree for the caller to roll back via `removeWorktreeAndBranch`, since
// only the caller knows how to surface the rollback.
export function setupWorktree({ root, worktreePath, branch }) {
  try {
    registerWorktree(root, worktreePath, branch)
  } catch (error) {
    throw Object.assign(error, { phase: 'register' })
  }
  try {
    copyDevFiles(root, worktreePath)
    setDevTag(worktreePath, branch)
    return { carried: copyUncommittedChanges(root, worktreePath) }
  } catch (error) {
    throw Object.assign(error, { phase: 'setup' })
  }
}

// Best-effort rollback for a failed `setupWorktree`: remove the worktree and
// its branch, reporting which half succeeded so callers surface cleanup
// failures instead of assuming the rollback was complete. Both steps run even
// when the first fails, matching the CLI's previous behavior.
export function removeWorktreeAndBranch(root, worktreePath, branch) {
  return {
    removed: removeWorktree(root, { path: worktreePath }),
    branchDeleted: deleteBranch(root, branch),
  }
}

export function setDevTag(worktreeRoot, tag) {
  setLocalEnvValue(path.join(worktreeRoot, '.env.local'), 'DEV_TAG', tag)
}

export function copyDevFiles(sourceRoot, targetRoot) {
  // Returns the worktree-relative names of what was actually copied, so
  // callers can report it (skipped files are omitted, not listed).
  const copied = []
  for (const file of ['.env', '.env.local']) {
    if (copyEnvFile(path.join(sourceRoot, file), path.join(targetRoot, file))) {
      copied.push(file)
    }
  }
  return copied
}

// Copies only when the source exists and the target is missing (never
// overwrites). Returns true when a copy happened.
function copyEnvFile(sourceEnv, targetEnv) {
  if (existsSync(sourceEnv) && !existsSync(targetEnv)) {
    copyFileSync(sourceEnv, targetEnv)
    return true
  }
  return false
}

// Carries uncommitted work from the source checkout into a fresh worktree: a
// single `git diff HEAD` patch (staged + unstaged tracked changes together,
// so split patches can never disagree) plus untracked non-ignored files
// (copied). Returns { patched, copied } so callers can report it. Never
// touches the source checkout.
export function copyUncommittedChanges(sourceRoot, targetRoot) {
  const copied = []
  const notes = []
  const describe = (error) => (error instanceof Error ? error.message : String(error))
  let patched = false
  // A failure here means the source checkpoint could not be read, so the caller
  // must be told the carry-over is incomplete rather than silently reporting none.
  let patch = ''
  try {
    patch = execFileSync('git', ['diff', 'HEAD', '--binary'], {
      cwd: sourceRoot,
      encoding: 'utf-8',
      stdio: 'pipe',
      maxBuffer: 256 * 1024 * 1024,
    })
  } catch (error) {
    notes.push(`could not read the tracked diff (${describe(error)})`)
  }
  if (patch.trim()) {
    try {
      execFileSync('git', ['apply', '--whitespace=nowarn', '-'], {
        cwd: targetRoot,
        input: patch,
        encoding: 'utf-8',
        stdio: 'pipe',
      })
      patched = true
    } catch (error) {
      notes.push(`could not apply the tracked diff (${describe(error)})`)
    }
  }
  // `-z` keeps paths NUL-delimited and unquoted, so untracked names that contain
  // non-ASCII or escaped characters are carried instead of silently skipped.
  let status = ''
  try {
    status = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
      cwd: sourceRoot,
      encoding: 'utf-8',
      stdio: 'pipe',
    })
  } catch (error) {
    notes.push(`could not list untracked files (${describe(error)})`)
  }
  for (const record of status.split('\0')) {
    if (!record.startsWith('?? ')) continue
    const rel = record.slice(3)
    if (!rel) continue
    const source = path.join(sourceRoot, rel)
    const target = path.join(targetRoot, rel)
    if (existsSync(target) || !existsSync(source)) continue
    mkdirSync(path.dirname(target), { recursive: true })
    cpSync(source, target, { recursive: true })
    copied.push(rel)
  }
  return { patched, copied, notes }
}

export function readDevTag(worktreeRoot) {
  return parseEnvFile(path.join(worktreeRoot, '.env.local')).DEV_TAG ?? null
}
