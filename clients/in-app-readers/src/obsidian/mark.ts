/**
 * Where to put the == of a highlight so that the note's Markdown still means what it did.
 *
 * The spoken words start and end inside the markup around them: "[[==Note]]" would be another
 * link. So each end moves out of any link, code or emphasis it falls in.
 */
export interface Place {
  from: number;
  to: number;
}

const TOKENS = [
  /(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g,
  /!?\[\[[^\]\n]*\]\]/g,
  /!?\[(?:[^\[\]]|\[[^\]]*\])*\](?:\((?:[^()\s]|\([^()]*\))*(?:\s+["'][^"'\n]*["'])?\)|\[[^\]\n]*\])/g,
  /(\*\*\*|\*\*|~~|(?<!\w)___|(?<!\w)__)(?=\S)[^\n]*?\S\1/g,
  /(?<![*\w])\*(?![*\s])[^*\n]*[^*\s]\*(?!\*)/g,
  /(?<![_\w])_(?![_\s])[^_\n]*[^_\s]_(?![_\w])/g,
  /<(\w+)[^>\n]*>[^\n]*?<\/\1>/g,
  /\$[^$\n]+\$/g,
];

/** The place for the marks, or why there is none. */
export function placeHighlight(note: string, from: number, to: number): Place | string {
  // A paragraph is as far as emphasis reaches.
  const start = note.lastIndexOf("\n\n", from) + 1;
  const after = note.indexOf("\n\n", to);
  const text = note.slice(start, after === -1 ? note.length : after);
  const tokens = TOKENS.flatMap((token) => [...text.matchAll(token)]
    .map((match) => ({ from: start + match.index, to: start + match.index + match[0].length })));
  // To a standstill, because markup nests.
  for (let moved = true; moved;) {
    moved = false;
    for (const token of tokens) {
      if (from > token.from && from < token.to) { from = token.from; moved = true; }
      if (to > token.from && to < token.to) { to = token.to; moved = true; }
    }
  }
  const sentence = note.slice(from, to);
  if (sentence.includes("==") || (note.slice(from - 2, from) === "==" && note.slice(to, to + 2) === "==")) {
    return "This sentence is already highlighted.";
  }
  const line = note.slice(note.lastIndexOf("\n", from - 1) + 1, from) + sentence;
  if (/(?<!\\)\|/.test(line.replace(/\[\[[^\]\n]*\]\]/g, ""))) return "A table's row cannot be highlighted.";
  return { from, to };
}
