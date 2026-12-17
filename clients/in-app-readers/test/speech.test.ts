import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateTimings, parseTimings, sentenceSpan, toChunks } from "../src/core/speech.ts";
import { clipPassages, sourceRange, toPassages } from "../src/vendor/speakable.ts";

test("every word is where the chunk says it is, and one space apart", () => {
  const text = "Dr. Smith  went home, and then — after a very long day that had begun before dawn — slept. See https://example.com/x for more!";
  const chunks = toChunks([{ text }]);
  for (const chunk of chunks) {
    const words = chunk.words.map(({ start, end }) => text.slice(start, end));
    assert.deepEqual(chunk.text.split(" "), words);
  }
  assert.ok(chunks[0]?.text.startsWith("Dr. Smith went"));
  assert.ok(!chunks.some((chunk) => chunk.text.includes("https")));
});

test("a heading is said as a sentence, with its pause, and a rule of dashes is not said", () => {
  const chunks = toChunks([{ text: "The plan", pause: 0.35 }, { text: "— — —" }, { text: "Body." }]);
  assert.deepEqual(chunks.map(({ text, pause, passage }) => [text, pause, passage]), [["The plan.", 0.35, 0], ["Body.", 0, 2]]);
});

test("a passage speaks its own language, and a short one the language around it", () => {
  const chunks = toChunks([
    { text: "Resumo" },
    { text: "O relatório mostra que as vendas não cresceram como a equipe esperava durante o ano." },
    { text: "As metas para o próximo trimestre são mais simples e foram definidas com os clientes." },
    { text: "The report shows that sales did not grow as the team had expected during the year." },
  ]);
  assert.deepEqual(chunks.map((chunk) => chunk.language), ["pt", "pt", "pt", "en"]);
});

test("timings that do not fit the words are estimated instead", () => {
  assert.deepEqual(parseTimings("[[0,0.5],[0.5,1]]", 2), [{ start: 0, end: 0.5 }, { start: 0.5, end: 1 }]);
  assert.equal(parseTimings("[[0,0.5]]", 2), null);
  assert.equal(parseTimings(null, 1), null);
  assert.equal(estimateTimings("one two three", 3).at(-1)?.end, 3);
});

test("a word in a note is found in its Markdown", () => {
  const note = "---\ntags: x\n---\n# The **big** plan\n\n- see [[Other note|that]] now\n\n```js\nnever()\n```\n";
  const passages = toPassages(note);
  const words = toChunks(passages).flatMap((chunk) => chunk.words.map((word) => {
    const range = sourceRange(passages[chunk.passage]!, word.start, word.end);
    return range && note.slice(range.from, range.to);
  }));
  assert.deepEqual(words, ["The", "big", "plan", "see", "that", "now"]);
  const from = note.indexOf("plan");
  assert.equal(clipPassages(passages, from, from + 4)[0]?.text.trim(), "plan");
});

test("a page may give no language, or one that is not", () => {
  for (const lang of ["", "en_US", "x-y", "zz!", "pt-BR", undefined]) {
    assert.equal(toChunks([{ text: "Hello world" }], lang)[0]?.language, lang === "pt-BR" ? "pt" : "en");
  }
});

test("the pieces of a long sentence know the whole of it", () => {
  const text = "This is a long sentence that goes on for rather more than seventy letters, and then it goes on. Short.";
  const chunks = toChunks([{ text }]);
  assert.deepEqual(chunks.map((chunk) => chunk.sentence), [0, 0, 1]);
  const whole = sentenceSpan(chunks, 1)!;
  assert.equal(text.slice(whole.start, whole.end), text.slice(0, text.indexOf(" Short")));
});
