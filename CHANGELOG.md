# Changelog

## Python 0.1.0

The first release of the Python package (`pip install mcp-app-kit`, in
`python/`). It holds the server helpers for Python MCP servers: FastMCP in
mcp 1.26 or later, and `MCPServer` in mcp 2.x. The page side stays on npm.

- `register_app`, `register_app_tool` (registers the page once when tools share
  it; works as a decorator), `ui_meta`, `resource_meta`, `app_listing`,
  `app_contents`, `ui_capability`, `with_bridge`, `bridge_source`, `base_css`,
  `APP_MIME` and `UI_EXTENSION`. They write the same JSON as
  `mcp-app-kit/server` 0.2.0, the flat `ui/resourceUri` key and the `openai/*`
  keys included.
- The wheel carries `bridge/bridge.js` and `bridge/base.css` from the
  repository at build time. Nothing is copied into `python/`.
- A parity test runs the same app on the Node and Python helpers, reads both
  servers through MCP clients over stdio, and compares `resources/list`,
  `resources/read` and `tools/list`. CI runs it on Python 3.10 and 3.13 with
  mcp 1.x and 2.x.
- `examples/dice-python` is the dice example's server in Python. The browser
  tests run the dice page in the dev host against it, in dev mode and in strict
  mode.
- `publish-python.yml` publishes tags like `py-v0.1.0` to PyPI with trusted
  publishing.

## 0.2.0

### Protocol

Checked against the MCP Apps spec (protocol `2026-01-26`) and the official
`@modelcontextprotocol/ext-apps` 2.0.4. Method names, the `ui/initialize`
params, the MIME type `text/html;profile=mcp-app` and the protocol version
already matched. Fixed:

- Tools now also carry the flat `_meta["ui/resourceUri"]` key next to
  `_meta.ui.resourceUri`. Hosts are told to read both, and the official
  `registerAppTool` writes both.
- The CSP gains `baseUriDomains`.
- App resources take `permissions` (`camera`, `microphone`, `geolocation`,
  `clipboardWrite`, spelled as empty objects per the spec) and `domain`.
- The `resources/list` entry carries `_meta` too, not only `resources/read`.
- `uiMeta({ visibility })` also writes the OpenAI keys (`openai/widgetAccessible`,
  `openai/visibility`); resources write `openai/widgetPrefersBorder`,
  `openai/widgetDomain` and `openai/widgetDescription`.
- The bridge sends `ui/initialize` once, even if `init` is called again (it
  updates the handlers), and keeps the host's `hostInfo` and
  `hostCapabilities` (`McpApp.host()`).

Host features now wrapped:

- `ui/notifications/tool-input-partial` (handler `partial`, event `partial`)
  and `ui/notifications/tool-cancelled` (handler `cancelled`, event `cancelled`).
- `ui/download-file`: `downloadFile(contents)` and `download(name, text, type)`.
- `ui/notifications/request-teardown`: `close()`.
- `tools/list`, `resources/list`, `resources/read` and `notifications/message`
  through the host: `listTools()`, `listResources()`, `readResource(uri)`, `log(level, data)`.
- `tell(text, structured)` sends `structuredContent` with the model context.
- `safeAreaInsets` become `--safe-area-top|right|bottom|left` CSS variables.
- `result()`, `input()` and `partialInput()` return the last ones the host sent.

### Added

- `registerAppTool(server, { name, description, inputSchema, app, handler })`
  registers the tool and its `ui://` page in one call. Tools that share an app
  register the page once. `registerApp` and `uiMeta` stay.
- `uiCapability(clientCapabilities)`: whether the client renders MCP Apps.
- `mcp-app-kit/react`: `useMcpApp`, `useToolResult`, `useCall`,
  `useHostTheme`, `useDisplayMode`, `useHostContext`. React is an optional peer
  dependency.
- `mcp-app-kit init <dir> --template react`.
- Dev host mock mode: `mcpApp({ mock: { tools: { name: fixture | fn } } })`
  answers tool calls without a server. Both templates start in mock mode.
- Dev host argument presets per tool, kept in the browser, and the last
  arguments per tool. After the frame reloads, the dev host sends the last run again.
- Strict sandbox rebuilds on save (an in-process `vite build --watch`) and
  reloads the frame. No second terminal.
- The dev host answers `ui/download-file` (it downloads the file), `tools/list`,
  logging and teardown requests, and advertises its capabilities.
- Browser tests with Playwright (Chromium) in CI: the dice example in dev and
  strict mode (render, an app-to-server call, theme, frame height) and the
  React template in mock mode. CI also scaffolds both templates from the
  packed tarball, then typechecks and builds them.

### Fixed

- The dev host banner printed `localhost` when the server was bound to
  `127.0.0.1`.
- The tarball can't pick up a template's local `dist` or `node_modules`.

## 0.1.0

First release.
