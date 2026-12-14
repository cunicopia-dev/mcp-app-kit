// A dice-rolling MCP server whose tool result renders as an interactive app.
//
//   npm run example            build the page, then serve MCP over HTTP on 127.0.0.1:3001/mcp
//   node examples/dice/server.ts   (no flag) speaks stdio, which is what the dev host starts
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { registerAppTool, uiMeta } from 'mcp-app-kit/server'

const APP = 'ui://dice/app.html'

export function buildServer() {
  const server = new McpServer({ name: 'dice', version: '0.2.0' })

  const roll = (sides: number, count: number) => {
    const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides))
    return { sides, rolls, total: rolls.reduce((a, b) => a + b, 0) }
  }

  // The model calls this; the host renders the app with the result. One call registers both
  // the tool and the ui:// page it opens.
  registerAppTool(server, {
    name: 'roll_dice',
    description: 'Roll some dice and show them to the user',
    inputSchema: { sides: z.number().int().min(2).max(100).default(6), count: z.number().int().min(1).max(20).default(2) },
    app: {
      uri: APP,
      name: 'Dice',
      description: 'Roll dice and see the result',
      // Re-read per request, so a rebuild shows up without a restart.
      html: () => readFileSync(new URL('./dist/index.html', import.meta.url), 'utf8'),
    },
    handler: async ({ sides, count }) => {
      const r = roll(sides, count)
      return { content: [{ type: 'text' as const, text: `Rolled ${r.rolls.join(', ')} (total ${r.total})` }], structuredContent: r }
    },
  })

  // The app calls this to re-roll. Hidden from the model: it only makes sense on screen.
  server.registerTool('reroll', {
    description: 'Re-roll from the app',
    inputSchema: { sides: z.number().int().min(2).max(100), count: z.number().int().min(1).max(20) },
    _meta: uiMeta(undefined, { visibility: ['app'] }),
  }, async ({ sides, count }) => {
    const r = roll(sides, count)
    return { content: [{ type: 'text', text: JSON.stringify(r) }], structuredContent: r }
  })

  return server
}

if (process.argv.includes('--http')) {
  const port = Number(process.env.PORT ?? 3001)
  createServer(async (req, res) => {
    if (!req.url?.startsWith('/mcp')) { res.statusCode = 404; return res.end() }
    // Stateless: a fresh server and transport per request.
    const server = buildServer()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => { transport.close(); server.close() })
    await server.connect(transport)
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => transport.handleRequest(req, res, body ? JSON.parse(body) : undefined))
  }).listen(port, '127.0.0.1', () => console.log(`dice MCP server: http://127.0.0.1:${port}/mcp`))
} else if (import.meta.url === `file://${process.argv[1]}`) {
  await buildServer().connect(new StdioServerTransport())
}
