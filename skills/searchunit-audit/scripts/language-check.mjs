import { primaryTag } from './labels.mjs';

// Finds sentences of a report text that read as another built-in report language (en, pt, es).
// Each set holds words that only that language uses, so a hit is a vote for that language.
// Code spans, quotes, URLs, and ids are page or machine text, so they do not vote. A sentence
// with fewer than four words is too short to tell. The report language comes from the run label
// map; a language with no stopword set (a writer label map) is not checked.
export const STOPWORDS = {
  en: [
    'the',
    'is',
    'are',
    'with',
    'this',
    'that',
    'from',
    'which',
    'than',
    'and',
    'of',
    'to',
    'for',
    'has',
    'have',
    'was',
    'were',
    'not',
    'it',
    'its',
    'by',
    'be',
    'an',
    'or',
  ],
  pt: [
    'não',
    'é',
    'são',
    'com',
    'uma',
    'um',
    'do',
    'da',
    'dos',
    'das',
    'pela',
    'pelo',
    'também',
    'sem',
    'ao',
    'em',
    'na',
    'nas',
    'foi',
    'mais',
    'isso',
    'ainda',
    'muito',
  ],
  es: [
    'el',
    'los',
    'las',
    'del',
    'es',
    'con',
    'una',
    'un',
    'sin',
    'al',
    'y',
    'también',
    'muy',
    'pero',
    'hay',
    'fue',
    'más',
    'eso',
    'todavía',
  ],
};
const SETS = Object.fromEntries(
  Object.entries(STOPWORDS).map(([lang, words]) => [lang, new Set(words)]),
);
const MIN_WORDS = 4;
const MIN_HITS = 3;
// Text that never votes: code spans, double-quoted passages, URLs, and ids (`meta:description`,
// `discovery.renderedPage`, `too_large`, `robots.txt`).
const CODE_SPAN = /(`+)[\s\S]*?\1/g;
const QUOTED = /"[^"\n]*"|“[^“”\n]*”/gu;
const URL = /\b(?:https?|ftp):\/\/\S+/gi;
const ID = /\S*[\p{L}\p{N}][:._\/][\p{L}\p{N}]\S*/gu;
const SENTENCE_BREAK = /(?<=[.!?;])\s+|\n|\|/;
const WORD = /\p{L}+/gu;

// The text with code, quotes, URLs, and ids replaced by a space.
function voting(text) {
  return String(text ?? '')
    .replace(CODE_SPAN, ' ')
    .replace(QUOTED, ' ')
    .replace(URL, ' ')
    .replace(ID, ' ');
}

// Stopword hits of each language in a list of lowercase words.
function hits(words) {
  return Object.fromEntries(
    Object.entries(SETS).map(([lang, set]) => [lang, words.filter((word) => set.has(word)).length]),
  );
}

// Sentences of `text` that read as another language than `lang` (a BCP 47 tag), each as
// { sentence, detected }. A sentence reads as another language when that language has at least
// three hits (or two hits on a 6+ word sentence with zero hits in `lang`) and more than twice
// the hits of the report language. Unknown report language: [].
export function foreignSentences(text, lang) {
  const own = primaryTag(lang);

  if (!Object.hasOwn(SETS, own)) return [];

  const found = [];

  for (const part of voting(text).split(SENTENCE_BREAK)) {
    const sentence = part.replace(/\s+/g, ' ').trim();
    const words = (sentence.toLowerCase().match(WORD) ?? []).filter(Boolean);

    if (words.length < MIN_WORDS) continue;

    const counts = hits(words);
    const [detected, best] = Object.entries(counts)
      .filter(([other]) => other !== own)
      .sort((a, b) => b[1] - a[1])[0];
    const minHits = counts[own] === 0 && words.length >= 6 ? 2 : MIN_HITS;

    if (best >= minHits && best > 2 * counts[own]) found.push({ sentence, detected });
  }

  return found;
}
