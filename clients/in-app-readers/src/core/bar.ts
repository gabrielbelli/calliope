/**
 * The controls, floating over the page or the note while it is read: the capsule's row, in
 * Calliope's own dark plate, with the lamp lit for as long as there is a voice.
 *
 * In a shadow root with a constructed stylesheet, so the page's styles cannot reach in, these
 * cannot leak out, and a page whose policy forbids inline styles still shows it. Nodes are built
 * one by one for the same reason: a page may refuse innerHTML.
 */
import { RATES, type State } from "./player.ts";

/** Room the bar takes at the bottom, which the spoken line is scrolled clear of. */
export const BAR_CLEARANCE_PX = 96;

export interface BarActions {
  toggle(): void;
  skip(by: number): void;
  changeRate(by: number): void;
  stop(): void;
}

export interface Bar {
  update(state: State): void;
  remove(): void;
}

// The palette is the web page's plate (services/ui/app/static/ui.html): plate, rim, bead, lamp.
const CSS = `
:host { all: initial; position: fixed; left: 0; right: 0; bottom: 24px; z-index: 2147483647;
  display: flex; justify-content: center; pointer-events: none; }
/* Clear of Obsidian's status bar, which floats over the corner of the note. */
:host([data-inside]) { position: absolute; bottom: 36px; z-index: 30; }
.bar { pointer-events: auto; display: flex; align-items: center; height: 44px; padding: 0 6px 0 14px;
  box-sizing: border-box; max-width: calc(100% - 24px); border-radius: 22px; color: #ebe5da;
  background: #1b1512; border: 1px solid #423d33; box-shadow: 0 6px 20px rgba(0,0,0,.35);
  font: 500 12px/1 system-ui, sans-serif; font-variant-numeric: tabular-nums; user-select: none; }
.mark { width: 22px; height: 22px; flex: none; margin-right: 8px; }
.lamp { fill: #7a3e33; transition: fill .2s; }
.bar[data-status=playing] .lamp { fill: #ff4438; }
.bar[data-status=loading] .lamp { animation: breathe 1.1s ease-in-out infinite alternate; }
@keyframes breathe { to { fill: #ff4438; } }
.place { min-width: 44px; color: #b3a69e; white-space: nowrap; }
.place.problem { padding-right: 10px; color: #ebe5da; overflow: hidden; text-overflow: ellipsis; }
.rate { min-width: 40px; text-align: center; font-size: 13px; }
button { all: unset; display: grid; place-items: center; width: 32px; height: 32px; flex: none;
  border-radius: 16px; cursor: pointer; color: #ebe5da; }
button:hover { background: #3a302a; }
button:active { background: #120c0a; }
button:focus-visible { outline: 2px solid #ebe5da; outline-offset: -2px; }
button:disabled { color: #6d635c; cursor: default; background: none; }
button svg { width: 18px; height: 18px; fill: currentColor; stroke: currentColor; stroke-width: 0; }
button svg.line { fill: none; stroke-width: 2; stroke-linecap: round; }
hr { width: 1px; height: 18px; margin: 0 6px; border: 0; background: #423d33; flex: none; }
[hidden] { display: none !important; }
@media (prefers-reduced-motion: reduce) { .lamp { transition: none; animation: none !important; } }
@media (forced-colors: active) { .bar { border-color: CanvasText; } }
`;

const ICONS = {
  play: "M8 5.2v13.6c0 .8.9 1.3 1.6.8l10-6.8c.6-.4.6-1.2 0-1.6l-10-6.8C8.9 3.9 8 4.4 8 5.2z",
  pause: "M7 4.5h3v15H7zM14 4.5h3v15h-3z",
  back: "M12 6.2v11.6L4 12zM20 6.2v11.6L12 12z",
  forward: "M4 6.2v11.6L12 12zM12 6.2v11.6L20 12z",
  minus: "M6 12h12",
  plus: "M6 12h12M12 6v12",
  close: "M7 7l10 10M17 7L7 17",
};
const LINES = new Set(["minus", "plus", "close"]);
const SVG = "http://www.w3.org/2000/svg";

/** `inside` pins the bar to the bottom of `parent`, not of the window. */
export function createBar(parent: HTMLElement, actions: BarActions, inside = false): Bar {
  const doc = parent.ownerDocument;
  const win = doc.defaultView ?? window;
  const host = doc.createElement("div");
  host.className = "calliope-bar";
  if (inside) host.dataset["inside"] = "";
  const root = host.attachShadow({ mode: "open" });
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];

  const bar = doc.createElement("div");
  bar.className = "bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Calliope");
  root.append(bar);

  const svg = (viewBox: string): SVGSVGElement => {
    const el = doc.createElementNS(SVG, "svg");
    el.setAttribute("viewBox", viewBox);
    el.setAttribute("aria-hidden", "true");
    return el;
  };
  const shape = (name: string, attributes: Record<string, string>): SVGElement => {
    const el = doc.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    return el;
  };
  const draw = (button: HTMLButtonElement, icon: keyof typeof ICONS): void => {
    const el = svg("0 0 24 24");
    if (LINES.has(icon)) el.setAttribute("class", "line");
    el.append(shape("path", { d: ICONS[icon] }));
    button.replaceChildren(el);
  };
  const button = (icon: keyof typeof ICONS, label: string, run: () => void): HTMLButtonElement => {
    const el = doc.createElement("button");
    el.type = "button";
    name(el, label);
    draw(el, icon);
    // The page keeps its focus and its selection: a press here is not a press on the page.
    el.addEventListener("mousedown", (event) => event.preventDefault());
    el.addEventListener("click", (event) => {
      event.stopPropagation();
      run();
    });
    return el;
  };
  const name = (el: HTMLElement, label: string): void => {
    el.setAttribute("aria-label", label);
    el.title = label;
  };
  const text = (className: string): HTMLSpanElement => {
    const el = doc.createElement("span");
    el.className = className;
    return el;
  };

  // The mark, as shared/mark.swift draws it, without its plate: the bar is the plate.
  const mark = svg("4 7 24 20");
  mark.setAttribute("class", "mark");
  mark.append(
    shape("path", { d: "M6 19.5C10.5 19.5 11.8 24.5 16 24.5S21.5 19.5 26 19.5",
                    fill: "none", stroke: "#ebe5da", "stroke-width": "2.2", "stroke-linecap": "round" }),
    shape("circle", { cx: "16", cy: "12.5", r: "3.8", class: "lamp" }),
  );
  const place = text("place");
  const rate = text("rate");
  const back = button("back", "Previous sentence", () => actions.skip(-1));
  const toggle = button("pause", "Pause", actions.toggle);
  const forward = button("forward", "Next sentence", () => actions.skip(1));
  const slower = button("minus", "Slower", () => actions.changeRate(-1));
  const faster = button("plus", "Faster", () => actions.changeRate(1));
  const close = button("close", "Stop", actions.stop);
  const rule = (): HTMLHRElement => doc.createElement("hr");
  const controls = [back, toggle, forward, rule(), slower, rate, faster, rule()];
  bar.append(mark, place, ...controls, close);
  parent.append(host);

  let shown = "pause";
  return {
    update(state) {
      bar.dataset["status"] = state.status;
      const failed = state.problem !== undefined;
      place.textContent = state.problem ?? `${state.index + 1}/${state.count}`;
      place.classList.toggle("problem", failed);
      // Only a problem is announced: the count changes with every sentence, over the voice.
      if (failed) place.setAttribute("role", "alert");
      for (const control of controls) control.hidden = failed;
      const icon = state.status === "paused" ? "play" : "pause";
      if (icon !== shown) {
        shown = icon;
        draw(toggle, icon);
        name(toggle, icon === "play" ? "Resume" : "Pause");
      }
      // Not `disabled`, which would take the keyboard's focus away at every sentence.
      toggle.setAttribute("aria-disabled", String(state.status === "loading"));
      rate.textContent = `${state.rate}×`;
      slower.disabled = state.rate <= (RATES[0] ?? 0);
      faster.disabled = state.rate >= (RATES.at(-1) ?? 0);
    },
    remove: () => host.remove(),
  };
}
