/**
 * Vite plugin for MCP App pages.
 *
 *   vite         your page with the bridge injected, plus a dev host at /__mcp/host that runs it
 *                the way Claude or ChatGPT does: sandboxed iframe, host protocol, theme and
 *                display mode switches, and tool calls forwarded to your real MCP server.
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

export interface McpAppOptions {
  /** The MCP server the dev host sends tool calls to. Without one, calls fail with a clear message. */
  server?: ServerTarget
  /** Inject the base stylesheet (host theme variables, light and dark). Default true. */
  css?: boolean
  /** Inline everything into one HTML file on build. Default true. */
  singleFile?: boolean
}

const asset = (f: string) => readFileSync(new URL(`../bridge/${f}`, import.meta.url), 'utf8')

type Client = { callTool(p: { name: string; arguments?: Record<string, unknown> }): Promise<unknown>; listTools(): Promise<{ tools: any[] }>; close(): Promise<void> }

async function connect(target: ServerTarget): Promise<Client> {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const client = new Client({ name: 'mcp-app-kit-dev-host', version: '0.1.0' })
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
function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

export default function mcpApp(opts: McpAppOptions = {}): Plugin[] {
  let client: Promise<Client> | null = null
  const getClient = () => {
    if (!opts.server) return Promise.reject(new Error('no MCP server configured: pass mcpApp({ server: { url } }) or { command } in vite.config'))
    client ??= connect(opts.server).catch((e) => { client = null; throw e })
    return client
  }
  const describe = () => !opts.server ? 'no server' : 'url' in opts.server ? opts.server.url : [opts.server.command, ...(opts.server.args ?? [])].join(' ')

  let config: ResolvedConfig
  const plugin: Plugin = {
    name: 'mcp-app-kit',
    configResolved(c) { config = c },
    transformIndexHtml() {
      return [
        ...(opts.css === false ? [] : [{ tag: 'style', children: asset('base.css'), injectTo: 'head-prepend' as const }]),
        { tag: 'script', children: asset('bridge.js'), injectTo: 'head-prepend' as const },
      ]
    },
    configureServer(server) {
      server.middlewares.use('/__mcp/host', (_req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(HOST_PAGE) })
      // Strict mode runs the built page in an opaque-origin frame, as real hosts do. The dev
      // server can't serve modules to an opaque origin without opening CORS to every sandboxed
      // frame on the web, so strict mode uses the last `vite build` (keep `vite build --watch` running).
      server.middlewares.use('/__mcp/built', (_req, res) => {
        const file = resolve(config.root, config.build.outDir, 'index.html')
        if (!existsSync(file)) { res.statusCode = 404; return res.end('no build yet: run vite build (or vite build --watch)') }
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.end(readFileSync(file))
      })
      server.middlewares.use('/__mcp/info', async (_req, res) => {
        try {
          const tools = (await (await getClient()).listTools()).tools.map((t: any) => ({ name: t.name, ui: t._meta?.ui ?? null }))
          json(res, 200, { server: describe(), tools })
        } catch (e: any) { json(res, 200, { server: describe(), tools: [], error: e.message }) }
      })
      server.middlewares.use('/__mcp/call', async (req, res) => {
        try {
          const { name, arguments: args } = JSON.parse(await readBody(req))
          json(res, 200, await (await getClient()).callTool({ name, arguments: args ?? {} }))
        } catch (e: any) {
          json(res, 502, { message: `tool call failed (${describe()}): ${e.message}` })
        }
      })
      server.httpServer?.once('listening', () => {
        const a = server.httpServer!.address()
        const port = typeof a === 'object' && a ? a.port : 5173
        setTimeout(() => server.config.logger.info(`\n  mcp-app-kit dev host: http://localhost:${port}/__mcp/host   (tools: ${describe()})\n`), 50)
      })
      server.httpServer?.once('close', () => { client?.then(c => c.close()).catch(() => {}) })
    },
  }
  return opts.singleFile === false ? [plugin] : [plugin, viteSingleFile({ removeViteModuleLoader: true }) as Plugin]
}

export { mcpApp }
