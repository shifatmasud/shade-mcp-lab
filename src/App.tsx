import React, { useState, useEffect, useRef } from 'react';
import type { Tool, Resource, Prompt } from '@modelcontextprotocol/sdk/types.js';
import { connectMcp, type McpSession } from './mcpClient';

type Tab = 'tools' | 'resources' | 'prompts';

function buildArgsTemplate(tool: Tool): string {
  const schema = tool.inputSchema as
    | { properties?: Record<string, unknown> }
    | undefined;
  const props = schema?.properties;
  if (!props || Object.keys(props).length === 0) {
    return '{}';
  }
  const template: Record<string, string> = {};
  for (const key of Object.keys(props)) {
    template[key] = '';
  }
  return JSON.stringify(template, null, 2);
}

export default function App() {
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<McpSession | null>(null);

  const [activeTab, setActiveTab] = useState<Tab>('tools');
  const [selectedTool, setSelectedTool] = useState<Tool | null>(null);
  const [toolArgs, setToolArgs] = useState('{}');
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<string | null>(null);

  const sessionRef = useRef<McpSession | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    return () => {
      sessionRef.current?.disconnect();
    };
  }, []);

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    if (connecting) return;

    if (session) {
      await session.disconnect();
      setSession(null);
      setSelectedTool(null);
      setOutput(null);
      setError(null);
      return;
    }

    setError(null);
    setOutput(null);
    setConnecting(true);

    try {
      const nextSession = await connectMcp(url, token);
      setSession(nextSession);
      setActiveTab('tools');
      const firstTool = nextSession.tools[0] ?? null;
      setSelectedTool(firstTool);
      setToolArgs(firstTool ? buildArgsTemplate(firstTool) : '{}');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }

  function handleSelectTool(tool: Tool) {
    setSelectedTool(tool);
    setToolArgs(buildArgsTemplate(tool));
    setOutput(null);
    setError(null);
  }

  async function handleCallTool() {
    if (!session || !selectedTool || running) return;
    setError(null);
    setRunning(true);
    try {
      const parsedArgs = toolArgs.trim() ? JSON.parse(toolArgs) : {};
      const result = await session.client.callTool({
        name: selectedTool.name,
        arguments: parsedArgs,
      });
      setOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleReadResource(resource: Resource) {
    if (!session || running) return;
    setError(null);
    setRunning(true);
    try {
      const result = await session.client.readResource({ uri: resource.uri });
      setOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleGetPrompt(prompt: Prompt) {
    if (!session || running) return;
    setError(null);
    setRunning(true);
    try {
      const result = await session.client.getPrompt({ name: prompt.name });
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
            <span className="session-meta">{session.transportKind}</span>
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
              }}
            >
              RESOURCES ({session.resources.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'prompts'}
              className={`tab-btn${activeTab === 'prompts' ? ' active' : ''}`}
              onClick={() => {
                setActiveTab('prompts');
                setOutput(null);
              }}
            >
              PROMPTS ({session.prompts.length})
            </button>
          </div>

          <div className="tab-body">
            {activeTab === 'tools' && (
              <>
                {session.tools.length === 0 ? (
                  <div className="empty-state">No tools exposed.</div>
                ) : (
                  <div className="item-list">
                    {session.tools.map((tool) => (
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
                {session.resources.length === 0 ? (
                  <div className="empty-state">No resources exposed.</div>
                ) : (
                  <div className="item-list">
                    {session.resources.map((resource) => (
                      <button
                        key={resource.uri}
                        type="button"
                        className="item-btn"
                        disabled={running}
                        onClick={() => handleReadResource(resource)}
                      >
                        <span className="item-name">{resource.uri}</span>
                        {resource.name && (
                          <span className="item-desc">{resource.name}</span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {activeTab === 'prompts' && (
              <>
                {session.prompts.length === 0 ? (
                  <div className="empty-state">No prompts exposed.</div>
                ) : (
                  <div className="item-list">
                    {session.prompts.map((prompt) => (
                      <button
                        key={prompt.name}
                        type="button"
                        className="item-btn"
                        disabled={running}
                        onClick={() => handleGetPrompt(prompt)}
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
              </>
            )}

            {output && <pre className="sharp-pre">{output}</pre>}
          </div>
        </section>
      )}
    </main>
  );
}
