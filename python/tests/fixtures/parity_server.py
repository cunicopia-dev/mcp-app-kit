"""The parity app in Python: the twin of parity_server.mjs, built with the Python helpers."""

try:  # mcp 2.x
    from mcp.server.mcpserver import MCPServer as Server
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as Server

from mcp_app_kit import memory_view_store, register_app, register_app_tool, register_views, ui_meta, with_bridge

server = Server("parity")

register_app(server, uri="ui://parity/plain.html", name="Plain", html="<p>plain</p>")


async def full() -> str:
    return with_bridge("<p>full</p>")


register_app(
    server,
    uri="ui://parity/full.html",
    name="Full",
    description="Every resource option",
    html=full,
    csp={
        "connect_domains": ["https://api.example.com"],
        "resource_domains": ["https://cdn.example.com"],
        "frame_domains": ["https://embed.example.com"],
        "base_uri_domains": ["https://base.example.com"],
    },
    permissions={"camera": True, "geolocation": False, "clipboard_write": True},
    domain="parity.example.com",
    prefers_border=True,
)

shared = {
    "uri": "ui://parity/shared.html",
    "name": "Shared",
    "html": with_bridge("<!doctype html><html><head><title>s</title></head><body>s</body></html>", css=False),
}


@register_app_tool(server, "show", "Show it", app=shared)
def show() -> str:
    return "shown"


@register_app_tool(server, "refresh", "Refresh it", visibility=["app"], meta={"x/extra": 1}, app=shared)
def refresh() -> None:
    return None


@register_app_tool(server, "model_only", title="Model only", visibility=["model"], app={"uri": "ui://parity/own.html", "html": "<p>own</p>"})
def model_only() -> None:
    return None


@server.tool(description="A helper for the app", meta=ui_meta(visibility=["app"]))
def helper() -> None:
    return None


# Views: the shell page and CRUD tools, with a prefix and their own URI.
register_views(server, store=memory_view_store(), prefix="v_", uri="ui://parity/views.html", csp={"connect_domains": ["https://api.example.com"]})


if __name__ == "__main__":
    server.run()
