import { defineConfig } from 'vite'
import mcpApp from 'mcp-app-kit/vite'

// The dice page from examples/dice, with the Python server behind the dev host:
//   npx vite --config examples/dice-python/vite.config.ts
const here = (p: string) => new URL(p, import.meta.url).pathname

export default defineConfig({
  root: here('../dice'),
  // The dev host starts the server with uv over stdio and sends the app's tool calls to it.
  plugins: mcpApp({ server: { command: 'uv', args: ['run', '--quiet', here('./server.py')] } }),
  server: { host: '127.0.0.1' },
})
