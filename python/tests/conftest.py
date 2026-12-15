from __future__ import annotations

import pytest

try:  # mcp 2.x
    from mcp.server.mcpserver import MCPServer as Server
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as Server


@pytest.fixture
def server():
    return Server("test")


def dump(model):
    return model.model_dump(by_alias=True, exclude_none=True, mode="json")
