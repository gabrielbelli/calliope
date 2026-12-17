/**
 * Calliope in Obsidian: reads a selection, or a note, in the note itself.
 *
 * Works in Live Preview, in Source mode and in Reading view. The hotkey is Calliope's own,
 * system-wide: the daemon asks whoever is in front, and here that is this plugin (core/proxy.ts).
 */
import { EditorView } from "@codemirror/view";
import { type Editor, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, type App } from "obsidian";
import { request } from "node:http";
import { BAR_CLEARANCE_PX, createBar, type Bar } from "../core/bar.ts";
import { Player, type State } from "../core/player.ts";
import { DEFAULT_PORT, link, type Ask } from "../core/proxy.ts";
import { onManualScroll } from "../core/scroll.ts";
import { sentenceSpan, toChunks, type Chunk } from "../core/speech.ts";
import { canHighlight, highlightExtension, showHighlight, startTracking, stopTracking, toCurrent } from "../vendor/highlight.ts";
import { createReadingPainter } from "../vendor/reading.ts";
import { placeHighlight } from "./mark.ts";
import { clipPassages, passageIndexAt, sourceRange, spokenOffsetAt, toPassages, type Passage, type SourceRange } from "../vendor/speakable.ts";

interface Settings {
  port: number;
}

/** What is being read: the note as it was when it started, and where its words are. */
interface Session {
  view: MarkdownView;
  editor: EditorView;
  path: string;
  passages: Passage[];
  chunks: Chunk[];
  bar: Bar;
  /** The chunk and word painted last, to paint them again when the view changes. */
  at: { chunk: number; word: number };
  following: boolean;
  unwatch: () => void;
}

const HEADING = /^[ \t]*(?:>[ \t]?)*#{1,6}[ \t]/;
const LIST_ITEM = /^[ \t]*(?:>[ \t]?)*(?:[-*+]|\d{1,9}[.)])[ \t]/;

/** The note's own CodeMirror, which Obsidian keeps on the editor without declaring it. */
function editorViewOf(editor: Editor): EditorView | null {
  const cm: unknown = "cm" in editor ? editor.cm : null;
  return cm instanceof EditorView ? cm : null;
}

export default class CalliopePlugin extends Plugin {
  override settings: Settings = { port: DEFAULT_PORT };
  private session: Session | null = null;
  private line = new AbortController();
  private readonly client = crypto.randomUUID();
  private readonly painter = createReadingPainter(() => true);
  private player!: Player;

  // NODE'S HTTP AND NOT fetch, WHICH THE PROXY WOULD REFUSE: fetch sends Origin app://obsidian.md,
  // and the proxy turns away anything that looks like a page. A plugin is a local program.
  private readonly ask: Ask = (method, path, body, signal) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
      const call = request({
        host: "127.0.0.1", port: this.settings.port, method, path,
        ...(signal === undefined ? {} : { signal }),
        headers: payload ? { "Content-Type": "application/json", "Content-Length": payload.length } : {},
      }, (response) => {
        const parts: Buffer[] = [];
        response.on("data", (part: Buffer) => parts.push(part));
        response.on("error", reject);
        response.on("end", () => {
          const all = new Uint8Array(Buffer.concat(parts));
          resolve({
            status: response.statusCode ?? 0,
            header: (name) => [response.headers[name.toLowerCase()]].flat()[0] ?? null,
            bytes: all.buffer,
          });
        });
      });
      call.on("error", reject);
      call.end(payload);
    });

  override async onload(): Promise<void> {
    this.settings = { ...this.settings, ...((await this.loadData()) as Partial<Settings> | null) };
    this.player = new Player(this.ask, {
      onState: (state) => this.onState(state),
      onWord: (chunk, word) => this.paint(chunk, word, word === -1),
    });

    this.registerEditorExtension(highlightExtension);
    this.registerMarkdownPostProcessor((el, context) => this.painter.process(el, context));
    this.addSettingTab(new CalliopeSettings(this.app, this));
    this.addRibbonIcon("audio-lines", "Read aloud with Calliope", () => this.read());
    this.addCommands();
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
      if (!(info instanceof MarkdownView)) return;
      const selected = editor.somethingSelected();
      menu.addItem((item) => item
        .setTitle(selected ? "Read selection aloud" : "Read aloud from here")
        .setIcon("audio-lines")
        .onClick(() => selected ? this.read() : this.readFromCursor(info)));
    }));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.onLayout()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.onLayout()));
    this.connect();
  }

  override onunload(): void {
    this.line.abort();
    this.player.stop();
    this.end();
  }

  connect(): void {
    this.line.abort();
    this.line = new AbortController();
    void link({
      ask: this.ask,
      app: "md.obsidian",
      client: this.client,
      prepare: async () => {
        const view = this.viewInFront();
        const selection = view && this.selectionIn(view);
        return selection && this.prepare(view, selection);
      },
      stop: () => this.player.stop(),
    }, this.line.signal);
  }

  reachable(): Promise<boolean> {
    return this.ask("GET", "/health").then(({ status }) => status === 200, () => false);
  }

  private addCommands(): void {
    const playing = (id: string, name: string, run: () => void): void => {
      this.addCommand({
        id, name,
        checkCallback: (checking) => {
          if (!this.session) return false;
          if (!checking) run();
          return true;
        },
      });
    };
    this.addCommand({ id: "read", name: "Read selection or note aloud", callback: () => this.read() });
    this.addCommand({
      id: "read-from-cursor", name: "Read aloud from cursor",
      editorCallback: (_editor, context) => { if (context instanceof MarkdownView) this.readFromCursor(context); },
    });
    playing("toggle", "Pause or resume", () => this.player.toggle());
    playing("next", "Next sentence", () => this.player.skip(1));
    playing("previous", "Previous sentence", () => this.player.skip(-1));
    playing("faster", "Faster", () => this.player.changeRate(1));
    playing("slower", "Slower", () => this.player.changeRate(-1));
    playing("stop", "Stop", () => this.player.stop());
    playing("highlight", "Highlight the sentence being read", () => this.keepHighlight());
  }

  // ---- what to read -------------------------------------------------------------

  /** The note in the window being looked at, or null when Obsidian is not it. */
  private viewInFront(): MarkdownView | null {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    return view?.containerEl.ownerDocument.hasFocus() ? view : null;
  }

  /** The selection in `view`, as a range of the note. */
  private selectionIn(view: MarkdownView): SourceRange | null {
    if (view.getMode() === "source") {
      const { editor } = view;
      if (!editor.somethingSelected()) return null;
      return { from: editor.posToOffset(editor.getCursor("from")), to: editor.posToOffset(editor.getCursor("to")) };
    }
    const selection = view.containerEl.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    const { containerEl } = view.previewMode;
    if (!containerEl.contains(range.commonAncestorContainer)) return null;
    // The ends of the selection as places in text: one can fall on an element, between two texts.
    const walker = containerEl.ownerDocument.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    let from: number | null = null;
    let to: number | null = null;
    for (let node: Node | null = walker.currentNode; node; node = walker.nextNode()) {
      if (node.nodeType !== Node.TEXT_NODE || !range.intersectsNode(node)) continue;
      const text = node as Text;
      const start = text === range.startContainer ? range.startOffset : 0;
      const end = text === range.endContainer ? range.endOffset : text.length;
      const selected = text.data.slice(start, end);
      if (selected.trim() === "") continue;
      // From the first letter: a space has no place of its own and would give the word before it.
      from ??= this.painter.positionAt(view, text, start + selected.search(/\S/));
      const last = this.painter.positionAt(view, text, end - 1);
      if (last !== null) to = last + 1;
    }
    return from !== null && to !== null && from < to ? { from, to } : null;
  }

  private read(): void {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) return void new Notice("Open a note to read it aloud.");
    this.begin(view, this.selectionIn(view) ?? { from: 0, to: Infinity });
  }

  private readFromCursor(view: MarkdownView): void {
    const { editor } = view;
    this.begin(view, { from: editor.posToOffset(editor.getCursor("from")), to: Infinity }, true);
  }

  private begin(view: MarkdownView, range: SourceRange, wholeSentence = false): void {
    const start = this.prepare(view, range, wholeSentence);
    if (start) start();
    else new Notice("There is nothing to read aloud here.");
  }

  /** Everything up to the sound, so that an empty selection can still be declined. */
  private prepare(view: MarkdownView, range: SourceRange, wholeSentence = false): (() => void) | null {
    const editor = editorViewOf(view.editor);
    if (!editor || !canHighlight(editor)) return null;
    const source = editor.state.doc.toString();
    const all = toPassages(source);
    let passages = clipPassages(all, range.from, range.to);
    let chunks = this.chunksOf(passages, source);
    if (wholeSentence) {
      // From the start of the sentence the cursor is in, not from the middle of it.
      const first = passageIndexAt(all, range.from);
      passages = first === -1 ? [] : all.slice(first);
      const offset = passages[0] ? spokenOffsetAt(passages[0], range.from) : 0;
      chunks = this.chunksOf(passages, source).filter((chunk) => chunk.passage > 0 || (chunk.words.at(-1)?.end ?? 0) > offset);
    }
    return chunks.length === 0 ? null : () => this.start(view, editor, passages, chunks);
  }

  private chunksOf(passages: Passage[], source: string): Chunk[] {
    return toChunks(passages.map(({ text, map }) => {
      const line = source.slice(source.lastIndexOf("\n", (map[0] ?? 0) - 1) + 1, (map[0] ?? 0) + 1);
      return { text, pause: HEADING.test(line) ? 0.35 : LIST_ITEM.test(line) ? 0.1 : 0 };
    }));
  }

  // ---- reading --------------------------------------------------------------------

  private start(view: MarkdownView, editor: EditorView, passages: Passage[], chunks: Chunk[]): void {
    this.player.stop();
    this.end();
    const session: Session = {
      view, editor, passages, chunks,
      path: view.file?.path ?? "",
      bar: createBar(view.contentEl, {
        toggle: () => this.player.toggle(),
        skip: (by) => this.player.skip(by),
        changeRate: (by) => this.player.changeRate(by),
        stop: () => { this.player.stop(); this.end(); },
      }, true),
      at: { chunk: 0, word: -1 },
      following: true,
      unwatch: onManualScroll(editor.scrollDOM, () => { session.following = false; }),
    };
    this.session = session;
    startTracking(editor);
    // The selection's own colour would lie over the words being marked.
    if (view.getMode() === "preview") view.containerEl.ownerDocument.getSelection()?.removeAllRanges();
    else editor.dispatch({ selection: { anchor: editor.state.selection.main.from } });
    void this.player.start(chunks, this.client);
  }

  private end(): void {
    const { session } = this;
    if (!session) return;
    this.session = null;
    session.bar.remove();
    session.unwatch();
    if (session.editor.dom.isConnected) stopTracking(session.editor);
    this.painter.clear();
  }

  private onState(state: State): void {
    const { session } = this;
    if (!session) return;
    if (state.status === "idle") {
      this.end();
      if (state.problem !== undefined) new Notice(`Calliope: ${state.problem}`, 10000);
    } else session.bar.update(state);
  }

  /** The note range of a chunk's sentence, and of one of its words, as the note was read. */
  private rangesOf(session: Session, at: Session["at"]): { sentence: SourceRange | null; word: SourceRange | null } {
    const chunk = session.chunks[at.chunk];
    const passage = chunk && session.passages[chunk.passage];
    const whole = sentenceSpan(session.chunks, at.chunk);
    if (!passage || !whole) return { sentence: null, word: null };
    const word = chunk.words[at.word];
    return {
      sentence: sourceRange(passage, whole.start, whole.end),
      word: word ? sourceRange(passage, word.start, word.end) : null,
    };
  }

  private paint(chunk: number, word: number, moved: boolean): void {
    const { session } = this;
    if (!session?.editor.dom.isConnected) return;
    const { editor, view } = session;
    session.at = { chunk, word };
    const ranges = this.rangesOf(session, session.at);
    showHighlight(editor, ranges);
    const now = { sentence: toCurrent(editor, ranges.sentence), word: toCurrent(editor, ranges.word) };
    if (view.getMode() === "preview") return this.painter.paint(view, now, moved);
    this.painter.clear();
    const place = now.word ?? now.sentence;
    if (!place) return;
    const line = editor.coordsAtPos(place.from);
    const box = editor.scrollDOM.getBoundingClientRect();
    if (line && line.top >= box.top && line.bottom <= box.bottom - BAR_CLEARANCE_PX) session.following = true;
    else if (session.following) editor.dispatch({ effects: EditorView.scrollIntoView(place.from, { y: "center" }) });
  }

  /** Switching between the editor and Reading view is a layout change; so is closing the note. */
  private onLayout(): void {
    const { session } = this;
    if (!session) return;
    if (session.view.file?.path !== session.path || !session.editor.dom.isConnected) this.player.stop();
    else this.paint(session.at.chunk, session.at.word, true);
  }

  /** Keeps the sentence being read as a ==highlight== in the note. */
  private keepHighlight(): void {
    const { session } = this;
    if (!session) return;
    const { editor } = session;
    const range = toCurrent(editor, this.rangesOf(session, session.at).sentence);
    if (!range || range.from >= range.to) return;
    const place = placeHighlight(editor.state.doc.toString(), range.from, range.to);
    if (typeof place === "string") return void new Notice(place);
    editor.dispatch({ changes: [{ from: place.from, insert: "==" }, { from: place.to, insert: "==" }] });
    this.paint(session.at.chunk, session.at.word, false);
  }
}

class CalliopeSettings extends PluginSettingTab {
  constructor(app: App, private plugin: CalliopePlugin) {
    super(app, plugin);
  }

  override display(): void {
    this.show();
    void this.plugin.reachable().then((up) => this.show(up));
  }

  private show(up?: boolean): void {
    const { containerEl, plugin } = this;
    containerEl.empty();
    new Setting(containerEl)
      .setName("Connection")
      .setDesc(up === undefined ? "Checking…" : up
        ? "Calliope is answering on this Mac." : "Calliope is not answering. Is it running?")
      .addButton((button) => button.setButtonText("Check again").onClick(() => {
        plugin.connect();
        this.display();
      }));
    new Setting(containerEl)
      .setName("Port")
      .setDesc("The same number as in Calliope, under Settings, Local API. Voices and speed are set in Calliope too.")
      .addText((text) => text.setValue(String(plugin.settings.port)).onChange(async (value) => {
        const port = Number(value);
        if (!Number.isInteger(port) || port < 1024 || port > 65535) return;
        plugin.settings.port = port;
        await plugin.saveData(plugin.settings);
        plugin.connect();
      }));
  }
}
