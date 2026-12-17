"""The extension in a real Chromium, against the real proxy with a silent voice (proxy.py).

Runs on Linux: see README.md. Nothing here may run on a Mac that is in use: it would open a
browser on it.
"""
import functools
import http.server
import json
import shutil
import threading
import time

import pytest

from common import HERE, ask, shot, until

DIST = HERE.parent.parent / "dist/browser"
# Chromium says it is Chromium, so that is who the daemon would name.
APP = "org.chromium.Chromium"
SELECT = """(id) => { const r = document.createRange(); r.selectNodeContents(document.getElementById(id));
  const s = getSelection(); s.removeAllRanges(); s.addRange(r); }"""
PAINTED = """() => Object.fromEntries(['calliope-sentence', 'calliope-word'].map((name) =>
  [name, [...(CSS.highlights.get(name) ?? [])].map(String).join('')]))"""


@pytest.fixture(scope="module")
def context(proxy, playwright, tmp_path_factory):
    # A copy, because one test updates it.
    extension = tmp_path_factory.mktemp("extension") / "browser"
    shutil.copytree(DIST, extension)
    context = playwright.chromium.launch_persistent_context(
        str(tmp_path_factory.mktemp("profile")), channel="chromium", headless=True,
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}", "--no-sandbox"])
    until(lambda: ask("/integrations")["apps"] == [APP], what="the extension never called the proxy")
    context.extension = extension
    yield context
    context.close()


@pytest.fixture(scope="session")
def site():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(HERE))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}/page.html"
    server.shutdown()


@pytest.fixture
def page(context, site):
    page = context.new_page()
    page.goto(site)
    page.bring_to_front()
    yield page
    page.close()


def bar(page):
    return page.locator(".calliope-bar")


def test_the_hotkey_reads_the_selection_in_the_page(page):
    page.evaluate(SELECT, "a")
    assert ask("/integrations/speak", {"app": APP}) == {"taken": True}
    bar(page).wait_for(state="attached")
    words, sentences = [], []
    while bar(page).count():
        painted = page.evaluate(PAINTED)
        for seen, name in ((words, "calliope-word"), (sentences, "calliope-sentence")):
            if painted[name] and painted[name] not in seen[-1:]:
                seen.append(painted[name])
        if painted["calliope-word"] == "bold":
            shot(page, "reading")
    said = " ".join(words)
    assert said == ("The big plan First bold words and a link. apples pears one two "
                    "The last sentence of the page is here."), said
    assert "The big plan" in sentences
    assert page.evaluate("document.adoptedStyleSheets.length") == 0, "something was left in the page"
    assert page.evaluate("CSS.highlights.size") == 0


def test_with_nothing_selected_the_capsule_is_left_to_do_it(page):
    began = time.time()
    assert ask("/integrations/speak", {"app": APP}) == {"taken": False}
    assert time.time() - began < 1.5


def test_the_controls(page):
    page.evaluate(SELECT, "a")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    page.get_by_role("button", name="Pause").click()
    page.get_by_role("button", name="Next sentence").click()
    page.get_by_role("button", name="Pause").click()
    place = page.locator(".calliope-bar .place")
    assert place.text_content() == "2/6"
    time.sleep(0.5)
    assert place.text_content() == "2/6", "paused, and it went on"
    shot(page, "paused")
    page.get_by_role("button", name="Faster").click()
    assert page.locator(".calliope-bar .rate").text_content() == "1.25×"
    page.get_by_role("button", name="Stop").click()
    until(lambda: bar(page).count() == 0)


def test_the_page_follows_the_voice_and_stop_from_outside_ends_it(page):
    page.evaluate(SELECT, "far")
    page.evaluate("scrollTo(0, 0)")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    until(lambda: page.evaluate("scrollY") > 1000)
    assert ask("/integrations/stop", {})["asked"]
    until(lambda: bar(page).count() == 0)


def test_a_second_page_takes_over_from_the_first(page, context, site):
    page.evaluate(SELECT, "a")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    bar(page).wait_for(state="attached")
    other = context.new_page()
    other.goto(site)
    other.bring_to_front()
    other.evaluate(SELECT, "last")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    bar(other).wait_for(state="attached")
    until(lambda: bar(page).count() == 0, what="two pages were being read")
    other.close()


def test_a_page_that_is_left_stops_the_voice(page, site):
    page.evaluate(SELECT, "a")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    bar(page).wait_for(state="attached")
    page.goto(site + "?again")
    page.evaluate(SELECT, "last")
    assert ask("/integrations/speak", {"app": APP})["taken"], "the extension did not recover"


def listen(page):
    words = []
    bar(page).wait_for(state="attached")
    while bar(page).count():
        word = page.evaluate(PAINTED)["calliope-word"]
        if word and word not in words[-1:]:
            words.append(word)
    return " ".join(words)


def test_a_frame_with_no_language_of_its_own(page):
    frame = page.frame(url="**/frame.html")
    frame.evaluate(SELECT, "inner")
    frame.evaluate("focus()")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    assert listen(frame) == "Hello there"
    assert bar(page).count() == 0


def test_a_modal_dialog_can_be_stopped(page):
    page.evaluate("document.getElementById('dialog').showModal()")
    page.evaluate(SELECT, "asked")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    shot(page, "dialog")
    page.get_by_role("button", name="Stop").click(timeout=3000)
    until(lambda: bar(page).count() == 0)


def test_ruby_is_not_said_twice(page):
    page.evaluate(SELECT, "ruby")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    assert "かんじ" not in listen(page)


def test_a_page_that_changes_under_the_voice(page):
    page.evaluate(SELECT, "a")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    until(lambda: page.evaluate(PAINTED)["calliope-word"])
    page.evaluate("document.getElementById('a').innerHTML = '<p>Something else.</p>'"
                  if page.evaluate("!window.trustedTypes") else
                  "document.getElementById('a').replaceChildren('Something else.')")
    time.sleep(1.5)
    assert bar(page).count() == 1, "the reading ended"
    assert page.evaluate(PAINTED) == {"calliope-sentence": "", "calliope-word": ""}
    ask("/integrations/stop", {})


def test_it_gives_way_to_the_person_who_scrolls(page):
    page.evaluate("""() => { const r = document.createRange(); r.setStart(document.getElementById('a'), 0);
      r.setEnd(document.getElementById('last'), 1); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }""")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    until(lambda: page.evaluate(PAINTED)["calliope-word"])
    page.keyboard.press("End")
    until(lambda: page.evaluate("scrollY") > 2000)
    time.sleep(1.5)
    assert page.evaluate("scrollY") > 2000, "it pulled the page back"
    ask("/integrations/stop", {})


def test_a_tall_block_is_followed_by_the_word(page):
    page.evaluate(SELECT, "tall")
    page.evaluate("scrollTo(0, 0)")
    assert ask("/integrations/speak", {"app": APP})["taken"]
    time.sleep(1)
    top = page.evaluate("[...CSS.highlights.get('calliope-sentence')][0].getBoundingClientRect().top")
    assert 0 < top < 720, top
    ask("/integrations/stop", {})


def test_a_web_page_can_ask_for_nothing(page):
    """Whatever a page tries, with CORS and without: nothing registers and nothing can be read."""
    page.goto("http://127.0.0.1:%d/open.html" % int(page.url.split(":")[2].split("/")[0]))
    got = page.evaluate("""async (url) => { const out = [];
      for (const mode of ['cors', 'no-cors']) for (const method of ['GET', 'POST'])
        out.push(await fetch(url + '/integrations/next?app=evil&client=x', { mode, method, signal: AbortSignal.timeout(1500) })
          .then((r) => r.type + r.status, () => 'refused'));
      new Image().src = url + '/integrations/next?app=evil&client=y';
      return out; }""", "http://127.0.0.1:47815")
    time.sleep(0.5)
    assert "evil" not in ask("/integrations")["apps"], got


def test_an_update_is_taken_up_by_itself(page, context, site):
    manifest = context.extension / "manifest.json"
    body = json.loads(manifest.read_text())
    body["version"] = "9.9.9"
    content = context.extension / "content.js"
    content.write_text(content.read_text() + "\ndocument.documentElement.dataset.updated = '';")
    manifest.write_text(json.dumps(body))

    def updated():
        page.evaluate(SELECT, "last")
        taken = ask("/integrations/speak", {"app": APP})["taken"]
        new = page.evaluate("'updated' in document.documentElement.dataset")
        if taken and not new:
            ask("/integrations/stop", {})
        return taken and new
    for _ in range(12):
        time.sleep(5)
        if updated():
            break
    else:
        raise AssertionError("the old one went on")
    assert listen(page) == "The last sentence of the page is here."
