import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { APP_MIME, VIEW_META, fileViewStore, memoryViewStore, registerViews, checkViewName } from '../dist/server.js'

async function pair(server) {
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 't', version: '0' })
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}
function setup(opts = {}) {
  const server = new McpServer({ name: 's', version: '0' })
  const store = opts.store ?? memoryViewStore()
  const reg = registerViews(server, { store, z, ...opts })
  return { server, store, reg }
}
const call = (c, name, args = {}) => c.callTool({ name, arguments: args })

test('registers one shell page and six CRUD tools; only show_view opens the page', async () => {
  const { server, reg } = setup()
  const c = await pair(server)
  const { tools } = await c.listTools()
  assert.deepEqual(tools.map((t) => t.name).sort(), ['create_view', 'delete_view', 'get_view', 'list_views', 'show_view', 'update_view'])
  const withUi = tools.filter((t) => t._meta?.ui?.resourceUri)
  assert.deepEqual(withUi.map((t) => t.name), ['show_view'])
  assert.equal(withUi[0]._meta.ui.resourceUri, 'ui://views/shell.html')
  assert.equal(tools.find((t) => t.name === 'delete_view').annotations.destructiveHint, true)
  assert.equal(tools.find((t) => t.name === 'list_views').annotations.readOnlyHint, true)
  const { resources } = await c.listResources()
  assert.equal(resources.length, 1)
  assert.equal(resources[0].uri, reg.uri)
  assert.equal(resources[0].mimeType, APP_MIME)
  const page = (await c.readResource({ uri: reg.uri })).contents[0].text
  assert.match(page, /window\.McpApp/)
  assert.match(page, /window\.McpView/)
  assert.match(page, /"get":"get_view"/)
})

test('create, list, get, update, show, delete', async () => {
  const { server } = setup()
  const c = await pair(server)
  assert.match((await call(c, 'list_views')).content[0].text, /No views yet/)

  const made = await call(c, 'create_view', { name: 'dice', html: '<p>v1</p>', title: 'Dice', description: 'Rolls dice' })
  assert.equal(made.isError, undefined)
  assert.equal(made.structuredContent.name, 'dice')
  assert.equal(made.structuredContent.html, undefined, 'create answers with a summary, not the HTML')

  const dup = await call(c, 'create_view', { name: 'dice', html: '<p>x</p>' })
  assert.equal(dup.isError, true)
  assert.match(dup.content[0].text, /already exists.*update_view/)

  const list = await call(c, 'list_views')
  assert.deepEqual(list.structuredContent.views.map((v) => v.name), ['dice'])
  assert.match(list.content[0].text, /dice \(Dice\): Rolls dice/)

  const got = await call(c, 'get_view', { name: 'dice' })
  assert.equal(got.structuredContent.html, '<p>v1</p>')

  await new Promise((r) => setTimeout(r, 5))
  const up = await call(c, 'update_view', { name: 'dice', html: '<p>v2</p>' })
  assert.equal(up.structuredContent.title, 'Dice', 'fields not passed are kept')
  assert.ok(up.structuredContent.updatedAt > got.structuredContent.updatedAt)
  assert.equal((await call(c, 'get_view', { name: 'dice' })).structuredContent.html, '<p>v2</p>')

  const shown = await call(c, 'show_view', { name: 'dice', data: { sides: 20, count: 3 } })
  assert.deepEqual(shown.structuredContent, { view: 'dice', data: { sides: 20, count: 3 } })
  assert.equal(shown._meta[VIEW_META].html, '<p>v2</p>', 'the page gets the view with the result, no second round trip')
  assert.doesNotMatch(shown.content[0].text, /<p>/, 'the model is not sent the HTML')

  const del = await call(c, 'delete_view', { name: 'dice' })
  assert.equal(del.structuredContent.deleted, true)
  assert.equal((await call(c, 'show_view', { name: 'dice' })).isError, true)
})

test('a missing view names the ones that exist', async () => {
  const { server } = setup({ store: memoryViewStore([{ name: 'a', html: 'a' }, { name: 'b', html: 'b' }]) })
  const c = await pair(server)
  for (const tool of ['get_view', 'show_view', 'update_view', 'delete_view']) {
    const r = await call(c, tool, { name: 'nope' })
    assert.equal(r.isError, true, tool)
    assert.match(r.content[0].text, /No view named "nope"\. Views: a, b\./, tool)
  }
})

test('view names are checked, so a file store stays in its folder', async () => {
  assert.equal(checkViewName('my-view-2'), 'my-view-2')
  for (const bad of ['', '../x', 'a/b', 'A', '-x', 'x'.repeat(65), 'a.html']) assert.throws(() => checkViewName(bad), /invalid view name/, bad)
  const { server } = setup()
  const c = await pair(server)
  const r = await call(c, 'create_view', { name: '../escape', html: 'x' })
  assert.equal(r.isError, true)
  assert.match(r.content[0].text, /invalid view name/)
})

test('readOnly registers only list, get and show; prefix renames every tool', async () => {
  const ro = setup({ readOnly: true, store: memoryViewStore([{ name: 'a', html: 'a' }]) })
  const c1 = await pair(ro.server)
  assert.deepEqual((await c1.listTools()).tools.map((t) => t.name).sort(), ['get_view', 'list_views', 'show_view'])

  const pre = setup({ prefix: 'notes_', uri: 'ui://notes/shell.html' })
  const c2 = await pair(pre.server)
  const names = (await c2.listTools()).tools.map((t) => t.name).sort()
  assert.deepEqual(names, ['notes_create_view', 'notes_delete_view', 'notes_get_view', 'notes_list_views', 'notes_show_view', 'notes_update_view'])
  assert.match((await c2.readResource({ uri: 'ui://notes/shell.html' })).contents[0].text, /"get":"notes_get_view"/)
  assert.throws(() => setup({ prefix: 'bad prefix' }), /invalid prefix/)
})

test('the shell page carries the CSP and permissions the server allows', async () => {
  const { server, reg } = setup({ csp: { connectDomains: ['https://api.example.com'] }, permissions: { clipboardWrite: true } })
  const c = await pair(server)
  const meta = (await c.readResource({ uri: reg.uri })).contents[0]._meta
  assert.deepEqual(meta.ui.csp.connectDomains, ['https://api.example.com'])
  assert.deepEqual(meta.ui.permissions, { clipboardWrite: {} })
})

test('fileViewStore: files on disk, hand-made .html files count, deletes remove both files', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'views-')), 'store')
  const { server } = setup({ store: fileViewStore(dir) })
  const c = await pair(server)
  assert.deepEqual((await call(c, 'list_views')).structuredContent.views, [], 'a folder that does not exist yet is an empty store')

  await call(c, 'create_view', { name: 'chart', html: '<svg></svg>', title: 'Chart' })
  assert.equal(readFileSync(join(dir, 'chart.html'), 'utf8'), '<svg></svg>')
  assert.equal(JSON.parse(readFileSync(join(dir, 'chart.json'), 'utf8')).title, 'Chart')

  writeFileSync(join(dir, 'by-hand.html'), '<p>hi</p>')
  writeFileSync(join(dir, 'Not-A-View.html'), 'ignored')
  const views = (await call(c, 'list_views')).structuredContent.views
  assert.deepEqual(views.map((v) => v.name), ['by-hand', 'chart'])
  assert.equal((await call(c, 'show_view', { name: 'by-hand' }))._meta[VIEW_META].html, '<p>hi</p>')

  await call(c, 'update_view', { name: 'chart', title: 'Chart 2' })
  assert.equal(readFileSync(join(dir, 'chart.html'), 'utf8'), '<svg></svg>', 'html kept when not passed')
  assert.equal((await call(c, 'get_view', { name: 'chart' })).structuredContent.title, 'Chart 2')

  await call(c, 'delete_view', { name: 'chart' })
  assert.equal(existsSync(join(dir, 'chart.html')), false)
  assert.equal(existsSync(join(dir, 'chart.json')), false)
})

test('the views example: dice and greeter ship as files', async () => {
  const { buildServer } = await import('../examples/views/server.ts')
  const c = await pair(buildServer())
  const views = (await call(c, 'list_views')).structuredContent.views.map((v) => v.name)
  assert.deepEqual(views, ['dice', 'greeter'])
  const r = await call(c, 'show_view', { name: 'dice', data: { sides: 6, count: 3 } })
  assert.match(r._meta[VIEW_META].html, /McpView\.onData/)
})
