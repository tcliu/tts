<script lang="ts">
  import type { Snippet } from 'svelte'
  import '../styles.css'
  import type { LayoutData } from './$types'
  import { createAppI18n, setI18nContext } from '#lib/i18n.svelte.js'
  import { setTipBox, tipState } from '#lib/actions/tooltip.svelte.js'

  let { children, data }: { children: Snippet; data: LayoutData } = $props()

  setI18nContext(createAppI18n())

  // Register the shared tooltip box (the host half of `use:tooltip`).
  let tipBoxEl = $state<HTMLElement | null>(null)
  $effect(() => {
    setTipBox(tipBoxEl)
    return () => setTipBox(null)
  })
</script>

{@render children()}

<div
  id="tip"
  role="tooltip"
  bind:this={tipBoxEl}
  class="fixed z-tooltip pointer-events-none rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs leading-normal text-slate-200 whitespace-pre-line shadow-lg"
  style:left="{tipState.left}px"
  style:top="{tipState.top}px"
  style:max-width="{tipState.maxWidth}px"
  hidden={!tipState.visible}>{tipState.text}</div>

{#if data?.devTag}
  <div
    class="fixed bottom-0 left-0 z-50 flex max-w-72 bg-lime-400 px-3 py-2 text-sm font-bold text-green-950"
    title={data.devTag}>
    <span class="min-w-0 truncate">{data.devTag}</span>
  </div>
{/if}
