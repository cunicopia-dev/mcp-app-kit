# /// script
# requires-python = ">=3.10"
# dependencies = ["mcp>=1.26", "mcp-app-kit"]
#
# [tool.uv.sources]
# mcp-app-kit = { path = "../../python", editable = true }
# ///
"""The dice example's server, in Python: the same tools as examples/dice/server.ts.

It serves the page that `vite build examples/dice` writes to examples/dice/dist.

    uv run examples/dice-python/server.py     speaks stdio, which is what the dev host starts

With the PyPI package instead of this checkout: pip install mcp mcp-app-kit, then run it with python.
"""

import json
import random
from pathlib import Path
from typing import Annotated

from pydantic import Field

try:  # mcp 2.x renamed FastMCP to MCPServer
    from mcp.server.mcpserver import MCPServer as FastMCP
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP
from mcp.types import CallToolResult, TextContent

from mcp_app_kit import register_app_tool, ui_meta

APP = "ui://dice/app.html"
PAGE = Path(__file__).resolve().parent.parent / "dice" / "dist" / "index.html"

server = FastMCP("dice")

Sides = Annotated[int, Field(ge=2, le=100)]
Count = Annotated[int, Field(ge=1, le=20)]


def roll(sides: int, count: int) -> dict:
    rolls = [random.randint(1, sides) for _ in range(count)]
    return {"sides": sides, "rolls": rolls, "total": sum(rolls)}


# The model calls this; the host renders the app with the result. One call registers both
# the tool and the ui:// page it opens.
@register_app_tool(
    server,
    "roll_dice",
    "Roll some dice and show them to the user",
    app={
        "uri": APP,
        "name": "Dice",
        "description": "Roll dice and see the result",
        # Re-read per request, so a rebuild shows up without a restart.
        "html": lambda: PAGE.read_text(encoding="utf-8"),
    },
)
def roll_dice(sides: Sides = 6, count: Count = 2) -> CallToolResult:
    r = roll(sides, count)
    text = f"Rolled {', '.join(map(str, r['rolls']))} (total {r['total']})"
    return CallToolResult(content=[TextContent(type="text", text=text)], structuredContent=r)


# The app calls this to re-roll. Hidden from the model: it only makes sense on screen.
@server.tool(description="Re-roll from the app", meta=ui_meta(visibility=["app"]))
def reroll(sides: Sides, count: Count) -> CallToolResult:
    r = roll(sides, count)
    return CallToolResult(content=[TextContent(type="text", text=json.dumps(r))], structuredContent=r)


if __name__ == "__main__":
    server.run()
