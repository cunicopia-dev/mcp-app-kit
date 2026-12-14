import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { APP_MIME, registerApp, registerAppTool, uiMeta, uiCapability, withBridge, appContents, resourceMeta } from '../dist/server.js'
import { z } from 'zod'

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
  assert.deepEqual(uiMeta('ui://t/app.html'), {
    ui: { resourceUri: 'ui://t/app.html' },
    'ui/resourceUri': 'ui://t/app.html',
    'openai/outputTemplate': 'ui://t/app.html',
  })
  assert.deepEqual(uiMeta(undefined, { visibility: ['app'] }), {
    ui: { visibility: ['app'] }, 'openai/widgetAccessible': true, 'openai/visibility': 'private',
  })
})

test('an empty CSP allows nothing', () => {
  assert.deepEqual(resourceMeta().ui.csp, { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] })
  assert.equal(resourceMeta().ui.permissions, undefined)
})

test('permissions use the spec spelling (an empty object per granted feature), and domain passes through', () => {
  const m = resourceMeta({ permissions: { camera: true, microphone: false, clipboardWrite: true }, domain: 'x.example.com', prefersBorder: true })
  assert.deepEqual(m.ui.permissions, { camera: {}, clipboardWrite: {} })
  assert.equal(m.ui.domain, 'x.example.com')
  assert.equal(m.ui.prefersBorder, true)
  assert.equal(m['openai/widgetPrefersBorder'], true)
  assert.equal(m['openai/widgetDomain'], 'x.example.com')
})

test('registerAppTool registers the page once and the tool with _meta.ui', async () => {
  const server = new McpServer({ name: 's', version: '0' })
  const app = { uri: 'ui://t/app.html', html: '<p>app</p>', csp: { resourceDomains: ['https://cdn.example.com'] } }
  registerAppTool(server, {
    name: 'show', description: 'Show it', inputSchema: { n: z.number() }, app,
    handler: async ({ n }) => ({ content: [{ type: 'text', text: String(n * 2) }] }),
  })
  // A second tool on the same app does not register the page again (that would throw).
  registerAppTool(server, { name: 'refresh', visibility: ['app'], app, handler: async () => ({ content: [] }) })
  const client = await pair(server)
  const { tools } = await client.listTools()
  const show = tools.find((t) => t.name === 'show')
  assert.equal(show._meta.ui.resourceUri, 'ui://t/app.html')
  assert.equal(show._meta['ui/resourceUri'], 'ui://t/app.html')
  assert.equal(show.description, 'Show it')
  assert.deepEqual(tools.find((t) => t.name === 'refresh')._meta.ui.visibility, ['app'])
  const r = await client.callTool({ name: 'show', arguments: { n: 21 } })
  assert.equal(r.content[0].text, '42')
  const list = await client.listResources()
  assert.equal(list.resources.length, 1)
  assert.equal(list.resources[0].name, 'show')
  assert.deepEqual(list.resources[0]._meta.ui.csp.resourceDomains, ['https://cdn.example.com'])
  const read = await client.readResource({ uri: 'ui://t/app.html' })
  assert.equal(read.contents[0].text, '<p>app</p>')
  assert.equal(read.contents[0].mimeType, APP_MIME)
})

test('uiCapability reads the client\'s MCP Apps extension', () => {
  assert.deepEqual(uiCapability({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [APP_MIME] } } }), { mimeTypes: [APP_MIME] })
  assert.equal(uiCapability({}), undefined)
  assert.equal(uiCapability(undefined), undefined)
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
