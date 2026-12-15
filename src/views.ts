/**
 * Views: many MCP App pages behind one server, one page and a fixed set of CRUD tools.
 *
 * A view is data (a name, some HTML and a little metadata) in a store, not a tool. The server
 * registers list_views, get_view, create_view, update_view, delete_view and show_view once,
 * plus one shell page. show_view opens the shell, which loads the named view and hands it the
 * data. Adding, changing or removing a view is a tool call: no new tool, server, client config
 * entry or restart.
 */
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { registerApp, uiMeta, withBridge, type AppCsp, type AppPermissions } from './server.js'

export interface ViewRecord {
  /** Lowercase letters, digits and dashes, starting with a letter or digit; at most 64. */
  name: string
  title?: string
  description?: string
  /** An HTML document or fragment. Its styles and scripts run inside the shell page. */
  html: string
  createdAt: string
  updatedAt: string
}
export type ViewSummary = Omit<ViewRecord, 'html'>

/** Where views live. Methods may be sync or async. */
export interface ViewStore {
  list(): ViewSummary[] | Promise<ViewSummary[]>
  get(name: string): ViewRecord | null | Promise<ViewRecord | null>
  put(view: ViewRecord): void | Promise<void>
  delete(name: string): boolean | Promise<boolean>
}

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/
/** Throws unless name is a valid view name (also what keeps file stores inside their folder). */
export function checkViewName(name: string): string {
  if (typeof name !== 'string' || !NAME.test(name)) throw new Error(`invalid view name "${name}": use lowercase letters, digits and dashes (1-64), starting with a letter or digit`)
  return name
}

const summary = ({ html: _html, ...rest }: ViewRecord): ViewSummary => rest
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

/** Views kept in memory, optionally seeded. Lost when the process exits. */
export function memoryViewStore(seed: Array<Pick<ViewRecord, 'name' | 'html'> & Partial<ViewRecord>> = []): ViewStore {
  const views = new Map<string, ViewRecord>()
  const now = new Date().toISOString()
  for (const v of seed) views.set(checkViewName(v.name), { createdAt: now, updatedAt: now, ...v })
  return {
    list: () => [...views.values()].map(summary).sort(byName),
    get: (name) => views.get(name) ?? null,
    put: (v) => { views.set(checkViewName(v.name), { ...v }) },
    delete: (name) => views.delete(name),
  }
}

/**
 * Views as files in a folder: <name>.html holds the page, <name>.json the title, description
 * and dates. A .html file dropped in by hand, with no .json, is a view too. Writes go to a
 * temporary file first, so a reader never sees half a view.
 */
export function fileViewStore(dir: string): ViewStore {
  const html = (n: string) => join(dir, `${checkViewName(n)}.html`)
  const meta = (n: string) => join(dir, `${checkViewName(n)}.json`)
  const write = (file: string, text: string) => { const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, text); renameSync(tmp, file) }
  const readMeta = (name: string): ViewSummary => {
    const st = statSync(html(name))
    const base: ViewSummary = { name, createdAt: st.birthtime.toISOString(), updatedAt: st.mtime.toISOString() }
    try { return { ...base, ...JSON.parse(readFileSync(meta(name), 'utf8')), name } } catch { return base }
  }
  return {
    list: () => existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5)).filter((n) => NAME.test(n)).map(readMeta).sort(byName)
      : [],
    get: (name) => {
      if (!NAME.test(name) || !existsSync(html(name))) return null
      return { ...readMeta(name), html: readFileSync(html(name), 'utf8') }
    },
    put: (v) => {
      mkdirSync(dir, { recursive: true })
      write(html(v.name), v.html)
      write(meta(v.name), JSON.stringify(summary(v), null, 2) + '\n')
    },
    delete: (name) => {
      if (!NAME.test(name) || !existsSync(html(name))) return false
      rmSync(html(name)); rmSync(meta(name), { force: true })
      return true
    },
  }
}

/** The zod module (import { z } from 'zod'), used for the tools' input schemas. */
export interface ZodLike {
  string(): any
  object(shape: Record<string, any>): any
  any(): any
  enum?: any
}

export interface ViewsOptions {
  store: ViewStore
  /** The zod you build your other tools with: registerViews(server, { store, z }). */
  z: ZodLike
  /** The shell page's URI. Default ui://views/shell.html. */
  uri?: string
  /** A short name hosts may show for the shell page. Default "Views". */
  name?: string
  /** Put before every tool name, so two view sets can share a server: prefix "notes_" gives notes_list_views. */
  prefix?: string
  /** Register only list_views, get_view and show_view. */
  readOnly?: boolean
  /** Origins every view may reach. Nothing is reachable unless it is listed. */
  csp?: AppCsp
  permissions?: AppPermissions
  prefersBorder?: boolean
  domain?: string
}

interface Registrar {
  registerTool(name: string, config: Record<string, any>, cb: (...a: any[]) => any): unknown
  registerResource(name: string, uri: string, metadata: Record<string, unknown>, read: (uri: URL) => Promise<any>): unknown
}

/** The result _meta key show_view puts the view in, so the shell needs no second round trip. */
export const VIEW_META = 'mcp-app-kit/view'

const VIEW_GUIDE = 'A view is an HTML document or fragment. Its <style> and <script> elements run in the view host page, ' +
  'where window.McpApp calls the server\'s tools and tells the model what the user did (McpApp.json(tool, args), McpApp.tell(text)), ' +
  'and window.McpView hands the view its data: McpView.onData(fn) calls fn with the data passed to show_view, now and on every later show; ' +
  'McpView.show(name, data) switches to another view. Use McpApp.el(tag, attrs, children) to build DOM from data safely. ' +
  'Inline everything: scripts, styles, images and fetches from other origins are blocked unless the server allows them. ' +
  'Don\'t rely on <form> submit; handle button clicks and the Enter key.'

/** The shell: one page that loads whichever view show_view names and runs it. */
export function viewShell(tools: { get: string }): string {
  const script = readFileSync(new URL('../bridge/view-shell.js', import.meta.url), 'utf8')
    .replace('__MCP_VIEW_TOOLS__', JSON.stringify({ get: tools.get }).replace(/</g, '\\u003c'))
  return withBridge(SHELL_HEAD + script + SHELL_TAIL)
}
// The document around the shell script. The Python package writes the same bytes.
const SHELL_HEAD = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>View</title>' +
  '<style>#mcp-view-status{padding:12px;color:var(--c-mute)}#mcp-view-status.bad{color:var(--c-bad)}</style></head>' +
  '<body><div id="mcp-view"><p id="mcp-view-status">Waiting for a view.</p></div><script>'
const SHELL_TAIL = '</script></body></html>'

const text = (t: string) => ({ content: [{ type: 'text' as const, text: t }] })
const fail = (t: string) => ({ ...text(t), isError: true })
const ok = (t: string, data: Record<string, unknown>) => ({ ...text(t), structuredContent: data })

/**
 * Register views on an McpServer: the shell page and the CRUD tools over the store.
 * Returns the tool names and the shell's URI.
 */
export function registerViews(server: Registrar, opts: ViewsOptions) {
  const { store, z } = opts
  const p = opts.prefix ?? ''
  if (p && !/^[a-zA-Z0-9_-]+$/.test(p)) throw new Error(`invalid prefix "${p}"`)
  const uri = opts.uri ?? 'ui://views/shell.html'
  const names = {
    list: `${p}list_views`, get: `${p}get_view`, create: `${p}create_view`,
    update: `${p}update_view`, delete: `${p}delete_view`, show: `${p}show_view`,
  }
  registerApp(server, {
    uri, name: opts.name ?? 'Views', description: 'Shows any view from the store',
    html: viewShell({ get: names.get }),
    csp: opts.csp, permissions: opts.permissions, prefersBorder: opts.prefersBorder, domain: opts.domain,
  })
  const nameArg = () => z.string().describe('The view\'s name: lowercase letters, digits and dashes')
  const missing = async (name: string) => {
    const all = (await store.list()).map((v) => v.name)
    return fail(`No view named "${name}". ${all.length ? `Views: ${all.join(', ')}.` : 'There are no views yet.'}`)
  }
  const guard = (fn: (a: any) => any) => async (a: any) => {
    try { return await fn(a) } catch (e: any) { return fail(String(e?.message ?? e)) }
  }

  server.registerTool(names.list, {
    title: 'List views',
    description: 'List the views that show_view can open, with their titles and descriptions.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, guard(async () => {
    const views = await store.list()
    return ok(views.length ? views.map((v) => `${v.name}${v.title ? ` (${v.title})` : ''}${v.description ? `: ${v.description}` : ''}`).join('\n') : 'No views yet.', { views })
  }))

  server.registerTool(names.get, {
    title: 'Get a view',
    description: 'Read one view: its HTML, title, description and dates.',
    inputSchema: { name: nameArg() },
    annotations: { readOnlyHint: true },
  }, guard(async ({ name }) => {
    const v = await store.get(name)
    return v ? ok(v.html, { ...v }) : missing(name)
  }))

  server.registerTool(names.show, {
    title: 'Show a view',
    description: `Show a view to the user, with data for it. ${names.list} says which views exist.`,
    inputSchema: {
      name: nameArg(),
      data: z.any().optional().describe('Anything JSON; the view receives it through McpView.onData'),
    },
    _meta: uiMeta(uri),
  }, guard(async ({ name, data }) => {
    const v = await store.get(name)
    if (!v) return missing(name)
    return {
      ...ok(`Showing the "${v.title ?? v.name}" view.`, { view: v.name, data: data ?? null }),
      _meta: { [VIEW_META]: { name: v.name, title: v.title, html: v.html, updatedAt: v.updatedAt } },
    }
  }))

  if (opts.readOnly) return { tools: names, uri }

  const fields = {
    title: z.string().optional().describe('A short title'),
    description: z.string().optional().describe('What the view shows and what data it expects'),
  }
  server.registerTool(names.create, {
    title: 'Create a view',
    description: `Create a view, then open it with ${names.show}. ${VIEW_GUIDE}`,
    inputSchema: { name: nameArg(), html: z.string().describe('The view\'s HTML'), ...fields },
  }, guard(async ({ name, html, title, description }) => {
    checkViewName(name)
    if (await store.get(name)) return fail(`A view named "${name}" already exists. Use ${names.update} to change it.`)
    const now = new Date().toISOString()
    const v: ViewRecord = { name, html, title, description, createdAt: now, updatedAt: now }
    await store.put(v)
    return ok(`Created view "${name}".`, summary(v))
  }))

  server.registerTool(names.update, {
    title: 'Update a view',
    description: `Change a view. Only the fields you pass change. ${VIEW_GUIDE}`,
    inputSchema: { name: nameArg(), html: z.string().optional().describe('The view\'s new HTML'), ...fields },
    annotations: { idempotentHint: true },
  }, guard(async ({ name, html, title, description }) => {
    const v = await store.get(name)
    if (!v) return missing(name)
    const next: ViewRecord = {
      ...v,
      ...(html !== undefined && { html }), ...(title !== undefined && { title }), ...(description !== undefined && { description }),
      updatedAt: new Date().toISOString(),
    }
    await store.put(next)
    return ok(`Updated view "${name}".`, summary(next))
  }))

  server.registerTool(names.delete, {
    title: 'Delete a view',
    description: 'Delete a view. This cannot be undone.',
    inputSchema: { name: nameArg() },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, guard(async ({ name }) => (await store.delete(name)) ? ok(`Deleted view "${name}".`, { name, deleted: true }) : missing(name)))

  return { tools: names, uri }
}
