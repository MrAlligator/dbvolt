import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CornerDownLeft,
  Database,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus2,
  FileText,
  History,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Sparkles,
  Table2,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AI_PROVIDER_DEFAULTS,
  AI_SKILL_OPTIONS,
  buildCompactSchemaContext,
  DEFAULT_AI_SETTINGS,
  deriveAiSessionTitle,
  extractMentionedTargets,
  findMentionQueryAtCursor,
  splitAiResponseSegments,
  upsertAiChatSession,
  type AiChatMessage,
  type AiChatSession,
  type AiChatSessionEntry,
  type AiModelOption,
  type AiProviderKind,
  type AiSettingsConfig,
  type AiSkillMode,
} from '../../../shared/ai-assistant';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

type ThreadEntry = AiChatSessionEntry;

const AI_SIDEBAR_WIDTH_KEY = 'dbvolt.aiSidebarWidth';
const AI_SESSIONS_STORAGE_KEY = 'dbvolt.aiChatSessions';
const AI_ACTIVE_SESSION_KEY = 'dbvolt.aiActiveSessionId';
const MIN_AI_WIDTH = 320;
const MAX_AI_WIDTH = 760;
const DEFAULT_AI_WIDTH = 380;
const WIDE_AI_WIDTH = 560;

function createAiSessionId(): string {
  return `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadSavedAiSessions(): AiChatSession[] {
  try {
    const raw = localStorage.getItem(AI_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AiChatSession =>
        Boolean(item && typeof item.id === 'string' && Array.isArray(item.messages))
    );
  } catch {
    return [];
  }
}

function persistAiSessions(sessions: AiChatSession[], activeId: string): void {
  try {
    localStorage.setItem(AI_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    localStorage.setItem(AI_ACTIVE_SESSION_KEY, activeId);
  } catch {
    // Ignore storage error
  }
}

function loadSavedAiWidth(): number {
  try {
    const raw = localStorage.getItem(AI_SIDEBAR_WIDTH_KEY);
    if (!raw) return DEFAULT_AI_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_AI_WIDTH;
    return Math.max(MIN_AI_WIDTH, Math.min(MAX_AI_WIDTH, parsed));
  } catch {
    return DEFAULT_AI_WIDTH;
  }
}

function renderInlineMarkdown(text: string): React.ReactNode {
  const tokens = text.split(/(`[^`\r\n]+`|\*\*[^*\r\n]+\*\*|\*[^*\r\n]+\*)/g);
  return tokens.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded px-1 py-0.2 font-mono text-[10.5px]"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--accent-text)',
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic" style={{ color: 'var(--text-secondary)' }}>
          {renderInlineMarkdown(part.slice(1, -1))}
        </em>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function renderMarkdownBlock(text: string): React.ReactNode {
  const lines = text.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; text: string }> = [];

  const flushList = (keyPrefix: string): void => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const Tag = isOrdered ? 'ol' : 'ul';
    nodes.push(
      <Tag
        key={`${keyPrefix}-list`}
        className={`my-1 space-y-0.5 pl-4 ${isOrdered ? 'list-decimal' : 'list-disc'}`}
      >
        {listItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineMarkdown(item.text)}
          </li>
        ))}
      </Tag>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`b${idx}`);
      return;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      flushList(`h${idx}`);
      nodes.push(
        <div
          key={`h-${idx}`}
          className="pt-1 text-[11.5px] font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          {renderInlineMarkdown(headingMatch[2])}
        </div>
      );
      return;
    }

    const bulletMatch = /^[-*•]\s+(.+)$/.exec(line);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList(`m${idx}`);
      listItems.push({ ordered: false, text: bulletMatch[1] });
      return;
    }

    const numMatch = /^\d+\.\s+(.+)$/.exec(line);
    if (numMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList(`m${idx}`);
      listItems.push({ ordered: true, text: numMatch[1] });
      return;
    }

    flushList(`p${idx}`);
    nodes.push(
      <p key={`p-${idx}`} className="leading-relaxed">
        {renderInlineMarkdown(line)}
      </p>
    );
  });

  flushList('end');
  return <div className="space-y-1.5 text-[11.5px]">{nodes}</div>;
}

export function AiSidebarPane(): React.JSX.Element {
  const language = useWorkspaceStore((s) => s.language);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const connections = useWorkspaceStore((s) => s.connections);
  const databasesByConn = useWorkspaceStore((s) => s.databasesByConn);
  const loadDatabases = useWorkspaceStore((s) => s.loadDatabases);
  const schemaBundles = useWorkspaceStore((s) => s.schemaBundles);
  const loadSchemaBundle = useWorkspaceStore((s) => s.loadSchemaBundle);
  const aiAttachedContext = useWorkspaceStore((s) => s.aiAttachedContext);
  const clearAiAttachedContext = useWorkspaceStore((s) => s.clearAiAttachedContext);
  const setAiSidebarOpen = useWorkspaceStore((s) => s.setAiSidebarOpen);
  const insertSqlIntoActiveTab = useWorkspaceStore((s) => s.insertSqlIntoActiveTab);
  const openNewTab = useWorkspaceStore((s) => s.openNewTab);
  const t = getTranslations(language);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;
  const activeConn =
    connections.find((c) => c.id === activeTab?.connectionId) ?? connections[0] ?? null;
  const dialect = activeConn?.dialect ?? 'mssql';
  const effectiveDb =
    dialect === 'sqlite'
      ? 'main'
      : activeTab?.database || activeConn?.database || null;
  const bundle =
    activeConn && effectiveDb
      ? schemaBundles[`${activeConn.id}::${effectiveDb}`] ?? null
      : null;

  const [showSettings, setShowSettings] = useState(false);
  const [expandedSqlBlocks, setExpandedSqlBlocks] = useState<Record<string, boolean>>({});
  const [aiConfig, setAiConfig] = useState<AiSettingsConfig>(DEFAULT_AI_SETTINGS);
  const [aiApiKey, setAiApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [availableModels, setAvailableModels] = useState<AiModelOption[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [skillMode, setSkillMode] = useState<AiSkillMode>('generate');
  const [selectedDbOverride, setSelectedDbOverride] = useState<string | null>(null);
  const [cursorOffset, setCursorOffset] = useState(0);
  const [mentionIdx, setMentionIdx] = useState(0);
  const [sessions, setSessions] = useState<AiChatSession[]>(() => loadSavedAiSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem(AI_ACTIVE_SESSION_KEY);
      const list = loadSavedAiSessions();
      if (savedId && list.some((s) => s.id === savedId)) return savedId;
    } catch {
      // Ignore storage error
    }
    return createAiSessionId();
  });
  const [showHistory, setShowHistory] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [thread, setThread] = useState<ThreadEntry[]>(() => {
    try {
      const savedId = localStorage.getItem(AI_ACTIVE_SESSION_KEY);
      const list = loadSavedAiSessions();
      const found = list.find((s) => s.id === savedId);
      return found?.messages ?? [];
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => loadSavedAiWidth());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread.length, loading]);

  const startNewChat = (): void => {
    const nextId = createAiSessionId();
    setActiveSessionId(nextId);
    setThread([]);
    setError(null);
    setShowHistory(false);
    setShowSettings(false);
    persistAiSessions(sessions, nextId);
  };

  const openHistorySession = (session: AiChatSession): void => {
    setActiveSessionId(session.id);
    setThread(session.messages);
    setSkillMode(session.skill ?? 'generate');
    if (session.database) setSelectedDbOverride(session.database);
    setError(null);
    setShowHistory(false);
    setShowSettings(false);
    persistAiSessions(sessions, session.id);
  };

  const deleteHistorySession = (sessionId: string): void => {
    const next = sessions.filter((s) => s.id !== sessionId);
    setSessions(next);
    if (sessionId === activeSessionId) {
      const nextId = createAiSessionId();
      setActiveSessionId(nextId);
      setThread([]);
      persistAiSessions(next, nextId);
    } else {
      persistAiSessions(next, activeSessionId);
    }
  };

  const filteredSessions = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.database ?? '').toLowerCase().includes(q) ||
        s.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [sessions, historyQuery]);

  const startResize = (e: React.MouseEvent): void => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    let latestW = startW;
    const onMove = (ev: MouseEvent): void => {
      latestW = Math.max(MIN_AI_WIDTH, Math.min(MAX_AI_WIDTH, startW + (startX - ev.clientX)));
      setSidebarWidth(latestW);
    };
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      try {
        localStorage.setItem(AI_SIDEBAR_WIDTH_KEY, String(latestW));
      } catch {
        // Ignore storage error
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const toggleWideWidth = (): void => {
    const nextW = sidebarWidth >= 480 ? DEFAULT_AI_WIDTH : WIDE_AI_WIDTH;
    setSidebarWidth(nextW);
    try {
      localStorage.setItem(AI_SIDEBAR_WIDTH_KEY, String(nextW));
    } catch {
      // Ignore storage error
    }
  };

  const copySqlBlock = (key: string, sql: string): void => {
    void navigator.clipboard?.writeText(sql).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1500);
    });
  };

  const refreshModels = async (
    prov = aiConfig.provider,
    baseUrl = aiConfig.baseUrl,
    key = aiApiKey
  ): Promise<void> => {
    const api = window.dbvolt?.ai;
    if (!api?.listModels) return;
    setLoadingModels(true);
    try {
      const models = await api.listModels({
        provider: prov,
        baseUrl,
        apiKey: key || undefined,
        customHeaders: aiConfig.customHeaders,
      });
      setAvailableModels(models);
      if (models.length > 0 && !models.some((m) => m.id === aiConfig.model)) {
        setAiConfig((p) => ({ ...p, model: models[0].id }));
      }
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    void window.dbvolt?.ai
      ?.getConfig?.()
      .then((cfg) => {
        if (cfg) {
          setAiConfig(cfg);
          if (!cfg.hasApiKey && AI_PROVIDER_DEFAULTS[cfg.provider].requiresKey) {
            setShowSettings(true);
          } else {
            void window.dbvolt?.ai
              ?.listModels?.()
              .then((models) => {
                if (models) setAvailableModels(models);
              })
              .catch(() => undefined);
          }
        }
      })
      .catch(() => undefined);
  }, []);

  const activeTargetDb =
    selectedDbOverride || aiAttachedContext?.database || effectiveDb;
  const connDatabases = activeConn ? databasesByConn[activeConn.id] ?? [] : [];

  useEffect(() => {
    if (!activeConn || activeConn.dialect === 'sqlite') return;
    if (connDatabases.length === 0) {
      void loadDatabases(activeConn.id).catch(() => undefined);
    }
  }, [activeConn, connDatabases.length, loadDatabases]);

  useEffect(() => {
    if (!activeConn || !activeTargetDb) return;
    const key = `${activeConn.id}::${activeTargetDb}`;
    if (!schemaBundles[key]) {
      void loadSchemaBundle(activeConn.id, activeTargetDb).catch(() => undefined);
    }
  }, [activeConn, activeTargetDb, schemaBundles, loadSchemaBundle]);
  const activeBundle =
    activeConn && activeTargetDb
      ? schemaBundles[`${activeConn.id}::${activeTargetDb}`] ?? bundle
      : bundle;

  const mentionHit = useMemo(
    () => findMentionQueryAtCursor(prompt, cursorOffset),
    [prompt, cursorOffset]
  );

  const mentionItems = useMemo(() => {
    if (!mentionHit) return [];
    const q = mentionHit.query.toLowerCase();
    const items: Array<{ kind: 'db' | 'table'; insert: string; label: string; sub?: string }> = [];

    const dbs = activeConn ? databasesByConn[activeConn.id] ?? [] : [];
    for (const db of dbs) {
      if (!q || db.toLowerCase().includes(q) || `db:${db.toLowerCase()}`.includes(q)) {
        items.push({ kind: 'db', insert: `@db:${db} `, label: `@db:${db}`, sub: 'Database' });
      }
    }

    for (const obj of activeBundle?.objects ?? []) {
      if (obj.kind !== 'table' && obj.kind !== 'view') continue;
      const full = `${obj.schema}.${obj.name}`;
      if (!q || obj.name.toLowerCase().includes(q) || full.toLowerCase().includes(q)) {
        items.push({ kind: 'table', insert: `@${full} `, label: `@${full}`, sub: obj.kind });
      }
    }

    return items.slice(0, 12);
  }, [mentionHit, activeConn, databasesByConn, activeBundle]);

  const applyMention = (item: { kind: 'db' | 'table'; insert: string; label: string }): void => {
    if (!mentionHit) return;
    const before = prompt.slice(0, mentionHit.start);
    const after = prompt.slice(cursorOffset);
    const next = `${before}${item.insert}${after}`;
    const nextPos = before.length + item.insert.length;
    setPrompt(next);
    setCursorOffset(nextPos);
    setMentionIdx(0);
    if (item.kind === 'db' && activeConn) {
      const dbName = item.label.replace(/^@db:/, '');
      void loadSchemaBundle(activeConn.id, dbName);
    }
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.setSelectionRange(nextPos, nextPos);
      }
    });
  };

  const schemaContext = useMemo(() => {
    const mentioned = extractMentionedTargets(prompt);
    const priorityTables = [
      ...(aiAttachedContext?.tableRefs ?? []),
      ...mentioned.tables,
    ];
    const parts: string[] = [];
    const primaryCtx = buildCompactSchemaContext(activeBundle, dialect, 45, priorityTables);
    if (primaryCtx) parts.push(primaryCtx);
    if (activeConn) {
      for (const db of mentioned.databases) {
        if (db.toLowerCase() === (activeTargetDb ?? '').toLowerCase()) continue;
        const otherBundle = schemaBundles[`${activeConn.id}::${db}`];
        if (otherBundle) {
          parts.push(buildCompactSchemaContext(otherBundle, dialect, 25, priorityTables));
        } else {
          parts.push(`Mentioned Database: ${db}`);
        }
      }
    }
    return parts.join('\n\n');
  }, [activeBundle, dialect, prompt, aiAttachedContext, activeConn, activeTargetDb, schemaBundles]);

  const tableCount = useMemo(
    () => bundle?.objects.filter((o) => o.kind === 'table' || o.kind === 'view').length ?? 0,
    [bundle]
  );

  const selectedSql =
    activeTab && activeTab.selection && activeTab.selection.to > activeTab.selection.from
      ? activeTab.sql.slice(activeTab.selection.from, activeTab.selection.to)
      : '';
  const currentSql = activeTab?.sql ?? '';
  const lastError =
    activeTab?.result?.messages.find((m) => m.level === 'error')?.text ?? null;

  const handleSaveSettings = async (): Promise<void> => {
    setSavingConfig(true);
    setError(null);
    try {
      const api = window.dbvolt;
      if (!api?.ai?.saveConfig) {
        throw new Error(
          'AI Settings API is not available yet. Please restart npm run dev.'
        );
      }
      const saved = await api.ai.saveConfig({
        provider: aiConfig.provider,
        model: aiConfig.model,
        baseUrl: aiConfig.baseUrl,
        apiKey: aiApiKey || undefined,
        keepExistingApiKey: true,
        includeSchemaContext: aiConfig.includeSchemaContext,
      });
      setAiConfig(saved);
      setAiApiKey('');
      void refreshModels(saved.provider, saved.baseUrl, '').catch(() => undefined);
      setSavedFlash(true);
      window.setTimeout(() => {
        setSavedFlash(false);
        setShowSettings(false);
      }, 700);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const sendPrompt = async (customText?: string): Promise<void> => {
    const text = (customText ?? prompt).trim();
    if (!text || loading) return;

    const nextThread: ThreadEntry[] = [...thread, { role: 'user', content: text }];
    setThread(nextThread);
    if (!customText) setPrompt('');
    setLoading(true);
    setError(null);

    try {
      const api = window.dbvolt;
      if (!api?.ai?.ask) {
        throw new Error(
          'AI Assistant API is not available yet. Please restart npm run dev.'
        );
      }
      const effectiveSqlForAi =
        aiAttachedContext?.sql?.trim() || selectedSql.trim() || currentSql;
      const res = await api.ai.ask({
        messages: nextThread.map((m) => ({ role: m.role, content: m.content })),
        skill: skillMode,
        dialect,
        database: activeTargetDb,
        schemaContext,
        currentSql: effectiveSqlForAi,
        errorMessage: lastError ?? undefined,
      });
      const completedThread: ThreadEntry[] = [
        ...nextThread,
        { role: 'assistant', content: res.reply, extractedSql: res.extractedSql },
      ];
      setThread(completedThread);
      const savedSession: AiChatSession = {
        id: activeSessionId,
        title: deriveAiSessionTitle(completedThread),
        skill: skillMode,
        database: activeTargetDb,
        updatedAt: Date.now(),
        messages: completedThread,
      };
      setSessions((prev) => {
        const nextList = upsertAiChatSession(prev, savedSession);
        persistAiSessions(nextList, activeSessionId);
        return nextList;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <aside
      aria-label={t.aiAssistantTitle}
      className="relative flex h-full shrink-0 flex-col border-l"
      style={{
        width: `${sidebarWidth}px`,
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Left-edge drag resizer */}
      <div
        role="separator"
        aria-orientation="vertical"
        title={language === 'id' ? 'Geser untuk ubah lebar panel AI' : 'Drag to resize AI panel'}
        onMouseDown={startResize}
        className="absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize transition-colors hover:bg-amber-400/40"
      />

      {/* Sidebar Header */}
      <div
        className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b px-3"
        style={{
          backgroundColor: 'var(--bg-tabstrip)',
          borderColor: 'var(--border-hairline)',
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: '#fbbf24' }} />
          <span className="truncate text-xs font-semibold">{t.aiAssistantTitle}</span>
          <span
            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]"
            style={{
              backgroundColor: 'var(--bg-control)',
              color: 'var(--accent-text)',
            }}
            title={effectiveDb ? `${dialect.toUpperCase()} · ${effectiveDb}` : dialect.toUpperCase()}
          >
            {dialect.toUpperCase()}
            {tableCount > 0 ? ` · ${tableCount}t` : ''}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={startNewChat}
            title={language === 'id' ? 'Chat AI baru' : 'New AI chat'}
            aria-label="New AI chat"
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setShowSettings(false);
              setShowHistory((v) => !v);
            }}
            title={language === 'id' ? 'Riwayat Chat AI' : 'AI Chat History'}
            aria-label="AI Chat History"
            className="relative flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: showHistory && !showSettings ? 'var(--accent-soft)' : undefined,
              color: showHistory && !showSettings ? 'var(--accent-text)' : 'var(--text-muted)',
            }}
          >
            <History className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleWideWidth}
            title={
              sidebarWidth >= 480
                ? language === 'id'
                  ? 'Perkecil lebar panel'
                  : 'Compact panel width'
                : language === 'id'
                  ? 'Lebarkan panel AI'
                  : 'Expand panel width'
            }
            aria-label="Toggle AI panel width"
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            {sidebarWidth >= 480 ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowHistory(false);
              setShowSettings((v) => !v);
            }}
            title={t.aiConfigureBtn}
            aria-label={t.aiConfigureBtn}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: showSettings ? 'var(--accent-soft)' : undefined,
              color: showSettings ? 'var(--accent-text)' : 'var(--text-muted)',
            }}
          >
            <Settings2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setAiSidebarOpen(false)}
            title="Close AI Sidebar"
            aria-label="Close AI Sidebar"
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Dedicated AI Settings Panel */}
      {showSettings ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
          <div>
            <div className="font-semibold">{t.aiSettingsSection}</div>
            <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t.aiSettingsDesc}
            </p>
          </div>

          <label className="block">
            <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Provider
            </span>
            <select
              value={aiConfig.provider}
              onChange={(e) => {
                const nextProv = e.target.value as AiProviderKind;
                const meta = AI_PROVIDER_DEFAULTS[nextProv];
                setAiConfig((prev) => ({
                  ...prev,
                  provider: nextProv,
                  model: meta.defaultModel,
                  baseUrl: meta.defaultBaseUrl,
                  // The saved key and headers belong to the previous provider
                  hasApiKey: false,
                  customHeaders: [],
                }));
              }}
              className="w-full rounded-lg px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {(Object.keys(AI_PROVIDER_DEFAULTS) as AiProviderKind[]).map((k) => (
                <option key={k} value={k}>
                  {AI_PROVIDER_DEFAULTS[k].label}
                </option>
              ))}
            </select>
          </label>

          <div className="block">
            <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {language === 'id' ? 'Model Tersedia' : 'Available Model'}
            </span>
            <div className="flex items-center gap-1.5">
              <select
                value={aiConfig.model}
                onChange={(e) => setAiConfig((p) => ({ ...p, model: e.target.value }))}
                className="min-w-0 flex-1 rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {availableModels.length === 0 ? (
                  <option value={aiConfig.model}>{aiConfig.model}</option>
                ) : (
                  availableModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                disabled={loadingModels}
                onClick={() =>
                  void refreshModels().catch((err) =>
                    setError(err instanceof Error ? err.message : String(err))
                  )
                }
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
                title={language === 'id' ? 'Muat daftar model' : 'Load models'}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingModels ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Base URL
            </span>
            <input
              type="text"
              value={aiConfig.baseUrl}
              onChange={(e) => setAiConfig((p) => ({ ...p, baseUrl: e.target.value }))}
              className="w-full rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          <div className="block">
            <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
              API Key {aiConfig.hasApiKey ? '(saved)' : ''}
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                placeholder={
                  aiConfig.hasApiKey
                    ? '•••••••• (keep existing)'
                    : AI_PROVIDER_DEFAULTS[aiConfig.provider].requiresKey
                      ? 'Paste your API key...'
                      : 'Optional for Ollama'
                }
                className="min-w-0 flex-1 rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <label className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={aiConfig.includeSchemaContext}
              onChange={(e) =>
                setAiConfig((p) => ({ ...p, includeSchemaContext: e.target.checked }))
              }
            />
            <span>Include table & column schema context</span>
          </label>

          {error && (
            <div
              className="rounded-xl px-3 py-2 text-[11px]"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.12)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: 'var(--status-err)',
              }}
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={savingConfig}
              onClick={() => void handleSaveSettings()}
              className="dbvolt-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              {savedFlash && <Check className="h-3.5 w-3.5" />}
              <span>{savedFlash ? t.aiSavedToast : t.aiSaveConfigBtn}</span>
            </button>
          </div>
        </div>
      ) : showHistory ? (
        <div className="flex min-h-0 flex-1 flex-col text-xs">
          <div
            className="flex items-center justify-between gap-2 border-b px-3 py-2"
            style={{
              backgroundColor: 'var(--bg-tabstrip)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <span className="font-semibold">
              {language === 'id' ? 'Riwayat Chat AI' : 'AI Chat History'} ({sessions.length})
            </span>
            {sessions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const nextId = createAiSessionId();
                  setSessions([]);
                  setActiveSessionId(nextId);
                  setThread([]);
                  persistAiSessions([], nextId);
                }}
                className="rounded px-2 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--status-err)' }}
              >
                {language === 'id' ? 'Hapus Semua' : 'Clear All'}
              </button>
            )}
          </div>

          <div className="border-b px-3 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
            <div
              className="flex items-center gap-1.5 rounded-lg px-2 py-1"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder={language === 'id' ? 'Cari riwayat chat...' : 'Search chat history...'}
                className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
            {filteredSessions.length === 0 ? (
              <div className="py-10 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {language === 'id' ? 'Belum ada riwayat chat AI.' : 'No AI chat history yet.'}
              </div>
            ) : (
              filteredSessions.map((sess) => {
                const isCurrent = sess.id === activeSessionId;
                const skillOpt = AI_SKILL_OPTIONS.find((s) => s.id === sess.skill);
                return (
                  <div
                    key={sess.id}
                    className="group flex items-start justify-between gap-2 rounded-xl p-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: isCurrent ? 'var(--accent-soft)' : 'var(--bg-control)',
                      border: `1px solid ${
                        isCurrent ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                      }`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => openHistorySession(sess)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div
                        className="truncate text-[11.5px] font-medium"
                        style={{ color: isCurrent ? 'var(--accent-text)' : 'var(--text-primary)' }}
                      >
                        {sess.title}
                      </div>
                      <div
                        className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {skillOpt && (
                          <span className="rounded bg-black/20 px-1.5 py-0.2">
                            {language === 'id' ? skillOpt.labelId : skillOpt.labelEn}
                          </span>
                        )}
                        {sess.database && (
                          <span className="font-mono">{sess.database}</span>
                        )}
                        <span>
                          · {sess.messages.length} msg ·{' '}
                          {new Date(sess.updatedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHistorySession(sess.id)}
                      title={language === 'id' ? 'Hapus riwayat' : 'Delete session'}
                      className="shrink-0 rounded p-1 opacity-60 transition-opacity hover:bg-black/20 hover:opacity-100"
                      style={{ color: 'var(--status-err)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Compact Skill Mode + Target Database Bar */}
          {/* Chat Thread */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3 text-xs">
            {thread.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-3 py-6 text-center">
                <div
                  className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    border: '1px solid var(--btn-primary-border)',
                  }}
                >
                  <Sparkles className="h-5 w-5" style={{ color: 'var(--accent-text)' }} />
                </div>
                <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {t.aiEmptyTitle}
                </div>
                <p className="mt-1 max-w-[280px] text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {t.aiEmptyHint}
                </p>

                <div className="mt-4 flex w-full max-w-[300px] flex-col gap-1.5">
                  {[
                    {
                      skill: 'explain' as AiSkillMode,
                      label:
                        language === 'id'
                          ? 'Jelaskan query yang sedang dibuka'
                          : 'Explain the active query',
                    },
                    {
                      skill: 'optimize' as AiSkillMode,
                      label:
                        language === 'id'
                          ? 'Optimasi & cek index query ini'
                          : 'Optimize & suggest indexes',
                    },
                    {
                      skill: 'generate' as AiSkillMode,
                      label:
                        language === 'id'
                          ? 'Buatkan query SELECT dengan JOIN'
                          : 'Generate a SELECT query with JOIN',
                    },
                  ].map((starter) => (
                    <button
                      key={starter.label}
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setSkillMode(starter.skill);
                        void sendPrompt(starter.label);
                      }}
                      className="flex items-center justify-between rounded-xl px-3 py-2 text-left text-[11px] transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span className="truncate">{starter.label}</span>
                      <CornerDownLeft className="h-3 w-3 shrink-0 opacity-60" />
                    </button>
                  ))}
                </div>

                {!aiConfig.hasApiKey && AI_PROVIDER_DEFAULTS[aiConfig.provider].requiresKey && (
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-text)',
                    }}
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span>{t.aiConfigureBtn}</span>
                  </button>
                )}
              </div>
            ) : (
              thread.map((msg, idx) => {
                if (msg.role === 'user') {
                  return (
                    <div key={idx} className="flex justify-end">
                      <div
                        className="max-w-[88%] rounded-2xl rounded-tr-sm px-3 py-2 shadow-sm"
                        style={{
                          backgroundColor: 'var(--accent-soft)',
                          border: '1px solid var(--btn-primary-border)',
                        }}
                      >
                        <div className="whitespace-pre-wrap break-words text-[11.5px] leading-relaxed">
                          {msg.content}
                        </div>
                      </div>
                    </div>
                  );
                }

                const segments = splitAiResponseSegments(msg.content);

                return (
                  <div key={idx} className="space-y-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="flex h-5 w-5 items-center justify-center rounded-md"
                        style={{ backgroundColor: 'var(--accent-soft)' }}
                      >
                        <Bot className="h-3 w-3" style={{ color: 'var(--accent-text)' }} />
                      </span>
                      <span
                        className="text-[10.5px] font-semibold"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        DBVolt AI
                      </span>
                    </div>

                    <div className="space-y-2.5 pl-1">
                      {segments.map((seg, sIdx) => {
                        if (seg.kind === 'text') {
                          return (
                            <div
                              key={sIdx}
                              className="break-words text-[11.5px]"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {renderMarkdownBlock(seg.text)}
                            </div>
                          );
                        }

                        const blockKey = `${idx}-${sIdx}`;
                        const isCopied = copiedKey === blockKey;
                        const lineCount = seg.code.split(/\r?\n/).length;
                        const isLong = lineCount > 12;
                        const isExpanded = Boolean(expandedSqlBlocks[blockKey]);

                        return (
                          <div
                            key={sIdx}
                            className="overflow-hidden rounded-xl border"
                            style={{
                              backgroundColor: 'var(--bg-app)',
                              borderColor: 'var(--border-hairline)',
                            }}
                          >
                            <div
                              className="flex items-center justify-between gap-1.5 border-b px-2.5 py-1.5"
                              style={{
                                backgroundColor: 'var(--bg-tabstrip)',
                                borderColor: 'var(--border-hairline)',
                              }}
                            >
                              <span
                                className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase"
                                style={{ color: 'var(--accent-text)' }}
                              >
                                <FileCode2 className="h-3 w-3" />
                                <span>{seg.lang || 'SQL'}</span>
                                <span className="font-normal opacity-65">({lineCount}L)</span>
                              </span>

                              <div className="flex items-center gap-1">
                                {isLong && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSqlBlocks((prev) => ({
                                        ...prev,
                                        [blockKey]: !isExpanded,
                                      }))
                                    }
                                    className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    {isExpanded ? (
                                      <ChevronUp className="h-3 w-3" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" />
                                    )}
                                    <span>
                                      {isExpanded
                                        ? language === 'id'
                                          ? 'Ringkas'
                                          : 'Collapse'
                                        : language === 'id'
                                          ? 'Perluas'
                                          : 'Expand'}
                                    </span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => copySqlBlock(blockKey, seg.code)}
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                                  style={{ color: 'var(--text-secondary)' }}
                                  title={language === 'id' ? 'Salin SQL' : 'Copy SQL'}
                                >
                                  {isCopied ? (
                                    <Check className="h-3 w-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                  <span>{isCopied ? (language === 'id' ? 'Disalin' : 'Copied') : 'Copy'}</span>
                                </button>
                              </div>
                            </div>

                            <pre
                              className={`overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed select-text ${
                                isLong && !isExpanded ? 'max-h-56 overflow-y-auto' : ''
                              }`}
                              style={{ color: 'var(--text-primary)' }}
                            >
                              <code>{seg.code}</code>
                            </pre>

                            <div
                              className="flex flex-wrap items-center justify-end gap-1.5 border-t px-2.5 py-1.5"
                              style={{
                                backgroundColor: 'var(--bg-panel)',
                                borderColor: 'var(--border-hairline)',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => insertSqlIntoActiveTab(seg.code)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                                style={{
                                  backgroundColor: 'var(--bg-control)',
                                  border: '1px solid var(--border-hairline)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                <CornerDownLeft className="h-3 w-3" />
                                <span>{t.historyInsertSql}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  openNewTab({
                                    title: 'AI Query.sql',
                                    connectionId: activeConn?.id ?? null,
                                    database: activeTargetDb,
                                    sql: seg.code,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors hover:opacity-90"
                                style={{
                                  backgroundColor: 'var(--accent-soft)',
                                  border: '1px solid var(--btn-primary-border)',
                                  color: 'var(--accent-text)',
                                }}
                              >
                                <FilePlus2 className="h-3 w-3" />
                                <span>{t.historyOpenNewTab}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t.aiThinking}</span>
              </div>
            )}

            {error && (
              <div
                className="rounded-xl px-3 py-2 text-[11px]"
                style={{
                  backgroundColor: 'rgba(248, 113, 113, 0.12)',
                  border: '1px solid rgba(248, 113, 113, 0.35)',
                  color: 'var(--status-err)',
                }}
              >
                {error}
              </div>
            )}
            <div ref={threadEndRef} />
          </div>

          {/* Antigravity-style Active Model Selector Bar + Attached Context + Input Box */}
          <div
            className="relative border-t p-2.5 space-y-2"
            style={{
              backgroundColor: 'var(--bg-tabstrip)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            {mentionItems.length > 0 && (
              <div
                role="listbox"
                className="dbvolt-pane-enter absolute right-2.5 bottom-full left-2.5 z-50 mb-1 max-h-48 overflow-y-auto rounded-xl p-1 shadow-2xl"
                style={{
                  backgroundColor: 'var(--bg-popover)',
                  border: '1px solid var(--border-popover)',
                }}
              >
                {mentionItems.map((item, idx) => (
                  <button
                    key={item.label}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyMention(item);
                    }}
                    onMouseEnter={() => setMentionIdx(idx)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors"
                    style={{
                      backgroundColor: idx === mentionIdx ? 'var(--accent-soft)' : 'transparent',
                      color: idx === mentionIdx ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 font-mono">
                      {item.kind === 'db' ? (
                        <Database className="h-3 w-3 shrink-0 text-amber-400" />
                      ) : (
                        <Table2 className="h-3 w-3 shrink-0 text-sky-400" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.sub && (
                      <span className="shrink-0 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {item.sub}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {aiAttachedContext && (
              <div
                className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-[10.5px]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  border: '1px solid var(--btn-primary-border)',
                  color: 'var(--accent-text)',
                }}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {aiAttachedContext.sql && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <FileCode2 className="h-3 w-3 shrink-0" />
                      <span className="truncate">
                        {aiAttachedContext.label || 'Selected SQL'} ({aiAttachedContext.sql.split(/\r?\n/).length}L)
                      </span>
                    </span>
                  )}
                  {(aiAttachedContext.tableRefs ?? []).map((tbl) => (
                    <span key={tbl} className="rounded bg-black/20 px-1.5 py-0.2 font-mono">
                      @{tbl}
                    </span>
                  ))}
                  {aiAttachedContext.database && (
                    <span className="rounded bg-black/20 px-1.5 py-0.2 font-mono">
                      @db:{aiAttachedContext.database}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={clearAiAttachedContext}
                  className="rounded p-0.5 hover:bg-white/10"
                  title="Detach context"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {lastError && (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setSkillMode('optimize');
                    void sendPrompt('Fix the reported SQL error in the current query.');
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{
                    backgroundColor: 'rgba(248, 113, 113, 0.14)',
                    color: 'var(--status-err)',
                  }}
                >
                  <Wand2 className="h-3 w-3" />
                  <span>{t.aiQuickFixError}</span>
                </button>
              </div>
            )}

            <div
              className="rounded-xl p-2 space-y-1.5 transition-colors focus-within:border-[var(--btn-primary-border)]"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              {/* Mode Selector Strip (single horizontal row, never wraps awkwardly) */}
              <div
                className="dbvolt-no-scrollbar flex items-center gap-1 overflow-x-auto border-b pb-1.5"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {AI_SKILL_OPTIONS.map((sk) => {
                  const active = skillMode === sk.id;
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      onClick={() => setSkillMode(sk.id)}
                      className="shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        border: `1px solid ${
                          active ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                        }`,
                        color: active ? 'var(--accent-text)' : 'var(--text-muted)',
                      }}
                    >
                      {language === 'id' ? sk.labelId : sk.labelEn}
                    </button>
                  );
                })}
              </div>

              <textarea
                ref={inputRef}
                rows={2}
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  setCursorOffset(e.target.selectionStart ?? e.target.value.length);
                  setMentionIdx(0);
                }}
                onClick={(e) =>
                  setCursorOffset(e.currentTarget.selectionStart ?? prompt.length)
                }
                onKeyDown={(e) => {
                  if (mentionItems.length > 0) {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setMentionIdx((i) => (i + 1) % mentionItems.length);
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setMentionIdx((i) => (i - 1 + mentionItems.length) % mentionItems.length);
                      return;
                    }
                    if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                      e.preventDefault();
                      applyMention(mentionItems[mentionIdx] ?? mentionItems[0]);
                      return;
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendPrompt();
                  }
                }}
                placeholder={`${t.aiPromptPlaceholder} (@ table / db)`}
                className="w-full resize-none bg-transparent px-1 py-0.5 text-xs outline-none"
                style={{ color: 'var(--text-primary)' }}
              />

              <div className="flex items-center justify-between gap-1.5 pt-0.5">
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  {activeConn && (
                    <div
                      className="flex h-[24px] max-w-[115px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[10.5px]"
                      style={{
                        backgroundColor: 'var(--bg-panel)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <Database className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      <select
                        value={activeTargetDb ?? ''}
                        onChange={(e) => setSelectedDbOverride(e.target.value || null)}
                        aria-label="Target AI Database"
                        className="min-w-0 truncate bg-transparent font-mono text-[10.5px] outline-none"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {connDatabases.length === 0 ? (
                          <option value={activeTargetDb ?? ''}>
                            {activeTargetDb || 'No database'}
                          </option>
                        ) : (
                          connDatabases.map((db) => (
                            <option
                              key={db}
                              value={db}
                              style={{
                                backgroundColor: 'var(--bg-popover)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {db}
                            </option>
                          ))
                        )}
                      </select>
                    </div>
                  )}

                  <select
                    value={aiConfig.model}
                    onChange={(e) => {
                      const nextModel = e.target.value;
                      setAiConfig((p) => ({ ...p, model: nextModel }));
                      void window.dbvolt?.ai?.saveConfig?.({
                        configName: aiConfig.configName,
                        provider: aiConfig.provider,
                        model: nextModel,
                        baseUrl: aiConfig.baseUrl,
                        keepExistingApiKey: true,
                        includeSchemaContext: aiConfig.includeSchemaContext,
                        maxOutputTokens: aiConfig.maxOutputTokens ?? null,
                        customHeaders: aiConfig.customHeaders ?? [],
                      });
                    }}
                    className="h-[24px] min-w-0 flex-1 truncate rounded-md px-1.5 font-mono text-[10.5px] outline-none hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                    aria-label="Select AI model"
                  >
                    {availableModels.length === 0 ? (
                      <option value={aiConfig.model}>{aiConfig.model}</option>
                    ) : (
                      availableModels.map((m) => (
                        <option
                          key={m.id}
                          value={m.id}
                          style={{
                            backgroundColor: 'var(--bg-popover)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {m.label}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={loadingModels}
                    onClick={() =>
                      void refreshModels().catch((err) =>
                        setError(err instanceof Error ? err.message : String(err))
                      )
                    }
                    title={language === 'id' ? 'Muat ulang model' : 'Refresh models'}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={loading || !prompt.trim()}
                  onClick={() => void sendPrompt()}
                  className="dbvolt-btn-primary inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg disabled:opacity-45"
                  title={t.aiSendBtn}
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
