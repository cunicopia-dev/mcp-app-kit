import { defineConfig } from 'vite'
import mcpApp from 'mcp-app-kit/vite'

export default defineConfig({
  plugins: mcpApp({
    // Point the dev host at your MCP server once you have one: { url: 'http://127.0.0.1:3001/mcp' },
    // or { command: 'node', args: ['server.js'] } for stdio. MCP_URL=... npm run dev works too.
    server: process.env.MCP_URL ? { url: process.env.MCP_URL } : undefined,
    // Until then (and for any tool you list here), the dev host answers from these.
    // A value is the tool's data; a function gets the arguments.
    mock: {
      tools: {
        get_status: { status: 'ok', items: 3 },
        echo: (args: Record<string, unknown>) => ({ youSent: args }),
      },
    },
  }),
  server: { host: '127.0.0.1' },
})
