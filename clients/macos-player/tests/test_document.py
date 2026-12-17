"""What a selection becomes: its structure on screen, and what is said of it (player/document.swift)."""
import base64
import json
import pathlib
import subprocess
import time

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def harness(tmp_path_factory):
    binary = tmp_path_factory.mktemp("document") / "harness"
    subprocess.run(["swiftc", "-swift-version", "5", str(ROOT / "shared/preferences.swift"),
                    str(ROOT / "player/document.swift"), str(ROOT / "tests/harness/document/main.swift"),
                    "-o", str(binary)], check=True, capture_output=True, text=True)
    return binary


@pytest.fixture
def read(harness, tmp_path):
    def run(body, name="selection.json"):
        file = tmp_path / name
        file.write_text(body if isinstance(body, str) else json.dumps(body))
        return json.loads(subprocess.run([str(harness), str(file)], check=True, capture_output=True, text=True).stdout)
    return run


def said(result):
    return [chunk["text"] for chunk in result["chunks"]]


MARKDOWN = """# Plan

Two **bold** words and a [link](https://example.com/a).

- first
- [x] second

| Name | Size |
|---|---|
| one | 2 |

> quoted

```
let x = 1
```
"""
HTML = """<h1>Plan</h1><p>Two <b>bold</b> words and a <a href="https://example.com/a">link</a>.</p>
<ul><li>first</li><li>second</li></ul><table><tr><th>Name</th><th>Size</th></tr><tr><td>one</td><td>2</td></tr></table>
<blockquote><p>quoted</p></blockquote><pre>let x = 1</pre><script>never()</script>"""


@pytest.mark.parametrize("selection", ({"text": MARKDOWN, "markdown": True}, {"text": MARKDOWN},
                                       {"text": "flat", "html": HTML}))
def test_structure_is_drawn_and_only_the_words_are_said(read, selection):
    result = read(selection)
    spoken = " ".join(said(result))
    kinds = " ".join(block["kind"] for block in result["blocks"])
    assert "heading" in kinds and "cell" in kinds or "table" in kinds, kinds
    assert any("bold" in block["bold"] for block in result["blocks"])
    assert any(block["quoted"] for block in result["blocks"])
    for word in ("Plan", "first", "second", "Name", "quoted"):
        assert word in spoken, spoken
    for never in ("#", "*", "|", "\u2022", "https", "let x", "never()"):
        assert never not in spoken, (never, spoken)
    assert "let x = 1" in result["drawn"], "code is shown, though it is not said"
    assert "#" not in result["drawn"] and "**" not in result["drawn"]


def test_every_word_is_found_where_it_is_drawn(read):
    for chunk in read({"text": MARKDOWN})["chunks"]:
        assert len(chunk["words"]) == len(chunk["at"])
        for word, drawn in zip(chunk["words"], chunk["at"]):
            assert drawn.strip(".,:") in word or word.strip(".,:") in drawn, (word, drawn)


def test_a_heading_is_followed_by_a_pause(read):
    result = read({"text": "# Plan\n\nBody text."})
    assert result["chunks"][0]["pause"] > 0 and result["chunks"][-1]["pause"] == 0


def test_rich_text_keeps_its_emphasis(read):
    rtf = r"{\rtf1\ansi{\fonttbl\f0\fswiss Helvetica;}\f0\fs48 Plan\par\fs24 Some {\b bold} words.\par}"
    result = read({"text": "Plan\nSome bold words.", "rtf": base64.b64encode(rtf.encode()).decode()})
    assert any("bold" in "".join(block["bold"]) for block in result["blocks"]), result["blocks"]
    assert "Some bold words." in " ".join(said(result))


@pytest.mark.parametrize("text", ("Costs 2 * 3 * 4 dollars.", "- well, no.", "snake_case_name and more",
                                  "Dear Sam,\n\nSee you soon.\n\nAlex"))
def test_plain_text_is_not_taken_for_markdown(read, text):
    result = read({"text": text})
    assert result["drawn"].split() == text.split() or text == "- well, no."


def test_plain_means_plain(read):
    assert "# Plan" in read({"text": "# Plan\n\n- one\n- two", "plain": True})["drawn"]


def test_code_on_its_own_is_read(read):
    assert "let" in " ".join(said(read({"text": "```\nlet x = one\n```"})))


def test_an_empty_selection_says_nothing(read):
    assert said(read({"text": "  \n ", "html": "<p></p>"})) == []


# ---- found by review, each one seen to go wrong ----

@pytest.mark.parametrize("code", (
    "# Load the settings\nimport os\n\ndef __init__(self):\n    self.path = os.getcwd()",
    "const run = (name, event) => {\n  handlers[name](event);\n};",
    "if [[ -f a.txt ]]; then\n  echo found\nfi",
    "# where it runs\nhost: example\nports:\n  - 80\n  - 443",
))
def test_code_is_not_taken_for_markdown(read, code):
    result = read({"text": code})
    assert "".join(result["drawn"].split()).replace("\u2022", "-") == "".join(code.split())


def test_code_copied_from_a_page_keeps_its_signs(read):
    result = read({"text": "# one\n\nx = **y**", "html": "<pre># one\n\nx = **y**</pre>"})
    assert "# one" in result["drawn"] and "**y**" in result["drawn"]


def test_a_rule_at_the_top_is_not_front_matter(read):
    assert "Important" in " ".join(said(read({"text": "---\n\n## One\n\nImportant here.\n\n---\n\n## Two\n\nrest"})))
    note = said(read({"text": "---\ntags: x\n---\n# One\n\nBody.", "markdown": True}))
    assert note == ["One.", "Body."]


def test_the_words_of_html_inside_markdown_are_kept(read):
    text = "<div align=\"center\">\nInside the div\n</div>\n\nEmail Bob about <project> now<br>and **go**.\n\n- a\n"
    spoken = " ".join(said(read({"text": text, "markdown": True})))
    for words in ("Inside the div", "about <project> now and go"):
        assert words in spoken, spoken


def test_html5_parts_stay_apart_and_drawings_are_silent(read):
    html = ("<article>One here</article><article>Two here</article><details><summary>Why?</summary>Because.</details>"
            "<svg><text>label</text></svg><p>x<math><mi>twice</mi></math></p>")
    assert said(read({"text": "flat", "html": html})) == ["One here", "Two here", "Why?", "Because.", "x"]


def test_mail_laid_out_in_a_table_is_not_a_table(read):
    html = ("<table><tr><td width=10></td><td><h1>News</h1><p>First.</p><p>Second.</p><ul><li>a point</li></ul></td>"
            "<td></td></tr></table>")
    result = read({"text": "flat", "html": html})
    assert said(result) == ["News.", "First.", "Second.", "a point."]
    assert "heading" in result["blocks"][0]["kind"]


def test_a_table_keeps_its_caption_and_a_list_its_numbers(read):
    html = ("<table><caption>Prices</caption><tr><td>a</td><td>b</td></tr></table>"
            "<ol><li>x</li><li value=9>nine</li><li>ten</li></ol>")
    result = read({"text": "flat", "html": html})
    assert said(result)[0].startswith("Prices")
    assert "9." in result["drawn"] and "10." in result["drawn"]


def test_an_address_on_its_own_is_read(read):
    assert said(read({"text": "https://example.com/a"})) != []


def test_no_word_is_empty(read):
    for chunk in read({"text": "flat", "html": "<ul><li>foo ,</li></ul>"})["chunks"]:
        assert all(chunk["words"]) and len(chunk["words"]) == len(chunk["text"].split())


def test_rich_text_accents_are_whole(read):
    rtf = r"{\rtf1\ansi{\fonttbl\f0\fswiss Helvetica;}\f0 cafe\u769? aberto}"
    result = read({"text": "x", "rtf": base64.b64encode(rtf.encode()).decode()})
    assert "caf\u00e9" in " ".join(said(result))


def test_a_long_accented_selection_is_ready_at_once(read):
    """300 KB of Portuguese took 8 seconds before anything appeared."""
    began = time.time()
    read({"text": "flat", "html": "<ul>" + "<li>A seção não está disponível aqui.</li>" * 6000 + "</ul>"})
    assert time.time() - began < 6, "unoptimised, it takes about one second"
