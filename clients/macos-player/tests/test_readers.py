"""The line between Calliope and the readers inside other applications (server.py, Readers)."""
import json
import os
import pathlib
import re
import threading
import time
import uuid

import pytest

from test_proxy import proxy  # noqa: F401  (a fixture)

ROOT = pathlib.Path(__file__).resolve().parent.parent
READERS = ROOT.parent / "in-app-readers"


def ask(local, path, body=None, **headers):
    status, _, answer = local.ask(path, body, headers=headers)
    return status, json.loads(answer)


def later(call, *arguments):
    out = []
    thread = threading.Thread(target=lambda: out.append(call(*arguments)), daemon=True)
    thread.start()
    return lambda: (thread.join(10), out[0])[1]


def connect(local, client, app="md.obsidian"):
    """A poll in the air, once the proxy has it."""
    poll = later(ask, local, f"/integrations/next?app={app}&client={client}")
    deadline = time.time() + 5
    while time.time() < deadline and not local.module.READERS.clients.get(client, {}).get("polling"):
        time.sleep(0.01)
    return poll


def test_an_application_with_no_reader_is_declined_at_once(proxy):
    local = proxy()
    began = time.time()
    assert ask(local, "/integrations/speak", {"app": "com.apple.Safari"}) == (200, {"taken": False})
    assert time.time() - began < 0.5


def test_a_reader_with_a_selection_takes_it(proxy):
    local = proxy()
    poll = connect(local, "one")
    assert ask(local, "/integrations")[1] == {"apps": ["md.obsidian"]}
    speak = later(ask, local, "/integrations/speak", {"app": "md.obsidian"})
    command = poll()[1]
    assert command["command"] == "speak"
    assert ask(local, "/integrations/answer", {"id": command["id"], "client": "one", "taken": True})[1] == {"go": True}
    assert speak()[1] == {"taken": True}


def test_a_reader_without_one_leaves_it_to_the_capsule(proxy):
    local = proxy()
    poll = connect(local, "one")
    speak = later(ask, local, "/integrations/speak", {"app": "md.obsidian"})
    number = poll()[1]["id"]
    assert ask(local, "/integrations/answer", {"id": number, "client": "one", "taken": False})[1] == {"go": False}
    assert speak()[1] == {"taken": False}


def test_an_answer_that_comes_too_late_does_not_speak(proxy):
    """Otherwise the capsule and the page would both read it."""
    local = proxy()
    local.module.ANSWER_SECONDS = 0.1
    poll = connect(local, "one")
    assert ask(local, "/integrations/speak", {"app": "md.obsidian"})[1] == {"taken": False}
    late = {"id": poll()[1]["id"], "client": "one", "taken": True}
    assert ask(local, "/integrations/answer", late)[1] == {"go": False}


def test_two_windows_and_only_one_of_them_speaks(proxy):
    local = proxy()
    first, second = connect(local, "one"), connect(local, "two")
    speak = later(ask, local, "/integrations/speak", {"app": "md.obsidian"})
    number = first()[1]["id"]
    second()
    assert ask(local, "/integrations/answer", {"id": number, "client": "two", "taken": True})[1] == {"go": True}
    assert ask(local, "/integrations/answer", {"id": number, "client": "one", "taken": True})[1] == {"go": False}
    assert speak()[1] == {"taken": True}


def test_a_reader_that_reconnects_is_asked_on_its_new_line(proxy):
    local = proxy()
    for _ in range(20):
        old = connect(local, "one")
        count = local.module.READERS.clients["one"]["poll"]
        new = later(ask, local, "/integrations/next?app=md.obsidian&client=one")
        while local.module.READERS.clients["one"]["poll"] == count:
            time.sleep(0.005)
        local.module.READERS.tell_to_stop()
        assert old()[1] == {} and new()[1] == {"command": "stop"}


def test_a_closed_browser_is_noticed(proxy):
    import http.client
    local = proxy()
    line = http.client.HTTPConnection(local.url[len("http://"):])
    line.request("GET", "/integrations/next?app=com.brave.Browser&client=gone")
    while not local.module.READERS.apps():
        time.sleep(0.01)
    line.close()
    began = time.time()
    assert ask(local, "/integrations/speak", {"app": "com.brave.Browser"})[1] == {"taken": False}
    assert time.time() - began < 0.5, "the capsule waited for a browser that is not there"
    assert ask(local, "/integrations")[1] == {"apps": []}


def test_one_that_starts_stops_the_others(proxy):
    local = proxy()
    first, second = connect(local, "one"), connect(local, "two", "com.brave.Browser")
    assert ask(local, "/integrations/started", {"client": "two"})[0] == 200
    assert first()[1] == {"command": "stop"}
    assert ask(local, "/integrations/stop", {})[1] == {"asked": True}
    assert second()[1] == {"command": "stop"}
    connect(local, "two", "com.brave.Browser")
    ask(local, "/integrations/finished", {"client": "two"})
    assert ask(local, "/integrations/stop", {})[1] == {"asked": False}, "it had finished"


def test_only_calliopes_own_extension_may_call_and_only_for_reading(proxy):
    local = proxy()
    ours = local.module.EXTENSION_ORIGIN
    assert ask(local, "/integrations", Origin=ours)[0] == 200
    assert ask(local, "/preferences", Origin=ours)[0] == 200
    for path in ("/status", "/glossaries", "/jobs"):
        assert ask(local, path, Origin=ours)[0] == 403, path
    for stranger in ("https://example.com", "chrome-extension://" + "a" * 32, "null"):
        for path in ("/integrations", "/preferences"):
            assert ask(local, path, Origin=stranger)[0] == 403, (stranger, path)


def test_switched_off_in_settings_the_capsule_reads_everything(proxy):
    local = proxy()
    domain = local.module.PREFERENCES_DOMAIN = f"com.gabrielbelli.calliope-readers-test.{uuid.uuid4()}"
    try:
        connect(local, "one")
        os.system(f"defaults write {domain} readInPlace -bool false")
        assert ask(local, "/integrations/speak", {"app": "md.obsidian"})[1] == {"taken": False}
        assert not local.module.READERS.clients["one"]["queue"], "the reader was asked all the same"
        os.system(f"defaults write {domain} readInPlace -bool true")
        speak = later(ask, local, "/integrations/speak", {"app": "md.obsidian"})
        answer = {"id": 1, "client": "one", "taken": True}
        deadline = time.time() + 1
        while time.time() < deadline and not ask(local, "/integrations/answer", answer)[1]["go"]:
            time.sleep(0.02)
        assert speak()[1] == {"taken": True}
    finally:
        os.system(f"defaults delete {domain} 2>/dev/null")
        (pathlib.Path.home() / f"Library/Preferences/{domain}.plist").unlink(missing_ok=True)


def test_a_page_without_an_origin_is_still_a_page(proxy):
    local = proxy()
    for headers in ({"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"}, {"Host": "evil.example:47815"}):
        assert ask(local, "/integrations/next?app=evil&client=x", **headers)[0] == 403, headers
    assert ask(local, "/jobs", **{"Sec-Fetch-Site": "cross-site"})[0] == 403
    assert ask(local, "/integrations")[1] == {"apps": []}


def test_the_speed_is_the_one_in_settings(proxy):
    local = proxy()
    local.module.PREFERENCES_DOMAIN = f"com.gabrielbelli.calliope-readers-test.{uuid.uuid4()}"
    try:
        assert ask(local, "/preferences", {"speed": 1.5})[1]["speed"] == 1.5
        assert ask(local, "/preferences", {"speed": 40})[0] == 400
        assert ask(local, "/preferences")[1]["speed"] == 1.5
    finally:
        os.system(f"defaults delete {local.module.PREFERENCES_DOMAIN} 2>/dev/null")
        (pathlib.Path.home() / f"Library/Preferences/{local.module.PREFERENCES_DOMAIN}.plist").unlink(missing_ok=True)


def test_the_extension_the_proxy_trusts_is_the_one_that_is_shipped():
    """The id is the hash of the key in the manifest, so the two can only drift by hand."""
    import base64
    import hashlib
    manifest = json.loads((READERS / "dist/browser/manifest.json").read_text())
    digest = hashlib.sha256(base64.b64decode(manifest["key"])).hexdigest()[:32]
    identifier = "".join(chr(ord("a") + int(digit, 16)) for digit in digest)
    assert f'"chrome-extension://{identifier}"' in (ROOT / "server/server.py").read_text()


@pytest.mark.parametrize("half", ("browser", "obsidian"))
def test_what_is_carried_in_the_app_is_whole(half):
    """dist/ is committed, so a file the manifest names and nobody built would ship missing."""
    folder = READERS / "dist" / half
    manifest = (folder / "manifest.json").read_text()
    named = set(re.findall(r'"([\w/]+\.(?:js|html|png))"', manifest)) | (
        {"content.js", "offscreen.html", "offscreen.js", "options.js"} if half == "browser" else {"main.js", "styles.css"})
    missing = [name for name in named if not (folder / name).exists()]
    assert not missing, missing
    assert manifest == (READERS / "src" / half / "manifest.json").read_text(), "run npm run build"
    for script in ("install.sh", "release.sh"):
        assert f"in-app-readers/dist/{half}" in (ROOT / script).read_text()
