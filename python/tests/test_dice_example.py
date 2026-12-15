"""The Python dice example, run as an MCP server over stdio with this interpreter.

Speaks raw JSON-RPC, so it does not depend on either mcp version's client API.
Needs the page built first: npx vite build examples/dice.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

from mcp_app_kit import APP_MIME

REPO = Path(__file__).resolve().parents[2]
SERVER = REPO / "examples" / "dice-python" / "server.py"
PAGE = REPO / "examples" / "dice" / "dist" / "index.html"

pytestmark = pytest.mark.skipif(not PAGE.is_file(), reason="build the page first: npx vite build examples/dice")


def test_the_dice_server_serves_the_app_and_rolls():
    proc = subprocess.Popen([sys.executable, str(SERVER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    ids = iter(range(1, 100))

    def send(method, params=None, notify=False):
        msg = {"jsonrpc": "2.0", "method": method, **({"params": params} if params is not None else {})}
        if not notify:
            msg["id"] = next(ids)
        proc.stdin.write(json.dumps(msg) + "\n")
        proc.stdin.flush()
        if notify:
            return None
        while True:
            reply = json.loads(proc.stdout.readline())
            if reply.get("id") == msg["id"]:
                assert "error" not in reply, reply
                return reply["result"]

    try:
        send("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "0"}})
        send("notifications/initialized", notify=True)

        tools = {t["name"]: t for t in send("tools/list")["tools"]}
        assert tools["roll_dice"]["_meta"]["ui"]["resourceUri"] == "ui://dice/app.html"
        assert tools["reroll"]["_meta"]["ui"]["visibility"] == ["app"]

        [c] = send("resources/read", {"uri": "ui://dice/app.html"})["contents"]
        assert c["mimeType"] == APP_MIME
        assert c["text"] == PAGE.read_text(encoding="utf-8")

        r = send("tools/call", {"name": "roll_dice", "arguments": {"sides": 6, "count": 3}})
        rolls = r["structuredContent"]["rolls"]
        assert len(rolls) == 3 and all(1 <= n <= 6 for n in rolls)
        assert r["structuredContent"]["total"] == sum(rolls)
    finally:
        proc.stdin.close()
        proc.wait(timeout=10)
