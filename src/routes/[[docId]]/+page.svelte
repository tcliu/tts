<script lang="ts">
  import { onMount, tick } from 'svelte'
  import CodeEditor from '@codepg/ui-lib/components/CodeEditor.svelte'
  import Button from '@codepg/ui-lib/components/Button.svelte'
  import { type AuthPanelMode } from '#lib/components/UserAuthPanel.svelte'
  import EditableText from '@codepg/ui-lib/components/EditableText.svelte'
  import SearchInput from '@codepg/ui-lib/components/SearchInput.svelte'
  import PanelMenu from '#lib/components/PanelMenu.svelte'
  import { REVEAL_CLASS, TOOLBAR_BANDS, menuFor, type PanelAction, type ToolbarMode } from '#lib/toolbar-ladder.js'
  import AppShell from '@codepg/ui-lib/components/AppShell.svelte'
  import { APP_SHELL_DEFAULT_WIDTH } from '@codepg/ui-lib/app-shell'
  import DocumentsDrawer from '#lib/components/DocumentsDrawer.svelte'
  import Menu from '@codepg/ui-lib/components/Menu.svelte'
  import GlobeIcon from '@codepg/ui-lib/icons/GlobeIcon.svelte'
  import SettingsIcon from '@codepg/ui-lib/icons/SettingsIcon.svelte'
  import InfoIcon from '@codepg/ui-lib/icons/InfoIcon.svelte'

  import SpeakerIcon from '@codepg/ui-lib/icons/SpeakerIcon.svelte'
  import StopIcon from '@codepg/ui-lib/icons/StopIcon.svelte'
  import MenuIcon from '@codepg/ui-lib/icons/MenuIcon.svelte'
  import SaveIcon from '@codepg/ui-lib/icons/SaveIcon.svelte'
  import DocumentIcon from '@codepg/ui-lib/icons/DocumentIcon.svelte'
  import DeleteIcon from '@codepg/ui-lib/icons/DeleteIcon.svelte'
  import RefreshIcon from '@codepg/ui-lib/icons/RefreshIcon.svelte'
  import CopyIcon from '@codepg/ui-lib/icons/CopyIcon.svelte'
  import CheckIcon from '@codepg/ui-lib/icons/CheckIcon.svelte'
  import UploadIcon from '@codepg/ui-lib/icons/UploadIcon.svelte'
  import Spinner from '@codepg/ui-lib/components/Spinner.svelte'

  import { LOCALES, getI18nContext, type Locale } from '#lib/i18n.svelte.js'
  import { SPEED_OPTIONS } from '#lib/tts-reference.js'
  import ChipDropdown from '@codepg/ui-lib/components/ChipDropdown.svelte'
  import { THEME_ICONS, THEME_MENU_OPTIONS } from '#lib/page/theme.js'
  import PaletteIcon from '@codepg/ui-lib/icons/PaletteIcon.svelte'
  import {
    buildChipLocaleOptions,
    buildChipGenderOptions,
    buildChipLangOptions,
    buildWrittenLabel,
    buildVoiceChipOptions,
    buildChipVoiceOptions,
    handleLocaleChipSelect as handleLocaleChipSelectImpl,
    handleGenderChipSelect as handleGenderChipSelectImpl,
    handleLangChipSelect as handleLangChipSelectImpl,
    handleVoiceChipSelect as handleVoiceChipSelectImpl,
    handleVoiceResetSelect as handleVoiceResetSelectImpl,
    speedChipOptions,
  } from '#lib/page/chips.js'
  import { showSynthesisRow, synthesisProgressText } from '#lib/page/synthesis-progress.js'
  import { createPlaybackArrowHandler as handlePlaybackArrowKeyImpl } from '#lib/page/toolbar.js'
  import { panelActionDisabled as panelActionDisabledImpl, createPanelActionHandler } from '#lib/page/panel.js'
  import { createWarmCacheController } from '#lib/page/warm-cache.js'
  import { useKeyboardShortcuts } from '#lib/page/use-keyboard-shortcuts.svelte.js'
  import { useBeforeUnloadGuard } from '#lib/page/use-beforeunload-guard.svelte.js'
  import { goto, refreshAll } from '$app/navigation'
  import { page } from '$app/state'
  import { useAdminPresence } from '#lib/use-admin-presence.svelte.js'
  import ProfileIcon from '@codepg/ui-lib/icons/ProfileIcon.svelte'
  import { logout as logoutUser } from '#lib/user-auth.js'
  import { usePlaybackSlider } from '#lib/page/use-playback-slider.svelte.js'
  import { usePlayback, type CodeEditorHandle } from '#lib/use-playback.svelte.js'
  import { useMetadata, RESYNC_DEBOUNCE_MS } from '#lib/use-metadata.svelte.js'
  import { useSynthesisCache } from '#lib/use-synthesis-cache.svelte.js'
  import PlaybackSlider from '#lib/components/PlaybackSlider.svelte'
  import MetadataPanel from '#lib/components/MetadataPanel.svelte'
  import { useSettings, type UiTheme } from '#lib/use-settings.svelte.js'
  import { useDocuments } from '#lib/use-documents.svelte.js'
  import { useDocumentEditor } from '#lib/use-document-editor.svelte.js'
  import { useDocumentsDrawer } from '#lib/use-documents-drawer.svelte.js'
  import PageDialogs from './PageDialogs.svelte'
  let { data }: { data: { user: { id: number; username: string; email: string } | null } } = $props()
  const settings = useSettings()
  const adminPresence = useAdminPresence()
  const documents = useDocuments()
  const drawer = useDocumentsDrawer(documents)

  // Mirrors Tailwind's `lg` breakpoint for JS-only interaction gating: the
  // drawer is docked into the layout at this width, overlay below it. Kept in
  // sync with AppShell's `lg`-pinned pane presentation (see AGENTS.md).
  const DOCKED_QUERY = '(min-width: 64rem)'
  // Server/first paint stays docked (AppShell's contract, see AppShell.svelte)
  // so the docked pane is present in the SSR HTML on desktop instead of
  // appearing only after hydration; the effect below corrects narrow viewports
  // after mount. The `@media (max-width: 63.999rem)` guard at the bottom hides
  // this pre-measure docked pane below `lg` so a narrow first paint never shows
  // the squeezed pane.
  let isDocked = $state(true)
  $effect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia(DOCKED_QUERY)
    const update = () => (isDocked = mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  })
  const i18n = getI18nContext()

  // Late-bound so playback can notify the metadata layer without a circular
  const hooks: { prepareForPlayback: () => void } = { prepareForPlayback: () => {} }
  const playback = usePlayback({
    settings,
    i18n,
    getEditor: () => editorRef,
    getCacheScopeId: () => editor.cacheScopeId,
    prepareForPlayback: () => hooks.prepareForPlayback(),
  })
  const metadata = useMetadata({
    settings,
    playback,
    getEditor: () => editorRef,
    getShowMetadata: () => showMetadata,
  })
  hooks.prepareForPlayback = () => metadata.prepareForPlayback()

  const editor = useDocumentEditor({
    settings,
    documents,
    i18n,
    resetPlaybackSession: () => {
      playback.resetSession()
    },
    closeDrawer: () => {
      if (!isDocked) drawer.closeDrawer()
    },
    focusEditor: () => {
      // Defer focus until after the drawer state has re-rendered.
      void tick().then(() => editorRef?.focus())
    },
    openFilePicker: () => fileInputRef?.click(),
    isPlaybackActive: () => playback.isPlaying,
  })

  let settingsOpen = $state(false)
  let showMetadata = $state(false)
  let dockedDrawerOpen = $state(true)
  let drawerWidth = $state(APP_SHELL_DEFAULT_WIDTH)
  // Hide the editor so the info panel fills the content area; the state
  // outlives panel close/reopen so toggling Info keeps the expanded layout.
  let metadataExpanded = $state(false)

  const synthesisCache = useSynthesisCache({
    settings,
    playback,
    getCacheScopeId: () => editor.cacheScopeId,
    getEditor: () => editorRef,
  })

  $effect(() => {
    synthesisCache.setStatsOpen(settingsOpen)
  })

  let fileInputRef = $state<HTMLInputElement | null>(null)

  let uploadDragActive = $state(false)

  let drawerButtonRef = $state<HTMLButtonElement | null>(null)
  let drawerPanelRef = $state<HTMLElement | null>(null)
  let drawerSearchRef = $state<HTMLInputElement | null>(null)

  let editorRef = $state<CodeEditorHandle | null>(null)

  const themeLabels = $derived<Record<UiTheme, string>>({
    dark: i18n.t('theme.dark'),
    ember: i18n.t('theme.ember'),
    forest: i18n.t('theme.forest'),
    graphite: i18n.t('theme.graphite'),
    plum: i18n.t('theme.plum'),
    nebula: i18n.t('theme.nebula'),
    light: i18n.t('theme.light'),
    mint: i18n.t('theme.mint'),
    sepia: i18n.t('theme.sepia'),
    lavender: i18n.t('theme.lavender'),
    olive: i18n.t('theme.olive'),
  })

  const themeOptions = $derived(
    THEME_MENU_OPTIONS.map(option => ({
      value: option.value,
      label: themeLabels[option.value],
      icon: THEME_ICONS[option.value],
    })),
  )

  const chipLangOptions = $derived(buildChipLangOptions(settings.locale))
  const chipLocaleOptions = $derived(buildChipLocaleOptions(playback.positionLanguageCode))
  const chipGenderOptions = $derived(
    buildChipGenderOptions(playback.positionLanguageCode, playback.positionVoiceLocale),
  )
  const writtenLabel = $derived(buildWrittenLabel(settings.locale, playback.positionLanguageCode))
  const voiceChipOptions = $derived(buildVoiceChipOptions(playback.positionLanguageCode, playback.positionVoiceLocale))
  const chipVoiceOptions = $derived(buildChipVoiceOptions(voiceChipOptions))
  const activeChipVoiceEdge = $derived(playback.positionVoiceEdge)

  function handleSpeedChipSelect(value: string) {
    playback.setPlaybackSpeed(Number(value))
  }

  const statusMessage = $derived(
    editor.uploadNotice === 'uploaded'
      ? i18n.t('upload.success')
      : editor.uploadNotice === 'too-large'
        ? i18n.t('upload.tooLarge')
        : editor.uploadNotice === 'read-failed'
          ? i18n.t('upload.failed')
          : editor.uploadNotice === 'binary'
            ? i18n.t('upload.binary')
            : playback.statusMessage,
  )
  const uploadNoticeIsError = $derived(editor.uploadNotice !== null && editor.uploadNotice !== 'uploaded')
  const synthesisState = $derived({
    isPlaying: playback.isPlaying,
    voiceSwitching: playback.voiceSwitching,
    synthesizedCount: playback.synthesizedCount,
    totalSegments: playback.totalSegments,
    epochStart: playback.synthesisEpoch?.start ?? null,
    epochDone: playback.synthesisEpoch?.done ?? 0,
  })
  const showStatusRow = $derived(
    showSynthesisRow(editor.uploadNotice !== null || playback.synthesizedCount > 0, synthesisState),
  )
  const progressText = $derived(synthesisProgressText(i18n, synthesisState))
  const playbackSlider = usePlaybackSlider({
    getTotalDuration: () => playback.totalDuration,
    getTotalElapsed: () => playback.totalElapsed,
    getIsPlaybackEnded: () => playback.isPlaybackEnded,
  })

  // toolbar arrow handler — defined after slider so playbackSlider.max is in scope via getter
  const handlePlaybackArrowKey = handlePlaybackArrowKeyImpl({
    getEditorRef: () => editorRef,
    getDrawerPanelRef: () => drawerPanelRef,
    getPlayback: () => playback,
    getSliderMax: () => playbackSlider.max,
    dialogsOpen,
  })

  // Overflow-menu contents per band, derived from the single-source ladder so
  // band boundaries and menu contents cannot drift apart. Index parallels
  // TOOLBAR_BANDS; the last entry is empty because every action is inline.
  const toolbarMode: ToolbarMode = $derived(editor.currentDocId ? 'doc' : 'fresh')
  const toolbarMenus = $derived(TOOLBAR_BANDS.map(band => menuFor(band.name, toolbarMode)))
  const overlayDrawerOpen = $derived(!isDocked && drawer.drawerOpen)
  const drawerVisible = $derived(isDocked ? dockedDrawerOpen : drawer.drawerOpen)

  function panelActionDisabled(action: PanelAction): boolean {
    return panelActionDisabledImpl(action, {
      isPlaying: playback.isPlaying,
      canPlay: settings.canPlay,
      saveDisabled: editor.saveDisabled,
      currentDocId: editor.currentDocId,
      isDirty: editor.isDirty,
    })
  }

  const warmCache = createWarmCacheController({
    getContent: () => settings.content,
    getDocId: () => editor.currentDocId ?? null,
    warmFromCache: () => playback.warmFromCache(),
  })
  $effect(() => warmCache.handleEffect())

  function toggleDrawer() {
    if (isDocked) {
      dockedDrawerOpen = !dockedDrawerOpen
      if (dockedDrawerOpen) {
        drawer.documentSearch = ''
        void tick().then(() => drawerSearchRef?.focus())
      }
      return
    }
    const opened = drawer.toggleDrawer()
    if (!opened) {
      drawerButtonRef?.focus()
    }
  }

  const handlePanelAction = createPanelActionHandler({
    getPlayback: () => playback,
    getEditor: () => editor,
    getShowMetadata: () => showMetadata,
    setShowMetadata: (v: boolean) => {
      showMetadata = v
    },
  })

  async function handleFileChange() {
    const file = fileInputRef?.files?.[0]
    if (!file) {
      return
    }
    await editor.importFile(file)
    if (fileInputRef) {
      fileInputRef.value = ''
    }
  }

  function handleUploadDragOver(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) {
      return
    }
    event.preventDefault()
    uploadDragActive = true
  }

  function handleUploadDragLeave(event: DragEvent) {
    const target = event.currentTarget
    const next = event.relatedTarget
    if (target instanceof Node && next instanceof Node && target.contains(next)) {
      return
    }
    uploadDragActive = false
  }

  function handleUploadDrop(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) {
      return
    }
    event.preventDefault()
    uploadDragActive = false
    const file = event.dataTransfer.files[0]
    if (file) {
      editor.requestUploadFile(file)
    }
  }

  function dialogsOpen() {
    return (
      settingsOpen ||
      accountOpen ||
      loginOpen ||
      editor.overwriteConfirmOpen ||
      editor.discardDialogOpen ||
      editor.deleteDialogOpen ||
      editor.playbackConfirmOpen
    )
  }

  function selectLanguage(value: Locale) {
    settings.setLocale(value)
    playback.onLocaleChanged()
  }

  function selectTheme(value: UiTheme) {
    settings.setTheme(value)
  }
  function handleLoginClick() {
    // The dialog owns the foreground (both sit at z-40); drop the toast so
    // it cannot linger above the scrim. The profile button remains as the
    // re-entry point if the dialog is cancelled.
    sessionToastDismissed = true
    loginOpen = true
  }

  function closeLoginDialog() {
    loginOpen = false
    loginMode = 'signin'
  }

  let sessionToastDismissed = $state(false)
  $effect(() => {
    if (documents.syncError !== 'session_expired') sessionToastDismissed = false
  })
  const showSessionToast = $derived(documents.syncError === 'session_expired' && !sessionToastDismissed)

  let loginOpen = $state(false)
  let loginMode = $state<AuthPanelMode>('signin')
  let accountOpen = $state(false)
  let accountPending = $state(false)
  let accountError = $state('')

  function handleProfileClick() {
    if (adminPresence.isAdmin) {
      void goto('/admin')
      return
    }
    if (!data?.user) {
      handleLoginClick()
      return
    }
    accountError = ''
    accountOpen = true
  }

  async function handleAccountLogout() {
    if (accountPending) {
      return
    }
    accountPending = true
    accountError = ''
    try {
      await logoutUser()
      accountOpen = false
      // Re-runs the layout load so `data.user` clears and the documents
      // sync toggle stops pushing mutations.
      await refreshAll()
    } catch {
      accountError = i18n.t('auth.signOut.failed')
    } finally {
      accountPending = false
    }
  }
  onMount(() => {
    const disposeSettings = settings.hydrate()
    void adminPresence.refresh()
    documents.hydrate()
    // /login redirects here with ?login=1: auto-open the dialog once, then
    // strip the param with a shallow navigation so no page load is involved
    // and the router's own history state stays in sync.
    if (page.url.searchParams.get('login') !== null) {
      loginOpen = true
      const url = new URL(page.url.href)
      url.searchParams.delete('login')
      void goto(url, { shallow: true, replace: true, state: page.state })
    }
    // Restore the document referenced by the URL (deep link / reload); this
    // also settles the history baseline before any user navigation.
    editor.handleHistoryNavigation()
    editor.markBaseline()
    playback.initStatus()
    return () => {
      disposeSettings()
      playback.stopPlayback()
    }
  })

  // Account state arrives via layout data: sync the server copy into the
  // merged listing on sign-in, and stop pushing mutations on sign-out. Runs
  // on mount too, so no separate call above.
  $effect(() => {
    documents.setSyncEnabled(data.user !== null)
  })

  // Browser Back/Forward moves between documents; respect unsaved-changes
  // and playback guards (like toolbar navigation) instead of silently wiping.
  $effect(() => {
    if (typeof window === 'undefined') {
      return
    }
    const onPopState = () => editor.handleHistoryNavigation()
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  })

  function dismissDrawerAndFocusTrigger() {
    if (isDocked) {
      dockedDrawerOpen = false
    } else {
      drawer.closeDrawer()
    }
    drawerButtonRef?.focus()
  }

  // AppShell notifies only on closes it initiates itself (backdrop, Escape):
  // fan those back into the matching flag and return focus to the trigger,
  // matching the previous overlay dismissal. Opens always come from
  // toggleDrawer below, which manages search focus itself.
  function handleDrawerOpenChange(open: boolean) {
    if (open) {
      if (isDocked) {
        dockedDrawerOpen = true
      } else {
        drawer.drawerOpen = true
      }
      return
    }
    dismissDrawerAndFocusTrigger()
  }

  // Overlay dismissal (Escape, backdrop) lives in AppShell, which notifies
  // through handleDrawerOpenChange above. The focus-search effect stays:
  // opening the overlay moves focus into the search field.
  $effect(() => {
    if (!overlayDrawerOpen) {
      return
    }
    const input = drawerSearchRef
    if (!input) {
      return
    }
    void tick().then(() => input.focus())
  })

  useKeyboardShortcuts(() => editor, dialogsOpen)
  useBeforeUnloadGuard(() => editor.isDirty)
</script>

<svelte:head>
  <title>{i18n.t('app.appTitle')}</title>
</svelte:head>

<svelte:window onkeydown={handlePlaybackArrowKey} />

{#snippet copyIcon()}
  {#if editor.copyFeedback === 'copied'}
    <CheckIcon className="text-emerald-400" />
  {:else if editor.copyFeedback === 'failed'}
    <CopyIcon className="text-rose-400" />
  {:else}
    <CopyIcon />
  {/if}
{/snippet}

{#snippet appHeader(api: import('@codepg/ui-lib/app-shell').AppShellHeaderApi)}
  <div class="flex items-center gap-[var(--shell-title-gap)]">
    <Button
      bind:buttonEl={drawerButtonRef}
      variant="secondary"
      size={api.size}
      ariaLabel={i18n.t('documents.label')}
      ariaExpanded={drawerVisible}
      tooltip={i18n.t('documents.label')}
      onClick={toggleDrawer}>
      {#snippet icon()}
        <MenuIcon />
      {/snippet}
    </Button>
    <h1 class="text-[length:var(--shell-title)] font-semibold tracking-tight whitespace-nowrap text-slate-200">
      {i18n.t('app.appShortTitle')}
    </h1>
  </div>
  <div class="flex items-center gap-2">
    <Menu
      items={LOCALES}
      itemKey={option => option.code}
      ariaLabel={i18n.t('app.language')}
      triggerTooltip={{ text: i18n.t('app.language') }}
      align="right"
      autoPlace={true}
      phoneSheetTitle={i18n.t('app.language')}
      closeLabel={i18n.t('close')}
      itemRole="menuitemradio"
      itemChecked={option => option.code === settings.locale}
      itemClass={(option, state) =>
        `flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm outline-none transition-none ${
          state.disabled
            ? 'cursor-not-allowed text-slate-600'
            : state.active
              ? 'bg-slate-800 text-cyan-200'
              : option.code === settings.locale
                ? 'text-cyan-200'
                : 'text-slate-300'
        }`}
      onSelect={index => selectLanguage(LOCALES[index].code)}>
      {#snippet icon()}
        <GlobeIcon />
      {/snippet}
      {#snippet item(option)}
        <span>{option.label}</span>
      {/snippet}
    </Menu>
    <Menu
      items={themeOptions}
      itemKey={option => option.value}
      ariaLabel={i18n.t('theme.label')}
      triggerTooltip={{ text: i18n.t('theme.label') }}
      align="right"
      autoPlace={true}
      phoneSheetTitle={i18n.t('theme.label')}
      closeLabel={i18n.t('close')}
      itemRole="menuitemradio"
      itemChecked={option => option.value === settings.theme}
      itemClass={(option, state) =>
        `flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm outline-none transition-none ${
          state.disabled
            ? 'cursor-not-allowed text-slate-600'
            : state.active
              ? 'bg-slate-800 text-cyan-200'
              : option.value === settings.theme
                ? 'text-cyan-200'
                : 'text-slate-300'
        }`}
      onSelect={index => selectTheme(themeOptions[index].value)}>
      {#snippet icon()}
        <PaletteIcon />
      {/snippet}
      {#snippet item(option, _state)}
        {@const OptionIcon = option.icon}
        {#if OptionIcon}
          <OptionIcon className="shrink-0" />
        {/if}
        <span>{option.label}</span>
      {/snippet}
    </Menu>
    <Button
      variant="secondary"
      ariaLabel={i18n.t('app.settings')}
      tooltip={i18n.t('app.settings')}
      onClick={() => (settingsOpen = true)}>
      {#snippet icon()}
        <SettingsIcon />
      {/snippet}
    </Button>
    <Button
      variant="secondary"
      ariaLabel={adminPresence.isAdmin ? i18n.t('admin.title') : data?.user ? data.user.username : i18n.t('auth.login')}
      tooltip={adminPresence.isAdmin ? i18n.t('admin.title') : data?.user ? data.user.username : i18n.t('auth.login')}
      onClick={handleProfileClick}>
      {#snippet icon()}
        <ProfileIcon />
      {/snippet}
    </Button>
  </div>
{/snippet}

<!-- Presentation stays pinned to the `lg` viewport query so the docked
       layout, first paint, and every `isDocked` gate below keep working
       unchanged; the shell owns the splitter, backdrop, and dismissal. -->
<AppShell
  mode={isDocked ? 'docked' : 'floating'}
  className="flex h-dvh flex-col overflow-hidden bg-slate-950 text-slate-100"
  classNames={{ header: 'flex-wrap' }}
  left={{
    open: drawerVisible,
    size: drawerWidth,
    paneLabel: i18n.t('documents.label'),
    onOpenChange: handleDrawerOpenChange,
    onSizeChange: v => (drawerWidth = v),
  }}
  header={appHeader}>
  {#snippet leftPane()}
    <DocumentsDrawer
      documents={drawer.visibleDocuments}
      bind:search={() => drawer.documentSearch, v => (drawer.documentSearch = v)}
      currentDocId={editor.currentDocId}
      bind:panelRef={drawerPanelRef}
      bind:inputRef={drawerSearchRef}
      syncError={documents.syncError}
      onNew={editor.requestNewDocument}
      onOpen={editor.requestOpenDocument} />
  {/snippet}

  <div class="flex min-h-full min-w-0 flex-1 flex-col gap-2 px-3 py-2 sm:px-4 sm:py-2">
    <div class="flex min-w-0 flex-none items-center">
      <EditableText text={editor.currentDocName} onChange={editor.renameDocument} size="lg" maxWidth={480} />
    </div>
    <section aria-label={i18n.t('playback.controls')} class="@container flex flex-none flex-wrap items-center gap-1.5">
      <span class={REVEAL_CLASS.play}>
        <Button
          variant="outline"
          accent="cyan"
          ariaPressed={playback.isPlaying}
          disabled={playback.voiceSwitching || (playback.isPlaying ? false : !settings.canPlay)}
          ariaLabel={playback.isPlaying ? i18n.t('stop') : i18n.t('playback.label')}
          onClick={playback.isPlaying ? playback.stopPlayback : playback.startPlayback}>
          {#snippet icon()}
            {#if playback.isPlaying}
              <StopIcon />
            {:else}
              <SpeakerIcon />
            {/if}
          {/snippet}
          {playback.isPlaying ? i18n.t('stop') : i18n.t('playback.label')}
        </Button>
      </span>

      <span class={REVEAL_CLASS.reset}>
        <Button
          variant="secondary"
          disabled={editor.currentDocId ? !editor.isDirty : !settings.canPlay}
          ariaLabel={i18n.t('documents.reset')}
          onClick={editor.requestResetEditor}>
          {#snippet icon()}
            <RefreshIcon />
          {/snippet}
          {i18n.t('documents.reset')}
        </Button>
      </span>

      <span class={REVEAL_CLASS.save}>
        <Button
          variant="secondary"
          disabled={editor.saveDisabled}
          ariaLabel={i18n.t('documents.save')}
          onClick={editor.saveDocument}>
          {#snippet icon()}
            <SaveIcon />
          {/snippet}
          {i18n.t('documents.save')}
        </Button>
      </span>

      <span class={REVEAL_CLASS.copy}>
        <Button
          variant="secondary"
          disabled={!settings.canPlay}
          ariaLabel={i18n.t('documents.copy')}
          onClick={() => void editor.copyEditorContent()}
          icon={copyIcon}>
          {i18n.t('documents.copy')}
        </Button>
      </span>

      {#if editor.currentDocId}
        <span class={REVEAL_CLASS.delete}>
          <Button
            variant="secondary"
            ariaLabel={i18n.t('documents.delete')}
            onClick={() => {
              if (editor.currentDocId) {
                editor.requestDeleteDocument(editor.currentDocId)
              }
            }}>
            {#snippet icon()}
              <DeleteIcon />
            {/snippet}
            {i18n.t('documents.delete')}
          </Button>
        </span>
      {/if}

      <span class={toolbarMode === 'doc' ? REVEAL_CLASS.info.doc : REVEAL_CLASS.info.fresh}>
        <Button
          variant="secondary"
          ariaPressed={showMetadata}
          disabled={!settings.canPlay}
          ariaLabel={i18n.t('info.label')}
          onClick={() => (showMetadata = !showMetadata)}>
          {#snippet icon()}
            <InfoIcon />
          {/snippet}
          {i18n.t('info.label')}
        </Button>
      </span>

      {#if editor.currentDocId}
        <span class={REVEAL_CLASS.clone}>
          <Button
            variant="secondary"
            ariaLabel={i18n.t('documents.clone')}
            onClick={editor.requestCloneDocument}>
            {#snippet icon()}
              <DocumentIcon />
            {/snippet}
            {i18n.t('documents.clone')}
          </Button>
        </span>
      {/if}

      <span
        role="presentation"
        class={`hidden rounded-md ${toolbarMode === 'doc' ? REVEAL_CLASS.upload.doc : REVEAL_CLASS.upload.fresh} ${uploadDragActive ? 'ring-2 ring-cyan-500' : ''}`}
        ondragover={handleUploadDragOver}
        ondragleave={handleUploadDragLeave}
        ondrop={handleUploadDrop}>
        <Button variant="secondary" ariaLabel={i18n.t('upload.label')} onClick={editor.requestUpload}>
          {#snippet icon()}
            <UploadIcon />
          {/snippet}
          {i18n.t('upload.label')}
        </Button>
      </span>

      {#each TOOLBAR_BANDS as band, i}
        {#if band.menuClass && toolbarMenus[i].length > 0}
          <span class={band.menuClass}>
            <PanelMenu
              actions={toolbarMenus[i]}
              onSelect={handlePanelAction}
              isDisabled={panelActionDisabled}
              isPlaying={playback.isPlaying}
              labels={{ play: playback.isPlaying ? i18n.t('stop') : i18n.t('playback.label') }} />
          </span>
        {/if}
      {/each}
    </section>

    <div class="flex min-h-0 flex-1 flex-col gap-2">
      {#if showStatusRow}
        <div class="flex flex-none flex-col gap-3">
          <div class="flex items-center gap-2 text-sm text-slate-400">
            {#if editor.uploadNotice}
              <span aria-live="polite" class={uploadNoticeIsError ? 'text-rose-400' : ''}>
                {statusMessage}
              </span>
            {/if}
            {#if playback.segments[playback.positionSegmentIndex]}
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <ChipDropdown
                  label={writtenLabel}
                  options={chipLangOptions}
                  activeValue={playback.positionLanguageCode}
                  ariaLabel={i18n.t('voices.segmentLanguage')}
                  variant="sky"
                  filterable
                  filterPlaceholder={i18n.t('languages.search')}
                  emptyText={i18n.t('languages.noMatching')}
                  disabled={playback.isPlaying || playback.voiceSwitching}
                  onSelect={v => void handleLangChipSelectImpl(playback, v)} />
                {#if playback.positionVoiceName}
                  {#if chipLocaleOptions.length > 1}
                    <ChipDropdown
                      label={playback.positionVoiceLocale}
                      options={chipLocaleOptions}
                      activeValue={playback.positionVoiceLocale}
                      ariaLabel={i18n.t('voices.segmentLocale')}
                      variant="amber"
                      filterable
                      filterPlaceholder={i18n.t('languages.localeSearch')}
                      emptyText={i18n.t('languages.noMatchingLocales')}
                      disabled={playback.voiceSwitching}
                      onSelect={v => void handleLocaleChipSelectImpl(playback, v)} />
                  {/if}
                  {#if chipGenderOptions.length > 1}
                    <ChipDropdown
                      label={playback.positionVoiceGender}
                      options={chipGenderOptions}
                      activeValue={playback.positionVoiceGender}
                      ariaLabel={i18n.t('voices.segmentGender')}
                      variant="fuchsia"
                      disabled={playback.voiceSwitching}
                      onSelect={v => void handleGenderChipSelectImpl(playback, v)} />
                  {/if}
                  <ChipDropdown
                    label={playback.positionVoiceName}
                    options={chipVoiceOptions}
                    activeValue={activeChipVoiceEdge}
                    ariaLabel={i18n.t('voices.model')}
                    variant="violet"
                    filterable
                    filterPlaceholder={i18n.t('voices.search')}
                    emptyText={i18n.t('voices.noMatching')}
                    disabled={voiceChipOptions.length === 0 || playback.voiceSwitching}
                    onSelect={v => void handleVoiceChipSelectImpl(playback, v)} />
                {/if}
                <ChipDropdown
                  label={`${playback.playbackSpeed}x`}
                  options={speedChipOptions}
                  activeValue={String(playback.playbackSpeed)}
                  ariaLabel={i18n.t('playback.speed')}
                  variant="amber"
                  onSelect={v => handleSpeedChipSelect(v)} />
                {#if metadata.totalSentences > 0}
                  <span
                    class="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-200">
                    {`${metadata.positionSentenceIndex + 1}/${metadata.totalSentences}`}
                  </span>
                {/if}
                <Button
                  variant="ghost"
                  ariaLabel={i18n.t('voices.resetSegmentVoice')}
                  tooltip={i18n.t('voices.resetSegmentVoice')}
                  disabled={playback.voiceSwitching || playback.positionVoiceIsDefault}
                  onClick={() => void handleVoiceResetSelectImpl(playback)}
                  className="text-slate-400 hover:text-slate-200">
                  {#snippet icon()}
                    <RefreshIcon />
                  {/snippet}
                </Button>
                {#if progressText}
                  <span aria-live="polite" class="inline-flex items-center gap-1.5 text-amber-200">
                    {#if playback.voiceSwitching}
                      <Spinner size={12} />
                    {/if}
                    {progressText}
                  </span>
                {/if}
              </div>
            {:else if progressText}
              <span aria-live="polite" class="inline-flex items-center gap-1.5 text-amber-200">
                {#if playback.voiceSwitching}
                  <Spinner size={12} />
                {/if}
                {progressText}
              </span>
            {/if}
          </div>
          {#if playback.segments[playback.positionSegmentIndex]}
            <PlaybackSlider
              displayValue={playbackSlider.displayValue}
              totalDuration={playback.totalDuration}
              max={playbackSlider.max}
              progress={playbackSlider.progress}
              disabled={playbackSlider.max <= 0}
              seekLabel={i18n.t('playback.seek')}
              onInput={playbackSlider.handleInput}
              onCommit={e => playbackSlider.commit(e, elapsed => playback.seekTo(elapsed))} />
          {/if}
        </div>
      {/if}
      <div class="flex min-h-0 flex-1 gap-2 {showMetadata ? (isDocked ? 'flex-row' : 'flex-col') : 'flex-col'}">
        <div
          class="{showMetadata && metadataExpanded
            ? 'hidden'
            : 'flex'} min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70 shadow-2xl shadow-slate-950/30">
          <CodeEditor
            bind:this={editorRef}
            bind:content={settings.content}
            onSelectionChange={range => playback.syncSelectionStart(range)}
            editable={!playback.isPlaying}
            selectionEnabled={!playback.isPlaying}
            theme={settings.theme}
            editorAriaLabel={i18n.t('editor.label')}
            containerClass="min-h-0 flex-1"
            editorClass="h-full" />
        </div>

        {#if showMetadata}
          <MetadataPanel
            {metadata}
            {playback}
            {isDocked}
            expanded={metadataExpanded}
            onToggleExpand={() => {
              metadataExpanded = !metadataExpanded
              if (!metadataExpanded) {
                void tick().then(() => editorRef?.focus())
              }
            }}
            onCollapse={() => {
              showMetadata = false
              void tick().then(() => editorRef?.focus())
            }}
            onResetCache={synthesisCache.resetCurrentDocument} />
        {/if}
      </div>
    </div>
  </div>
</AppShell>

<input
  bind:this={fileInputRef}
  type="file"
  accept="text/plain,.txt,.md,.json,.csv,.html,.js,.xml,.yml,.yaml,application/json,text/markdown,text/html,text/xml,text/javascript"
  class="hidden"
  onchange={handleFileChange} />

{#if settingsOpen}
  {#await import('#lib/components/SettingsDialog.svelte') then { default: SettingsDialog }}
    <SettingsDialog
      speed={settings.speed}
      synthesisConcurrency={settings.synthesisConcurrency}
      voiceSelections={settings.voiceSelections}
      groupSelections={settings.groupSelections}
      cacheStats={synthesisCache.stats}
      onCancel={() => (settingsOpen = false)}
      onSelectVoice={settings.selectVoice}
      onSelectGroup={settings.selectGroup}
      onResetVoices={settings.resetVoices}
      onSelectSpeed={settings.setSpeed}
      onResetSpeed={settings.resetSpeed}
      onSelectConcurrent={settings.setSynthesisConcurrency}
      onResetConcurrency={settings.resetSynthesisConcurrency}
      onClearCache={() => void synthesisCache.clearAll()}
      onViewCache={() => void synthesisCache.openDialog()} />
  {:catch}
    <!-- Chunk load failed; drop the dialog instead of leaving an unhandled rejection. -->
    {(settingsOpen = false)}
  {/await}
{/if}

{#if synthesisCache.dialogOpen}
  {#await import('#lib/components/SynthesisCacheDialog.svelte') then { default: SynthesisCacheDialog }}
    <SynthesisCacheDialog
      entries={synthesisCache.entries}
      loading={synthesisCache.dialogLoading}
      onCancel={synthesisCache.closeDialog}
      onClearSelected={synthesisCache.clearSelected}
      onClearAll={synthesisCache.clearAll}
      onBeforePlay={() => playback.stopPlayback()} />
  {:catch}
    <!-- Chunk load failed; drop the dialog instead of leaving an unhandled rejection. -->
    {synthesisCache.closeDialog()}
  {/await}
{/if}

<PageDialogs
  {i18n}
  {editor}
  {accountOpen}
  {accountError}
  {accountPending}
  username={data?.user?.username ?? ''}
  onAccountCancel={() => (accountOpen = false)}
  onAccountLogout={() => void handleAccountLogout()}
  {loginOpen}
  bind:loginMode
  onLoginCancel={closeLoginDialog}
  onLoginSuccess={closeLoginDialog}
  {showSessionToast}
  onSessionToastAction={handleLoginClick}
  onSessionToastClose={() => (sessionToastDismissed = true)} />

<style>
  /* Until the client effect has measured the viewport, hide the docked pane
     below `lg` (matching DOCKED_QUERY, 64rem) so a narrow first paint never
     shows the squeezed pane; the floating overlay below `lg` takes over once
     `isDocked` corrects after mount. */
  @media (max-width: 63.999rem) {
    :global(.app-shell-pane[data-drawer-presentation='docked']) {
      display: none;
    }
  }
</style>
