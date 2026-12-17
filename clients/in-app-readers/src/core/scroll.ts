/** Following the voice down the page, and giving way to the person who scrolls. */

const KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);

/**
 * Calls `run` when a person scrolls `target`: by wheel, touch, key or scrollbar. NOT ON "scroll",
 * which also fires for our own scrolling and whenever a page loads something above the text.
 */
export function onManualScroll(target: HTMLElement | Window, run: () => void): () => void {
  const key = (event: Event): void => { if (KEYS.has((event as KeyboardEvent).key)) run(); };
  const press = (event: Event): void => {
    const box = "document" in target ? target.document.documentElement : target;
    const left = "document" in target ? 0 : target.getBoundingClientRect().left;
    if ((event as PointerEvent).clientX >= left + box.clientWidth) run();   // on the scrollbar
  };
  const passive = { passive: true };
  target.addEventListener("wheel", run, passive);
  target.addEventListener("touchmove", run, passive);
  target.addEventListener("keydown", key, passive);
  target.addEventListener("pointerdown", press, passive);
  return () => {
    target.removeEventListener("wheel", run);
    target.removeEventListener("touchmove", run);
    target.removeEventListener("keydown", key);
    target.removeEventListener("pointerdown", press);
  };
}

/** Brings `range` to the middle: the words, not the block they are in, which can be taller than the window. */
export function scrollToRange(range: Range, behavior: ScrollBehavior): void {
  const start = range.startContainer.parentElement;
  const win = start?.ownerDocument.defaultView;
  if (!start || !win) return;
  if (start.getBoundingClientRect().height < win.innerHeight / 2) {
    start.scrollIntoView({ block: "center", behavior });
    return;
  }
  let box: Element | null = start;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(win.getComputedStyle(box).overflowY))) {
    box = box.parentElement;
  }
  const page = start.ownerDocument.scrollingElement;
  const inner = box && box !== page && box !== start.ownerDocument.body ? box : null;
  const middle = inner ? inner.getBoundingClientRect().top + inner.clientHeight / 2 : win.innerHeight / 2;
  (inner ?? page)?.scrollBy({ top: range.getBoundingClientRect().top - middle, behavior });
}
