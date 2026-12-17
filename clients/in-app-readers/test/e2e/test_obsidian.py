"""The plugin in a real Obsidian for Linux, against the real proxy with a silent voice."""
import json
import os
import pathlib
import shutil
import subprocess
import time

import pytest

from common import HERE, ask, shot, until

OBSIDIAN = os.environ.get("OBSIDIAN")
pytestmark = pytest.mark.skipif(not OBSIDIAN, reason="OBSIDIAN is not the path of an unpacked Obsidian")
APP = "md.obsidian"
NOTE = "---\ntags: x\n---\n# The **big** plan\n\nFirst [[Other|linked]] words.\n\n- apples\n- pears\n\n```js\nnever()\n```\n\nThe last sentence.\n"
WORDS = "The big plan First linked words. apples pears The last sentence."


@pytest.fixture(scope="module")
def page(proxy, playwright, tmp_path_factory):
    home = tmp_path_factory.mktemp("home")
    vault = home / "vault"
    plugin = vault / ".obsidian/plugins/calliope-reader"
    shutil.copytree(HERE.parent.parent / "dist/obsidian", plugin)
    (vault / ".obsidian/community-plugins.json").write_text('["calliope-reader"]')
    (vault / "Note.md").write_text(NOTE)
    (vault / "Second.md").write_text("Another note.\n")
    config = home / ".config/obsidian"
    config.mkdir(parents=True)
    (config / "obsidian.json").write_text(json.dumps(
        {"vaults": {"0123456789abcdef": {"path": str(vault), "ts": 1, "open": True}}}))
    process = subprocess.Popen([OBSIDIAN, "--no-sandbox", "--remote-debugging-port=9333", "--disable-gpu"],
                               env={**os.environ, "HOME": str(home), "XDG_CONFIG_HOME": str(home / ".config")})
    def attach():
        try:
            return playwright.chromium.connect_over_cdp("http://127.0.0.1:9333")
        except Exception:
            return None
    browser = until(attach, 60, "Obsidian did not start")
    page = until(lambda: next((p for c in browser.contexts for p in c.pages if "obsidian" in p.url), None), 60)
    page.wait_for_function("window.app?.workspace?.layoutReady", timeout=60000)
    page.evaluate("""async () => { await app.plugins.setEnable(true); await app.plugins.enablePlugin('calliope-reader');
      await app.workspace.openLinkText('Note', '', false); }""")
    until(lambda: APP in ask("/integrations")["apps"], what="the plugin never called the proxy")
    page.keyboard.press("Escape")
    page.evaluate("document.querySelectorAll('.modal-container').forEach((m) => m.remove())")
    yield page
    process.terminate()
    process.wait(20)


def mode(page, name, source=False):
    page.evaluate("""([mode, source]) => app.workspace.activeLeaf.setViewState({ type: 'markdown',
      state: { file: 'Note.md', mode, source } })""", [name, source])
    time.sleep(0.8)


def listen(page):
    """Every word painted, until the reading ends: from the editor's marks or the page's highlights."""
    words = []
    bar = page.locator(".calliope-bar")
    bar.wait_for(state="attached")
    while bar.count():
        word = page.evaluate("""() => [...document.querySelectorAll('.cm-content .calliope-word')].map((e) => e.textContent).join('')
          || [...(CSS.highlights.get('calliope-word') ?? [])].map(String).join('')""")
        if word and word not in words[-1:]:
            words.append(word)
            if len(words) == 5:
                shot(page, f"obsidian-{page.evaluate('app.workspace.activeLeaf.view.getMode()')}")
    return " ".join(words)


@pytest.mark.parametrize("source", (False, True))
def test_the_hotkey_reads_the_selection_in_the_editor(page, source):
    mode(page, "source", source)
    page.evaluate("""() => { const { editor } = app.workspace.activeLeaf.view; editor.focus();
      editor.setSelection({ line: 0, ch: 0 }, { line: editor.lastLine(), ch: 0 }); }""")
    assert ask("/integrations/speak", {"app": APP}) == {"taken": True}
    assert listen(page) == WORDS


def test_the_hotkey_reads_the_selection_in_reading_view(page):
    mode(page, "preview")
    page.evaluate("""() => { const s = getSelection(); s.removeAllRanges(); const r = document.createRange();
      r.selectNodeContents(app.workspace.activeLeaf.view.previewMode.containerEl.querySelector('.markdown-preview-sizer'));
      s.addRange(r); }""")
    assert ask("/integrations/speak", {"app": APP}) == {"taken": True}
    assert listen(page) == WORDS


def test_the_commands_and_the_kept_highlight(page):
    mode(page, "source")
    run = "(id) => app.commands.executeCommandById('calliope-reader:' + id)"
    page.evaluate("() => app.workspace.activeLeaf.view.editor.setCursor({ line: 5, ch: 3 })")
    page.evaluate(run, "read-from-cursor")
    until(lambda: page.locator(".calliope-word").count() > 0)
    page.evaluate(run, "toggle")
    page.evaluate(run, "highlight")
    text = page.evaluate("app.workspace.activeLeaf.view.editor.getValue()")
    assert "==First [[Other|linked]] words.==" in text, text
    page.evaluate(run, "highlight")
    assert page.evaluate("app.workspace.activeLeaf.view.editor.getValue()") == text, "highlighted twice"
    page.evaluate(run, "stop")
    until(lambda: page.locator(".calliope-bar").count() == 0)


def test_a_note_edited_while_it_is_read(page):
    mode(page, "source")
    page.evaluate("""() => { const { editor } = app.workspace.activeLeaf.view; editor.focus();
      const line = editor.lastLine() - 1; editor.setSelection({ line, ch: 0 }, { line, ch: 18 }); }""")
    assert ask("/integrations/speak", {"app": APP}) == {"taken": True}
    page.evaluate("""() => app.workspace.activeLeaf.view.editor.replaceRange('Put in above.\\n\\n', { line: 4, ch: 0 })""")
    assert listen(page) == "The last sentence."


def test_a_selection_that_starts_with_a_space_in_reading_view(page):
    mode(page, "preview")
    page.evaluate("""() => { const w = document.createTreeWalker(app.workspace.activeLeaf.view.previewMode.containerEl, 4);
      let n; while ((n = w.nextNode()) && !n.data.startsWith('The last')); const r = document.createRange();
      r.setStart(n, 3); r.setEnd(n, n.length); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }""")
    assert ask("/integrations/speak", {"app": APP}) == {"taken": True}
    assert listen(page) == "last sentence."


def test_leaving_the_note_stops_the_voice(page):
    mode(page, "source")
    page.evaluate("() => app.commands.executeCommandById('calliope-reader:read')")
    page.locator(".calliope-bar").wait_for(state="attached")
    page.evaluate("() => app.workspace.activeLeaf.openFile(app.vault.getFileByPath('Second.md'))")
    until(lambda: page.locator(".calliope-bar").count() == 0)


def test_with_nothing_selected_the_capsule_is_left_to_do_it(page):
    mode(page, "source")
    page.evaluate("() => app.workspace.activeLeaf.view.editor.setCursor({ line: 0, ch: 0 })")
    assert ask("/integrations/speak", {"app": APP}) == {"taken": False}
