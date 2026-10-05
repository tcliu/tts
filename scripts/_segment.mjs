// _segment.mjs — text segmentation for the standalone TTS reference (`tts.mjs`).
//
// Pure, dependency-free segmentation: runs, paragraph ranges, sentence
// splitting, long-text chunking, and `splitTtsSegments`. The app mirrors this
// domain under `src/lib/tts/segment/`; the segmentation parity test treats
// `tts.mjs` as the behavioral reference, so this module is imported and
// re-exported by `tts.mjs` without changing its public surface.

import {
  PUNCT_KEEP_RE,
  PUNCT_ONLY_RE,
  SEGMENT_CJK_RE,
  SINGLE_CJK_RE,
  detectTtsLanguage,
} from './_text-rules.mjs';

export const MAX_SEGMENT_LENGTH = 500;

export function minimumLength(lang) {
  return lang === 'en' ? 4 : 2;
}

export function splitTtsRuns(text) {
  const runs = [];
  let pendingWhitespace = '';
  let currentText = '';
  let currentCjk = null;

  const flush = (endIndex) => {
    if (!currentText) return;
    const start = endIndex - pendingWhitespace.length - currentText.length;
    const lang = detectTtsLanguage(currentText);
    runs.push({ text: pendingWhitespace + currentText, lang, start, end: endIndex });
    pendingWhitespace = '';
    currentText = '';
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (/^\s$/.test(char)) {
      if (currentCjk === false) {
        currentText += char;
      } else {
        flush(i);
        pendingWhitespace += char;
      }
      continue;
    }
    if (/\d/.test(char) && currentCjk !== null) {
      currentText += char;
      continue;
    }
    if (currentCjk && (char === ',' || char === '.') && i + 1 < text.length && /\d/.test(text[i + 1])) {
      currentText += char;
      continue;
    }
    if (currentCjk !== null && currentText && PUNCT_KEEP_RE.test(char)) {
      currentText += char;
      continue;
    }
    const cjk = SEGMENT_CJK_RE.test(char);
    if (currentCjk === null || currentCjk === cjk) {
      currentCjk = cjk;
      currentText += char;
    } else {
      flush(i);
      currentCjk = cjk;
      currentText = char;
    }
  }
  flush(text.length);
  if (pendingWhitespace && runs.length > 0) {
    runs[runs.length - 1].text += pendingWhitespace;
    runs[runs.length - 1].end = text.length;
  }
  return reattachBracketEdges(runs);
}

export function reattachBracketEdges(runs) {
  if (runs.length < 2) return runs;
  const OPEN_SUFFIX_RE = /[【「『（〈《]+$/;
  const CLOSE_PREFIX_RE = /^[】」』）〉》]+[、]?/;
  const out = [];
  for (let i = 0; i < runs.length; i++) {
    let run = runs[i];
    if (out.length > 0) {
      const prev = out[out.length - 1];
      const openMatch = prev.text.match(OPEN_SUFFIX_RE);
      if (openMatch) {
        const suffix = openMatch[0];
        const cut = suffix.length;
        prev.text = prev.text.slice(0, -cut);
        prev.end -= cut;
        run = { ...run, text: suffix + run.text, start: run.start - cut };
        if (prev.text.length === 0) out.pop();
      }
    }
    if (out.length > 0) {
      const closeMatch = run.text.match(CLOSE_PREFIX_RE);
      if (closeMatch) {
        const prefix = closeMatch[0];
        const cut = prefix.length;
        const prev = out[out.length - 1];
        prev.text += prefix;
        prev.end += cut;
        run = { ...run, text: run.text.slice(cut), start: run.start + cut };
        if (run.text.length === 0) continue;
      }
    }
    out.push(run);
  }
  return out;
}

export function mergeAdjacentRuns(runs) {
  const merged = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && last.lang === run.lang) {
      last.text += run.text;
      last.end = run.end;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

export function foldShortRuns(runs) {
  const folded = [...runs];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < folded.length; i++) {
      const run = folded[i];
      const trimmed = run.text.trim();
      if (trimmed.length === 1 && SINGLE_CJK_RE.test(trimmed)) continue;
      if (trimmed.length >= minimumLength(run.lang)) continue;
      const prev = i > 0 ? folded[i - 1] : null;
      const next = i < folded.length - 1 ? folded[i + 1] : null;
      if (!prev && !next) continue;
      const isPunctuationRun = PUNCT_ONLY_RE.test(trimmed);
      const target = isPunctuationRun
        ? prev
          ? i - 1
          : i + 1
        : !next || (prev && prev.text.length >= next.text.length)
          ? i - 1
          : i + 1;
      if (target === i + 1) {
        folded[target].text = folded[i].text + folded[target].text;
        folded[target].start = folded[i].start;
      } else {
        folded[target].text += folded[i].text;
        folded[target].end = folded[i].end;
      }
      folded.splice(i, 1);
      changed = true;
      break;
    }
  }
  return mergeAdjacentRuns(folded);
}

export function mergeBracketedCjkPrefixes(runs) {
  const merged = [...runs];
  for (let i = 0; i < merged.length - 1; i++) {
    const current = merged[i];
    const next = merged[i + 1];
    if (
      current.lang === 'en' &&
      next.lang !== 'en' &&
      /^[\[(<{\u300c\u300e\u3010][\d\s]+$/.test(current.text.trimStart())
    ) {
      next.text = current.text + next.text;
      next.start = current.start;
      merged.splice(i, 1);
      i -= 1;
    }
  }
  return merged;
}

export function refineEnglishRuns(runs) {
  return runs.map((run) => {
    if (run.lang === 'en' && run.text.trim().length >= 10) {
      const refined = detectTtsLanguage(run.text);
      if (refined !== run.lang) return { ...run, lang: refined };
    }
    return run;
  });
}

export function pushParagraph(run, startOffset, endOffset, out) {
  const part = run.text.slice(startOffset, endOffset);
  const trimmed = part.trim();
  if (!trimmed) return;
  const leading = part.length - part.trimStart().length;
  const start = run.start + startOffset + leading;
  out.push({ text: trimmed, start, end: start + trimmed.length });
}

export function splitParagraphRanges(run) {
  const out = [];
  let last = 0;
  const blankRe = /\n\s*\n/g;
  let match;
  while ((match = blankRe.exec(run.text)) !== null) {
    pushParagraph(run, last, match.index, out);
    last = match.index + match[0].length;
  }
  pushParagraph(run, last, run.text.length, out);
  return out;
}

const CJK_SENTENCE_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
export function isCjkSentenceText(text) {
  return CJK_SENTENCE_RE.test(text);
}

export function splitIntoSentences(text) {
  const sentences = [];
  let last = 0;
  const isCjk = isCjkSentenceText(text);
  const termRe = isCjk
    ? /(?:[.!?。！？，、,;；:：]+\s*|[—─]{2,}\s*|\s+)/g
    : /[.!?。！？]+\s*/g;
  let match;
  while ((match = termRe.exec(text)) !== null) {
    sentences.push(text.slice(last, match.index + match[0].length));
    last = match.index + match[0].length;
  }
  if (last < text.length) sentences.push(text.slice(last));
  return sentences;
}

export function hardSplit(text, maxLength) {
  const parts = [];
  let i = 0;
  while (i < text.length) {
    parts.push(text.slice(i, i + maxLength));
    i += maxLength;
  }
  return parts;
}

export function splitLongText(text, maxLength) {
  const sentences = splitIntoSentences(text);
  const chunks = [];
  let current = '';
  for (const sentence of sentences) {
    if (sentence.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      chunks.push(...hardSplit(sentence, maxLength));
      continue;
    }
    if (current && current.length + sentence.length > maxLength) {
      chunks.push(current);
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter((chunk) => chunk.trim() !== '');
}

export function cleanParagraph(paragraph, lang) {
  if (lang === 'en') {
    const offsets = [];
    for (let i = 0; i < paragraph.text.length; i++) offsets.push(paragraph.start + i);
    return { text: paragraph.text, offsets };
  }
  const offsets = [];
  let clean = '';
  let input = paragraph.start;
  let i = 0;
  while (i < paragraph.text.length) {
    const char = paragraph.text[i];
    if (char === '\r' && paragraph.text[i + 1] === '\n') {
      clean += ' ';
      offsets.push(input);
      input += 2;
      i += 2;
      continue;
    }
    if (char === '\n') {
      clean += ' ';
      offsets.push(input);
      input += 1;
      i += 1;
      continue;
    }
    clean += char;
    offsets.push(input);
    input += 1;
    i += 1;
  }
  return { text: clean, offsets };
}

export function splitTtsSegments(text, maxSegmentLength = MAX_SEGMENT_LENGTH) {
  const rawRuns = mergeBracketedCjkPrefixes(foldShortRuns(mergeAdjacentRuns(splitTtsRuns(text))));
  const runs = refineEnglishRuns(rawRuns);
  const segments = [];
  for (const run of runs) {
    for (const paragraph of splitParagraphRanges(run)) {
      const { text: clean, offsets } = cleanParagraph(paragraph, run.lang);
      if (clean.length === 0) continue;
      if (clean.length <= maxSegmentLength) {
        segments.push({
          text: clean,
          lang: run.lang,
          indexStart: offsets[0],
          indexEnd: offsets[offsets.length - 1],
        });
        continue;
      }
      const chunks = splitLongText(clean, maxSegmentLength);
      let searchFrom = 0;
      for (const chunk of chunks) {
        const chunkStart = clean.indexOf(chunk, searchFrom);
        searchFrom = chunkStart + chunk.length;
        const trimmed = chunk.trim();
        if (!trimmed) continue;
        const trimmedStart = clean.indexOf(trimmed, chunkStart);
        const trimmedEnd = trimmedStart + trimmed.length;
        segments.push({
          text: trimmed,
          lang: run.lang,
          indexStart: offsets[trimmedStart],
          indexEnd: offsets[trimmedEnd - 1],
        });
      }
    }
  }
  return segments;
}
