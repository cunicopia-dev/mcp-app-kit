#!/usr/bin/env node
// mcp-app-kit init <dir> [--template vanilla|react]: scaffold an MCP App page from a template.
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const TEMPLATES = ['vanilla', 'react']
const usage = `usage: mcp-app-kit init <dir> [--template ${TEMPLATES.join('|')}]
       mcp-app-kit host [--port <n>] -- <command> [args...]
       mcp-app-kit host [--port <n>] --url <http://.../mcp>

  init  Creates an MCP App page (Vite + TypeScript) in <dir>. Default template: vanilla.
  host  Opens the dev host on an MCP server, with no project: it shows the ui:// pages the
        server's tools point at (registerViews() included). Needs vite installed.`

if (process.argv[2] === 'host') await host(process.argv.slice(3))

let parsed
try {
  parsed = parseArgs({ allowPositionals: true, options: { template: { type: 'string', short: 't', default: 'vanilla' }, help: { type: 'boolean', short: 'h' } } })
} catch (e) { console.error(`error: ${e.message}\n\n${usage}`); process.exit(1) }
const [cmd, dir] = parsed.positionals
const template = parsed.values.template
if (parsed.values.help || cmd !== 'init' || !dir) {
  console.log(usage)
  process.exit(parsed.values.help || !cmd ? 0 : 1)
}
if (!TEMPLATES.includes(template)) { console.error(`error: unknown template "${template}" (one of: ${TEMPLATES.join(', ')})`); process.exit(1) }
const dest = resolve(dir)
if (existsSync(dest) && readdirSync(dest).length) { console.error(`error: ${dest} is not empty`); process.exit(1) }
const name = basename(dest).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'mcp-app'
const src = fileURLToPath(new URL(`../templates/${template}`, import.meta.url))
cpSync(src, dest, { recursive: true, filter: (p) => !/[\\/](node_modules|dist)([\\/]|$)/.test(p.slice(src.length)) })
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f)
  if (statSync(p).isDirectory()) return walk(p)
  writeFileSync(p, readFileSync(p, 'utf8').replaceAll('{{name}}', name))
})
walk(dest)
console.log(`Created ${name} (${template}) in ${dest}\n\n  cd ${dir}\n  npm install\n  npm run dev\n`)

// mcp-app-kit host: the dev host on any MCP server, pages read from the server itself.
async function host(argv) {
  const dash = argv.indexOf('--')
  const own = dash < 0 ? argv : argv.slice(0, dash)
  const cmd = dash < 0 ? [] : argv.slice(dash + 1)
  let o
  try {
    o = parseArgs({ args: own, options: { port: { type: 'string', default: '5173' }, url: { type: 'string' }, help: { type: 'boolean', short: 'h' } } }).values
  } catch (e) { console.error(`error: ${e.message}\n\n${usage}`); process.exit(1) }
  if (o.help || (!o.url && !cmd.length)) { console.log(usage); process.exit(o.help ? 0 : 1) }
  let vite
  try { vite = await import('vite') } catch { console.error('error: mcp-app-kit host needs vite: npm i -D vite'); process.exit(1) }
  const { default: mcpApp } = await import('../dist/vite.js')
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const server = o.url ? { url: o.url } : { command: cmd[0], args: cmd.slice(1), cwd: process.cwd() }
  const dev = await vite.createServer({
    root: mkdtempSync(join(tmpdir(), 'mcp-app-kit-host-')), configFile: false, logLevel: 'warn',
    plugins: mcpApp({ server, page: 'server', singleFile: false }),
    server: { host: '127.0.0.1', port: Number(o.port) },
  })
  await dev.listen()
  const url = `${dev.resolvedUrls.local[0]}__mcp/host`
  console.log(`mcp-app-kit dev host: ${url}\n  server: ${o.url ?? cmd.join(' ')}\n  Ctrl-C to stop`)
  const stop = () => dev.close().then(() => process.exit(0))
  process.on('SIGINT', stop); process.on('SIGTERM', stop)
  await new Promise(() => {})
}
