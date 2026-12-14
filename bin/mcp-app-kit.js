#!/usr/bin/env node
// mcp-app-kit init <dir> [--template vanilla|react]: scaffold an MCP App page from a template.
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const TEMPLATES = ['vanilla', 'react']
const usage = `usage: mcp-app-kit init <dir> [--template ${TEMPLATES.join('|')}]

  Creates an MCP App page (Vite + TypeScript) in <dir>. Default template: vanilla.`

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
