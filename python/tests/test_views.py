"""register_views, through a real MCP server over stdio (raw JSON-RPC, so it does not depend on
either mcp version's client API): the tools, the shell page and the CRUD round trip."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from mcp_app_kit import APP_MIME, VIEW_META, check_view_name

SERVER = Path(__file__).parent / "fixtures" / "views_server.py"


class Rpc:
    def __init__(self, mode="memory"):
        self.proc = subprocess.Popen([sys.executable, str(SERVER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     text=True, env={**os.environ, "MCP_VIEWS": mode})
        self.ids = iter(range(1, 10_000))
        self.send("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "0"}})
        self.send("notifications/initialized", notify=True)

    def send(self, method, params=None, notify=False):
        msg = {"jsonrpc": "2.0", "method": method, **({"params": params} if params is not None else {})}
        if not notify:
            msg["id"] = next(self.ids)
        self.proc.stdin.write(json.dumps(msg) + "\n")
        self.proc.stdin.flush()
        if notify:
            return None
        while True:
            reply = json.loads(self.proc.stdout.readline())
            if reply.get("id") == msg["id"]:
                assert "error" not in reply, reply
                return reply["result"]

    def call(self, tool, **args):
        return self.send("tools/call", {"name": tool, "arguments": args})

    def close(self):
        self.proc.stdin.close()
        self.proc.wait(timeout=10)


@pytest.fixture
def rpc():
    opened = []

    def open_(mode="memory"):
        r = Rpc(mode)
        opened.append(r)
        return r

    yield open_
    for r in opened:
        r.close()


def text(r):
    return r["content"][0]["text"]


def test_one_shell_page_and_six_crud_tools_only_show_view_opens_the_page(rpc):
    s = rpc()
    tools = {t["name"]: t for t in s.send("tools/list")["tools"]}
    assert sorted(tools) == ["create_view", "delete_view", "get_view", "list_views", "show_view", "update_view"]
    assert [n for n, t in tools.items() if (t.get("_meta") or {}).get("ui", {}).get("resourceUri")] == ["show_view"]
    assert tools["show_view"]["_meta"]["ui"]["resourceUri"] == "ui://views/shell.html"
    assert tools["delete_view"]["annotations"]["destructiveHint"] is True
    assert tools["list_views"]["annotations"]["readOnlyHint"] is True
    assert set(tools["create_view"]["inputSchema"]["required"]) == {"name", "html"}
    [res] = s.send("resources/list")["resources"]
    assert res["uri"] == "ui://views/shell.html" and res["mimeType"] == APP_MIME
    page = s.send("resources/read", {"uri": res["uri"]})["contents"][0]["text"]
    assert "window.McpApp" in page and "window.McpView" in page and '"get":"get_view"' in page


def test_create_list_get_update_show_delete(rpc):
    s = rpc()
    assert "No views yet" in text(s.call("list_views"))
    made = s.call("create_view", name="dice", html="<p>v1</p>", title="Dice", description="Rolls dice")
    assert not made.get("isError")
    assert made["structuredContent"]["name"] == "dice" and "html" not in made["structuredContent"]
    dup = s.call("create_view", name="dice", html="x")
    assert dup["isError"] and "update_view" in text(dup)
    lst = s.call("list_views")
    assert [v["name"] for v in lst["structuredContent"]["views"]] == ["dice"]
    assert "dice (Dice): Rolls dice" in text(lst)
    assert s.call("get_view", name="dice")["structuredContent"]["html"] == "<p>v1</p>"
    up = s.call("update_view", name="dice", html="<p>v2</p>")
    assert up["structuredContent"]["title"] == "Dice", "fields not passed are kept"
    assert s.call("get_view", name="dice")["structuredContent"]["html"] == "<p>v2</p>"
    shown = s.call("show_view", name="dice", data={"sides": 20, "count": 3})
    assert shown["structuredContent"] == {"view": "dice", "data": {"sides": 20, "count": 3}}
    assert shown["_meta"][VIEW_META]["html"] == "<p>v2</p>"
    assert "<p>" not in text(shown)
    assert s.call("delete_view", name="dice")["structuredContent"]["deleted"] is True
    assert s.call("show_view", name="dice")["isError"]


def test_a_missing_view_names_the_ones_that_exist(rpc):
    s = rpc("seeded")
    for tool in ["get_view", "show_view", "update_view", "delete_view"]:
        r = s.call(tool, name="nope")
        assert r["isError"], tool
        assert 'No view named "nope". Views: a, b.' in text(r), tool


def test_view_names_are_checked(rpc):
    assert check_view_name("my-view-2") == "my-view-2"
    for bad in ["", "../x", "a/b", "A", "-x", "x" * 65, "a.html"]:
        with pytest.raises(ValueError):
            check_view_name(bad)
    r = rpc().call("create_view", name="../escape", html="x")
    assert r["isError"] and "invalid view name" in text(r)


def test_read_only_registers_list_get_show(rpc):
    assert sorted(t["name"] for t in rpc("readonly").send("tools/list")["tools"]) == ["get_view", "list_views", "show_view"]


def test_bad_prefix_is_refused():
    from mcp_app_kit import memory_view_store, register_views

    class Fake:
        def resource(self, *a, **k):
            return lambda fn: fn

        def add_tool(self, *a, **k):
            pass

    with pytest.raises(ValueError):
        register_views(Fake(), store=memory_view_store(), prefix="bad prefix")


def test_file_store(tmp_path, rpc):
    d = tmp_path / "store"
    s = rpc(f"file:{d}")
    assert s.call("list_views")["structuredContent"]["views"] == []
    s.call("create_view", name="chart", html="<svg></svg>", title="Chart")
    assert (d / "chart.html").read_text() == "<svg></svg>"
    assert json.loads((d / "chart.json").read_text())["title"] == "Chart"
    (d / "by-hand.html").write_text("<p>hi</p>")
    (d / "Not-A-View.html").write_text("ignored")
    assert [v["name"] for v in s.call("list_views")["structuredContent"]["views"]] == ["by-hand", "chart"]
    assert s.call("show_view", name="by-hand")["_meta"][VIEW_META]["html"] == "<p>hi</p>"
    s.call("update_view", name="chart", title="Chart 2")
    assert (d / "chart.html").read_text() == "<svg></svg>"
    s.call("delete_view", name="chart")
    assert not (d / "chart.html").exists() and not (d / "chart.json").exists()
