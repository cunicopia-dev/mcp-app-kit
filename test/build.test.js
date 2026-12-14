import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { build } from 'vite'

test('vite build makes one self-contained page with the bridge and base CSS', async () => {
  const root = new URL('../examples/dice/', import.meta.url).pathname
  rmSync(root + 'dist', { recursive: true, force: true })
  await build({ root, configFile: root + 'vite.config.ts', logLevel: 'silent' })
  const html = readFileSync(root + 'dist/index.html', 'utf8')
  assert.match(html, /window\.McpApp/, 'bridge inlined')
  assert.match(html, /--c-accent/, 'base CSS inlined')
  assert.match(html, /\.die\b/, 'app CSS inlined')
  assert.doesNotMatch(html, /<script[^>]+src=/, 'no external scripts')
  assert.doesNotMatch(html, /<link[^>]+stylesheet/, 'no external stylesheets')
  assert.ok(html.indexOf('window.McpApp') < html.indexOf('McpApp.init'), 'bridge runs before the app')
})
