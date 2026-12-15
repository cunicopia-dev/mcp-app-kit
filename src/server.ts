/**
 * Server side: serve an MCP App page as a ui:// resource and point tools at it.
 * Works with @modelcontextprotocol/sdk's McpServer, or any server through appResource().
 */
import { readFileSync } from 'node:fs'

/** The MIME type hosts look for on an MCP App resource. */
export const APP_MIME = 'text/html;profile=mcp-app'

/** Origins the page may reach. Nothing is reachable unless it is listed. */
export interface AppCsp {
  /** fetch / XHR / WebSocket targets. */
  connectDomains?: string[]
  /** Scripts, styles, images, fonts and media. */
  resourceDomains?: string[]
  /** Nested iframes. */
  frameDomains?: string[]
  /** Allowed <base href> targets. */
  baseUriDomains?: string[]
}

/** Browser features the page asks for. A host may refuse any of them. */
export interface AppPermissions {
  camera?: boolean
  microphone?: boolean
  geolocation?: boolean
  clipboardWrite?: boolean
}

export interface AppOptions {
  /** A ui:// URI, for example ui://dice/app.html. Tools point at it with uiMeta(). */
  uri: string
  /** A short name hosts may show. */
  name: string
  description?: string
  /** The page: a string, or a function (re-read per request, handy in development). */
  html: string | (() => string | Promise<string>)
  csp?: AppCsp
  permissions?: AppPermissions
  /** A dedicated origin for the page, where the host supports one. The format is host-specific. */
  domain?: string
  /** Ask the host to draw a border around the frame. */
  prefersBorder?: boolean
}

/** The resource's _meta: the MCP Apps keys, plus the OpenAI Apps SDK spelling for ChatGPT. */
export function resourceMeta(opts: Pick<AppOptions, 'csp' | 'prefersBorder' | 'permissions' | 'domain' | 'description'> = {}) {
  const csp: Required<AppCsp> = {
    connectDomains: opts.csp?.connectDomains ?? [],
    resourceDomains: opts.csp?.resourceDomains ?? [],
    frameDomains: opts.csp?.frameDomains ?? [],
    baseUriDomains: opts.csp?.baseUriDomains ?? [],
  }
  const ui: Record<string, unknown> = { prefersBorder: opts.prefersBorder ?? false, csp }
  // The spec spells a granted permission as an empty object.
  const perms = Object.entries(opts.permissions ?? {}).filter(([, on]) => on)
  if (perms.length) ui.permissions = Object.fromEntries(perms.map(([k]) => [k, {}]))
  if (opts.domain) ui.domain = opts.domain
  const meta: Record<string, unknown> = {
    ui,
    'openai/widgetCSP': { connect_domains: csp.connectDomains, resource_domains: csp.resourceDomains, frame_domains: csp.frameDomains },
    'openai/widgetPrefersBorder': opts.prefersBorder ?? false,
  }
  if (opts.domain) meta['openai/widgetDomain'] = opts.domain
  if (opts.description) meta['openai/widgetDescription'] = opts.description
  return meta
}

/** The resources/list entry for the app. */
export function appListing(opts: AppOptions) {
  return { uri: opts.uri, name: opts.name, description: opts.description, mimeType: APP_MIME, _meta: resourceMeta(opts) }
}

/** The resources/read result for the app. */
export async function appContents(opts: AppOptions) {
  const text = typeof opts.html === 'function' ? await opts.html() : opts.html
  return { contents: [{ uri: opts.uri, mimeType: APP_MIME, text, _meta: resourceMeta(opts) }] }
}

/** Minimal shape of McpServer.registerResource, so this package needs no SDK import. */
interface ResourceRegistrar {
  registerResource(name: string, uri: string, metadata: Record<string, unknown>, read: (uri: URL) => Promise<any>): unknown
}

/** Register the app's page on an McpServer. */
export function registerApp(server: ResourceRegistrar, opts: AppOptions): void {
  server.registerResource(opts.name, opts.uri, { description: opts.description, mimeType: APP_MIME, _meta: resourceMeta(opts) }, () => appContents(opts))
}

export type Visibility = 'model' | 'app'

/**
 * A tool's _meta that tells the host to render the app with the tool's result.
 * visibility ['app'] hides a helper tool from the model while the app can still call it.
 */
export function uiMeta(resourceUri?: string, opts: { visibility?: Visibility[] } = {}) {
  const ui: Record<string, unknown> = {}
  if (resourceUri) ui.resourceUri = resourceUri
  if (opts.visibility) ui.visibility = opts.visibility
  const meta: Record<string, unknown> = { ui }
  if (resourceUri) {
    // The flat key came first in the spec. Hosts still read it, and the official SDK writes both.
    meta['ui/resourceUri'] = resourceUri
    meta['openai/outputTemplate'] = resourceUri
  }
  if (opts.visibility) {
    if (opts.visibility.includes('app')) meta['openai/widgetAccessible'] = true
    if (!opts.visibility.includes('model')) meta['openai/visibility'] = 'private'
  }
  return meta
}

/** The shape of a tool's arguments, inferred from a zod raw shape (zod 3 and 4 both carry _output). */
export type ArgsOf<S> = S extends Record<string, unknown> ? { [K in keyof S]: S[K] extends { _output: infer O } ? O : unknown } : Record<string, unknown>

export interface AppToolOptions<S extends Record<string, unknown> | undefined> {
  name: string
  title?: string
  description?: string
  /** A zod raw shape, as McpServer.registerTool takes it. */
  inputSchema?: S
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
  /** Who may call the tool. Default: both the model and the app. */
  visibility?: Visibility[]
  /** Extra tool _meta, merged over what this sets. */
  _meta?: Record<string, unknown>
  /** The page the host renders with the result. name defaults to the tool's name. Two tools may share one app. */
  app: Omit<AppOptions, 'name'> & { name?: string }
  handler: (args: ArgsOf<S>, extra: any) => any
}

/** Minimal shape of McpServer.registerTool. */
interface ToolRegistrar {
  registerTool(name: string, config: Record<string, any>, cb: (...a: any[]) => any): unknown
}

const registered = new WeakMap<object, Set<string>>()

/**
 * Register a tool and the app it opens in one call: the ui:// resource (once per server and
 * URI, so tools can share an app) and the tool with its _meta.ui. Returns what registerTool returns.
 */
export function registerAppTool<S extends Record<string, unknown> | undefined = undefined>(
  server: ToolRegistrar & ResourceRegistrar, opts: AppToolOptions<S>,
): any {
  const seen = registered.get(server) ?? new Set<string>()
  registered.set(server, seen)
  if (!seen.has(opts.app.uri)) {
    registerApp(server, { ...opts.app, name: opts.app.name ?? opts.name })
    seen.add(opts.app.uri)
  }
  const config: Record<string, unknown> = {
    _meta: { ...uiMeta(opts.app.uri, { visibility: opts.visibility }), ...opts._meta },
  }
  for (const k of ['title', 'description', 'inputSchema', 'outputSchema', 'annotations'] as const) {
    if (opts[k] !== undefined) config[k] = opts[k]
  }
  return server.registerTool(opts.name, config, opts.handler as (...a: any[]) => any)
}

/** The extension id clients use to say they render MCP Apps. */
export const UI_EXTENSION = 'io.modelcontextprotocol/ui'

/**
 * Whether the connected client said it renders MCP Apps, from its initialize capabilities
 * (server.server.getClientCapabilities() on an McpServer). Returns the extension's settings, or undefined.
 * A tool can fall back to a text-only answer when this is undefined.
 */
export function uiCapability(clientCapabilities: Record<string, any> | null | undefined): { mimeTypes?: string[] } | undefined {
  return clientCapabilities?.extensions?.[UI_EXTENSION]
}

const asset = (f: string) => readFileSync(new URL(`../bridge/${f}`, import.meta.url), 'utf8')

/** The bridge script (window.McpApp), for pages you build without the Vite plugin. */
export const bridgeSource = () => asset('bridge.js')
/** The base stylesheet: host theme variables with fallbacks, light and dark. */
export const baseCss = () => asset('base.css')

/**
 * Put the bridge and base CSS into a page you wrote by hand. A full document gets them at
 * the top of <head>; a fragment is wrapped in a document.
 */
export function withBridge(html: string, opts: { css?: boolean } = {}): string {
  const head = (opts.css === false ? '' : `<style>${baseCss()}</style>`) + `<script>${bridgeSource()}</script>`
  const m = /<head(\s[^>]*)?>/i.exec(html)
  if (m) return html.slice(0, m.index + m[0].length) + head + html.slice(m.index + m[0].length)
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}</head><body>${html}</body></html>`
}

export { registerViews, fileViewStore, memoryViewStore, checkViewName, viewShell, VIEW_META } from './views.js'
export type { ViewRecord, ViewSummary, ViewStore, ViewsOptions, ZodLike } from './views.js'
