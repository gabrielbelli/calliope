"""The real proxy (clients/macos-player/server/server.py) with a voice that says nothing, quickly.

Usage: proxy.py SERVER_PY PORT. Speech is silence, 0.3 s a word, with timings to match.
"""
import importlib.util
import json
import os
import struct
import sys

if len(sys.argv) > 1 and sys.argv[1] == "--engine":
    for line in sys.stdin.buffer:
        count = len(json.loads(line)["input"].split())
        pcm = struct.pack("<h", 0) * int(24000 * 0.3 * count)
        timings = [[i * 0.3, i * 0.3 + 0.25] for i in range(count)]
        sys.stdout.buffer.write(json.dumps({"ok": True, "bytes": len(pcm), "timings": timings}).encode() + b"\n" + pcm)
        sys.stdout.buffer.flush()
    sys.exit()

server_py, port = sys.argv[1:]
os.environ.update(CALLIOPE_PORT=port, CALLIOPE_IDLE_SECONDS="0")
spec = importlib.util.spec_from_file_location("calliope_proxy", server_py)
proxy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(proxy)
proxy.ENGINE.command = [sys.executable, os.path.abspath(__file__), "--engine"]
proxy.main([])
