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
  /** Ask the host to draw a border around the frame. */
  prefersBorder?: boolean
}

/** The resource's _meta: the MCP Apps keys, plus the OpenAI Apps SDK spelling of the CSP for ChatGPT. */
export function resourceMeta(opts: Pick<AppOptions, 'csp' | 'prefersBorder'> = {}) {
  const csp = {
    connectDomains: opts.csp?.connectDomains ?? [],
    resourceDomains: opts.csp?.resourceDomains ?? [],
    frameDomains: opts.csp?.frameDomains ?? [],
  }
  return {
    ui: { prefersBorder: opts.prefersBorder ?? false, csp },
    'openai/widgetCSP': { connect_domains: csp.connectDomains, resource_domains: csp.resourceDomains, frame_domains: csp.frameDomains },
  }
}

/** The resources/list entry for the app. */
export function appListing(opts: AppOptions) {
  return { uri: opts.uri, name: opts.name, description: opts.description, mimeType: APP_MIME }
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
  server.registerResource(opts.name, opts.uri, { description: opts.description, mimeType: APP_MIME }, () => appContents(opts))
}

/**
 * A tool's _meta that tells the host to render the app with the tool's result.
 * visibility ['app'] hides a helper tool from the model while the app can still call it.
 */
export function uiMeta(resourceUri?: string, opts: { visibility?: ('model' | 'app')[] } = {}) {
  const ui: Record<string, unknown> = {}
  if (resourceUri) ui.resourceUri = resourceUri
  if (opts.visibility) ui.visibility = opts.visibility
  const meta: Record<string, unknown> = { ui }
  if (resourceUri) meta['openai/outputTemplate'] = resourceUri
  return meta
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
