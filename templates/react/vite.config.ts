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
        get_greeting: { greeting: 'Hello', name: 'world', at: '2026-01-01T09:00:00Z' },
        greet: (args: { name?: string }) => ({ greeting: 'Hello', name: args.name || 'world', at: new Date().toISOString() }),
      },
    },
  }),
  // esbuild compiles the JSX (tsconfig "jsx": "react-jsx"). Add @vitejs/plugin-react for fast refresh.
  server: { host: '127.0.0.1' },
})
