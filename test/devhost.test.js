// The dev host's server side: mock tools, and the strict-mode build watcher.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import mcpApp, { toToolResult } from '../dist/vite.js'

async function start(root, opts) {
  const server = await createServer({ root, configFile: false, logLevel: 'silent', plugins: mcpApp(opts), server: { host: '127.0.0.1', port: 0 } })
  await server.listen()
  const { port } = server.httpServer.address()
  const base = `http://127.0.0.1:${port}`
  const call = (name, args) => fetch(base + '/__mcp/call', { method: 'POST', body: JSON.stringify({ name, arguments: args }) }).then((r) => r.json())
  return { server, base, call }
}
function project() {
  const root = mkdtempSync(join(tmpdir(), 'mak-'))
  writeFileSync(join(root, 'index.html'), '<!doctype html><html><head></head><body><main id="app"></main><script type="module" src="/main.js"></script></body></html>')
  writeFileSync(join(root, 'main.js'), 'document.getElementById("app").textContent = "v1"\n')
  return root
}

test('toToolResult: data becomes structuredContent and JSON text; a full result passes through', () => {
  assert.deepEqual(toToolResult({ a: 1 }), { content: [{ type: 'text', text: '{"a":1}' }], structuredContent: { a: 1 } })
  assert.deepEqual(toToolResult('hi'), { content: [{ type: 'text', text: 'hi' }] })
  assert.deepEqual(toToolResult([1]), { content: [{ type: 'text', text: '[1]' }] })
  const full = { content: [{ type: 'text', text: 'x' }], isError: true }
  assert.equal(toToolResult(full), full)
})

test('mock mode: fixtures and functions answer, with no server', async () => {
  const root = project()
  const { server, base, call } = await start(root, {
    mock: { tools: { fixed: { n: 1 }, add: ({ a, b }) => ({ sum: a + b }), slow: async () => 'done', boom: () => { throw new Error('bad input') } } },
  })
  try {
    const info = await (await fetch(base + '/__mcp/info')).json()
    assert.deepEqual(info.tools.map((t) => t.name), ['fixed', 'add', 'slow', 'boom'])
    assert.ok(info.tools.every((t) => t.mock))
    assert.equal(info.server, '4 mock tools')
    assert.deepEqual((await call('fixed', {})).structuredContent, { n: 1 })
    assert.deepEqual((await call('add', { a: 2, b: 3 })).structuredContent, { sum: 5 })
    assert.equal((await call('slow', {})).content[0].text, 'done')
    const boom = await call('boom', {})
    assert.equal(boom.isError, true)
    assert.equal(boom.content[0].text, 'bad input')
    const missing = await call('nope', {})
    assert.equal(missing.isError, true)
    assert.match(missing.content[0].text, /no mock for "nope"/)
  } finally {
    await server.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('strict mode: the first request builds the page, and a save rebuilds it', async () => {
  const root = project()
  const { server, base } = await start(root, {})
  try {
    const first = await fetch(base + '/__mcp/built')
    assert.equal(first.status, 200)
    const html = await first.text()
    assert.match(html, /window\.McpApp/, 'built with the bridge')
    assert.match(html, /"v1"/)
    const n = Number(first.headers.get('x-build'))
    assert.ok(n >= 1)
    // Listen for the rebuild, then save.
    const events = await fetch(base + '/__mcp/build-events')
    const reader = events.body.getReader()
    writeFileSync(join(root, 'main.js'), 'document.getElementById("app").textContent = "v2"\n')
    const deadline = Date.now() + 20000
    let seen = ''
    while (!/"n":\s*(\d+)/.test(seen) || Number(/"n":\s*(\d+)/.exec(seen)[1]) <= n) {
      assert.ok(Date.now() < deadline, 'rebuild event within 20 s')
      const { value } = await reader.read()
      seen += new TextDecoder().decode(value)
    }
    await reader.cancel()
    assert.match(await (await fetch(base + '/__mcp/built')).text(), /"v2"/)
  } finally {
    await server.close()
    rmSync(root, { recursive: true, force: true })
  }
})
