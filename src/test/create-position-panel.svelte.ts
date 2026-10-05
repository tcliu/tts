import { positionPanel, type PositionPanelOptions } from '$lib/position-panel.svelte'

// The action runs a `$effect`, which is only callable inside a `.svelte.ts`
// module (or a mounted component). `$effect.root` gives the tests an effect
// context without shipping a throwaway component, mirroring
// `create-playback.svelte.ts` for the playback composable.
export function createPositionPanel(node: HTMLElement, options: () => PositionPanelOptions) {
  let handle: ReturnType<typeof positionPanel> | null = null
  const dispose = $effect.root(() => {
    handle = positionPanel(node, options)
  })
  if (!handle) {
    throw new Error('positionPanel handle was not created')
  }
  return {
    handle: handle as ReturnType<typeof positionPanel>,
    flush: () => {},
    dispose,
  }
}
