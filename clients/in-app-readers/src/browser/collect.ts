/**
 * A selection in a page as passages of text, each character remembering where it is in the page.
 *
 * The page is only read. What is spoken is painted back with the CSS Custom Highlight API, which
 * colours ranges of text and changes nothing in the document.
 */
import type { Passage, Span } from "../core/speech.ts";

/** Where a character is, or null for one that is not in the page: the comma between two cells. */
type Place = { node: Text; offset: number } | null;

export interface Collected {
  passages: Passage[];
  range(passage: number, span: Span): Range | null;
  /** Where the controls go: a modal dialog, or what fills the screen, covers the rest of the page. */
  home: HTMLElement;
}

const NEVER = "rt, rp, script, style, noscript, template, svg, math, canvas, video, audio, button, select, textarea, input, "
  + "[aria-hidden=true]:not(.katex-html), .calliope-bar";
const CODE = "pre";

export function collect(range: Range): Collected {
  const spoken = walk(range, true);
  // Nothing but code was selected: then the code is what was asked for.
  const { passages, places } = spoken.passages.length > 0 ? spoken : walk(range, false);
  const from = range.startContainer.parentElement;
  const home = [from?.closest("dialog:modal"), document.fullscreenElement]
    .find((el) => el instanceof HTMLElement && el.contains(from));
  return {
    home: home instanceof HTMLElement ? home : document.documentElement,
    passages,
    range(passage, span) {
      const own = (places[passage] ?? []).slice(span.start, span.end).filter((place) => place !== null);
      const first = own[0];
      const last = own.at(-1);
      // The page may have changed under the voice; a word that is gone is left unpainted.
      if (!first?.node.isConnected || !last?.node.isConnected) return null;
      if (first.offset > first.node.length || last.offset + 1 > last.node.length) return null;
      const out = first.node.ownerDocument.createRange();
      out.setStart(first.node, first.offset);
      out.setEnd(last.node, last.offset + 1);
      return out;
    },
  };
}

function walk(range: Range, skipCode: boolean): { passages: Passage[]; places: Place[][] } {
  const passages: Passage[] = [];
  const places: Place[][] = [];
  let text = "";
  let at: Place[] = [];
  let block: Element | null = null;
  const blocks = new Map<Element, Element>();

  const emit = (ch: string, place: Place): void => {
    if (/\s/.test(ch)) {
      if (text === "" || text.endsWith(" ")) return;
      ch = " ";
    }
    text += ch;
    at.push(place);
  };
  const flush = (): void => {
    const length = text.trimEnd().length;
    if (/[\p{L}\p{N}]/u.test(text)) {
      passages.push({ text: text.slice(0, length), pause: pauseAfter(block) });
      places.push(at.slice(0, length));
    }
    text = "";
    at = [];
  };

  const root = range.commonAncestorContainer;
  const doc = root.ownerDocument ?? document;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
    if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
    if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
    if (node.matches(NEVER) || (skipCode && node.matches(CODE)) || isReference(node)) return NodeFilter.FILTER_REJECT;
    if (!node.checkVisibility({ visibilityProperty: true }) && getComputedStyle(node).display !== "contents") {
      return NodeFilter.FILTER_REJECT;
    }
    return NodeFilter.FILTER_ACCEPT;
  });
  if (root.parentElement?.closest(skipCode ? `${NEVER}, ${CODE}` : NEVER)) return { passages, places };

  for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
    if (node instanceof Element) {
      if (node.localName === "br") emit(" ", null);
      continue;
    }
    if (!(node instanceof Text) || !node.parentElement) continue;
    const owner = blockOf(node.parentElement, blocks);
    if (owner !== block) {
      // The cells of a row are the clauses of one sentence; any other block is its own.
      const row = owner.closest("tr");
      if (row && row === block?.closest("tr") && text !== "") {
        text = text.trimEnd();
        at.length = text.length;
        if (!/[.,;:!?]$/.test(text)) emit(",", null);
        emit(" ", null);
      } else flush();
      block = owner;
    }
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    for (let i = from; i < to; i++) emit(node.data[i] ?? "", { node, offset: i });
  }
  flush();
  return { passages, places };
}

function pauseAfter(block: Element | null): number {
  if (block?.closest("h1, h2, h3, h4, h5, h6, [role=heading]")) return 0.35;
  return block?.closest("li") ? 0.1 : 0;
}

/** A reference mark: "[12]" in the middle of a sentence. */
function isReference(el: Element): boolean {
  return el.localName === "sup" && /^\s*\[[\w\s]{1,8}\]\s*$/.test(el.textContent ?? "");
}

/** The element whose box this text flows in: what CSS made of the page, not what its tags say. */
function blockOf(el: Element, known: Map<Element, Element>): Element {
  const found = known.get(el);
  if (found) return found;
  const inline = /^(inline|contents|ruby)/.test(getComputedStyle(el).display);
  const block = inline && el.parentElement ? blockOf(el.parentElement, known) : el;
  known.set(el, block);
  return block;
}
