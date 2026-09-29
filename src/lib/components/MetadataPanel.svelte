<script lang="ts">
  import { tick } from 'svelte'
  import Button from './Button.svelte'
  import RefreshIcon from '$lib/icons/RefreshIcon.svelte'
  import FollowIcon from '$lib/icons/FollowIcon.svelte'
  import MaximizeIcon from '$lib/icons/MaximizeIcon.svelte'
  import MinimizeIcon from '$lib/icons/MinimizeIcon.svelte'
  import ChevronDownIcon from '$lib/icons/ChevronDownIcon.svelte'
  import SpeakerIcon from '$lib/icons/SpeakerIcon.svelte'
  import type { MetadataHandle } from '$lib/use-metadata.svelte'
  import type { PlaybackHandle } from '$lib/use-playback.svelte'
  import { getI18nContext } from '$lib/i18n.svelte'

  interface Props {
    metadata: MetadataHandle
    playback: PlaybackHandle
    isDocked: boolean
    expanded: boolean
    onToggleExpand: () => void
    onCollapse: () => void
    onResetCache: () => void
  }

  let { metadata, playback, isDocked, expanded, onToggleExpand, onCollapse, onResetCache }: Props = $props()
  const i18n = getI18nContext()
  let tableBodyRef = $state<HTMLDivElement | null>(null)
  let tableHeaderRef = $state<HTMLElement | null>(null)
  let expandedRows = $state<Set<number>>(new Set())
  const wordContainers = new Map<number, HTMLDivElement>()
  // Active word rows by sentence offset, registered by the row action so the
  // panel never queries for them.
  const activeWordRows = new Map<number, HTMLElement>()
  const SENTENCE_COLS = ['w-6', 'w-6', 'w-10', 'w-14', 'w-12', ''] as const
  const WORD_COLS = ['w-6', 'w-10', 'w-14', ''] as const

  function attachWordContainer(node: HTMLDivElement, sentenceOffset: number) {
    let current = sentenceOffset
    wordContainers.set(current, node)
    return {
      // Re-key when an unkeyed `{#each}` reuses this node for another row, so
      // the map never pairs a container with a stale sentence offset.
      update(next: number) {
        if (next === current) return
        if (wordContainers.get(current) === node) wordContainers.delete(current)
        current = next
        wordContainers.set(current, node)
      },
      destroy() {
        if (wordContainers.get(current) === node) wordContainers.delete(current)
      },
    }
  }

  function registerActiveRow(node: HTMLElement, active: boolean) {
    let current = active
    if (current) metadata.attachActiveRow(node)
    return {
      update(next: boolean) {
        if (next === current) return
        current = next
        if (next) metadata.attachActiveRow(node)
        else metadata.detachActiveRow(node)
      },
      destroy() {
        metadata.detachActiveRow(node)
      },
    }
  }

  function registerActiveWordRow(node: HTMLElement, params: { sentenceOffset: number; active: boolean }) {
    let current = params
    apply()
    function apply() {
      if (current.active) activeWordRows.set(current.sentenceOffset, node)
    }
    return {
      update(next: { sentenceOffset: number; active: boolean }) {
        if (next.sentenceOffset !== current.sentenceOffset && activeWordRows.get(current.sentenceOffset) === node) {
          activeWordRows.delete(current.sentenceOffset)
        }
        current = next
        if (current.active) activeWordRows.set(current.sentenceOffset, node)
        else if (activeWordRows.get(current.sentenceOffset) === node) activeWordRows.delete(current.sentenceOffset)
      },
      destroy() {
        if (activeWordRows.get(current.sentenceOffset) === node) activeWordRows.delete(current.sentenceOffset)
      },
    }
  }

  $effect(() => {
    metadata.attachScrollContainer(tableBodyRef)
    metadata.attachTableHeader(tableHeaderRef)
  })

  $effect(() => {
    void metadata.rows
    void metadata.followSentence
    if (!metadata.followSentence) return
    // Defer until the word rows have been rendered for the active sentence
    void tick().then(() => {
      for (const [sentenceOffset, container] of wordContainers) {
        const active = activeWordRows.get(sentenceOffset)
        if (!active) continue
        const containerRect = container.getBoundingClientRect()
        const activeRect = active.getBoundingClientRect()
        const isVisible = activeRect.top >= containerRect.top && activeRect.bottom <= containerRect.bottom
        if (isVisible) continue
        const reduceMotion =
          typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        active.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' })
      }
    })
  })

  function sentenceKey(row: { offset: number }): number {
    return row.offset
  }

  function toggleRow(row: { offset: number; hasWords: boolean }) {
    if (!row.hasWords) return
    const key = sentenceKey(row)
    const next = new Set(expandedRows)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    expandedRows = next
  }

  function isExpanded(row: { offset: number }): boolean {
    return expandedRows.has(sentenceKey(row))
  }

  const visibleExpandableOffsets = $derived(metadata.rows.filter(row => row.hasWords).map(row => row.offset))
  const allVisibleExpanded = $derived(
    visibleExpandableOffsets.length > 0 && visibleExpandableOffsets.every(offset => expandedRows.has(offset)),
  )

  function toggleExpandAll() {
    if (allVisibleExpanded) {
      const next = new Set(expandedRows)
      for (const offset of visibleExpandableOffsets) next.delete(offset)
      expandedRows = next
    } else {
      const next = new Set(expandedRows)
      for (const offset of visibleExpandableOffsets) next.add(offset)
      expandedRows = next
    }
  }
</script>

<section
  aria-label={i18n.t('info.label')}
  class="flex min-h-0 min-w-0 {!isDocked || expanded
    ? 'flex-1'
    : 'w-[32%] min-w-[18rem]'} flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60 p-3">
  <div class="flex min-h-0 w-full flex-1 flex-col gap-2">
    <div class="flex flex-none items-center gap-2">
      <label class="relative block flex-1">
        <span class="sr-only">{i18n.t('metadata.search')}</span>
        <input
          type="search"
          bind:value={() => metadata.search, v => metadata.setSearch(v)}
          placeholder={i18n.t('metadata.search')}
          aria-label={i18n.t('metadata.search')}
          class="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-slate-100 transition outline-none placeholder:text-slate-500 focus-visible:border-cyan-500 motion-reduce:transition-none" />
      </label>
      <Button
        variant="ghost"
        size="sm"
        ariaLabel={i18n.t('cache.reset')}
        tooltip={i18n.t('cache.reset')}
        onClick={onResetCache}
        className="border border-slate-700 text-slate-400 hover:text-slate-200">
        {#snippet icon()}
          <RefreshIcon size="sm" />
        {/snippet}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        ariaPressed={metadata.followSentence}
        ariaLabel={i18n.t('playback.followSentence')}
        tooltip={i18n.t('playback.followSentence')}
        onClick={() => (metadata.followSentence = !metadata.followSentence)}
        className={metadata.followSentence
          ? 'border border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
          : 'border border-slate-700 text-slate-400 hover:text-slate-200'}>
        {#snippet icon()}
          <FollowIcon size="sm" />
        {/snippet}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        ariaExpanded={!expanded}
        ariaLabel={expanded ? i18n.t('metadata.restore') : i18n.t('metadata.expand')}
        tooltip={expanded ? i18n.t('metadata.restore') : i18n.t('metadata.expand')}
        onClick={onToggleExpand}
        className={`border ${expanded ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}>
        {#snippet icon()}
          {#if expanded}
            <MinimizeIcon size="sm" />
          {:else}
            <MaximizeIcon size="sm" />
          {/if}
        {/snippet}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        ariaLabel={i18n.t('info.collapse')}
        tooltip={i18n.t('info.collapse')}
        onClick={onCollapse}
        className="border border-slate-700 text-slate-400 hover:text-slate-200 lg:hidden">
        {#snippet icon()}
          <ChevronDownIcon size="sm" variant="solid" />
        {/snippet}
      </Button>
    </div>
    <div class="flex flex-none flex-wrap items-center gap-2 text-xs text-slate-400">
      {#if metadata.stale}
        <span>{i18n.t('metadata.stale')}</span>
      {:else}
        <span>{i18n.t('metadata.segmentHint')}</span>
      {/if}
    </div>
    {#if metadata.rows.length === 0}
      <p class="text-xs text-slate-400">
        {metadata.search.trim() ? i18n.t('metadata.noResults') : i18n.t('metadata.noMetadata')}
      </p>
    {:else}
      <div bind:this={tableBodyRef} tabindex="-1" class="min-h-0 flex-1 overflow-auto outline-none">
        <table class="w-full table-fixed border-collapse text-sm">
          <colgroup>
            {#each SENTENCE_COLS as cls}
              <col class={cls} />
            {/each}
          </colgroup>
          <thead bind:this={tableHeaderRef} class="sticky top-0 z-10 bg-slate-950">
            <tr class="text-left text-xs text-slate-400">
              <th scope="col" class="w-6 px-1 py-1 font-medium">
                {#if visibleExpandableOffsets.length > 0}
                  <Button
                    variant="ghost"
                    size="sm"
                    ariaLabel={allVisibleExpanded ? i18n.t('sentences.collapseAll') : i18n.t('sentences.expandAll')}
                    ariaExpanded={allVisibleExpanded}
                    tooltip={allVisibleExpanded ? i18n.t('sentences.collapseAll') : i18n.t('sentences.expandAll')}
                    preventFocusSteal
                    onClick={toggleExpandAll}
                    className="text-slate-400 hover:text-slate-200">
                    {#snippet icon()}
                      <ChevronDownIcon
                        className={`h-3 w-3 transition-transform motion-reduce:transition-none ${allVisibleExpanded ? '' : '-rotate-90'}`} />
                    {/snippet}
                  </Button>
                {/if}
              </th>
              <th scope="col" class="w-6 px-1 py-1 font-medium" aria-label={i18n.t('table.play')}></th>
              <th scope="col" class="px-2 py-1 font-medium" aria-label={i18n.t('table.sentence')}
                >{i18n.t('table.number')}</th>
              <th scope="col" class="px-2 py-1 font-medium">{i18n.t('table.offset')}</th>
              <th scope="col" class="px-2 py-1 font-medium">{i18n.t('table.lang')}</th>
              <th scope="col" class="px-2 py-1 font-medium">{i18n.t('table.text')}</th>
            </tr>
          </thead>
          <tbody>
            {#each metadata.rows as row}
              <tr
                use:registerActiveRow={row.active}
                data-active={row.active}
                aria-current={row.active ? 'true' : undefined}
                role="button"
                tabindex="0"
                aria-label={`${i18n.t('metadata.playSegment')} ${row.sentenceIndex + 1}`}
                onclick={() => playback.playFromSegment(row.segmentIndex, row.offset)}
                onkeydown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    playback.playFromSegment(row.segmentIndex, row.offset)
                  }
                }}
                class="cursor-pointer border-t border-slate-800 align-top focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:outline-none focus-visible:ring-inset {row.active
                  ? 'bg-cyan-500/15 text-cyan-100'
                  : 'text-slate-300 hover:bg-slate-800/60'}">
                <td class="px-1 py-1 text-center">
                  {#if row.hasWords}
                    <button
                      type="button"
                      aria-label={isExpanded(row) ? i18n.t('sentences.collapse') : i18n.t('sentences.expand')}
                      aria-expanded={isExpanded(row)}
                      onclick={event => {
                        event.stopPropagation()
                        toggleRow(row)
                      }}
                      onpointerdown={e => e.preventDefault()}
                      class="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition outline-none hover:bg-slate-800 hover:text-slate-200 focus-visible:ring-2 focus-visible:ring-cyan-500 motion-reduce:transition-none">
                      <ChevronDownIcon
                        className={`h-3 w-3 transition-transform motion-reduce:transition-none ${isExpanded(row) ? '' : '-rotate-90'}`} />
                    </button>
                  {/if}
                </td>
                <td class="px-1 py-1">
                  <button
                    type="button"
                    aria-label={`${i18n.t('metadata.playSegment')} ${row.sentenceIndex + 1}`}
                    onclick={event => {
                      event.stopPropagation()
                      playback.playSentence(row.segmentIndex, row.offset)
                    }}
                    onpointerdown={e => e.preventDefault()}
                    class="inline-flex h-6 w-6 items-center justify-center rounded text-cyan-400 transition outline-none hover:bg-cyan-500/10 hover:text-cyan-300 focus-visible:ring-2 focus-visible:ring-cyan-500 motion-reduce:transition-none">
                    <SpeakerIcon size="sm" />
                  </button>
                </td>
                <td class="px-2 py-1 font-mono whitespace-nowrap">{row.sentenceIndex + 1}</td>
                <td class="px-2 py-1 font-mono whitespace-nowrap">{row.offset}</td>
                <td class="px-2 py-1 whitespace-nowrap">{row.lang}</td>
                <td class="px-2 py-1 break-words">{row.text}</td>
              </tr>
              {#if isExpanded(row)}
                <tr class="border-t border-slate-800 bg-slate-900/40">
                  <td colspan="6" class="p-0">
                    {#if row.words.length === 0}
                      <p class="px-3 py-2 text-xs text-slate-400">{i18n.t('sentences.noWords')}</p>
                    {:else}
                      <div class="border-b border-slate-800 bg-slate-900">
                        <table class="w-full table-fixed border-collapse text-xs">
                          <colgroup>
                            {#each WORD_COLS as cls}
                              <col class={cls} />
                            {/each}
                          </colgroup>
                          <thead class="bg-slate-900">
                            <tr class="text-left text-slate-400">
                              <th scope="col" class="px-1 py-1 font-medium" aria-label={i18n.t('table.play')}></th>
                              <th scope="col" class="px-2 py-1 font-medium">{i18n.t('table.word')}</th>
                              <th scope="col" class="px-2 py-1 font-medium">{i18n.t('table.offset')}</th>
                              <th scope="col" class="px-2 py-1 font-medium">{i18n.t('table.text')}</th>
                            </tr>
                          </thead>
                        </table>
                      </div>
                      <div
                        tabindex="-1"
                        class="max-h-64 overflow-auto outline-none"
                        use:attachWordContainer={row.offset}>
                        <table class="w-full table-fixed border-collapse text-xs">
                          <colgroup>
                            {#each WORD_COLS as cls}
                              <col class={cls} />
                            {/each}
                          </colgroup>
                          <tbody>
                            {#each row.words as word, wIdx}
                              <tr
                                use:registerActiveWordRow={{ sentenceOffset: row.offset, active: word.active }}
                                role="button"
                                tabindex="0"
                                data-active={word.active}
                                aria-label={`${i18n.t('sentences.playWord')} ${word.text}`}
                                onclick={() => playback.playFromSegment(word.segmentIndex, word.offset)}
                                onkeydown={event => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault()
                                    playback.playFromSegment(word.segmentIndex, word.offset)
                                  }
                                }}
                                class="cursor-pointer border-t border-slate-800/60 align-top focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:outline-none focus-visible:ring-inset {word.active
                                  ? 'bg-cyan-500/15 text-cyan-100'
                                  : 'text-slate-300 hover:bg-slate-800/60'}">
                                <td class="px-1 py-1">
                                  <button
                                    type="button"
                                    aria-label={`${i18n.t('sentences.playWord')} ${word.text}`}
                                    onclick={event => {
                                      event.stopPropagation()
                                      playback.playWord(word.segmentIndex, word.offset)
                                    }}
                                    onpointerdown={e => e.preventDefault()}
                                    class="inline-flex h-5 w-5 items-center justify-center rounded text-cyan-400 transition outline-none hover:bg-cyan-500/10 hover:text-cyan-300 focus-visible:ring-2 focus-visible:ring-cyan-500 motion-reduce:transition-none">
                                    <SpeakerIcon size="xs" />
                                  </button>
                                </td>
                                <td class="px-2 py-1 font-mono whitespace-nowrap">{wIdx + 1}</td>
                                <td class="px-2 py-1 font-mono whitespace-nowrap">{word.offset}</td>
                                <td class="px-2 py-1 break-words">{word.text}</td>
                              </tr>
                            {/each}
                          </tbody>
                        </table>
                      </div>
                    {/if}
                  </td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>
</section>
