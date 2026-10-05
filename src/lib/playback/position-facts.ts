import type { TtsVoice } from '../tts-reference'
import type { PlaybackSession } from './session'
import { effectiveSegmentLang } from './voice-session'
import { toWrittenLang } from '../tts-reference'

// Pure derivations for the status-strip position facts. The composable keeps
// the `$derived` wrappers (runes must live with the component state) but the
// computation itself lives here so it can be reasoned about and tested without
// a reactive context.

export interface PositionVoiceFacts {
  name: string
  gender: string
  locale: string
  edge: string
}

export function emptyPositionVoiceFacts(): PositionVoiceFacts {
  return { name: '', gender: '', locale: '', edge: '' }
}

export function positionVoiceFacts(voice: TtsVoice | undefined): PositionVoiceFacts {
  if (!voice) return emptyPositionVoiceFacts()
  return {
    name: voice.name,
    gender: voice.gender ?? '',
    locale: voice.edge.split('-').slice(0, 2).join('-'),
    edge: voice.edge,
  }
}

export function positionSegmentTextAt(session: PlaybackSession, index: number): string {
  const segment = index >= 0 ? session.segments[index] : undefined
  return segment?.text ?? ''
}

export function positionSegmentLangAt(session: PlaybackSession, index: number): string {
  return effectiveSegmentLang(session, index)
}

export function positionLanguageCodeAt(session: PlaybackSession, index: number): string {
  return toWrittenLang(effectiveSegmentLang(session, index))
}
