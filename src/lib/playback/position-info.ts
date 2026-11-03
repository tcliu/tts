import type { I18nStore } from '#lib/i18n.svelte.js'
import type { StatusReason } from './types'

// Status-strip facts for the segment at the slider position: resolve the
// language and voice for the elapsed position so the chips stay meaningful
// before, during, and after playback.

export function statusForReason(i18n: Pick<I18nStore, 't'>, reason: StatusReason): string {
  if (reason === 'stopped') return i18n.t('playback.stopped')
  if (reason === 'switching') return i18n.t('playback.switching')
  if (reason === 'finished') return i18n.t('playback.finished')
  if (reason === 'error') return i18n.t('playback.failed')
  return i18n.t('playback.ready')
}
