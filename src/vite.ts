/**
 * Vite plugin for MCP App pages.
 *
 *   vite         your page with the bridge injected, plus a dev host at /__mcp/host that runs it
 *                the way Claude or ChatGPT does: sandboxed iframe, host protocol, theme and
 *                display mode switches, and tool calls forwarded to your real MCP server, or
 *                answered from mock tools before the server exists.
 *   vite build   one self-contained HTML file (JS, CSS and the bridge inlined), ready to serve
 *                as a ui:// resource with registerApp().
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, ResolvedConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { HOST_PAGE } from './host-page.js'

export type ServerTarget =
  | { url: string; headers?: Record<string, string> }
  | { command: string; args?: string[]; cwd?: string; env?: Record<string, string> }

/**
 * A mock tool: the data it returns (a fixture), or a function of the arguments that returns it.
 * A value with a content array is used as the whole tool result; anything else becomes
 * structuredContent (objects) and JSON text.
 */
export type MockTool = ((args: any) => unknown) | object | string | number | boolean | null

export interface McpAppOptions {
  /** The MCP server the dev host sends tool calls to. Optional when mock tools cover what the page calls. */
  server?: ServerTarget
  /**
   * Tools the dev host answers itself, so you can build the page before the server exists.
   * A mock tool wins over a server tool of the same name.
   */
  mock?: { tools: Record<string, MockTool> }
  /** In strict sandbox mode, rebuild the page on save (vite build --watch, in process). Default true. */
  strictWatch?: boolean
  /** Inject the base stylesheet (host theme variables, light and dark). Default true. */
  css?: boolean
  /** Inline everything into one HTML file on build. Default true. */
  singleFile?: boolean
  /**
   * Where the dev host gets the page. 'vite' (default): this project's page. 'server': the ui://
   * resource the server's tool points at, read over MCP the way a real host reads it, in a strict
   * sandbox. Use 'server' for pages the server makes itself, such as registerViews().
   */
  page?: 'vite' | 'server'
}

const asset = (f: string) => readFileSync(new URL(`../bridge/${f}`, import.meta.url), 'utf8')

/** Turn a mock's answer into a tool result. */
export function toToolResult(v: unknown): { content: { type: 'text'; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean } {
  if (v && typeof v === 'object' && Array.isArray((v as any).content)) return v as any
  if (typeof v === 'string') return { content: [{ type: 'text', text: v }] }
  const text = JSON.stringify(v ?? null)
  return v && typeof v === 'object' && !Array.isArray(v)
    ? { content: [{ type: 'text', text }], structuredContent: v as Record<string, unknown> }
    : { content: [{ type: 'text', text }] }
}

async function callMock(tool: MockTool, args: Record<string, unknown>) {
  try {
    return toToolResult(typeof tool === 'function' ? await tool(args) : tool)
  } catch (e: any) {
    // A mock that throws is a tool error, the way a server's failing tool is.
    return { content: [{ type: 'text' as const, text: String(e?.message ?? e) }], isError: true }
  }
}

type Client = { callTool(p: { name: string; arguments?: Record<string, unknown> }): Promise<unknown>; listTools(): Promise<{ tools: any[] }>; readResource(p: { uri: string }): Promise<{ contents: { text?: string }[] }>; close(): Promise<void> }

async function connect(target: ServerTarget): Promise<Client> {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const client = new Client({ name: 'mcp-app-kit-dev-host', version: '0.2.0' })
  if ('url' in target) {
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
    await client.connect(new StreamableHTTPClientTransport(new URL(target.url), { requestInit: { headers: target.headers } }))
  } else {
    const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
    await client.connect(new StdioClientTransport({ command: target.command, args: target.args, cwd: target.cwd, env: target.env ? { ...process.env as Record<string, string>, ...target.env } : undefined }))
  }
  return client as unknown as Client
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((res, rej) => { let b = ''; req.on('data', c => { b += c }); req.on('end', () => res(b)); req.on('error', rej) })
}
function plain(res: ServerResponse) {
  res.setHeader('content-type', 'text/plain; charset=utf-8')
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('content-security-policy', 'sandbox')
  res.setHeader('cache-control', 'no-store')
}
function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

export default function mcpApp(opts: McpAppOptions = {}): Plugin[] {
  let client: Promise<Client> | null = null
  const mocks = opts.mock?.tools ?? {}
  const mockNames = Object.keys(mocks)
  const getClient = () => {
    if (!opts.server) return Promise.reject(new Error('no MCP server configured: pass mcpApp({ server: { url } }) or { command } in vite.config, or add the tool to mock.tools'))
    client ??= connect(opts.server).catch((e) => { client = null; throw e })
    return client
  }
  const describe = () => {
    const srv = !opts.server ? '' : 'url' in opts.server ? opts.server.url : [opts.server.command, ...(opts.server.args ?? [])].join(' ')
    const mock = mockNames.length ? `${mockNames.length} mock tool${mockNames.length === 1 ? '' : 's'}` : ''
    return [srv, mock].filter(Boolean).join(' + ') || 'no server'
  }
  const callTool = async (name: string, args: Record<string, unknown>) => {
    if (Object.hasOwn(mocks, name)) return callMock(mocks[name], args)
    if (!opts.server) return { content: [{ type: 'text' as const, text: `no mock for "${name}" and no server: add it to mock.tools in vite.config, or set server` }], isError: true }
    return (await getClient()).callTool({ name, arguments: args })
  }

  // Strict mode runs the built page. While a dev host is in strict mode, keep that build fresh
  // with an in-process build watcher, started on first use and stopped with the dev server.
  let watcher: { close(): Promise<void> | void } | null = null
  let firstBuild: Promise<void> | null = null
  let lastBuildError: string | null = null
  let builds = 0
  const buildListeners = new Set<ServerResponse>()
  const startWatch = (): Promise<void> => {
    if (firstBuild) return firstBuild
    firstBuild = new Promise<void>((resolveFirst) => {
      import('vite').then(async ({ build }) => {
        const w: any = await build({
          root: config.root,
          configFile: config.configFile ?? false,
          // NODE_ENV stays as the dev server set it, so libraries like React keep their dev warnings here.
          mode: 'production',
          logLevel: 'warn',
          clearScreen: false,
          build: { watch: {} },
          // With no config file the page's plugins were passed inline, and the build can't see
          // them; this plugin is the one the page needs.
          ...(config.configFile ? {} : { plugins: mcpApp({ ...opts, strictWatch: false }) }),
        })
        watcher = w
        w.on('event', (e: any) => {
          if (e.code === 'BUNDLE_END') e.result?.close?.()
          if (e.code === 'END' || e.code === 'ERROR') {
            lastBuildError = e.code === 'ERROR' ? String(e.error?.message ?? e.error) : null
            if (!lastBuildError) builds++
            resolveFirst()
            for (const res of buildListeners) res.write(`data: ${JSON.stringify({ ok: !lastBuildError, error: lastBuildError, n: builds })}\n\n`)
          }
        })
      }).catch((e) => { lastBuildError = String(e?.message ?? e); resolveFirst() })
    })
    return firstBuild
  }

  let config: ResolvedConfig
  const stop = () => {
    client?.then(c => c.close()).catch(() => {})
    client = null
    for (const res of buildListeners) res.end()
    buildListeners.clear()
    const w = watcher
    watcher = null
    firstBuild = null
    Promise.resolve(w?.close()).catch(() => {})
  }
  const plugin: Plugin = {
    name: 'mcp-app-kit',
    configResolved(c) { config = c },
    // Vite calls this when the dev server closes, too.
    closeBundle() { if (config?.command === 'serve') stop() },
    transformIndexHtml() {
      return [
        ...(opts.css === false ? [] : [{ tag: 'style', children: asset('base.css'), injectTo: 'head-prepend' as const }]),
        { tag: 'script', children: asset('bridge.js'), injectTo: 'head-prepend' as const },
      ]
    },
    configureServer(server) {
      server.middlewares.use('/__mcp/host', (_req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(opts.page === 'server' ? HOST_PAGE.replace("pageMode='vite'", "pageMode='server'") : HOST_PAGE) })
      // Strict mode runs the built page in an opaque-origin frame, as real hosts do. The dev
      // server can't serve modules to an opaque origin without opening CORS to every sandboxed
      // frame on the web, so strict mode uses a build, which the watcher keeps current.
      server.middlewares.use('/__mcp/built', async (_req, res) => {
        if (opts.strictWatch !== false) await startWatch()
        const file = resolve(config.root, config.build.outDir, 'index.html')
        if (lastBuildError) { res.statusCode = 500; return res.end(`build failed: ${lastBuildError}`) }
        if (!existsSync(file)) { res.statusCode = 404; return res.end('no build yet: run vite build (or vite build --watch)') }
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.setHeader('x-build', String(builds))
        res.end(readFileSync(file))
      })
      // Server-sent events: one per finished rebuild, so the dev host reloads the strict frame.
      server.middlewares.use('/__mcp/build-events', (req, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
        res.write(': watching\n\n')
        buildListeners.add(res)
        req.on('close', () => buildListeners.delete(res))
        if (opts.strictWatch !== false) startWatch()
      })
      server.middlewares.use('/__mcp/info', async (_req, res) => {
        const mockTools = mockNames.map((name) => ({ name, ui: null, mock: true }))
        const page = opts.page ?? 'vite'
        if (!opts.server) return json(res, 200, { server: describe(), page, tools: mockTools })
        try {
          const tools = (await (await getClient()).listTools()).tools
            .filter((t: any) => !Object.hasOwn(mocks, t.name))
            .map((t: any) => ({ name: t.name, ui: t._meta?.ui ?? null, inputSchema: t.inputSchema ?? null }))
          json(res, 200, { server: describe(), page, tools: [...mockTools, ...tools] })
        } catch (e: any) { json(res, 200, { server: describe(), page, tools: mockTools, error: e.message }) }
      })
      // The page a tool points at, read from the server as a host reads it (page: 'server').
      server.middlewares.use('/__mcp/resource', async (req, res) => {
        const uri = new URL(req.url ?? '', 'http://x').searchParams.get('uri') ?? ''
        try {
          const read = await (await getClient()).readResource({ uri })
          const text = read.contents?.[0]?.text
          if (typeof text !== 'string') throw new Error(`${uri} has no text contents`)
          // Text, never a document: the dev host puts it in a sandboxed srcdoc frame. Served as
          // HTML, opening this URL would run the server's page on the dev origin, next to /__mcp/call.
          plain(res)
          res.end(text)
        } catch (e: any) { plain(res); res.statusCode = 502; res.end(`could not read ${uri}: ${e.message}`) }
      })
      server.middlewares.use('/__mcp/call', async (req, res) => {
        try {
          const { name, arguments: args } = JSON.parse(await readBody(req))
          json(res, 200, await callTool(name, args ?? {}))
        } catch (e: any) {
          json(res, 502, { message: `tool call failed (${describe()}): ${e.message}` })
        }
      })
      server.httpServer?.once('listening', () => {
        setTimeout(() => {
          const a = server.httpServer!.address()
          const base = server.resolvedUrls?.local[0] ?? `http://localhost:${typeof a === 'object' && a ? a.port : 5173}/`
          server.config.logger.info(`\n  mcp-app-kit dev host: ${base}__mcp/host   (tools: ${describe()})\n`)
        }, 50)
      })
      server.httpServer?.once('close', stop)
    },
  }
  return opts.singleFile === false ? [plugin] : [plugin, viteSingleFile({ removeViteModuleLoader: true }) as Plugin]
}

export { mcpApp }
