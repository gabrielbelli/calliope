# In-app readers

A browser extension and an Obsidian plugin that read a selection aloud where it is. The sentence
being read is tinted, the word being spoken is underlined, and a small bar floats over the page or
the note with pause, sentence back and forward, speed and stop.

Both need the [Calliope Mac app](../macos-player/README.md) running: it has the hotkey, the voices
and the speed. Nothing is sent anywhere else.

## Install

In Calliope, open **Settings › Integrations › Read in place**.

- **Browser** (Brave, Chrome, Edge and other Chromium browsers): click **Install…**, open the
  browser's Extensions page, turn on **Developer mode**, and drag the `browser-extension` folder
  onto it.
- **Obsidian**: click **Install** beside the vault, then turn on **Calliope** in Obsidian under
  Settings › Community plugins.

Calliope updates both copies when it is updated. The extension takes the new one up by itself, when
nothing is being read; Obsidian does when it restarts.

## Use

| | Browser | Obsidian |
|---|---|---|
| ⌥⌘S | Reads the selection | Reads the selection |
| Right-click | **Read aloud with Calliope** | **Read selection aloud**, or **Read aloud from here** |
| Button | In the toolbar | In the ribbon: the selection, or the whole note |
| Commands | | Read, pause, next, previous, faster, slower, stop, and **Highlight the sentence being read**, which keeps it as a `==highlight==` in the note |

In Obsidian it works in Live Preview, Source mode and Reading view, and follows edits made while
it reads. Code blocks, web addresses and properties are not read.

Some places cannot be read in place, and ⌥⌘S opens the capsule there instead: PDFs, the browser's
own pages, text fields, frames too small for the bar, and text inside a web component. A component in the
middle of a selection is passed over.

## How it works

Nothing outside a browser can start a conversation with an extension, so each reader keeps a
request open to the app's proxy on `127.0.0.1` (`GET /integrations/next`). When the hotkey is
pressed, the proxy asks the readers of the application in front; one with a selection takes it.
With no answer in about a second, the capsule opens. See `Readers` in
`clients/macos-player/server/server.py`.

The proxy refuses every web page. It accepts one extension, by the id that the `key` in
`src/browser/manifest.json` fixes, and only on the routes a reader needs. The extension can read
the pages you open, which it has to do to find a selection on any of them; it does so only when
you ask for one to be read.

| Path | What |
|---|---|
| `src/core/` | What both share: sentences, the player, the line to the proxy, the bar |
| `src/browser/` | The extension (Manifest V3). The voice lives in an offscreen page |
| `src/obsidian/` | The plugin |
| `src/vendor/` | Borrowed from `speechify-ai/obsidian`, MIT: a note's Markdown as spoken text, and the highlighting |
| `dist/` | What is built, and what the Mac app carries. Committed, so installing needs no Node |

## Working on it

```bash
npm ci
npm run typecheck && npm test && npm run build
```

The two `manifest.json` files carry Calliope's version. Raise it with every change that ships: it is how a running extension
notices that its files were replaced.

`test/e2e` runs the built extension in a real Chromium and the built plugin in a real Obsidian,
against the real proxy with a silent voice. It is for Linux, in a container: it opens windows and
listens on a port.

```bash
pip install pytest playwright && playwright install --with-deps --no-shell chromium
OBSIDIAN=/opt/Obsidian/obsidian xvfb-run python -m pytest test/e2e -q
```

Without `OBSIDIAN` the plugin's tests are skipped.
