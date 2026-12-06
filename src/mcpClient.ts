import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type {
  Tool,
  Resource,
  Prompt,
  Implementation,
} from '@modelcontextprotocol/sdk/types.js';

export type TransportKind = 'streamable-http' | 'sse';

export interface McpSession {
  client: Client;
  transportKind: TransportKind;
  serverInfo?: Implementation;
  tools: Tool[];
  resources: Resource[];
  prompts: Prompt[];
  disconnect: () => Promise<void>;
}

function buildRequestInit(bearerToken: string): RequestInit | undefined {
  const trimmed = bearerToken.trim().replace(/^bearer\s+/i, '');
  if (!trimmed) return undefined;
  return {
    headers: {
      Authorization: `Bearer ${trimmed}`,
    },
  };
}

function parseServerUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('MCP server URL is required.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL must start with http:// or https://');
  }
  return parsed;
}

async function safeList<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

export async function connectMcp(
  rawUrl: string,
  bearerToken: string
): Promise<McpSession> {
  const url = parseServerUrl(rawUrl);
  const requestInit = buildRequestInit(bearerToken);

  const clientInfo = {
    name: 'shade-mcp-lab',
    version: '0.1.0',
  };

  let client = new Client(clientInfo, { capabilities: {} });
  let transportKind: TransportKind = 'streamable-http';

  const streamableTransport = new StreamableHTTPClientTransport(url, {
    requestInit,
  });

  try {
    await client.connect(streamableTransport);
  } catch (streamableError) {
    await client.close().catch(() => {});

    // Fall back to legacy SSE transport if Streamable HTTP fails (unless 401 auth failure)
    const msg =
      streamableError instanceof Error
        ? streamableError.message
        : String(streamableError);
    if (/401|unauthorized/i.test(msg)) {
      throw streamableError;
    }

    client = new Client(clientInfo, { capabilities: {} });
    transportKind = 'sse';
    const sseTransport = new SSEClientTransport(url, { requestInit });

    try {
      await client.connect(sseTransport);
    } catch (sseError) {
      await client.close().catch(() => {});
      const sseMsg =
        sseError instanceof Error ? sseError.message : String(sseError);
      throw new Error(
        `Streamable HTTP failed (${msg}); SSE fallback failed (${sseMsg})`
      );
    }
  }

  const serverInfo = client.getServerVersion();

  const [toolsRes, resourcesRes, promptsRes] = await Promise.all([
    safeList(() => client.listTools(), { tools: [] }),
    safeList(() => client.listResources(), { resources: [] }),
    safeList(() => client.listPrompts(), { prompts: [] }),
  ]);

  return {
    client,
    transportKind,
    serverInfo,
    tools: toolsRes.tools ?? [],
    resources: resourcesRes.resources ?? [],
    prompts: promptsRes.prompts ?? [],
    disconnect: async () => {
      await client.close().catch(() => {});
    },
  };
}
