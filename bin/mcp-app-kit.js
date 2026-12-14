#!/usr/bin/env node
// mcp-app-kit init <dir>: scaffold an MCP App page from the template.
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [cmd, dir] = process.argv.slice(2)
if (cmd !== 'init' || !dir) {
  console.log('usage: mcp-app-kit init <dir>\n\n  Creates an MCP App page (Vite + TypeScript) in <dir>.')
  process.exit(cmd ? 1 : 0)
}
const dest = resolve(dir)
if (existsSync(dest) && readdirSync(dest).length) { console.error(`error: ${dest} is not empty`); process.exit(1) }
const name = basename(dest).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'mcp-app'
cpSync(fileURLToPath(new URL('../templates/vanilla', import.meta.url)), dest, { recursive: true })
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = join(d, f)
  if (statSync(p).isDirectory()) return walk(p)
  writeFileSync(p, readFileSync(p, 'utf8').replaceAll('{{name}}', name))
})
walk(dest)
console.log(`Created ${name} in ${dest}\n\n  cd ${dir}\n  npm install\n  npm run dev\n`)
