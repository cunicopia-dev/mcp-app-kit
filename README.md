# mcp-app-kit

Build MCP Apps with Vite: interactive pages that Claude and ChatGPT render
inside the chat when your MCP server's tool runs.

- **A small bridge** (`window.McpApp`, about 18 KB unminified, no dependencies). It speaks
  the host's protocol, so your page never holds a token.
- **A local dev host.** It runs your page the way a real host does, with tool
  calls going to your real MCP server, so you don't have to reconnect a
  connector after every change. Before the server exists, mock tools answer.
- **Single-file builds.** `vite build` makes one HTML file with everything
  inlined, ready to serve as a `ui://` resource.
- **Views: any number of pages behind one server.** `registerViews()` registers
  one page and a fixed set of CRUD tools (`list_views`, `get_view`,
  `create_view`, `update_view`, `delete_view`, `show_view`). A view is data in
  a store, not a tool, so adding one is a `create_view` call or a new file: no
  new tool, client config entry or restart.
- **Server helpers** for `@modelcontextprotocol/sdk`: register a tool and the
  page it opens in one call, and declare what the page may reach.
- **Python server helpers** (`pip install mcp-app-kit`) for FastMCP servers
  built on the official `mcp` package. They write the same JSON as the
  TypeScript helpers, and a test checks that.
- **React hooks** in `mcp-app-kit/react`, and a React template.

The official [MCP Apps SDK](https://github.com/modelcontextprotocol/ext-apps)
covers the protocol in full. This kit is the smaller, opinionated path from
`npm init` to a page running in a chat. It grew out of a personal MCP server
whose apps run in Claude Desktop.

## Start

```bash
npx mcp-app-kit init my-app                    # or: --template react
cd my-app && npm install
npm run dev
```

Open the dev host URL it prints. The new app answers tool calls from mock
tools, so it works before you have a server. Point it at your MCP server in
`vite.config.ts`, either over HTTP or by starting it over stdio:

```ts
import mcpApp from 'mcp-app-kit/vite'

export default defineConfig({
  plugins: mcpApp({ server: { url: 'http://127.0.0.1:3001/mcp' } }),
  // or: mcpApp({ server: { command: 'node', args: ['server.js'] } })
})
```

## Views: many pages, one server

Use this when a server shows more than one page, or when the model should make
pages itself. Register once; manage pages as data.

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { fileViewStore, registerViews } from 'mcp-app-kit/server'

const server = new McpServer({ name: 'views', version: '1.0.0' })
registerViews(server, { store: fileViewStore('./views'), z })
```

| tool | does |
|---|---|
| `list_views` | Lists views: name, title, description. Read-only. |
| `get_view` | One view's HTML and metadata. Read-only. |
| `create_view` | Adds a view. Fails if the name is taken. |
| `update_view` | Changes the fields you pass; the rest stay. |
| `delete_view` | Removes a view. Marked destructive. |
| `show_view` | Opens a view with data. The only tool tied to the page. |

`show_view` opens one shell page (`ui://views/shell.html`). The shell loads the
named view (it comes with the result, so there is no second round trip),
mounts its HTML, runs its scripts and hands it the data:

```html
<main><h2 id="t"></h2><ul id="items"></ul></main>
<script>
  const t = document.getElementById('t'), items = document.getElementById('items')
  McpView.onData((d) => {                 // the data passed to show_view, now and on every later show
    t.textContent = d.title
    items.replaceChildren(...d.items.map((i) => McpApp.el('li', { text: i })))
  })
</script>
```

- **A view** is an HTML document or fragment. `window.McpApp` is there as on
  any page (call tools, `tell` the model), plus `window.McpView`:
  `onData(fn)`, `show(name, data)` to switch views, and `name`, `title`, `data`.
  Each script runs in its own block, so views can reuse names like `const el`.
- **Stores.** `fileViewStore(dir)` keeps `<name>.html` and `<name>.json` per
  view; a `.html` file dropped in by hand is a view too. `memoryViewStore(seed)`
  keeps them in memory. Any object with `list`, `get`, `put` and `delete` works
  (a database, an API).
- **Options.** `readOnly` registers only `list_views`, `get_view` and
  `show_view`. `prefix: 'notes_'` gives `notes_list_views` and so on, so two view
  sets can share a server. `csp` and `permissions` apply to every view.
- **Names** are lowercase letters, digits and dashes, which also keeps a file
  store inside its folder.

Try it with no project: `npx mcp-app-kit host -- node server.js` opens the dev
host on any MCP server and shows the pages its tools point at.
`examples/views` has a dice and a greeter view as files.

`registerAppTool` below is still there for a page with its own typed tool.

## The page

```ts
/// <reference types="mcp-app-kit/types" />

McpApp.init('dice', {
  // The result of the tool call that opened the app.
  result: (r) => show(McpApp.data(r)),
})

// Call your server's tools. Calls go through the host, as the signed-in user.
const roll = await McpApp.json('reroll', { sides: 20, count: 2 }, { timeoutMs: 10_000 })
```

| | |
|---|---|
| `call(tool, args, opts?)` | A tool call through the host. With `{ throwOnError, timeoutMs, signal }` it rejects with a typed `McpAppError` (`tool_error`, `timeout`, `aborted`, `host_error`, `unsupported`). |
| `json(tool, args)` | `call` that throws on a tool error and returns `structuredContent`, or parsed JSON text. |
| `tell(text)` | Tell the model what the user just did, so its next turn matches the screen. |
| `message(text)` | Post a message into the chat as the user. |
| `fullscreen()`, `inline()`, `openLink(url)`, `close()` | Ask the host. |
| `download(name, text, type?)`, `downloadFile(contents)` | Offer the user a file. |
| `listTools()`, `readResource(uri)`, `log(level, data)` | The server's tools and resources, and the host's log, through the host. |
| `result()`, `input()`, `host()` | The last tool result and input the host sent, and what the host said at `init` (name, capabilities). |
| `on(event, fn)` | `context`, `theme`, `displaymode`, `result`, `input`, `partial`, `cancelled`, `busy`, `visibility`, `teardown`, `error`. |
| `capabilities()`, `probe()` | What the device has, and what the host's sandbox actually lets work (WebAssembly, workers, WebGPU). |
| `el(tag, attrs, kids)` | A DOM builder that sets text, never markup, so data can't become HTML. |

The base stylesheet maps the host's theme variables to `--c-bg`, `--c-fg`,
`--c-accent` and friends, in light and dark.

## React

`mcp-app-kit/react` wraps the bridge in hooks. React is an optional peer
dependency; `npx mcp-app-kit init my-app --template react` sets it up.

```tsx
import { useCall, useHostTheme, useMcpApp, useToolResult } from 'mcp-app-kit/react'

function App() {
  const { ready, error } = useMcpApp('weather')          // the handshake, once per page
  const { data } = useToolResult<Forecast>()             // the result that opened the app
  const refresh = useCall<Forecast>('get_forecast')      // refresh.run(args), .data, .loading, .error
  const theme = useHostTheme()                           // 'light' | 'dark'

  if (!ready) return <p>{error ? error.message : 'Connecting…'}</p>
  const shown = refresh.data ?? data
  return <button disabled={refresh.loading} onClick={() => refresh.run({ city: shown?.city })}>Refresh</button>
}
```

| | |
|---|---|
| `useMcpApp(name)` | Starts the handshake (once, however many components call it) and returns `{ ready, error, context, app }`. |
| `useToolResult<T>()` | `{ result, data, input, partialInput, cancelled }` from the host. Works in components that mount late. |
| `useCall<T>(tool, opts?)` | `{ run, data, error, loading, reset }`. Only the latest run's answer is kept. |
| `useHostTheme()`, `useDisplayMode()`, `useHostContext()` | The host context, live. |

## The server

```ts
import { registerAppTool } from 'mcp-app-kit/server'

// The tool and the ui:// page it opens, in one call.
registerAppTool(server, {
  name: 'roll_dice',
  description: 'Roll some dice and show them to the user',
  inputSchema: { sides: z.number().default(6), count: z.number().default(2) },
  app: {
    uri: 'ui://dice/app.html',
    html: () => readFileSync('dist/index.html', 'utf8'),
    csp: { connectDomains: [] },                // nothing reachable unless listed
  },
  handler: async ({ sides, count }) => ({ content: [/* ... */], structuredContent: { /* ... */ } }),
})
```

Tools that share an app pass the same `app`; the page is registered once.
`visibility: ['app']` hides a tool from the model while the app can still call
it. The lower-level pieces are still there:

```ts
import { registerApp, uiMeta } from 'mcp-app-kit/server'

registerApp(server, { uri: 'ui://dice/app.html', name: 'Dice', html })
server.registerTool('roll_dice', { /* ... */ _meta: uiMeta('ui://dice/app.html') }, handler)
server.registerTool('reroll', { /* ... */ _meta: uiMeta(undefined, { visibility: ['app'] }) }, handler)
```

The app options also take `permissions` (`camera`, `microphone`,
`geolocation`, `clipboardWrite`), `domain` and `prefersBorder`. Each helper
writes the MCP Apps keys and the `openai/*` keys ChatGPT reads.
`uiCapability(clientCapabilities)` says whether the connected client renders
apps, so a tool can fall back to plain text.

Not using Vite? `withBridge(html)` puts the bridge into any page.

## Python servers

The page is still built with Vite and the bridge. Only the server is Python. The
`mcp-app-kit` package on PyPI has the same helpers as `mcp-app-kit/server`, for
FastMCP (mcp 1.26 or later) and `MCPServer` (mcp 2.x, FastMCP's new name). It
has no dependencies of its own.

```bash
uv add mcp mcp-app-kit        # or: pip install mcp mcp-app-kit
```

```python
from pathlib import Path
from mcp.server.fastmcp import FastMCP  # mcp 2.x: from mcp.server.mcpserver import MCPServer
from mcp_app_kit import register_app_tool, ui_meta

server = FastMCP("dice")

# The tool and the ui:// page it opens, in one call. The input schema comes from the signature.
@register_app_tool(
    server, "roll_dice", "Roll some dice and show them to the user",
    app={
        "uri": "ui://dice/app.html",
        "html": lambda: Path("dist/index.html").read_text(),  # re-read per request
        "csp": {"connect_domains": []},                       # nothing reachable unless listed
    },
)
def roll_dice(sides: int = 6, count: int = 2) -> dict: ...

# A helper only the app calls.
@server.tool(meta=ui_meta(visibility=["app"]))
def reroll(sides: int, count: int) -> dict: ...

server.run()
```

The names follow Python: `register_app`, `register_app_tool`, `ui_meta`,
`resource_meta`, `app_listing`, `app_contents`, `ui_capability`,
`with_bridge`. Option keys are snake_case (`connect_domains`,
`clipboard_write`, `prefers_border`). `register_app_tool` also takes
`handler=` in place of the decorator. The wheel carries the same `bridge.js`
and `base.css` as the npm package, for `with_bridge`.

Point the dev host at the Python server by starting it over stdio:

```ts
plugins: mcpApp({ server: { command: 'uv', args: ['run', 'server.py'] } }),
// or: { command: '.venv/bin/python', args: ['server.py'] }
// or over HTTP: server.run("streamable-http"), then { url: 'http://127.0.0.1:8000/mcp' }
```

[examples/dice-python](examples/dice-python/server.py) is the dice example's
server in Python. `npx vite --config examples/dice-python/vite.config.ts` runs
the dice page in the dev host with it.

## The dev host

`npx mcp-app-kit host -- <command>` (or `--url http://.../mcp`) opens it on
any MCP server, with no Vite project: it reads the `ui://` page the server's
tool points at, the way a host does, and runs it sandboxed. In a Vite project,
`mcpApp({ page: 'server' })` does the same.

- **Run a tool as the model would.** Pick a tool, give it arguments, and the
  dev host sends the input and the result to your page. It remembers the last
  arguments per tool, and **Save** keeps named presets. After a reload it sends
  the last run again, so the page isn't empty.
- **Tool calls, diagnostics and messages to the model** are logged. Errors,
  failed assets and CSP violations inside the frame show up here instead of
  disappearing.
- **Theme and fullscreen** switches send the same notifications a host does.
- **Strict sandbox** runs the built single file in an opaque-origin frame,
  exactly as hosts do. While it's on, the plugin rebuilds on save and the dev
  host reloads the frame. The default mode runs the live dev page instead, so
  hot reload and devtools work.

### Mock mode

Build the page before the server exists. Mock tools answer in the dev host;
everything else goes to `server`, if you set one.

```ts
mcpApp({
  mock: {
    tools: {
      get_forecast: { city: 'Oslo', high: 4, low: -2 },             // a fixture: the tool's data
      search: async ({ q }) => ({ hits: [`${q} one`, `${q} two`] }), // a function of the arguments
      broken: () => { throw new Error('upstream timeout') },        // becomes an isError result
    },
  },
})
```

An object becomes `structuredContent` and JSON text; a string becomes text; a
value with a `content` array is used as the whole tool result. A mock wins over
a server tool of the same name, so delete each mock as the real tool lands.

## Lessons built in

- **Measure the page as if the frame had no height.** A page that styles
  `html, body` as `height: 100%` measures exactly as tall as its frame and
  never grows past the first size. The bridge measures at `max-content`.
- **Measure on the next frame,** not inside the `ResizeObserver` callback, or
  browsers raise "ResizeObserver loop" warnings.
- **Only the parent may answer.** Messages from any other window are ignored,
  so another frame can't resolve your calls.
- **`probe()`, not feature tests.** A host's sandbox can block WebAssembly or
  workers that exist on paper.
- **Don't rely on `<form>` submit.** In a frame sandboxed without
  `allow-forms`, the browser never fires `submit`. Handle the button's click
  and the Enter key instead.

## Try the example

```bash
npm install
npm run example        # builds examples/dice and serves MCP at http://127.0.0.1:3001/mcp (PORT=... to change)
npx vite examples/dice # the dev host for it
npx vite --config examples/dice-python/vite.config.ts   # the same page, with the Python server (needs uv)
```

## Tests

```bash
npm test               # unit tests (node:test)
npm run test:browser   # Playwright, Chromium: the dice example (Node and Python servers) and the React template, dev and strict
npm run test:templates # pack, install the tarball, scaffold each template, typecheck and build

cd python && uv run pytest              # Python unit tests and the Python dice server
npm run build && node --test python/tests/parity.test.mjs   # Node and Python servers give the same JSON
```

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). If you build on
mcp-app-kit, keep the NOTICE with your copy.
