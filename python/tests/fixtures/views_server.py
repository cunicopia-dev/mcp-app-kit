"""A views server for the tests: MCP_VIEWS picks the store and options.

  memory            an empty memory store
  seeded            a memory store with views a and b
  readonly          seeded, read_only=True
  file:<dir>        a file store in <dir>
"""

import os

try:  # mcp 2.x
    from mcp.server.mcpserver import MCPServer as Server
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP as Server

from mcp_app_kit import file_view_store, memory_view_store, register_views

mode = os.environ.get("MCP_VIEWS", "memory")
server = Server("views")
seed = [{"name": "a", "html": "a"}, {"name": "b", "html": "b"}]
if mode.startswith("file:"):
    register_views(server, store=file_view_store(mode[5:]))
else:
    register_views(server, store=memory_view_store(seed if mode in ("seeded", "readonly") else []), read_only=mode == "readonly")

if __name__ == "__main__":
    server.run()
