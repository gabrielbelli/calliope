"""What both suites use: the proxy's address, waiting, and pictures when SHOTS names a folder."""
import json
import os
import pathlib
import time
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
SERVER = HERE.parent.parent.parent / "macos-player/server/server.py"
PORT = 47815


def ask(path, body=None):
    data = None if body is None else json.dumps(body).encode()
    with urllib.request.urlopen(f"http://127.0.0.1:{PORT}{path}", data=data, timeout=30) as answer:
        return json.loads(answer.read())


def until(check, seconds=15, what="it never happened"):
    deadline = time.time() + seconds
    while time.time() < deadline:
        found = check()
        if found:
            return found
        time.sleep(0.05)
    raise AssertionError(what)


def shot(page, name):
    if os.environ.get("SHOTS"):
        page.screenshot(path=f"{os.environ['SHOTS']}/{name}.png")
