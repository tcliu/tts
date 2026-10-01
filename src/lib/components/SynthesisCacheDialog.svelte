<script lang="ts">
  import { onDestroy } from 'svelte'
  import { toast } from 'svelte-sonner'
  import BaseDialog from '$lib/components/BaseDialog.svelte'
  import Button from '$lib/components/Button.svelte'
  import DataTable, { type DataTableColumn } from '$lib/components/DataTable.svelte'
  import DeleteIcon from '$lib/icons/DeleteIcon.svelte'
  import ExportIcon from '$lib/icons/ExportIcon.svelte'
  import SpeakerIcon from '$lib/icons/SpeakerIcon.svelte'
  import StopIcon from '$lib/icons/StopIcon.svelte'
  import { getI18nContext } from '$lib/i18n.svelte'
  import { formatBytes } from '$lib/format-bytes'
  import { buildSynthesisCacheZip, zipFilenameForEntries } from '$lib/synthesis-cache-export'
  import type { SynthesisCacheEntry } from '$lib/tts-client'
  import { VOICE_LOOKUP as voiceLookup, voiceLabel, languageLabel, snippet } from '$lib/synthesis-cache/voice-helpers'

  interface Props {
    entries: SynthesisCacheEntry[]
    loading?: boolean
    onCancel: () => void
    onClearSelected: (keys: string[]) => void | Promise<void>
    onClearAll?: () => void | Promise<void>
    onBeforePlay?: () => void
  }

  let { entries, loading = false, onCancel, onClearSelected, onClearAll, onBeforePlay }: Props = $props()
  const i18n = getI18nContext()

  let search = $state('')
  let selectedKeys = $state(new Set<string>())
  let playing = $state(false)
  let downloading = $state(false)
  let downloadAnchor = $state<HTMLAnchorElement | null>(null)
  let currentAudio = $state<HTMLAudioElement | null>(null)
  let currentAudioUrl = $state('')
  let playGeneration = 0

  let page = $state(1)
  let pageSize = $state(10)
  let sortKey = $state<string | null>(null)
  let sortDir = $state<'asc' | 'desc'>('asc')

  const query = $derived(search.trim().toLowerCase())

  const filteredEntries = $derived.by(() => {
    if (!query) return entries
    return entries.filter(entry => {
      const voice = voiceLookup.get(entry.voiceId)
      const haystack = [
        entry.text,
        entry.voiceId,
        entry.docId ?? '',
        voice?.voiceName ?? '',
        voice?.group ?? '',
        voice?.languageCode ?? '',
        voice?.languageName ?? '',
      ]
        .join('\n')
        .toLowerCase()
      return haystack.includes(query)
    })
  })

  const sortedEntries = $derived.by(() => {
    if (!sortKey) return filteredEntries
    const copy = [...filteredEntries]
    copy.sort((a, b) => {
      let cmp = 0
      switch (sortKey) {
        case 'lang': {
          cmp = languageLabel(a, i18n.locale).localeCompare(languageLabel(b, i18n.locale))
          break
        }
        case 'voice': {
          cmp = voiceLabel(a).localeCompare(voiceLabel(b))
          break
        }
        case 'text': {
          cmp = a.text.localeCompare(b.text)
          break
        }
        case 'size': {
          cmp = a.bytes - b.bytes
          break
        }
        case 'saved': {
          cmp = a.savedAt - b.savedAt
          break
        }
        default:
          cmp = 0
      }
      return sortDir === 'asc' ? cmp : -cmp
    })
    return copy
  })

  const total = $derived(sortedEntries.length)
  const totalPages = $derived(Math.max(1, Math.ceil(total / pageSize)))
  const paginatedEntries = $derived(sortedEntries.slice((page - 1) * pageSize, page * pageSize))

  $effect(() => {
    void total
    void pageSize
    if (page > totalPages) page = totalPages
  })
  $effect(() => {
    void query
    void sortKey
    void sortDir
    page = 1
  })

  const selectedEntries = $derived(entries.filter(entry => selectedKeys.has(entry.key)))
  const visibleSelectedCount = $derived(paginatedEntries.filter(entry => selectedKeys.has(entry.key)).length)
  const allVisibleSelected = $derived(paginatedEntries.length > 0 && visibleSelectedCount === paginatedEntries.length)
  const someVisibleSelected = $derived(visibleSelectedCount > 0 && !allVisibleSelected)
  const hasSelection = $derived(selectedKeys.size > 0)
  const totalBytes = $derived(entries.reduce((sum, entry) => sum + entry.bytes, 0))

  const columns = $derived.by<DataTableColumn<SynthesisCacheEntry>[]>(() => [
    {
      key: 'lang',
      header: i18n.t('table.lang'),
      width: '14%',
      minWidth: 120,
      sortable: true,
      searchable: true,
      cell: langCell,
    },
    {
      key: 'voice',
      header: i18n.t('table.voice'),
      width: '20%',
      minWidth: 160,
      sortable: true,
      searchable: true,
      cell: voiceCell,
    },
    {
      key: 'text',
      header: i18n.t('table.text'),
      width: '36%',
      minWidth: 200,
      searchable: true,
      cell: textCell,
    },
    {
      key: 'size',
      header: i18n.t('table.size'),
      width: '12%',
      minWidth: 90,
      sortable: true,
      cell: sizeCell,
    },
    {
      key: 'saved',
      header: i18n.t('table.saved'),
      width: '18%',
      minWidth: 140,
      sortable: true,
      cell: savedCell,
    },
  ])

  $effect(() => {
    const liveKeys = new Set(entries.map(entry => entry.key))
    let changed = false
    const next = new Set<string>()
    for (const key of selectedKeys) {
      if (liveKeys.has(key)) {
        next.add(key)
      } else {
        changed = true
      }
    }
    if (changed) {
      selectedKeys = next
    }
  })

  onDestroy(() => {
    stopPlayback()
  })

  const savedAtFormatter = $derived(
    new Intl.DateTimeFormat(i18n.locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  )

  function formatSavedAt(savedAt: number): string {
    return savedAtFormatter.format(savedAt)
  }

  function toggleSelection(key: string, checked: boolean) {
    const next = new Set(selectedKeys)
    if (checked) {
      next.add(key)
    } else {
      next.delete(key)
    }
    selectedKeys = next
  }

  function toggleAllVisible() {
    const next = new Set(selectedKeys)
    if (allVisibleSelected) {
      for (const entry of paginatedEntries) {
        next.delete(entry.key)
      }
    } else {
      for (const entry of paginatedEntries) {
        next.add(entry.key)
      }
    }
    selectedKeys = next
  }

  function handleSort(key: string, direction: 'asc' | 'desc') {
    sortKey = key
    sortDir = direction
  }

  function handlePageChange(next: number) {
    if (next < 1 || next > totalPages || next === page) return
    page = next
  }

  function handlePageSizeChange(size: number) {
    pageSize = size
    page = 1
  }

  async function clearSelected() {
    const keys = [...selectedKeys]
    if (keys.length === 0) return
    stopPlayback()
    await onClearSelected(keys)
    selectedKeys = new Set()
  }

  async function downloadSelected() {
    const queue = selectedEntries.filter(entry => entry.segment.blob)
    if (queue.length === 0 || downloading) return
    if (queue.length < selectedEntries.length) {
      // Some selected records lost their audio; a partial zip would mislead.
      toast.error(i18n.t('cache.downloadFailed'))
      return
    }
    downloading = true
    try {
      const blob = await buildSynthesisCacheZip(queue)
      const anchor = downloadAnchor
      if (anchor) {
        const url = URL.createObjectURL(blob)
        anchor.href = url
        anchor.download = zipFilenameForEntries(queue)
        anchor.click()
        setTimeout(() => URL.revokeObjectURL(url), 4000)
      }
    } catch (error) {
      console.error(error)
      toast.error(i18n.t('cache.downloadFailed'))
    } finally {
      downloading = false
    }
  }

  function cleanupAudio() {
    currentAudio?.pause()
    currentAudio = null
    if (currentAudioUrl) {
      URL.revokeObjectURL(currentAudioUrl)
      currentAudioUrl = ''
    }
  }

  function stopPlayback() {
    playGeneration += 1
    playing = false
    cleanupAudio()
  }

  function playBlob(blob: Blob, generation: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const audio = new Audio()
      const url = URL.createObjectURL(blob)
      currentAudio = audio
      currentAudioUrl = url
      audio.src = url
      audio.onended = () => {
        if (playGeneration === generation) {
          cleanupAudio()
        }
        resolve()
      }
      audio.onerror = () => {
        if (playGeneration === generation) {
          cleanupAudio()
        }
        reject(new Error(i18n.t('playback.failed')))
      }
      audio.play().catch(error => {
        if (playGeneration === generation) {
          cleanupAudio()
        }
        reject(error)
      })
    })
  }

  async function playSelected() {
    if (playing) {
      stopPlayback()
      return
    }
    const queue = selectedEntries.filter(entry => entry.segment.blob)
    if (queue.length === 0) return
    stopPlayback()
    onBeforePlay?.()
    const generation = playGeneration
    playing = true
    try {
      for (const entry of queue) {
        if (playGeneration !== generation) return
        await playBlob(entry.segment.blob, generation)
      }
    } catch (error) {
      console.error(error)
    } finally {
      if (playGeneration === generation) {
        playing = false
        cleanupAudio()
      }
    }
  }
</script>

<BaseDialog title={i18n.t('cache.detailsTitle')} maxWidth="wide" height="tall" closeLabel={i18n.t('close')} {onCancel}>
  <div class="flex min-h-0 flex-1 flex-col gap-1.5">
    <a
      bind:this={downloadAnchor}
      href="about:blank"
      download
      tabindex="-1"
      class="hidden"
      aria-label={i18n.t('cache.downloadSelected')}></a>
    <div
      class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-3">
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium text-slate-100">{i18n.t('cache.label')}</p>
        <p class="mt-0.5 text-xs text-slate-400" aria-live="polite">
          {#if selectedKeys.size === 0}
            {entries.length} {i18n.t('cache.units')} · {formatBytes(totalBytes)}
          {:else}
            {selectedKeys.size}
            {i18n.t('cache.selected')} · {entries.length}
            {i18n.t('cache.units')} · {formatBytes(totalBytes)}
          {/if}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <Button
          variant="outline"
          accent="cyan"
          size="sm"
          ariaPressed={playing}
          disabled={!hasSelection}
          ariaLabel={playing ? i18n.t('cache.stopPlayback') : i18n.t('cache.playSelected')}
          onClick={() => void playSelected()}>
          {#snippet icon()}
            {#if playing}
              <StopIcon size="sm" />
            {:else}
              <SpeakerIcon size="sm" />
            {/if}
          {/snippet}
          {playing ? i18n.t('stop') : i18n.t('playback.label')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!hasSelection || downloading}
          ariaLabel={i18n.t('cache.downloadSelected')}
          onClick={() => void downloadSelected()}>
          {#snippet icon()}
            <ExportIcon size="sm" />
          {/snippet}
          {downloading ? i18n.t('cache.downloading') : i18n.t('cache.download')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={!hasSelection}
          ariaLabel={i18n.t('cache.clearSelected')}
          onClick={() => void clearSelected()}>
          {#snippet icon()}
            <DeleteIcon size="sm" />
          {/snippet}
          {i18n.t('cache.clear')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={entries.length === 0}
          ariaLabel={i18n.t('cache.clearAllEntries')}
          onClick={() => void onClearAll?.()}>
          {#snippet icon()}
            <DeleteIcon size="sm" />
          {/snippet}
          {i18n.t('cache.clearAll')}
        </Button>
      </div>
    </div>

    <DataTable
      rows={paginatedEntries}
      rowId={entry => entry.key}
      {columns}
      {loading}
      emptyMessage={search.trim() ? i18n.t('cache.noMatching') : i18n.t('cache.none')}
      bind:searchValue={search}
      searchAriaLabel={i18n.t('cache.search')}
      searchPlaceholder={i18n.t('cache.search')}
      selectable
      selectedIds={selectedKeys}
      onToggleSelection={toggleSelection}
      onToggleAll={toggleAllVisible}
      allSelected={allVisibleSelected}
      someSelected={someVisibleSelected}
      selectAllAriaLabel={i18n.t('cache.selectAll')}
      rowSelectAriaLabel={() => i18n.t('cache.select')}
      {total}
      {pageSize}
      currentPage={page}
      onPageChange={handlePageChange}
      onPageSizeChange={handlePageSizeChange}
      bind:sortKey
      bind:sortDirection={sortDir}
      onSort={handleSort}
      sortAriaLabel={(col, dir) => i18n.t(dir === 'asc' ? 'table.sortAsc' : 'table.sortDesc', { name: col.header })}
      resizeAriaLabel={col => i18n.t('table.resize', { name: col.header })}
      paginationPreviousLabel={i18n.t('pagination.previous')}
      paginationNextLabel={i18n.t('pagination.next')}
      paginationPageSizeLabel={i18n.t('pagination.pageSize')}
      paginationCurrentLabel={i18n.t('pagination.page')}
      paginationLabel={i18n.t('pagination.page')}
      fillHeight
      tableClass="w-full"
      resizable
      storageKey="synthesis-cache" />
  </div>
</BaseDialog>

{#snippet langCell(entry: SynthesisCacheEntry)}
  <span class="text-slate-400">{languageLabel(entry, i18n.locale)}</span>
{/snippet}

{#snippet voiceCell(entry: SynthesisCacheEntry)}
  <div class="truncate text-slate-300">{voiceLabel(entry)}</div>
  {#if entry.voiceId}
    <div class="mt-1 truncate text-xs text-slate-400">{entry.voiceId}</div>
  {/if}
{/snippet}

{#snippet textCell(entry: SynthesisCacheEntry)}
  <div class="break-words whitespace-pre-wrap text-slate-200">{snippet(entry.text)}</div>
{/snippet}

{#snippet sizeCell(entry: SynthesisCacheEntry)}
  <span class="text-slate-400">{formatBytes(entry.bytes)}</span>
{/snippet}

{#snippet savedCell(entry: SynthesisCacheEntry)}
  <span class="text-slate-400">{formatSavedAt(entry.savedAt)}</span>
{/snippet}
