/**
 * What is said, and where each word of it came from.
 *
 * The page and the note give passages: one block of text each, with nothing in it that should not
 * be read. This cuts them into chunks, one request to the proxy each, the way the capsule's
 * player does (clients/macos-player/player/document.swift): sentences, with long ones broken at a
 * clause so that the first audio arrives soon.
 */
import { detectLanguage } from "../vendor/language.ts";

export interface Passage {
  text: string;
  /** Silence after it, in seconds: the space under a heading, for the ear. */
  pause?: number;
}

export interface Span {
  start: number;
  end: number;
}

export interface Chunk {
  /** Sent as it is. Words are separated by one space, so the proxy's timings, one pair per
   * whitespace-separated word, always line up with `words`. */
  text: string;
  /** Where each word sits in its passage's text. */
  words: Span[];
  /** Index of the passage it was cut from. */
  passage: number;
  /** Counts sentences through the whole selection: a long one is several chunks. */
  sentence: number;
  language: string;
  pause: number;
}

const LIMIT = 140;
/** The segmenter ends a sentence after these. */
const ABBREVIATION = /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|Dra|Sr|Sra|Prof|St|vs|etc|Inc|Ltd|No|Fig|approx|e\.g|i\.e|p\.ex)\.\s*$/i;
const URL_WORD = /^[(<["'“]*(?:https?:\/\/|www\.)\S+$/;
const SAID = /[\p{L}\p{N}]/u;
const ENDS = /[.!?:;,…。！？]["'”’»)\]]*$/;

export function toChunks(passages: readonly Passage[], hint?: string): Chunk[] {
  const languages = languagesOf(passages, hint);
  const chunks: Chunk[] = [];
  let sentence = 0;
  passages.forEach((passage, index) => {
    const language = languages[index] ?? "en";
    const own = sentences(passage.text, language).flatMap((span) => {
      const pieces = cut(passage.text, span, index, language).map((piece) => ({ ...piece, sentence }));
      if (pieces.length > 0) sentence++;
      return pieces;
    });
    const last = own.at(-1);
    if (last) {
      // A heading or a list item is said as a sentence, though it is not written as one.
      last.text = last.text.replace(/,$/, "");
      if (!ENDS.test(last.text)) last.text += ".";
      last.pause = passage.pause ?? 0;
    }
    chunks.push(...own);
  });
  return chunks;
}

/** The words of the whole sentence `index` belongs to, as a span of its passage's text. */
export function sentenceSpan(chunks: readonly Chunk[], index: number): Span | null {
  const own = chunks.filter((chunk) => chunk.sentence === chunks[index]?.sentence);
  const first = own[0]?.words[0];
  const last = own.at(-1)?.words.at(-1);
  return first && last ? { start: first.start, end: last.end } : null;
}

function sentences(text: string, language: string): Span[] {
  const spans: Span[] = [];
  let joined = false;
  for (const { index, segment } of new Intl.Segmenter(language, { granularity: "sentence" }).segment(text)) {
    const last = spans.at(-1);
    if (joined && last) last.end = index + segment.length;
    else spans.push({ start: index, end: index + segment.length });
    joined = ABBREVIATION.test(segment);
  }
  return spans;
}

/** One sentence as chunks: usually one, more when it is long. */
function cut(text: string, sentence: Span, passage: number, language: string): Omit<Chunk, "sentence">[] {
  const out: Omit<Chunk, "sentence">[] = [];
  let words: Span[] = [];
  let length = 0;
  const flush = (): void => {
    const said = words.map((w) => text.slice(w.start, w.end)).join(" ");
    if (SAID.test(said)) out.push({ text: said, words, passage, language, pause: 0 });
    words = [];
    length = 0;
  };
  for (const match of text.slice(sentence.start, sentence.end).matchAll(/\S+/g)) {
    if (URL_WORD.test(match[0])) continue;
    const start = sentence.start + match.index;
    words.push({ start, end: start + match[0].length });
    length += match[0].length + 1;
    if (length >= LIMIT || (length >= LIMIT / 2 && /[,;:]$/.test(match[0]))) flush();
  }
  flush();
  return out;
}

/**
 * Each passage's language. One too short to tell, a heading or a list item, takes that of what
 * comes after it, or before it when nothing does.
 */
function languagesOf(passages: readonly Passage[], hint?: string): string[] {
  const told = passages.map(({ text }) => (text.length < 40 ? null : detectLanguage(text)));
  const whole = detectLanguage(passages.map(({ text }) => text).join("\n")) 
    // A page's own word for it, which can be missing, empty or not a language at all.
    ?? hint?.match(/^[a-z]{2,3}(?=[-_]|$)/i)?.[0].toLowerCase() ?? "en";
  return told.map((own, index) => own
    ?? told.slice(index + 1).find((language) => language !== null)
    ?? told.slice(0, index).findLast((language) => language !== null)
    ?? whole);
}

/** The timings the proxy sent, or null when they do not fit the words. */
export function parseTimings(header: string | null | undefined, count: number): Span[] | null {
  try {
    const pairs: unknown = JSON.parse(header ?? "");
    if (!Array.isArray(pairs) || pairs.length !== count) return null;
    return pairs.map(([start, end]) => ({ start, end }));
  } catch {
    return null;
  }
}

/** Words spread over the audio by length, for a voice that sends no timings. */
export function estimateTimings(text: string, seconds: number): Span[] {
  const weights = text.split(" ").map((word) => word.length + (/[.,;:!?]$/.test(word) ? 4 : 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let at = 0;
  return weights.map((weight) => {
    const start = (at / total) * seconds;
    at += weight;
    return { start, end: (at / total) * seconds };
  });
}

/** The length of a PCM WAV, from its own header. */
export function wavSeconds(bytes: ArrayBuffer): number {
  const perSecond = bytes.byteLength > 44 ? new DataView(bytes).getUint32(28, true) : 0;
  return perSecond > 0 ? (bytes.byteLength - 44) / perSecond : 0;
}
