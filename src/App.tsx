import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { Tool, Resource, Prompt } from '@modelcontextprotocol/sdk/types.js';
import { connectMcp, type McpSession } from './mcpClient';

type Tab = 'tools' | 'resources' | 'prompts';

const STORAGE_KEY_URL = 'shade-mcp-lab:url';
const STORAGE_KEY_TOKEN = 'shade-mcp-lab:token';

function readStorage(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

interface JsonSchemaProperty {
  type?: string | string[];
  default?: unknown;
  enum?: unknown[];
  description?: string;
}

interface ToolInputSchema {
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

function defaultValueForSchema(prop: JsonSchemaProperty): unknown {
  if (prop.default !== undefined) return prop.default;
  if (Array.isArray(prop.enum) && prop.enum.length > 0) return prop.enum[0];
  const t = Array.isArray(prop.type) ? prop.type[0] : prop.type;
  switch (t) {
    case 'number':
    case 'integer':
      return 0;
    case 'boolean':
      return false;
    case 'array':
      return [];
    case 'object':
      return {};
    default:
      return '';
  }
}

function buildArgsTemplate(tool: Tool): string {
  const schema = tool.inputSchema as ToolInputSchema | undefined;
  const props = schema?.properties;
  if (!props || Object.keys(props).length === 0) {
    return '{}';
  }
  const required = new Set(schema?.required ?? []);
  const template: Record<string, unknown> = {};
  const keys = Object.keys(props);
  const keysToInclude = required.size > 0 ? keys.filter((k) => required.has(k)) : keys;
  for (const key of keysToInclude) {
    template[key] = defaultValueForSchema(props[key] ?? {});
  }
  return JSON.stringify(template, null, 2);
}

function buildPromptArgsTemplate(prompt: Prompt): string {
  if (!prompt.arguments || prompt.arguments.length === 0) {
    return '{}';
  }
  const template: Record<string, string> = {};
  for (const arg of prompt.arguments) {
    template[arg.name] = '';
  }
  return JSON.stringify(template, null, 2);
}

export default function App() {
  const [url, setUrl] = useState(() => readStorage(STORAGE_KEY_URL));
  const [token, setToken] = useState(() => readStorage(STORAGE_KEY_TOKEN));
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<McpSession | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>('tools');
  const [toolFilter, setToolFilter] = useState('');
  const [selectedTool, setSelectedTool] = useState<Tool | null>(null);
  const [toolArgs, setToolArgs] = useState('{}');
  const [showSchema, setShowSchema] = useState(false);

  const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null);
  const [promptArgs, setPromptArgs] = useState('{}');
  const [customResourceUri, setCustomResourceUri] = useState('');

  const [running, setRunning] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const [outputIsError, setOutputIsError] = useState(false);

  const sessionRef = useRef<McpSession | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    writeStorage(STORAGE_KEY_URL, url);
  }, [url]);

  useEffect(() => {
    writeStorage(STORAGE_KEY_TOKEN, token);
  }, [token]);

  useEffect(() => {
    return () => {
      sessionRef.current?.disconnect();
    };
  }, []);

  const filteredTools = useMemo(() => {
    if (!session) return [];
    const q = toolFilter.trim().toLowerCase();
    if (!q) return session.tools;
    return session.tools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description ?? '').toLowerCase().includes(q)
    );
  }, [session, toolFilter]);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    if (connecting) return;

    if (session) {
      await session.disconnect();
      setSession(null);
      setSelectedTool(null);
      setSelectedPrompt(null);
      setToolFilter('');
      setCustomResourceUri('');
      setOutput(null);
      setOutputIsError(false);
      setError(null);
      return;
    }

    setError(null);
    setOutput(null);
    setOutputIsError(false);
    setConnecting(true);

    try {
      const nextSession = await connectMcp(url, token);
      setSession(nextSession);
      setActiveTab('tools');
      setToolFilter('');
      const firstTool = nextSession.tools[0] ?? null;
      setSelectedTool(firstTool);
      setToolArgs(firstTool ? buildArgsTemplate(firstTool) : '{}');
      setShowSchema(false);
      const firstPrompt = nextSession.prompts[0] ?? null;
      setSelectedPrompt(firstPrompt);
      setPromptArgs(firstPrompt ? buildPromptArgsTemplate(firstPrompt) : '{}');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }

  async function handleRefresh() {
    if (!session || refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const updated = await session.refresh();
      setSession({ ...session, ...updated });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }

  function handleSelectTool(tool: Tool) {
    setSelectedTool(tool);
    setToolArgs(buildArgsTemplate(tool));
    setOutput(null);
    setOutputIsError(false);
    setError(null);
  }

  function handleSelectPrompt(prompt: Prompt) {
    setSelectedPrompt(prompt);
    setPromptArgs(buildPromptArgsTemplate(prompt));
    setOutput(null);
    setOutputIsError(false);
    setError(null);
  }

  async function handleCallTool() {
    if (!session || !selectedTool || running) return;
    setError(null);
    setOutputIsError(false);
    setRunning(true);
    try {
      const parsedArgs = toolArgs.trim() ? JSON.parse(toolArgs) : {};
      const result = await session.client.callTool({
        name: selectedTool.name,
        arguments: parsedArgs,
      });
      setOutputIsError(Boolean((result as { isError?: boolean }).isError));
      setOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleReadResource(uri: string) {
    if (!session || !uri.trim() || running) return;
    setError(null);
    setOutputIsError(false);
    setRunning(true);
    try {
      const result = await session.client.readResource({ uri: uri.trim() });
      setOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleGetPrompt() {
    if (!session || !selectedPrompt || running) return;
    setError(null);
    setOutputIsError(false);
    setRunning(true);
    try {
      const parsed = promptArgs.trim() ? JSON.parse(promptArgs) : undefined;
      const result = await session.client.getPrompt({
        name: selectedPrompt.name,
        arguments: parsed,
      });
      setOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className={`lab-viewport${session ? ' is-connected' : ''}`}>
      <form className="connect-form" onSubmit={handleConnect} noValidate>
        <input
          className="sharp-input"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="URL"
          aria-label="MCP Server URL"
          autoComplete="off"
          spellCheck={false}
          disabled={connecting || Boolean(session)}
          required
        />
        <input
          className="sharp-input"
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Bearer Token"
          aria-label="Bearer Token"
          autoComplete="off"
          spellCheck={false}
          disabled={connecting || Boolean(session)}
        />
        <button
          className={`sharp-button${session ? ' secondary' : ''}`}
          type="submit"
          disabled={connecting}
        >
          {connecting ? 'Connecting...' : session ? 'Disconnect' : 'Connect'}
        </button>
      </form>

      {error && (
        <div className="sharp-error" role="alert">
          {error}
        </div>
      )}

      {session && (
        <section className="session-panel" aria-label="MCP Session">
          <div className="session-bar">
            <span className="session-status">
              CONNECTED · {session.serverInfo?.name ?? 'mcp-server'}
              {session.serverInfo?.version
                ? ` v${session.serverInfo.version}`
                : ''}
            </span>
            <div className="session-actions">
              <span className="session-meta">{session.transportKind}</span>
              <button
                type="button"
                className="inline-btn"
                disabled={refreshing}
                onClick={handleRefresh}
              >
                {refreshing ? '...' : 'Refresh'}
              </button>
            </div>
          </div>

          <div className="tabs-row" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tools'}
              className={`tab-btn${activeTab === 'tools' ? ' active' : ''}`}
              onClick={() => {
                setActiveTab('tools');
                setOutput(null);
                setOutputIsError(false);
              }}
            >
              TOOLS ({session.tools.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'resources'}
              className={`tab-btn${activeTab === 'resources' ? ' active' : ''}`}
              onClick={() => {
                setActiveTab('resources');
                setOutput(null);
                setOutputIsError(false);
              }}
            >
              RESOURCES ({session.resources.length + session.resourceTemplates.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'prompts'}
              className={`tab-btn${activeTab === 'prompts' ? ' active' : ''}`}
              onClick={() => {
                setActiveTab('prompts');
                setOutput(null);
                setOutputIsError(false);
              }}
            >
              PROMPTS ({session.prompts.length})
            </button>
          </div>

          <div className="tab-body">
            {activeTab === 'tools' && (
              <>
                {session.tools.length > 5 && (
                  <input
                    className="sharp-input compact"
                    type="text"
                    value={toolFilter}
                    onChange={(e) => setToolFilter(e.target.value)}
                    placeholder="Filter tools..."
                    aria-label="Filter tools"
                    spellCheck={false}
                  />
                )}

                {filteredTools.length === 0 ? (
                  <div className="empty-state">No tools found.</div>
                ) : (
                  <div className="item-list scrollable">
                    {filteredTools.map((tool) => (
                      <button
                        key={tool.name}
                        type="button"
                        className={`item-btn${
                          selectedTool?.name === tool.name ? ' selected' : ''
                        }`}
                        onClick={() => handleSelectTool(tool)}
                      >
                        <span className="item-name">{tool.name}</span>
                        {tool.description && (
                          <span className="item-desc">{tool.description}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {selectedTool && (
                  <div className="runner-box">
                    <div className="runner-head">
                      <span className="item-name">{selectedTool.name}</span>
                      <button
                        type="button"
                        className="inline-btn"
                        onClick={() => setShowSchema((s) => !s)}
                      >
                        {showSchema ? 'Hide Schema' : 'Schema'}
                      </button>
                    </div>
                    {showSchema && (
                      <pre className="sharp-pre schema-pre">
                        {JSON.stringify(selectedTool.inputSchema ?? {}, null, 2)}
                      </pre>
                    )}
                    <textarea
                      className="sharp-textarea"
                      value={toolArgs}
                      onChange={(e) => setToolArgs(e.target.value)}
                      aria-label="Tool arguments JSON"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="sharp-button"
                      disabled={running}
                      onClick={handleCallTool}
                    >
                      {running ? 'Running...' : `Call ${selectedTool.name}`}
                    </button>
                  </div>
                )}
              </>
            )}

            {activeTab === 'resources' && (
              <>
                {session.resources.length === 0 &&
                session.resourceTemplates.length === 0 ? (
                  <div className="empty-state">No resources exposed.</div>
                ) : (
                  <div className="item-list scrollable">
                    {session.resources.map((resource: Resource) => (
                      <button
                        key={resource.uri}
                        type="button"
                        className="item-btn"
                        disabled={running}
                        onClick={() => handleReadResource(resource.uri)}
                      >
                        <span className="item-name">{resource.uri}</span>
                        {resource.name && (
                          <span className="item-desc">{resource.name}</span>
                        )}
                      </button>
                    ))}
                    {session.resourceTemplates.map((tpl) => (
                      <button
                        key={tpl.uriTemplate}
                        type="button"
                        className="item-btn"
                        onClick={() => setCustomResourceUri(tpl.uriTemplate)}
                      >
                        <span className="item-name">{tpl.uriTemplate}</span>
                        {tpl.description && (
                          <span className="item-desc">{tpl.description}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                <div className="runner-box">
                  <input
                    className="sharp-input compact"
                    type="text"
                    value={customResourceUri}
                    onChange={(e) => setCustomResourceUri(e.target.value)}
                    placeholder="Resource URI"
                    aria-label="Resource URI"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="sharp-button"
                    disabled={running || !customResourceUri.trim()}
                    onClick={() => handleReadResource(customResourceUri)}
                  >
                    {running ? 'Reading...' : 'Read Resource'}
                  </button>
                </div>
              </>
            )}

            {activeTab === 'prompts' && (
              <>
                {session.prompts.length === 0 ? (
                  <div className="empty-state">No prompts exposed.</div>
                ) : (
                  <div className="item-list scrollable">
                    {session.prompts.map((prompt) => (
                      <button
                        key={prompt.name}
                        type="button"
                        className={`item-btn${
                          selectedPrompt?.name === prompt.name ? ' selected' : ''
                        }`}
                        onClick={() => handleSelectPrompt(prompt)}
                      >
                        <span className="item-name">{prompt.name}</span>
                        {prompt.description && (
                          <span className="item-desc">
                            {prompt.description}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}

                {selectedPrompt && (
                  <div className="runner-box">
                    <textarea
                      className="sharp-textarea"
                      value={promptArgs}
                      onChange={(e) => setPromptArgs(e.target.value)}
                      aria-label="Prompt arguments JSON"
                      spellCheck={false}
                    />
                    <button
                      type="button"
                      className="sharp-button"
                      disabled={running}
                      onClick={handleGetPrompt}
                    >
                      {running ? 'Loading...' : `Get ${selectedPrompt.name}`}
                    </button>
                  </div>
                )}
              </>
            )}

            {output && (
              <pre className={`sharp-pre${outputIsError ? ' is-error' : ''}`}>
                {output}
              </pre>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
