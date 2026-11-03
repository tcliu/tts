<script lang="ts">
  import Button from '@codepg/ui-lib/components/Button.svelte'
  import Chip from '@codepg/ui-lib/components/Chip.svelte'
  import ResetIcon from '@codepg/ui-lib/icons/ResetIcon.svelte'
  import RefreshIcon from '@codepg/ui-lib/icons/RefreshIcon.svelte'
  import SaveIcon from '@codepg/ui-lib/icons/SaveIcon.svelte'
  import SearchInput from '@codepg/ui-lib/components/SearchInput.svelte'
  import CloseIcon from '@codepg/ui-lib/icons/CloseIcon.svelte'
  import AdminPropertyRow from './AdminPropertyRow.svelte'
  import { adminErrorMessage, type AdminProperty } from '#lib/admin-client.js'
  import { getI18nContext, type MessageKey } from '#lib/i18n.svelte.js'
  import type { useAdminProperties } from '#lib/use-admin-properties.svelte.js'

  interface Props {
    propertiesState: ReturnType<typeof useAdminProperties>
  }

  let { propertiesState }: Props = $props()

  const i18n = getI18nContext()

  let applyError = $state('')
  let resetError = $state('')
  let query = $state('')
  let selectedTags = $state(new Set<string>())

  // Fixed taxonomy order; only tags present in the loaded properties render.
  const TAG_ORDER = ['app', 'tts', 'auth']
  const availableTags = $derived(
    TAG_ORDER.filter(tag => propertiesState.properties.some(property => property.tags?.includes(tag))),
  )

  function toggleTag(tag: string): void {
    const next = new Set(selectedTags)
    if (next.has(tag)) next.delete(tag)
    else next.add(tag)
    selectedTags = next
  }

  function labelFor(property: AdminProperty): string {
    // Label keys arrive as wire data; fall back to the property key when the
    // server sends a key with no dictionary entry (t returns the key itself).
    const message = i18n.t(property.labelKey as MessageKey)
    return message === property.labelKey ? property.key : message
  }

  const normalizedQuery = $derived(query.trim().toLowerCase())
  const filteredProperties = $derived(
    propertiesState.properties.filter(property => {
      if (selectedTags.size > 0 && !(property.tags ?? []).some(tag => selectedTags.has(tag))) {
        return false
      }
      if (!normalizedQuery) return true
      const searchable = [
        labelFor(property),
        i18n.t(property.descriptionKey as MessageKey),
        property.key,
        property.envKey,
        (property.tags ?? []).join(' '),
      ]
        .join('\n')
        .toLowerCase()
      return searchable.includes(normalizedQuery)
    }),
  )

  function handleApply() {
    resetError = ''
    applyError = propertiesState.apply(i18n) ?? ''
  }

  async function handleResetProperty(property: AdminProperty) {
    applyError = ''
    const code = await propertiesState.resetProperty(property)
    resetError = code ? adminErrorMessage(code, i18n) : ''
  }
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
  {#if propertiesState.loadError || applyError || resetError}
    <p class="rounded-lg border border-rose-700 bg-rose-950/50 px-3 py-2 text-sm text-rose-200" role="alert">
      {applyError ||
        resetError ||
        (propertiesState.loadError ? adminErrorMessage(propertiesState.loadError, i18n) : '')}
    </p>
  {/if}
  <section aria-label={i18n.t('admin.propertiesActions')} class="flex flex-none flex-wrap items-center gap-1.5">
    <Button
      variant="outline"
      accent="cyan"
      disabled={!propertiesState.hasUnsavedChanges || propertiesState.pending}
      pending={propertiesState.pending}
      ariaLabel={i18n.t('admin.apply')}
      onClick={handleApply}>
      {#snippet icon()}
        <SaveIcon />
      {/snippet}
      {i18n.t('admin.apply')}
    </Button>
    <Button
      variant="secondary"
      disabled={propertiesState.pending}
      ariaLabel={i18n.t('admin.reload')}
      onClick={() => void propertiesState.reload()}>
      {#snippet icon()}
        <RefreshIcon />
      {/snippet}
      {i18n.t('admin.reload')}
    </Button>
    <Button
      variant="secondary"
      disabled={propertiesState.pending || !propertiesState.hasUnsavedChanges}
      ariaLabel={i18n.t('admin.reset')}
      onClick={() => propertiesState.resetDraft()}>
      {#snippet icon()}
        <ResetIcon />
      {/snippet}
      {i18n.t('admin.reset')}
    </Button>
  </section>
  <div class="flex flex-none flex-wrap items-center gap-2">
    <SearchInput
      bind:value={query}
      ariaLabel={i18n.t('admin.propSearchAria')}
      placeholder={i18n.t('admin.propSearchPlaceholder')}
      wrapperClass="w-full sm:max-w-sm" />
    {#if availableTags.length > 0}
      <div class="flex min-h-7 flex-none items-center gap-2" role="group" aria-label={i18n.t('admin.tagFilter')}>
        {#each availableTags as tag (tag)}
          <Chip
            label={tag}
            chipClass="border border-slate-600 bg-slate-900 text-slate-300"
            active={selectedTags.has(tag)}
            onclick={() => toggleTag(tag)} />
        {/each}
        {#if selectedTags.size > 0}
          <Button ariaLabel={i18n.t('admin.clearTagFilters')} onClick={() => (selectedTags = new Set())}>
            {#snippet icon()}
              <CloseIcon />
            {/snippet}
          </Button>
        {/if}
      </div>
    {/if}
  </div>
  <div
    tabindex="-1"
    class="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/50">
    {#each filteredProperties as property, i (property.key)}
      <AdminPropertyRow
        {property}
        draft={propertiesState.draftValues[property.key] ?? String(property.value)}
        pending={propertiesState.pending}
        isFirst={i === 0}
        onDraft={value => propertiesState.setDraftValue(property.key, value)}
        onReset={() => void handleResetProperty(property)} />
    {/each}
    {#if filteredProperties.length === 0}
      <p role="status" class="p-3 text-sm text-slate-400">{i18n.t('admin.propEmptySearch')}</p>
    {/if}
  </div>
</div>
