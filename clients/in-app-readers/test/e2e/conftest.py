import subprocess
import sys

import pytest
from playwright.sync_api import sync_playwright

from common import HERE, PORT, SERVER, ask, until


@pytest.fixture(scope="session")
def proxy():
    process = subprocess.Popen([sys.executable, str(HERE / "proxy.py"), str(SERVER), str(PORT)])

    def up():
        try:
            return ask("/integrations")
        except OSError:
            return None
    until(up)
    yield process
    process.terminate()
    process.wait(10)


@pytest.fixture(scope="session")
def playwright():
    with sync_playwright() as playwright:
        yield playwright
