// TTS script detection.
//
// The Unicode script tables and the franc sub-classifiers live in
// `./detect/scripts`, and the English/foreign word lists and scoring helpers in
// `./detect/words`; this module re-exports their public surface so consumers
// keep importing from `./detect` unchanged.
import { franc } from 'franc-min'

export {
  MAX_SEGMENT_LENGTH,
  HANGUL_RE,
  SEGMENT_CJK_RE,
  SINGLE_CJK_RE,
  PUNCT_KEEP_RE,
  PUNCT_ONLY_RE,
  ARABIC_RE,
  DEVANAGARI_RE,
  BENGALI_RE,
  GUJARATI_RE,
  GURMUKHI_RE,
  TAMIL_RE,
  TELUGU_RE,
  KANNADA_RE,
  MALAYALAM_RE,
  SINHALA_RE,
  THAI_RE,
  LAO_RE,
  MYANMAR_RE,
  GEORGIAN_RE,
  ETHIOPIC_RE,
  CANADIAN_ABORIGINAL_RE,
  KHMER_RE,
  GREEK_RE,
  HEBREW_RE,
  ARMENIAN_RE,
  FRANC_TO_LANGUAGE,
  classifyCyrillic,
  classifyArabic,
} from './detect/scripts'
import {
  ARABIC_RE,
  BENGALI_RE,
  CANADIAN_ABORIGINAL_RE,
  DEVANAGARI_RE,
  ETHIOPIC_RE,
  FRANC_TO_LANGUAGE,
  GEORGIAN_RE,
  GREEK_RE,
  GUJARATI_RE,
  HANGUL_RE,
  HEBREW_RE,
  KANNADA_RE,
  KHMER_RE,
  LAO_RE,
  MALAYALAM_RE,
  MYANMAR_RE,
  SINHALA_RE,
  TAMIL_RE,
  TELUGU_RE,
  THAI_RE,
  classifyArabic,
  classifyCyrillic,
} from './detect/scripts'
export {
  ENGLISH_WORDS,
  ENGLISH_DISTINCTIVE_RE,
  FOREIGN_WORDS,
  LOWER_FOREIGN_WORDS,
  englishWordScore,
  foreignWordScore,
  bestForeignLanguage,
  isProbablyEnglish,
} from './detect/words'
import { bestForeignLanguage, englishWordScore, isProbablyEnglish } from './detect/words'

export function detectTtsLanguage(text: string) {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja'
  if (/[嘅咗唔啲佢嗰哋畀]/.test(text)) return 'yue'
  if (HANGUL_RE.test(text)) return 'ko'
  if (/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(text)) return 'zh'
  if (THAI_RE.test(text)) return 'th'
  if (LAO_RE.test(text)) return 'lo'
  if (MYANMAR_RE.test(text)) return 'my'
  if (KHMER_RE.test(text)) return 'km'
  if (GEORGIAN_RE.test(text)) return 'ka'
  if (ETHIOPIC_RE.test(text)) return 'am'
  if (BENGALI_RE.test(text)) return 'bn'
  if (GUJARATI_RE.test(text)) return 'gu'
  if (TAMIL_RE.test(text)) return 'ta'
  if (TELUGU_RE.test(text)) return 'te'
  if (KANNADA_RE.test(text)) return 'kn'
  if (MALAYALAM_RE.test(text)) return 'ml'
  if (SINHALA_RE.test(text)) return 'si'
  if (GREEK_RE.test(text)) return 'el'
  if (HEBREW_RE.test(text)) return 'he'
  if (CANADIAN_ABORIGINAL_RE.test(text)) return 'iu'
  if (ARABIC_RE.test(text)) return classifyArabic(text)
  if (DEVANAGARI_RE.test(text)) {
    if (/[ळ]/.test(text)) return 'mr'
    if (text.trim().length >= 15) {
      const c = franc(text, { minLength: 3 })
      const m = FRANC_TO_LANGUAGE[c]
      if (m && ['hi', 'mr', 'ne'].includes(m)) return m
    }
    return 'hi'
  }
  if (/[\u0400-\u052f]/.test(text)) return classifyCyrillic(text)
  if (/[^\x00-\x7F]/.test(text)) {
    // Fullwidth/halfwidth Latin forms (ＡＢＣ, １２３) are ASCII text rendered
    // wide. franc misreads them as another Latin language (e.g. Spanish), so
    // classify them as English before the foreign-language scoring runs. This
    // matches the standalone reference script's segmentation.
    if (/^[\uFF00-\uFFEF\s]+$/.test(text) && /[\uFF21-\uFF3A\uFF41-\uFF5A]/.test(text)) {
      return 'en'
    }
    // Short ASCII name whose only non-ASCII chars are CJK punctuation or
    // fullwidth forms (e.g. "Ronny：") should remain English; accented words
    // (e.g. "café") must still reach the foreign-language scoring below.
    const nonAscii = text.replace(/[\x00-\x7F]/g, '')
    const asciiCore = text.replace(/[^\x00-\x7F]/g, '').trim()
    if (
      asciiCore.length > 0 &&
      asciiCore.length < 10 &&
      /^[\u3000-\u303f\uff00-\uffef]+$/.test(nonAscii) &&
      /^[A-Za-z0-9]+(?:[ \-_'][A-Za-z0-9]+)*$/.test(asciiCore)
    ) {
      return 'en'
    }
    const englishScore = englishWordScore(text)
    // also ignore 1-2 letter tokens here so short Latin words can't hijack accented runs
    const { lang: bestLang, score: bestScore } = bestForeignLanguage(text, 3)
    if (englishScore > bestScore) return 'en'
    if (bestLang && bestScore > englishScore) return bestLang
    const c = franc(text, { minLength: 3 })
    const m = FRANC_TO_LANGUAGE[c]
    if (m && m !== 'en') return m
    return 'en'
  }
  if (isProbablyEnglish(text)) return 'en'
  {
    // Ignore 1-2 letter foreign tokens for ASCII text. They are too ambiguous
    // across Latin-script languages (e.g. French "le") and otherwise hijack
    // English-heavy runs and word-level highlight ranges.
    const englishScore = englishWordScore(text)
    const { lang: bestLang, score: bestScore } = bestForeignLanguage(text, 3)
    if (bestLang && bestScore > englishScore) return bestLang
  }
  if (text.trim().length < 10) return 'en'
  const c = franc(text, { minLength: 3 })
  const m = FRANC_TO_LANGUAGE[c]
  if (!m || m === 'en') return 'en'
  if (text.trim().length < 30) return 'en'
  return m
}

export function minimumLength(lang: string) {
  return lang === 'en' ? 4 : 2
}
