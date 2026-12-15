// Parity: the same app built with the TypeScript helpers (fixtures/parity_server.mjs) and the
// Python helpers (fixtures/parity_server.py), each run as a real MCP server over stdio and read
// by a real MCP client. resources/list, resources/read and tools/list must match.
//
//   npm run build && node --test python/tests/parity.test.mjs
//
// MCP_APP_KIT_PYTHON names the Python to run the Python server with (a venv with mcp and
// mcp_app_kit installed). Without it the test uses `uv run --project python python`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const python = process.env.MCP_APP_KIT_PYTHON
  ? { command: process.env.MCP_APP_KIT_PYTHON, args: [here('./fixtures/parity_server.py')] }
  : { command: 'uv', args: ['run', '--quiet', '--project', here('..'), 'python', here('./fixtures/parity_server.py')] }
const node = { command: process.execPath, args: [here('./fixtures/parity_server.mjs')] }

async function snapshot(target) {
  const client = new Client({ name: 'parity', version: '0' })
  await client.connect(new StdioClientTransport({ ...target, stderr: 'inherit' }))
  try {
    const byKey = (k) => (a, b) => a[k].localeCompare(b[k])
    const { resources } = await client.listResources()
    const reads = {}
    for (const r of resources) reads[r.uri] = await client.readResource({ uri: r.uri })
    const { tools } = await client.listTools()
    return { resources: resources.map(noEmptyDescription).sort(byKey('uri')), reads, tools: tools.map(noEmptyDescription).sort(byKey('name')) }
  } finally {
    await client.close()
  }
}

// The Python SDK always writes a description, "" when none was given; the TypeScript SDK leaves
// the field out. Both mean no description.
const noEmptyDescription = ({ description, ...rest }) => (description ? { ...rest, description } : rest)

// Each SDK derives a tool's input and output schemas from its own types (zod or pydantic) and
// may add fields of its own, like execution. Those are the SDK's, not the kit's, so they are left out.
const kitFields = ({ name, title, description, annotations, _meta }) => JSON.parse(JSON.stringify({ name, title, description, annotations, _meta }))

const [fromNode, fromPython] = await Promise.all([snapshot(node), snapshot(python)])

test('the servers list the same app resources', () => {
  assert.equal(fromNode.resources.length, 5)
  assert.deepEqual(fromPython.resources, fromNode.resources)
})

test('reading each app resource gives the same contents and _meta', () => {
  assert.deepEqual(Object.keys(fromPython.reads).sort(), Object.keys(fromNode.reads).sort())
  for (const uri of Object.keys(fromNode.reads)) assert.deepEqual(fromPython.reads[uri], fromNode.reads[uri], uri)
})

test('the servers list the same tools with the same _meta', () => {
  assert.deepEqual(fromPython.tools.map((t) => t.name), ['helper', 'model_only', 'refresh', 'show', 'v_create_view', 'v_delete_view', 'v_get_view', 'v_list_views', 'v_show_view', 'v_update_view'])
  assert.deepEqual(fromPython.tools.map(kitFields), fromNode.tools.map(kitFields))
})
