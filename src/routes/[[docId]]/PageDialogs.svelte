<script lang="ts">
  import Button from '$lib/components/Button.svelte'
  import Buttons from '$lib/components/Buttons.svelte'
  import BaseDialog from '$lib/components/BaseDialog.svelte'
  import UserAuthPanel, { type AuthPanelMode } from '$lib/components/UserAuthPanel.svelte'
  import Toast from '$lib/components/Toast.svelte'
  import type { I18nStore } from '$lib/i18n.svelte'

  // Document/destructive confirmations, the account and auth dialogs, and the
  // session-expired toast. Extracted verbatim from the route so `+page.svelte`
  // stays a thin orchestration layer; props carry the same callbacks the route
  // passed inline, so DOM and behavior are unchanged.

  interface EditorDialogs {
    overwriteConfirmOpen: boolean
    cancelOverwrite: () => void
    applyOverwrite: () => void
    discardDialogOpen: boolean
    cancelDiscard: () => void
    confirmDiscard: () => void
    deleteDialogOpen: boolean
    deleteTargetName: string
    cancelDelete: () => void
    confirmDelete: () => void
    playbackConfirmOpen: boolean
    cancelPlayback: () => void
    confirmPlayback: () => void
  }

  interface Props {
    i18n: I18nStore
    editor: EditorDialogs
    accountOpen: boolean
    accountError: string
    accountPending: boolean
    username: string
    onAccountCancel: () => void
    onAccountLogout: () => void
    loginOpen: boolean
    loginMode: AuthPanelMode
    onLoginCancel: () => void
    onLoginSuccess: () => void
    showSessionToast: boolean
    onSessionToastAction: () => void
    onSessionToastClose: () => void
  }

  let {
    i18n,
    editor,
    accountOpen,
    accountError,
    accountPending,
    username,
    onAccountCancel,
    onAccountLogout,
    loginOpen,
    loginMode = $bindable(),
    onLoginCancel,
    onLoginSuccess,
    showSessionToast,
    onSessionToastAction,
    onSessionToastClose,
  }: Props = $props()
</script>

{#if editor.overwriteConfirmOpen}
  <BaseDialog
    title={i18n.t('dialogs.overwriteTitle')}
    maxWidth="md"
    closeLabel={i18n.t('close')}
    onCancel={editor.cancelOverwrite}>
    <div class="flex flex-col gap-4">
      <p class="text-sm leading-6 text-slate-400">{i18n.t('dialogs.overwriteMessage')}</p>
      <Buttons align="right">
        <Button variant="primary" accent="rose" onClick={editor.applyOverwrite}>{i18n.t('documents.save')}</Button>
      </Buttons>
    </div>
  </BaseDialog>
{/if}

{#if editor.discardDialogOpen}
  <BaseDialog
    title={i18n.t('dialogs.discardTitle')}
    maxWidth="md"
    closeLabel={i18n.t('close')}
    onCancel={editor.cancelDiscard}>
    <div class="flex flex-col gap-4">
      <p class="text-sm leading-6 text-slate-400">{i18n.t('dialogs.discardMessage')}</p>
      <Buttons align="right">
        <Button variant="primary" accent="rose" onClick={editor.confirmDiscard}
          >{i18n.t('dialogs.discardConfirm')}</Button>
      </Buttons>
    </div>
  </BaseDialog>
{/if}

{#if editor.deleteDialogOpen}
  <BaseDialog
    title={i18n.t('dialogs.deleteConfirmTitle')}
    maxWidth="md"
    closeLabel={i18n.t('close')}
    onCancel={editor.cancelDelete}>
    <div class="flex flex-col gap-4">
      <div class="flex min-w-0 flex-col gap-1">
        <p class="truncate text-sm font-medium text-slate-100">{editor.deleteTargetName}</p>
        <p class="text-sm leading-6 text-slate-400">{i18n.t('dialogs.deleteConfirmMessage')}</p>
      </div>
      <Buttons align="right">
        <Button variant="primary" accent="rose" onClick={editor.confirmDelete}>{i18n.t('documents.delete')}</Button>
      </Buttons>
    </div>
  </BaseDialog>
{/if}

{#if editor.playbackConfirmOpen}
  <BaseDialog
    title={i18n.t('dialogs.stopPlaybackTitle')}
    maxWidth="md"
    closeLabel={i18n.t('close')}
    onCancel={editor.cancelPlayback}>
    <div class="flex flex-col gap-4">
      <p class="text-sm leading-6 text-slate-400">{i18n.t('dialogs.stopPlaybackMessage')}</p>
      <Buttons align="right">
        <Button variant="primary" accent="rose" onClick={editor.confirmPlayback}
          >{i18n.t('dialogs.stopPlaybackConfirm')}</Button>
      </Buttons>
    </div>
  </BaseDialog>
{/if}

{#if accountOpen}
  <BaseDialog title={i18n.t('auth.account')} maxWidth="md" closeLabel={i18n.t('close')} onCancel={onAccountCancel}>
    <div class="flex flex-col gap-4">
      <p class="truncate text-sm font-medium text-slate-100">{username}</p>
      {#if accountError}
        <p class="text-sm text-rose-400">{accountError}</p>
      {/if}
      <Buttons align="right">
        <Button variant="primary" accent="rose" pending={accountPending} onClick={onAccountLogout}
          >{i18n.t('auth.signOut.label')}</Button>
      </Buttons>
    </div>
  </BaseDialog>
{/if}

{#if loginOpen}
  <BaseDialog
    title={loginMode === 'signin' ? i18n.t('auth.login') : i18n.t('auth.createAccount.title')}
    maxWidth="md"
    closeLabel={i18n.t('close')}
    onCancel={onLoginCancel}>
    <UserAuthPanel embedded bind:mode={loginMode} onsuccess={onLoginSuccess} />
  </BaseDialog>
{/if}

{#if showSessionToast}
  <Toast
    message={i18n.t('documents.sessionExpired')}
    closeLabel={i18n.t('close')}
    actionLabel={i18n.t('auth.login')}
    onAction={onSessionToastAction}
    position="top-center"
    type="warning"
    onClose={onSessionToastClose} />
{/if}
