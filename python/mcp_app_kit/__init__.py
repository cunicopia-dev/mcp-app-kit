"""Serve MCP Apps from a Python MCP server (FastMCP in mcp 1.x, MCPServer in mcp 2.x)."""

from .server import (
    APP_MIME,
    UI_EXTENSION,
    AppOptions,
    Csp,
    Html,
    Permissions,
    Visibility,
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

__version__ = "0.1.0"

__all__ = [
    "APP_MIME",
    "UI_EXTENSION",
    "AppOptions",
    "Csp",
    "Html",
    "Permissions",
    "Visibility",
    "app_contents",
    "app_listing",
    "base_css",
    "bridge_source",
    "register_app",
    "register_app_tool",
    "resource_meta",
    "ui_capability",
    "ui_meta",
    "with_bridge",
]
