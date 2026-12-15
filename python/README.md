# mcp-app-kit for Python

Serve MCP Apps from a Python MCP server. An MCP App is an interactive page that
Claude and ChatGPT render inside the chat when one of your tools runs.

This package is the server half. You build the page with the
[mcp-app-kit](https://github.com/cunicopia-dev/mcp-app-kit) npm package: Vite,
the `window.McpApp` bridge and a local dev host. This package serves the page
as a `ui://` resource and points your tools at it. It writes the same JSON as
the npm package's `mcp-app-kit/server`, and the repository tests that the two
match.

It works with the official `mcp` package: `FastMCP` in mcp 1.26 or later, and
`MCPServer` in mcp 2.x. It has no dependencies of its own.

## Install

```bash
uv add mcp mcp-app-kit        # or: pip install mcp mcp-app-kit
```

## Views: many pages, one server

Register once; manage pages as data. A view is HTML in a store, not a tool, so
adding one is a `create_view` call or a new file: no new tool, client config
entry or restart.

```python
from mcp.server.fastmcp import FastMCP  # mcp 2.x: from mcp.server.mcpserver import MCPServer
from mcp_app_kit import file_view_store, register_views

server = FastMCP("views")
register_views(server, store=file_view_store("./views"))
server.run()
```

That registers one page (`ui://views/shell.html`) and `list_views`,
`get_view`, `create_view`, `update_view`, `delete_view` and `show_view`. Only
`show_view` opens the page: it loads the named view and hands it the data
through `McpView.onData(fn)`. `memory_view_store(seed)` keeps views in memory,
and any object with `list`, `get`, `put` and `delete` (sync or async) is a
store. `prefix="notes_"`, `read_only=True`, `csp` and `permissions` work as in
the npm package, whose README describes views in full.

Try it in the dev host with no project: `npx mcp-app-kit host -- python server.py`.

## Use

```python
from pathlib import Path
from mcp.server.fastmcp import FastMCP  # mcp 2.x: from mcp.server.mcpserver import MCPServer
from mcp_app_kit import register_app_tool, ui_meta

server = FastMCP("dice")


# The tool and the ui:// page it opens, in one call.
@register_app_tool(
    server,
    "roll_dice",
    "Roll some dice and show them to the user",
    app={
        "uri": "ui://dice/app.html",
        "html": lambda: Path("dist/index.html").read_text(),  # re-read per request
        "csp": {"connect_domains": []},  # nothing reachable unless listed
    },
)
def roll_dice(sides: int = 6, count: int = 2) -> dict:
    ...


# A helper the app calls, hidden from the model.
@server.tool(meta=ui_meta(visibility=["app"]))
def reroll(sides: int, count: int) -> dict:
    ...


server.run()
```

Tools that share an app pass the same `app`. The page is registered once.
`visibility=["app"]` hides a tool from the model while the app can still call
it. `register_app_tool(..., handler=fn)` works without the decorator.

The lower-level pieces:

- `register_app(server, uri=, name=, html=, description=, csp=, permissions=, domain=, prefers_border=)`
  serves the page. `html` is a string, or a function (sync or async) called on
  every read.
- `ui_meta(resource_uri, visibility=)` is a tool's `_meta` that points at the page.
- `resource_meta(...)`, `app_listing(...)` and `app_contents(...)` build the
  resource's `_meta`, its `resources/list` entry and its `resources/read`
  result, for servers that answer those themselves.
- `ui_capability(capabilities)` says whether the client renders apps, so a tool
  can fall back to plain text.
- `with_bridge(html)` puts the bridge and base stylesheet into a page you wrote
  by hand. `bridge_source()` and `base_css()` return them.

`csp` takes `connect_domains`, `resource_domains`, `frame_domains` and
`base_uri_domains`. `permissions` takes `camera`, `microphone`, `geolocation`
and `clipboard_write`. Each helper writes the MCP Apps keys and the `openai/*`
keys ChatGPT reads.

## The dev host

The npm package's dev host runs your page with tool calls going to your
server. Start the Python server over stdio from `vite.config.ts`:

```ts
import mcpApp from 'mcp-app-kit/vite'

export default defineConfig({
  plugins: mcpApp({ server: { command: 'uv', args: ['run', 'server.py'] } }),
})
```

## License

Apache-2.0.
