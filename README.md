# shade-mcp-lab

Minimal React 18 + TypeScript MCP lab built with `@modelcontextprotocol/sdk` and a thin same-origin Vercel Edge relay (`/api/mcp`) for connecting to any remote MCP server (read & write) without CORS blocks.

## Stack

- React 18 + TypeScript + Vite
- `@modelcontextprotocol/sdk` (`Client`, `StreamableHTTPClientTransport`, `SSEClientTransport`)
- Vercel Edge Function relay (`/api/mcp`)
- Sharp, zero-shadow monochrome Shade UI

## Development

```bash
npm install
npm run dev
npm run build
```
