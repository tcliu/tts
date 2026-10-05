// Script regexes and the franc-backed sub-classifiers for TTS detection.
//
// Extracted from `detect.ts` so the Unicode script tables and the franc
// language-map live in a focused sibling. The parent re-exports the public
// surface unchanged.

export const MAX_SEGMENT_LENGTH = 500
export const HANGUL_RE = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\ud7b0-\ud7ff]/
export const SEGMENT_CJK_RE =
  /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u3040-\u30ff\u0400-\u052f]/
export const SINGLE_CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af\u3130-\u318f]/
export const PUNCT_KEEP_RE = /[.!?。！？…·•\-—─，、,;；:：]/
export const PUNCT_ONLY_RE = /^[.!?。！？…·•\-—─，、,;；:：]+$/
export const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/
export const DEVANAGARI_RE = /[\u0900-\u097F]/
export const BENGALI_RE = /[\u0980-\u09FF]/
export const GUJARATI_RE = /[\u0A80-\u0AFF]/
export const GURMUKHI_RE = /[\u0A00-\u0A7F]/
export const TAMIL_RE = /[\u0B80-\u0BFF]/
export const TELUGU_RE = /[\u0C00-\u0C7F]/
export const KANNADA_RE = /[\u0C80-\u0CFF]/
export const MALAYALAM_RE = /[\u0D00-\u0D7F]/
export const SINHALA_RE = /[\u0D80-\u0DFF]/
export const THAI_RE = /[\u0E00-\u0E7F]/
export const LAO_RE = /[\u0E80-\u0EFF]/
export const MYANMAR_RE = /[\u1000-\u109F]/
export const GEORGIAN_RE = /[\u10A0-\u10FF]/
export const ETHIOPIC_RE = /[\u1200-\u137F]/
export const CANADIAN_ABORIGINAL_RE = /[\u1400-\u167F]/
export const KHMER_RE = /[\u1780-\u17FF]/
export const GREEK_RE = /[\u0370-\u03FF]/
export const HEBREW_RE = /[\u0590-\u05FF]/
export const ARMENIAN_RE = /[\u0530-\u058F]/

import { franc } from 'franc-min'

export const FRANC_TO_LANGUAGE: Record<string, string> = {
  eng: 'en',
  cmn: 'zh',
  yue: 'yue',
  jpn: 'ja',
  kor: 'ko',
  spa: 'es',
  fra: 'fr',
  rus: 'ru',
  afr: 'af',
  amh: 'am',
  arb: 'ar',
  aze: 'az',
  bul: 'bg',
  ben: 'bn',
  bos: 'bs',
  cat: 'ca',
  ces: 'cs',
  cym: 'cy',
  dan: 'da',
  deu: 'de',
  ell: 'el',
  est: 'et',
  pes: 'fa',
  fin: 'fi',
  fil: 'fil',
  gle: 'ga',
  glg: 'gl',
  guj: 'gu',
  heb: 'he',
  hin: 'hi',
  hrv: 'hr',
  hun: 'hu',
  ind: 'id',
  isl: 'is',
  ita: 'it',
  iku: 'iu',
  jav: 'jv',
  kat: 'ka',
  kaz: 'kk',
  khm: 'km',
  kan: 'kn',
  lao: 'lo',
  lit: 'lt',
  lav: 'lv',
  mkd: 'mk',
  mal: 'ml',
  mon: 'mn',
  mar: 'mr',
  msa: 'ms',
  mlt: 'mt',
  mya: 'my',
  nob: 'nb',
  nep: 'ne',
  nld: 'nl',
  pol: 'pl',
  pus: 'ps',
  por: 'pt',
  ron: 'ro',
  sin: 'si',
  slk: 'sk',
  slv: 'sl',
  som: 'so',
  sqi: 'sq',
  srp: 'sr',
  sun: 'su',
  swe: 'sv',
  swa: 'sw',
  tam: 'ta',
  tel: 'te',
  tha: 'th',
  tur: 'tr',
  ukr: 'uk',
  urd: 'ur',
  uzb: 'uz',
  vie: 'vi',
  zul: 'zu',
}

export function classifyCyrillic(text: string): string {
  if (/[ђћ]/.test(text)) return 'sr'
  if (/[ќѓ]/.test(text)) return 'mk'
  if (/[іїєґ]/.test(text)) return 'uk'
  if (/[әғқңөұһ]/.test(text)) return 'kk'
  if (/[ү]/.test(text)) return 'mn'
  if (/[ъѝ]/.test(text)) return 'bg'
  if (/[ыэё]/.test(text)) return 'ru'
  const c = franc(text, { minLength: 3 })
  const m = FRANC_TO_LANGUAGE[c]
  if (m && ['bg', 'mk', 'ru', 'sr', 'uk', 'kk', 'mn'].includes(m)) return m
  return 'ru'
}

export function classifyArabic(text: string): string {
  if (/[ٹڈڑۓ]/.test(text)) return 'ur'
  if (/[ښځټڅې]/.test(text)) return 'ps'
  if (/[گچژپ]/.test(text)) return 'fa'
  return 'ar'
}
