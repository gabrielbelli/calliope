# Borrowed code

From [speechify-ai/obsidian](https://github.com/speechify-ai/obsidian) 0.1.10, MIT (see `LICENSE`).

| File | What it does | Changed here |
|---|---|---|
| `speakable.ts` | A note's Markdown as spoken text, with the note offset of every character | One passage per block; sentences are cut in `core/speech.ts` |
| `text.ts` | Cuts over-long text | Nothing |
| `highlight.ts` | Paints the editor, and follows edits made while listening | Class names |
| `reading.ts`, `align.ts` | Paint Reading view without touching its DOM | Highlight names; `positionAt` takes a place in the text, not a click |
| `language.ts` | Tells which language a text is in | The detector only |
