// The parity app in TypeScript: the Node half of tests/parity.test.mjs. parity_server.py builds
// the same app with the Python helpers; the test compares what the two servers say.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { memoryViewStore, registerApp, registerAppTool, registerViews, uiMeta, withBridge } from '../../../dist/server.js'

const server = new McpServer({ name: 'parity', version: '0' })

registerApp(server, { uri: 'ui://parity/plain.html', name: 'Plain', html: '<p>plain</p>' })
registerApp(server, {
  uri: 'ui://parity/full.html',
  name: 'Full',
  description: 'Every resource option',
  html: async () => withBridge('<p>full</p>'),
  csp: {
    connectDomains: ['https://api.example.com'],
    resourceDomains: ['https://cdn.example.com'],
    frameDomains: ['https://embed.example.com'],
    baseUriDomains: ['https://base.example.com'],
  },
  permissions: { camera: true, geolocation: false, clipboardWrite: true },
  domain: 'parity.example.com',
  prefersBorder: true,
})

const shared = { uri: 'ui://parity/shared.html', name: 'Shared', html: withBridge('<!doctype html><html><head><title>s</title></head><body>s</body></html>', { css: false }) }
registerAppTool(server, { name: 'show', description: 'Show it', app: shared, handler: async () => ({ content: [{ type: 'text', text: 'shown' }] }) })
registerAppTool(server, { name: 'refresh', description: 'Refresh it', visibility: ['app'], _meta: { 'x/extra': 1 }, app: shared, handler: async () => ({ content: [] }) })
registerAppTool(server, { name: 'model_only', title: 'Model only', visibility: ['model'], app: { uri: 'ui://parity/own.html', html: '<p>own</p>' }, handler: async () => ({ content: [] }) })
server.registerTool('helper', { description: 'A helper for the app', _meta: uiMeta(undefined, { visibility: ['app'] }) }, async () => ({ content: [] }))

// Views: the shell page and CRUD tools, with a prefix and their own URI.
registerViews(server, { store: memoryViewStore(), z, prefix: 'v_', uri: 'ui://parity/views.html', csp: { connectDomains: ['https://api.example.com'] } })

await server.connect(new StdioServerTransport())
