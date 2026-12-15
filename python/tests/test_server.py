from __future__ import annotations

import pytest

from conftest import dump
from mcp_app_kit import (
    APP_MIME,
    app_contents,
    app_listing,
    base_css,
    bridge_source,
    register_app,
    register_app_tool,
    resource_meta,
    ui_capability,
    ui_meta,
    with_bridge,
)


async def test_register_app_serves_the_page_as_an_mcp_app_resource(server):
    register_app(server, uri="ui://t/app.html", name="T", html="<p>hi</p>", csp={"connect_domains": ["https://api.example.com"]})
    [listed] = await server.list_resources()
    r = dump(listed)
    assert r["uri"] == "ui://t/app.html"
    assert r["mimeType"] == APP_MIME
    assert r["_meta"]["ui"]["csp"]["connectDomains"] == ["https://api.example.com"]
    [c] = list(await server.read_resource("ui://t/app.html"))
    assert c.mime_type == "text/html;profile=mcp-app"
    assert c.content == "<p>hi</p>"
    assert c.meta["ui"]["csp"]["connectDomains"] == ["https://api.example.com"]
    assert c.meta["openai/widgetCSP"]["connect_domains"] == ["https://api.example.com"]


async def test_html_can_be_a_function_read_per_request(server):
    n = 0

    def page():
        nonlocal n
        n += 1
        return f"v{n}"

    register_app(server, uri="ui://t/app.html", name="T", html=page)
    assert [c.content for c in await server.read_resource("ui://t/app.html")] == ["v1"]
    assert [c.content for c in await server.read_resource("ui://t/app.html")] == ["v2"]


async def test_html_can_be_async():
    async def page():
        return "async page"

    r = await app_contents(uri="ui://t", name="t", html=page)
    assert r["contents"][0]["text"] == "async page"
    assert r["contents"][0]["mimeType"] == APP_MIME


async def test_html_must_be_text():
    with pytest.raises(TypeError):
        await app_contents(uri="ui://t", html=lambda: b"bytes")


def test_ui_meta_points_a_tool_at_the_app_and_can_hide_a_tool_from_the_model():
    assert ui_meta("ui://t/app.html") == {
        "ui": {"resourceUri": "ui://t/app.html"},
        "ui/resourceUri": "ui://t/app.html",
        "openai/outputTemplate": "ui://t/app.html",
    }
    assert ui_meta(visibility=["app"]) == {
        "ui": {"visibility": ["app"]},
        "openai/widgetAccessible": True,
        "openai/visibility": "private",
    }
    assert ui_meta("ui://t", visibility=["model", "app"])["ui"] == {"resourceUri": "ui://t", "visibility": ["model", "app"]}
    assert "openai/visibility" not in ui_meta("ui://t", visibility=["model", "app"])
    assert ui_meta() == {"ui": {}}


def test_an_empty_csp_allows_nothing():
    m = resource_meta()
    assert m["ui"]["csp"] == {"connectDomains": [], "resourceDomains": [], "frameDomains": [], "baseUriDomains": []}
    assert "permissions" not in m["ui"]
    assert m["openai/widgetCSP"] == {"connect_domains": [], "resource_domains": [], "frame_domains": []}
    assert m["openai/widgetPrefersBorder"] is False


def test_unknown_csp_keys_are_an_error():
    with pytest.raises(TypeError, match="connectDomains"):
        resource_meta(csp={"connectDomains": ["https://x"]})


def test_permissions_use_the_spec_spelling_and_domain_passes_through():
    m = resource_meta(
        permissions={"camera": True, "microphone": False, "clipboard_write": True},
        domain="x.example.com",
        prefers_border=True,
        description="An app",
    )
    assert m["ui"]["permissions"] == {"camera": {}, "clipboardWrite": {}}
    assert m["ui"]["domain"] == "x.example.com"
    assert m["ui"]["prefersBorder"] is True
    assert m["openai/widgetPrefersBorder"] is True
    assert m["openai/widgetDomain"] == "x.example.com"
    assert m["openai/widgetDescription"] == "An app"


def test_app_listing():
    assert app_listing(uri="ui://t", name="T") == {"uri": "ui://t", "name": "T", "mimeType": APP_MIME, "_meta": resource_meta()}
    assert app_listing(uri="ui://t", name="T", description="d")["description"] == "d"
    assert app_listing(uri="ui://t", name="T", description="d")["_meta"]["openai/widgetDescription"] == "d"


async def test_register_app_tool_registers_the_page_once_and_the_tool_with_meta_ui(server):
    app = {"uri": "ui://t/app.html", "html": "<p>app</p>", "csp": {"resource_domains": ["https://cdn.example.com"]}}

    def show(n: int) -> str:
        return str(n * 2)

    assert register_app_tool(server, "show", "Show it", app=app, handler=show) is show

    # The decorator form, on the same app: the page is not registered a second time.
    @register_app_tool(server, "refresh", visibility=["app"], app=app, meta={"extra": 1})
    def refresh() -> str:
        return "ok"

    tools = {t.name: dump(t) for t in await server.list_tools()}
    assert tools["show"]["_meta"] == ui_meta("ui://t/app.html")
    assert tools["show"]["description"] == "Show it"
    assert tools["show"]["inputSchema"]["properties"]["n"]["type"] == "integer"
    assert tools["refresh"]["_meta"] == {**ui_meta("ui://t/app.html", visibility=["app"]), "extra": 1}

    [resource] = await server.list_resources()
    assert dump(resource)["name"] == "show"  # the app's name defaults to the first tool's
    assert dump(resource)["_meta"]["ui"]["csp"]["resourceDomains"] == ["https://cdn.example.com"]
    [c] = list(await server.read_resource("ui://t/app.html"))
    assert c.content == "<p>app</p>"


async def test_register_app_tool_calls_the_handler(server):
    register_app_tool(server, "double", app={"uri": "ui://t", "html": "x"}, handler=lambda n: n * 2)
    result = await server.call_tool("double", {"n": 21})
    blocks = getattr(result, "content", None) or (result[0] if isinstance(result, tuple) else result)
    assert blocks[0].text == "42"


def test_ui_capability():
    assert ui_capability(None) is None
    assert ui_capability({}) is None
    caps = {"extensions": {"io.modelcontextprotocol/ui": {"mimeTypes": [APP_MIME]}}}
    assert ui_capability(caps) == {"mimeTypes": [APP_MIME]}

    class Caps:  # a pydantic model's surface
        def model_dump(self, **_):
            return caps

    assert ui_capability(Caps()) == {"mimeTypes": [APP_MIME]}


def test_with_bridge_puts_the_bridge_and_base_css_in_head():
    out = with_bridge('<!doctype html><html><head lang="en"><title>x</title></head><body>hi</body></html>')
    assert out.startswith('<!doctype html><html><head lang="en"><style>')
    assert "window.McpApp" in out
    assert out.index("<script>") < out.index("<title>")
    assert "<style>" not in with_bridge("<html><head></head></html>", css=False)


def test_with_bridge_wraps_a_fragment():
    out = with_bridge("<p>hi</p>")
    assert out.startswith("<!doctype html><html><head><meta charset=\"utf-8\">")
    assert out.endswith("<body><p>hi</p></body></html>")
    # <header> is not <head>.
    assert with_bridge("<header>x</header>").startswith("<!doctype html>")


def test_assets_are_the_repository_bridge_files():
    assert "McpApp" in bridge_source()
    assert "--color-background" in base_css() or ":root" in base_css()
