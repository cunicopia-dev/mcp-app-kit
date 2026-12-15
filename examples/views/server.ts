// One MCP server for any number of app pages: views are files, managed through CRUD tools.
//
//   node examples/views/server.ts                       stdio, for a client or the dev host
//   npx mcp-app-kit host -- node examples/views/server.ts   the dev host on it, no project needed
//
// The server registers list_views, get_view, create_view, update_view, delete_view and
// show_view once. Adding a view is a create_view call (or a new .html file in views/): no new
// tool, no client config change, no restart.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { fileViewStore, registerViews, type ViewStore } from 'mcp-app-kit/server'

export function buildServer(store: ViewStore = fileViewStore(process.env.VIEWS_DIR ?? fileURLToPath(new URL('./views', import.meta.url)))) {
  const server = new McpServer({ name: 'views', version: '0.3.0' })
  registerViews(server, { store, z })
  return server
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await buildServer().connect(new StdioServerTransport())
}
