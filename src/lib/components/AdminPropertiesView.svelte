<script lang="ts">
  import Button from './Button.svelte'
  import NumberInput from './NumberInput.svelte'
  import SelectDropdown from './SelectDropdown.svelte'
  import ResetIcon from '$lib/icons/ResetIcon.svelte'
  import RefreshIcon from '$lib/icons/RefreshIcon.svelte'
  import SaveIcon from '$lib/icons/SaveIcon.svelte'
  import { adminErrorMessage } from '$lib/admin-client'
  import { getI18nContext, type MessageKey } from '$lib/i18n.svelte'
  import type { useAdminProperties } from '$lib/use-admin-properties.svelte'

  interface Props {
    propertiesState: ReturnType<typeof useAdminProperties>
  }

  let { propertiesState }: Props = $props()

  const i18n = getI18nContext()

  const sourceLabels = $derived<Record<string, string>>({
    file: i18n.t('admin.sourceFile'),
    environment: i18n.t('admin.sourceEnvironment'),
    default: i18n.t('admin.sourceDefault'),
  })

  const booleanOptions = $derived([
    { value: 'true', label: i18n.t('admin.yes') },
    { value: 'false', label: i18n.t('admin.no') },
  ])

  let applyError = $state('')
  let resetError = $state('')

  function propertyLabel(property: { labelKey: string; key: string }): string {
    // Label keys arrive as wire data; fall back to the property key when the
    // server sends a key with no dictionary entry (t returns the key itself).
    const message = i18n.t(property.labelKey as MessageKey)
    return message === property.labelKey ? property.key : message
  }

  function propertyDescription(property: { descriptionKey: string }): string {
    const message = i18n.t(property.descriptionKey as MessageKey)
    return message === property.descriptionKey ? '' : message
  }

  function handleApply() {
    resetError = ''
    applyError = propertiesState.apply(i18n) ?? ''
  }

  async function handleResetProperty(property: Parameters<typeof propertiesState.resetProperty>[0]) {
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
      size="sm"
      disabled={!propertiesState.hasUnsavedChanges || propertiesState.pending}
      pending={propertiesState.pending}
      ariaLabel={i18n.t('admin.apply')}
      onClick={handleApply}>
      {#snippet icon()}
        <SaveIcon size="sm" />
      {/snippet}
      {i18n.t('admin.apply')}
    </Button>
    <Button
      variant="secondary"
      size="sm"
      disabled={propertiesState.pending}
      ariaLabel={i18n.t('admin.reload')}
      onClick={() => void propertiesState.reload()}>
      {#snippet icon()}
        <RefreshIcon size="sm" />
      {/snippet}
      {i18n.t('admin.reload')}
    </Button>
    <Button
      variant="secondary"
      size="sm"
      disabled={propertiesState.pending || !propertiesState.hasUnsavedChanges}
      ariaLabel={i18n.t('admin.reset')}
      onClick={() => propertiesState.resetDraft()}>
      {#snippet icon()}
        <ResetIcon size="sm" />
      {/snippet}
      {i18n.t('admin.reset')}
    </Button>
  </section>
  <div
    tabindex="-1"
    class="min-h-0 min-w-0 overflow-x-hidden overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/50">
    {#each propertiesState.properties as property, i}
      {@const label = propertyLabel(property)}
      <div
        class="grid min-w-0 grid-cols-1 items-center gap-2 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] {i > 0
          ? 'border-t border-slate-800'
          : ''}">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-medium text-slate-100">{label}</span>
            <span
              class="rounded-full border px-2 py-0.5 text-xs font-medium tracking-wide uppercase {property.source ===
              'file'
                ? 'border-cyan-700 bg-cyan-950/50 text-cyan-200'
                : property.source === 'environment'
                  ? 'border-violet-700 bg-violet-950/50 text-violet-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400'}">
              {sourceLabels[property.source]}
            </span>
          </div>
          <p class="mt-0.5 text-xs text-slate-400">{propertyDescription(property)}</p>
          <p
            class="mt-0.5 truncate text-xs text-slate-400"
            title={`${property.key} (${i18n.t('admin.env')} ${property.envKey})`}>
            {property.key} ({i18n.t('admin.env')}
            {property.envKey})
          </p>
        </div>
        <div class="flex min-w-0 items-center gap-2">
          {#if property.kind === 'boolean'}
            <SelectDropdown
              buttonLabel={(propertiesState.draftValues[property.key] ?? String(property.value)) === 'true'
                ? i18n.t('admin.yes')
                : i18n.t('admin.no')}
              options={booleanOptions}
              activeValue={propertiesState.draftValues[property.key] ?? String(property.value)}
              ariaLabel={label}
              onSelect={value => propertiesState.setDraftValue(property.key, value)} />
          {:else}
            <NumberInput
              bind:value={
                () => propertiesState.draftValues[property.key] ?? String(property.value),
                v => propertiesState.setDraftValue(property.key, v)
              }
              min={property.min}
              max={property.max}
              step={1}
              disabled={propertiesState.pending}
              ariaLabel={label}
              incrementLabel={i18n.t('increment')}
              decrementLabel={i18n.t('decrement')} />
          {/if}
          {#if property.source === 'file'}
            <Button
              size="sm"
              ariaLabel={i18n.t('admin.revertToDefault')}
              tooltip={i18n.t('admin.revertToDefault')}
              tooltipAlign="right"
              disabled={propertiesState.pending}
              onClick={() => void handleResetProperty(property)}
              className="shrink-0 text-slate-400 hover:text-cyan-300">
              {#snippet icon()}
                <ResetIcon />
              {/snippet}
            </Button>
          {/if}
        </div>
      </div>
    {/each}
  </div>
</div>
