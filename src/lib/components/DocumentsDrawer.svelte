<script lang="ts">
  import Button from '@codepg/ui-lib/components/Button.svelte'
  import SearchInput from '@codepg/ui-lib/components/SearchInput.svelte'
  import DocumentIcon from '@codepg/ui-lib/icons/DocumentIcon.svelte'
  import PlusIcon from '@codepg/ui-lib/icons/PlusIcon.svelte'
  import { getI18nContext } from '#lib/i18n.svelte.js'
  import type { StoredDocument } from '#lib/use-documents.svelte.js'

  interface Props {
    documents: StoredDocument[]
    search: string
    currentDocId: string | null
    panelRef?: HTMLElement | null
    inputRef?: HTMLInputElement | null
    syncError?: string | null
    onNew: () => void
    onOpen: (id: string) => void
  }

  let {
    documents,
    search = $bindable(''),
    currentDocId,
    panelRef = $bindable(null),
    inputRef = $bindable(null),
    syncError = null,
    onNew,
    onOpen,
  }: Props = $props()

  const i18n = getI18nContext()

  const syncErrorText = $derived(syncError && syncError !== 'session_expired' ? i18n.t('documents.syncFailed') : '')
</script>

<!-- Rendered bare inside AppShell's aside, which owns positioning, docking,
     the splitter, the backdrop, and dismissal. -->
<div bind:this={panelRef} class="flex h-full min-h-0 w-full flex-col gap-2 py-2">
  <div class="flex flex-none flex-col gap-2 px-3 sm:px-4">
    <Button variant="outline" accent="cyan" onClick={onNew} className="justify-center">
      {#snippet icon()}
        <PlusIcon />
      {/snippet}
      {i18n.t('documents.newDocument')}
    </Button>
    <SearchInput
      bind:value={search}
      bind:inputRef
      ariaLabel={i18n.t('documents.search')}
      placeholder={i18n.t('documents.search')} />
  </div>
  <div tabindex="-1" class="min-h-0 flex-1 overflow-y-auto px-3 outline-none sm:px-4">
    {#if syncErrorText}
      <p class="mb-2 text-xs text-amber-200/90" role="status">{syncErrorText}</p>
    {/if}
    {#if documents.length === 0}
      <p class="text-xs text-slate-400">
        {search.trim() ? i18n.t('documents.noMatchingDocuments') : i18n.t('documents.noSavedDocuments')}
      </p>
    {:else}
      <ul class="flex flex-col gap-1">
        {#each documents as doc (doc.id)}
          <li class="group/row flex items-center gap-1">
            <button
              type="button"
              aria-current={doc.id === currentDocId ? 'true' : undefined}
              onclick={() => onOpen(doc.id)}
              class={`flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition outline-none motion-reduce:transition-none ${
                doc.id === currentDocId
                  ? 'bg-cyan-500/15 text-cyan-200'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-cyan-200 focus:bg-slate-800 focus:text-cyan-200'
              }`}>
              <DocumentIcon className="shrink-0 text-slate-500" />
              <span class="truncate">{doc.name}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>
