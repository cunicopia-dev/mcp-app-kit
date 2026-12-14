# mcp-app-kit

Build MCP Apps with Vite: interactive pages that Claude and ChatGPT render
inside the chat when your MCP server's tool runs.

- **A small bridge** (`window.McpApp`, about 15 KB unminified, no dependencies). It speaks
  the host's protocol, so your page never holds a token.
- **A local dev host.** It runs your page the way a real host does, with tool
  calls going to your real MCP server, so you don't have to reconnect a
  connector after every change.
- **Single-file builds.** `vite build` makes one HTML file with everything
  inlined, ready to serve as a `ui://` resource.
- **Server helpers** for `@modelcontextprotocol/sdk`: register the page, point
  a tool at it, and declare what the page may reach.

The official [MCP Apps SDK](https://github.com/modelcontextprotocol/ext-apps)
covers the protocol in full. This kit is the smaller, opinionated path from
`npm init` to a page running in a chat. It grew out of a personal MCP server
whose apps run in Claude Desktop.

## Start

```bash
npx mcp-app-kit init my-app
cd my-app && npm install
npm run dev
```

Open the dev host URL it prints. Point it at your MCP server in
`vite.config.ts`, either over HTTP or by starting it over stdio:

```ts
import mcpApp from 'mcp-app-kit/vite'

export default defineConfig({
  plugins: mcpApp({ server: { url: 'http://127.0.0.1:3001/mcp' } }),
  // or: mcpApp({ server: { command: 'node', args: ['server.js'] } })
})
```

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
| `fullscreen()`, `inline()`, `openLink(url)` | Ask the host. |
| `on(event, fn)` | `context`, `theme`, `displaymode`, `result`, `input`, `busy`, `visibility`, `teardown`, `error`. |
| `capabilities()`, `probe()` | What the device has, and what the host's sandbox actually lets work (WebAssembly, workers, WebGPU). |
| `el(tag, attrs, kids)` | A DOM builder that sets text, never markup, so data can't become HTML. |

The base stylesheet maps the host's theme variables to `--c-bg`, `--c-fg`,
`--c-accent` and friends, in light and dark.

## The server

```ts
import { registerApp, uiMeta } from 'mcp-app-kit/server'

registerApp(server, {
  uri: 'ui://dice/app.html',
  name: 'Dice',
  html: () => readFileSync('dist/index.html', 'utf8'),
  csp: { connectDomains: [] },                  // nothing reachable unless listed
})

server.registerTool('roll_dice', { /* ... */ _meta: uiMeta('ui://dice/app.html') }, handler)

// A tool only the app can call, hidden from the model:
server.registerTool('reroll', { /* ... */ _meta: uiMeta(undefined, { visibility: ['app'] }) }, handler)
```

Not using Vite? `withBridge(html)` puts the bridge into any page.

## The dev host

- **Run a tool as the model would.** Pick a tool, give it arguments, and the
  dev host sends the input and the result to your page.
- **Tool calls, diagnostics and messages to the model** are logged. Errors,
  failed assets and CSP violations inside the frame show up here instead of
  disappearing.
- **Theme and fullscreen** switches send the same notifications a host does.
- **Strict sandbox** runs your last build in an opaque-origin frame, exactly
  as hosts do. Keep `vite build --watch` running beside it. The default mode
  runs the live dev page instead, so hot reload and devtools work.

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

## Try the example

```bash
npm install
npm run example        # builds examples/dice and serves MCP at http://127.0.0.1:3001/mcp (PORT=... to change)
npx vite examples/dice # the dev host for it
```

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE). If you build on
mcp-app-kit, keep the NOTICE with your copy.
