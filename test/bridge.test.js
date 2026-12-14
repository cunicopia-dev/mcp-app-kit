// The bridge under a fake host: a minimal window/document in a VM context.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SRC = readFileSync(new URL('../bridge/bridge.js', import.meta.url), 'utf8')

function host() {
  const sent = []
  const listeners = {}
  const attrs = {}
  const parent = { postMessage: (m) => sent.push(JSON.parse(JSON.stringify(m))) }
  const el = () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} })
  const document = {
    documentElement: { style: { setProperty() {} }, setAttribute: (k, v) => { attrs[k] = v }, getBoundingClientRect: () => ({ height: 321 }), clientWidth: 400 },
    body: {}, head: { appendChild() {} }, hidden: false,
    createElement: el, createTextNode: (t) => ({ t }), getElementById: () => null, addEventListener() {},
  }
  const window = {
    parent, document, navigator: {}, devicePixelRatio: 2,
    addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn) },
  }
  const ctx = vm.createContext({ window, document, setTimeout, clearTimeout, Promise, Error, Object, JSON, Date, Array, String, Number, Math, requestAnimationFrame: (f) => setTimeout(f, 0) })
  vm.runInContext(SRC, ctx)
  const deliver = (m) => (listeners.message || []).forEach((fn) => fn({ source: parent, data: { jsonrpc: '2.0', ...m } }))
  const stranger = (m) => (listeners.message || []).forEach((fn) => fn({ source: {}, data: { jsonrpc: '2.0', ...m } }))
  const last = (method) => [...sent].reverse().find((m) => m.method === method)
  const reply = (method, result) => deliver({ id: last(method).id, result })
  return { app: window.McpApp, sent, deliver, stranger, last, reply, attrs, window }
}
const tick = () => new Promise((r) => setTimeout(r, 5))

test('init: handshake, host context applied, initialized and size sent', async () => {
  const h = host()
  const p = h.app.init('demo')
  const req = h.last('ui/initialize')
  assert.equal(req.params.protocolVersion, '2026-01-26')
  assert.equal(req.params.appInfo.name, 'demo')
  h.reply('ui/initialize', { hostContext: { theme: 'dark', displayMode: 'inline' } })
  const ctx = await p
  assert.equal(ctx.theme, 'dark')
  assert.equal(h.attrs['data-theme'], 'dark')
  assert.ok(h.last('ui/notifications/initialized'))
  assert.equal(h.last('ui/notifications/size-changed').params.height, 321)
})

test('call goes through the host as tools/call and resolves with the result', async () => {
  const h = host()
  const p = h.app.call('roll', { n: 2 })
  const req = h.last('tools/call')
  assert.deepEqual(req.params, { name: 'roll', arguments: { n: 2 } })
  assert.equal(h.app.busy(), 1)
  h.reply('tools/call', { content: [{ type: 'text', text: '{"total":7}' }] })
  const r = await p
  assert.equal(h.app.data(r).total, 7)
  assert.equal(h.app.busy(), 0)
})

test('json() throws a typed tool_error on isError, and prefers structuredContent', async () => {
  const h = host()
  const bad = h.app.json('x')
  h.reply('tools/call', { isError: true, content: [{ type: 'text', text: 'nope' }] })
  await assert.rejects(bad, (e) => e.name === 'McpAppError' && e.code === 'tool_error' && e.message === 'nope')
  const good = h.app.json('y')
  h.reply('tools/call', { structuredContent: { a: 1 }, content: [{ type: 'text', text: 'ignored' }] })
  assert.deepEqual(JSON.parse(JSON.stringify(await good)), { a: 1 })
})

test('timeouts and host errors are typed', async () => {
  const h = host()
  await assert.rejects(h.app.call('slow', {}, { timeoutMs: 10 }), (e) => e.code === 'timeout' && e.tool === 'slow')
  const p = h.app.call('gone')
  h.deliver({ id: h.last('tools/call').id, error: { code: -32601, message: 'method not found' } })
  await assert.rejects(p, (e) => e.code === 'unsupported')
})

test('tool input and result notifications reach handlers and events', async () => {
  const h = host()
  const got = []
  h.app.init('d', { input: (a) => got.push(['input', a.sides]), result: (r) => got.push(['result', r.structuredContent.total]) })
  h.app.on('result', () => got.push(['event']))
  h.deliver({ method: 'ui/notifications/tool-input', params: { arguments: { sides: 6 } } })
  h.deliver({ method: 'ui/notifications/tool-result', params: { structuredContent: { total: 9 } } })
  assert.deepEqual(got, [['input', 6], ['result', 9], ['event']])
})

test('theme and display mode changes fire events; unsubscribe works', () => {
  const h = host()
  const seen = []
  const off = h.app.on('theme', (t) => seen.push(t))
  h.app.on('displaymode', (m) => seen.push(m))
  h.deliver({ method: 'ui/notifications/host-context-changed', params: { theme: 'light', displayMode: 'fullscreen' } })
  off()
  h.deliver({ method: 'ui/notifications/host-context-changed', params: { theme: 'dark' } })
  assert.deepEqual(seen, ['fullscreen', 'light'])
})

test('host requests: ping and teardown are answered, unknown methods refused', () => {
  const h = host()
  let tore = false
  h.app.init('d', { teardown: () => { tore = true } })
  h.deliver({ id: 900, method: 'ping' })
  h.deliver({ id: 901, method: 'ui/resource-teardown' })
  h.deliver({ id: 902, method: 'nope' })
  const r = (id) => h.sent.find((m) => m.id === id && !m.method)
  assert.deepEqual(r(900).result, {})
  assert.equal(tore, true)
  assert.equal(r(902).error.code, -32601)
})

test('messages from anything but the parent are ignored', () => {
  const h = host()
  const p = h.app.call('x')
  const id = h.last('tools/call').id
  let settled = false
  p.then(() => { settled = true })
  // Same id, wrong source: another frame can't answer for the host.
  h.stranger({ id, result: { content: [] } })
  return tick().then(() => {
    assert.equal(settled, false)
    h.deliver({ id, result: { content: [] } })
    return tick()
  }).then(() => assert.equal(settled, true))
})

test('tell, message, openLink and display mode use the protocol methods', () => {
  const h = host()
  h.app.tell('hi'); h.app.message('yo'); h.app.openLink('https://example.com'); h.app.fullscreen()
  assert.equal(h.last('ui/update-model-context').params.content[0].text, 'hi')
  assert.equal(h.last('ui/message').params.content[0].text, 'yo')
  assert.equal(h.last('ui/open-link').params.url, 'https://example.com')
  assert.equal(h.last('ui/request-display-mode').params.mode, 'fullscreen')
})

test('init is sent once; host info and capabilities are kept', async () => {
  const h = host()
  const a = h.app.init('d')
  const b = h.app.init('d')
  assert.equal(h.sent.filter((m) => m.method === 'ui/initialize').length, 1)
  h.reply('ui/initialize', { protocolVersion: '2026-01-26', hostInfo: { name: 'H', version: '1' }, hostCapabilities: { downloadFile: {} }, hostContext: {} })
  await Promise.all([a, b])
  assert.equal(h.app.host().info.name, 'H')
  assert.ok(h.app.host().capabilities.downloadFile)
})

test('partial input, cancellation and the last result are delivered and kept', () => {
  const h = host()
  const got = []
  h.app.init('d', { partial: (a) => got.push(['partial', a.q]), cancelled: (r) => got.push(['cancelled', r]) })
  h.app.on('partial', () => got.push(['event']))
  assert.equal(h.app.result(), null)
  h.deliver({ method: 'ui/notifications/tool-input-partial', params: { arguments: { q: 'ab' } } })
  h.deliver({ method: 'ui/notifications/tool-cancelled', params: { reason: 'user' } })
  h.deliver({ method: 'ui/notifications/tool-input', params: { arguments: { q: 'abc' } } })
  h.deliver({ method: 'ui/notifications/tool-result', params: { structuredContent: { n: 1 } } })
  assert.deepEqual(got, [['partial', 'ab'], ['event'], ['cancelled', 'user']])
  assert.equal(h.app.partialInput().q, 'ab')
  assert.equal(h.app.input().q, 'abc')
  assert.equal(h.app.result().structuredContent.n, 1)
})

test('download, close, resources, tools and logging use the protocol methods', () => {
  const h = host()
  h.app.download('a.csv', 'x,y', 'text/csv'); h.app.close(); h.app.readResource('ui://x'); h.app.listTools(); h.app.log('info', { a: 1 })
  h.app.tell('saw it', { id: 7 })
  const d = h.last('ui/download-file').params.contents[0]
  assert.equal(d.type, 'resource')
  assert.equal(d.resource.text, 'x,y')
  assert.equal(d.resource.mimeType, 'text/csv')
  assert.ok(h.last('ui/notifications/request-teardown'))
  assert.equal(h.last('resources/read').params.uri, 'ui://x')
  assert.ok(h.last('tools/list'))
  assert.equal(h.last('notifications/message').params.level, 'info')
  assert.equal(h.last('ui/update-model-context').params.structuredContent.id, 7)
})
