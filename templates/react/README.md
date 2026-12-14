# {{name}}

An MCP App page in React, made with [mcp-app-kit](https://github.com/cunicopia-dev/mcp-app-kit).

```bash
npm install
npm run dev      # open the dev host URL it prints
npm run build    # dist/index.html: one file, serve it with registerAppTool()
```

Until you have an MCP server, the dev host answers tool calls from the `mock`
tools in `vite.config.ts`. Point it at your server with `server: { url }` (or
`MCP_URL=http://127.0.0.1:3001/mcp npm run dev`), and delete the mocks as
real tools replace them.

The hooks come from `mcp-app-kit/react`: `useMcpApp`, `useToolResult`,
`useCall`, `useHostTheme`.
