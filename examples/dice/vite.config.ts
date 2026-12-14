import { defineConfig } from 'vite'
import mcpApp from 'mcp-app-kit/vite'

export default defineConfig({
  root: new URL('.', import.meta.url).pathname,
  // The dev host starts this server over stdio and sends the app's tool calls to it.
  plugins: mcpApp({ server: { command: 'node', args: [new URL('./server.ts', import.meta.url).pathname] } }),
  server: { host: '127.0.0.1' },
})
