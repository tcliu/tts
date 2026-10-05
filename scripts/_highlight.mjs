// _highlight.mjs — sentence-highlight ranges for the standalone TTS reference
// (`tts.mjs`).
//
// Pure, dependency-free highlighting: sentence ranges and the bracket-merge
// producing `splitHighlightRanges`. The app mirrors this domain under
// `src/lib/tts/segment/highlight.ts` and `src/lib/bracket-merge.ts`; the
// segmentation parity test treats `tts.mjs` as the behavioral reference, so
// this module is imported and re-exported by `tts.mjs` without changing its
// public surface.

import { isCjkSentenceText, mergeAdjacentRuns, refineEnglishRuns, splitTtsRuns } from './_segment.mjs';

export function splitSentenceRanges(text) {
  const sentences = [];
  let last = 0;
  const isCjk = isCjkSentenceText(text);
  const termRe = isCjk
    ? /(?:[.!?。！？，、,;；:：]+\s*|[—─]{2,}\s*|\s+)/g
    : /(?:[.!?。！？]+\s*|[—─]{2,}\s*)/g;
  let match;
  while ((match = termRe.exec(text)) !== null) {
    const end = match.index + match[0].length;
    sentences.push({ text: text.slice(last, end), start: last, end });
    last = end;
  }
  if (last < text.length) {
    sentences.push({ text: text.slice(last), start: last, end: text.length });
  }
  return sentences;
}

export const OPEN_BRACKET_ONLY_RE = /^[【「『（\(\[〈《“‘]+$/;
export const CLOSE_BRACKET_ONLY_RE = /^[】」』）\)\]〉》”’]+$/;

export function mergeBracketRanges(ranges, text) {
  const merged = [];
  for (let i = 0; i < ranges.length; i += 1) {
    const range = ranges[i];
    const raw = text.slice(range.start, range.end);
    const trimmed = raw.trim();
    const isOpen = trimmed !== '' && OPEN_BRACKET_ONLY_RE.test(trimmed);
    const isClose = trimmed !== '' && CLOSE_BRACKET_ONLY_RE.test(trimmed);
    if (isOpen && i + 1 < ranges.length) {
      const next = ranges[i + 1];
      merged.push({ start: range.start, end: next.end, lang: next.lang });
      i += 1;
    } else if (isClose && merged.length > 0) {
      const prev = merged[merged.length - 1];
      prev.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function splitHighlightRanges(text) {
  const ranges = [];
  for (const sentence of splitSentenceRanges(text)) {
    const rawRuns = mergeAdjacentRuns(splitTtsRuns(sentence.text));
    const runs = refineEnglishRuns(rawRuns);
    let prev = null;
    for (const run of runs) {
      const start = sentence.start + run.start;
      const end = sentence.start + run.end;
      if (prev && prev.lang === run.lang && prev.end === start) {
        prev.end = end;
      } else {
        prev = { start, end, lang: run.lang };
        ranges.push(prev);
      }
    }
  }
  return mergeBracketRanges(ranges, text);
}
