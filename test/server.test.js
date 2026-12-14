import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { APP_MIME, registerApp, uiMeta, withBridge, appContents, resourceMeta } from '../dist/server.js'

async function pair(server) {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 't', version: '0' })
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}

test('registerApp serves the page as an MCP App resource', async () => {
  const server = new McpServer({ name: 's', version: '0' })
  registerApp(server, { uri: 'ui://t/app.html', name: 'T', html: '<p>hi</p>', csp: { connectDomains: ['https://api.example.com'] } })
  const client = await pair(server)
  const list = await client.listResources()
  assert.equal(list.resources[0].uri, 'ui://t/app.html')
  assert.equal(list.resources[0].mimeType, APP_MIME)
  const read = await client.readResource({ uri: 'ui://t/app.html' })
  const c = read.contents[0]
  assert.equal(c.mimeType, 'text/html;profile=mcp-app')
  assert.equal(c.text, '<p>hi</p>')
  assert.deepEqual(c._meta.ui.csp.connectDomains, ['https://api.example.com'])
  assert.deepEqual(c._meta['openai/widgetCSP'].connect_domains, ['https://api.example.com'])
})

test('html can be a function, read per request', async () => {
  let n = 0
  const r = await appContents({ uri: 'ui://t', name: 't', html: async () => `v${++n}` })
  assert.equal(r.contents[0].text, 'v1')
})

test('uiMeta points a tool at the app, and can hide a tool from the model', () => {
  assert.deepEqual(uiMeta('ui://t/app.html'), { ui: { resourceUri: 'ui://t/app.html' }, 'openai/outputTemplate': 'ui://t/app.html' })
  assert.deepEqual(uiMeta(undefined, { visibility: ['app'] }), { ui: { visibility: ['app'] } })
})

test('an empty CSP allows nothing', () => {
  assert.deepEqual(resourceMeta().ui.csp, { connectDomains: [], resourceDomains: [], frameDomains: [] })
})

test('withBridge puts the bridge into a document or wraps a fragment', () => {
  const doc = withBridge('<html><head><title>x</title></head><body></body></html>')
  assert.ok(doc.indexOf('window.McpApp') < doc.indexOf('<title>'))
  assert.match(withBridge('<p>x</p>'), /^<!doctype html>.*window\.McpApp.*<body><p>x<\/p><\/body>/s)
  assert.doesNotMatch(withBridge('<p>x</p>', { css: false }), /<style>/)
})

test('the dice example: tool carries the app, result has data, resource is the built page', async () => {
  const { buildServer } = await import('../examples/dice/server.ts')
  const client = await pair(buildServer())
  const { tools } = await client.listTools()
  const roll = tools.find(t => t.name === 'roll_dice')
  assert.equal(roll._meta.ui.resourceUri, 'ui://dice/app.html')
  assert.deepEqual(tools.find(t => t.name === 'reroll')._meta.ui.visibility, ['app'])
  const r = await client.callTool({ name: 'roll_dice', arguments: { sides: 6, count: 3 } })
  assert.equal(r.structuredContent.rolls.length, 3)
  assert.equal(r.structuredContent.total, r.structuredContent.rolls.reduce((a, b) => a + b, 0))
  const page = await client.readResource({ uri: 'ui://dice/app.html' })
  assert.match(page.contents[0].text, /window\.McpApp/)
  assert.doesNotMatch(page.contents[0].text, /<script[^>]+src=/, 'the built page loads nothing from outside')
})
