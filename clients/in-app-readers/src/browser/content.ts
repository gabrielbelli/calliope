/** In the page: finds the selection, paints the words as they are spoken, shows the controls. */
import { BAR_CLEARANCE_PX, createBar, type Bar } from "../core/bar.ts";
import { onManualScroll, scrollToRange } from "../core/scroll.ts";
import { sentenceSpan, toChunks, type Chunk } from "../core/speech.ts";
import { collect, type Collected } from "./collect.ts";
import { PORT_NAME, type PageReader, type ToPage, type ToVoice } from "./messages.ts";

declare global {
  var calliopeReader: PageReader | undefined;
}

const SENTENCE = "calliope-sentence";
const WORD = "calliope-word";
// The sentence is tinted and the word underlined, as in the capsule. The text's own colour is
// left alone, so whatever contrast the page has it keeps.
const PAINT = `
::highlight(${SENTENCE}) { background-color: rgba(255, 176, 58, .28); }
::highlight(${WORD}) { background-color: rgba(255, 176, 58, .5);
  text-decoration: underline 2px #ff4438; }
`;

/** A frame smaller than this has no room for the controls. */
const SMALLEST = { width: 340, height: 160 };

class Reading implements PageReader {
  private ready: { source: Collected; chunks: Chunk[] } | null = null;
  private end: (() => void) | null = null;

  prepare(): boolean {
    this.ready = null;
    const selection = document.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
    if (innerWidth < SMALLEST.width || innerHeight < SMALLEST.height) return false;
    const source = collect(selection.getRangeAt(0));
    const chunks = toChunks(source.passages, document.documentElement.lang);
    if (chunks.length === 0) return false;
    this.ready = { source, chunks };
    return true;
  }

  begin(): void {
    if (!this.ready) return;
    this.end?.();
    const { source, chunks } = this.ready;
    this.ready = null;
    // The browser paints a selection over any highlight, so it would hide the words.
    document.getSelection()?.removeAllRanges();

    const sheet = new CSSStyleSheet();
    sheet.replaceSync(PAINT);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

    const port = chrome.runtime.connect({ name: PORT_NAME });
    const send = (message: ToVoice): void => port.postMessage(message);
    const bar: Bar = createBar(source.home, {
      toggle: () => send({ type: "toggle" }),
      skip: (by) => send({ type: "skip", by }),
      changeRate: (by) => send({ type: "rate", by }),
      stop: () => end(),
    });

    /** False once the person scrolls away, until the spoken sentence is back on screen. */
    let following = true;
    const unwatch = onManualScroll(window, () => { following = false; });

    const unpaint = (): void => {
      CSS.highlights.delete(SENTENCE);
      CSS.highlights.delete(WORD);
    };
    const end = (): void => {
      if (this.end !== end) return;
      this.end = null;
      port.disconnect();
      bar.remove();
      unpaint();
      unwatch();
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== sheet);
    };
    this.end = end;

    const paint = (index: number, word: number): void => {
      const chunk = chunks[index];
      const whole = sentenceSpan(chunks, index);
      if (!chunk || !whole) return;
      const sentence = source.range(chunk.passage, whole);
      if (sentence) CSS.highlights.set(SENTENCE, new Highlight(sentence));
      else CSS.highlights.delete(SENTENCE);
      const spoken = chunk.words[word];
      const range = spoken ? source.range(chunk.passage, spoken) : null;
      if (range) {
        const above = new Highlight(range);
        above.priority = 1;
        CSS.highlights.set(WORD, above);
      } else CSS.highlights.delete(WORD);
      const place = range ?? sentence;
      if (place && (word <= 0 || range)) follow(place);
    };
    const follow = (place: Range): void => {
      const box = place.getBoundingClientRect();
      if (box.height === 0) return;
      if (box.top >= 0 && box.bottom <= innerHeight - BAR_CLEARANCE_PX) following = true;
      else if (following) {
        scrollToRange(place, matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");
      }
    };

    port.onMessage.addListener((message: ToPage) => {
      if (message.type === "word") return paint(message.chunk, message.word);
      const { state } = message;
      bar.update(state);
      if (state.status !== "idle") return;
      if (state.problem === undefined) end();
      else {
        unpaint();
        setTimeout(end, 12000);   // long enough to read why
      }
    });
    port.onDisconnect.addListener(end);
    send({ type: "start", chunks: chunks.map(({ text, language, pause, sentence }) => ({ text, language, pause, sentence })) });
  }
}

globalThis.calliopeReader ??= new Reading();
