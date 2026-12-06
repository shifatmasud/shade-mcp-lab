import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js';
import type {
  Tool,
  Resource,
  ResourceTemplate,
  Prompt,
  Implementation,
} from '@modelcontextprotocol/sdk/types.js';

export type TransportKind = 'streamable-http' | 'sse';

export interface McpCatalog {
  tools: Tool[];
  resources: Resource[];
  resourceTemplates: ResourceTemplate[];
  prompts: Prompt[];
}

export interface McpSession extends McpCatalog {
  client: Client;
  transportKind: TransportKind;
  serverInfo?: Implementation;
  refresh: () => Promise<McpCatalog>;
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

function isLocalhost(url: URL): boolean {
  const h = url.hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '::1';
}

function createRelayFetch(): FetchLike {
  return (input, init) => {
    const targetUrl =
      typeof input === 'string' ? input : input.href;

    const relayUrl = new URL('/api/mcp', window.location.origin);
    relayUrl.searchParams.set('url', targetUrl);

    return fetch(relayUrl.toString(), init);
  };
}

async function safeList<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

async function fetchCatalog(client: Client): Promise<McpCatalog> {
  const [toolsRes, resourcesRes, templatesRes, promptsRes] = await Promise.all([
    safeList(() => client.listTools(), { tools: [] }),
    safeList(() => client.listResources(), { resources: [] }),
    safeList(() => client.listResourceTemplates(), { resourceTemplates: [] }),
    safeList(() => client.listPrompts(), { prompts: [] }),
  ]);

  return {
    tools: toolsRes.tools ?? [],
    resources: resourcesRes.resources ?? [],
    resourceTemplates: templatesRes.resourceTemplates ?? [],
    prompts: promptsRes.prompts ?? [],
  };
}

export async function connectMcp(
  rawUrl: string,
  bearerToken: string
): Promise<McpSession> {
  const url = parseServerUrl(rawUrl);
  const requestInit = buildRequestInit(bearerToken);
  const customFetch = isLocalhost(url) ? undefined : createRelayFetch();

  const clientInfo = {
    name: 'shade-mcp-lab',
    version: '0.1.0',
  };

  let client = new Client(clientInfo, { capabilities: {} });
  let transportKind: TransportKind = 'streamable-http';

  const streamableTransport = new StreamableHTTPClientTransport(url, {
    requestInit,
    fetch: customFetch,
    redirectPolicy: 'follow',
  });

  try {
    await client.connect(streamableTransport);
  } catch (streamableError) {
    await client.close().catch(() => {});

    const msg =
      streamableError instanceof Error
        ? streamableError.message
        : String(streamableError);
    if (/401|unauthorized/i.test(msg)) {
      throw streamableError;
    }

    client = new Client(clientInfo, { capabilities: {} });
    transportKind = 'sse';
    const sseTransport = new SSEClientTransport(url, {
      requestInit,
      fetch: customFetch,
      eventSourceInit: customFetch ? { fetch: customFetch } : undefined,
      redirectPolicy: 'follow',
    });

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
  const catalog = await fetchCatalog(client);

  return {
    client,
    transportKind,
    serverInfo,
    ...catalog,
    refresh: () => fetchCatalog(client),
    disconnect: async () => {
      await client.close().catch(() => {});
    },
  };
}
