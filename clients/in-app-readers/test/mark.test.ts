import assert from "node:assert/strict";
import { test } from "node:test";
import { sentenceSpan, toChunks } from "../src/core/speech.ts";
import { placeHighlight } from "../src/obsidian/mark.ts";
import { sourceRange, toPassages } from "../src/vendor/speakable.ts";

/** The note with its `index`th sentence highlighted, as the command does it. */
function highlighted(note: string, index = 0): string {
  const passages = toPassages(note);
  const chunks = toChunks(passages);
  const at = chunks.findIndex((chunk) => chunk.sentence === index);
  const span = sentenceSpan(chunks, at)!;
  const range = sourceRange(passages[chunks[at]!.passage]!, span.start, span.end)!;
  const place = placeHighlight(note, range.from, range.to);
  return typeof place === "string" ? place
    : `${note.slice(0, place.from)}==${note.slice(place.from, place.to)}==${note.slice(place.to)}`;
}

for (const [note, want, index] of [
  ["[[Note]] is the place.", "==[[Note]] is the place.=="],
  ["This is [[Other|the place]].", "==This is [[Other|the place]].=="],
  ["See [the docs](https://example.com/a_(b))", "==See [the docs](https://example.com/a_(b))=="],
  ["**Bold** opens it.", "==**Bold** opens it.=="],
  ["It ends in ***both***", "==It ends in ***both***=="],
  ["`foo` runs it.", "==`foo` runs it.=="],
  ["- [ ] *Call* them. Then rest.", "- [ ] ==*Call* them.== Then rest."],
  ["# A _title_", "# ==A _title_=="],
  ["One here. Two [[there]].", "One here. ==Two [[there]].==", 1],
  ["Some snake_case here, 2 * 3 * 4.", "==Some snake_case here, 2 * 3 * 4.=="],
  ["==Done already.== And not.", "This sentence is already highlighted."],
  ["| a | b |\n|---|---|\n| c | d |", "A table's row cannot be highlighted."],
] as [string, string, number?][]) {
  test(`highlighting keeps the note's meaning: ${note}`, () => assert.equal(highlighted(note, index), want));
}
