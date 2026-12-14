import { defineConfig, devices } from '@playwright/test'

// Browser tests: the dice example's dev server and its dev host, in Chromium.
// npm run test:browser builds the package first (the example imports mcp-app-kit from dist).
const PORT = Number(process.env.E2E_PORT ?? 5199)

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  webServer: [
    {
      // Bound to 127.0.0.1 (the example's vite.config sets server.host); Playwright stops it after the run.
      command: `node node_modules/vite/bin/vite.js examples/dice --port ${PORT} --strictPort`,
      url: `http://127.0.0.1:${PORT}/__mcp/host`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // The React template as scaffolded, with no MCP server: its mock tools answer.
      command: `node node_modules/vite/bin/vite.js templates/react --port ${PORT + 1} --strictPort`,
      url: `http://127.0.0.1:${PORT + 1}/__mcp/host`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
