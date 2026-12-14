import { defineConfig } from 'vite'
import mcpApp from 'mcp-app-kit/vite'

export default defineConfig({
  // Point the dev host at your MCP server: { url: 'http://127.0.0.1:3001/mcp' }
  // or { command: 'node', args: ['server.js'] } for stdio.
  plugins: mcpApp({ server: { url: process.env.MCP_URL ?? 'http://127.0.0.1:3001/mcp' } }),
  server: { host: '127.0.0.1' },
})
