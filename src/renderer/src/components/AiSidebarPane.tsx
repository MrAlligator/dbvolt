import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CornerDownLeft,
  Database,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus2,
  Loader2,
  RefreshCw,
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
  extractMentionedTargets,
  findMentionQueryAtCursor,
  type AiChatMessage,
  type AiModelOption,
  type AiProviderKind,
  type AiSettingsConfig,
  type AiSkillMode,
} from '../../../shared/ai-assistant';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';

interface ThreadEntry extends AiChatMessage {
  extractedSql?: string | null;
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
  const [thread, setThread] = useState<ThreadEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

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
      setThread((prev) => [
        ...prev,
        { role: 'assistant', content: res.reply, extractedSql: res.extractedSql },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <aside
      aria-label={t.aiAssistantTitle}
      className="flex h-full w-[360px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Sidebar Header */}
      <div
        className="flex h-[36px] shrink-0 items-center justify-between gap-2 border-b px-3"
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

        <div className="flex shrink-0 items-center gap-1">
          {thread.length > 0 && !showSettings && (
            <button
              type="button"
              onClick={() => setThread([])}
              title="Clear chat"
              className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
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
      ) : (
        <>
          {/* Skill Mode + Target Database Selector */}
          <div
            className="space-y-1.5 border-b px-3 py-2"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex flex-wrap items-center gap-1">
              {AI_SKILL_OPTIONS.map((sk) => {
                const active = skillMode === sk.id;
                return (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => setSkillMode(sk.id)}
                    className="rounded-md px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-control)',
                      border: `1px solid ${
                        active ? 'var(--btn-primary-border)' : 'var(--border-hairline)'
                      }`,
                      color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                    }}
                  >
                    {language === 'id' ? sk.labelId : sk.labelEn}
                  </button>
                );
              })}
            </div>

            {activeConn && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <Database className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <select
                  value={activeTargetDb ?? ''}
                  onChange={(e) => setSelectedDbOverride(e.target.value || null)}
                  aria-label="Target AI Database"
                  className="min-w-0 flex-1 rounded-md px-2 py-0.5 font-mono text-[11px] outline-none"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {connDatabases.length === 0 ? (
                    <option value={activeTargetDb ?? ''}>
                      {activeTargetDb || 'No database'}
                    </option>
                  ) : (
                    connDatabases.map((db) => (
                      <option key={db} value={db}>
                        {db}
                      </option>
                    ))
                  )}
                </select>
                {lastError && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setSkillMode('optimize');
                      void sendPrompt('Fix the reported SQL error in the current query.');
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium"
                    style={{
                      backgroundColor: 'rgba(248, 113, 113, 0.14)',
                      color: 'var(--status-err)',
                    }}
                  >
                    <Wand2 className="h-3 w-3" />
                    <span>{t.aiQuickFixError}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Chat Thread */}
          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
            {thread.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-3 py-8 text-center">
                <Bot className="mb-2 h-7 w-7 opacity-40" style={{ color: 'var(--accent-text)' }} />
                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {t.aiEmptyTitle}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {t.aiEmptyHint}
                </p>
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
              thread.map((msg, idx) => (
                <div
                  key={idx}
                  className="rounded-xl p-2.5"
                  style={{
                    backgroundColor:
                      msg.role === 'user' ? 'var(--accent-soft)' : 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  <div
                    className="mb-1 text-[10px] font-semibold uppercase tracking-wide"
                    style={{
                      color:
                        msg.role === 'user' ? 'var(--accent-text)' : 'var(--text-muted)',
                    }}
                  >
                    {msg.role === 'user' ? 'You' : 'AI'}
                  </div>
                  <div className="whitespace-pre-wrap break-words text-[11.5px] leading-relaxed">
                    {msg.content}
                  </div>
                  {msg.extractedSql && (
                    <div
                      className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <button
                        type="button"
                        onClick={() => insertSqlIntoActiveTab(msg.extractedSql!)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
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
                            database: effectiveDb,
                            sql: msg.extractedSql!,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--accent-text)',
                        }}
                      >
                        <FilePlus2 className="h-3 w-3" />
                        <span>{t.historyOpenNewTab}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))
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

            <div className="flex items-center justify-between gap-1.5">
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
                className="min-w-0 flex-1 rounded-lg px-2 py-1 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--accent-text)',
                }}
                aria-label="Select AI model"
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
                title={language === 'id' ? 'Muat ulang model' : 'Refresh models'}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="flex items-end gap-2">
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
                className="min-w-0 flex-1 resize-none rounded-xl px-2.5 py-2 text-xs outline-none"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                disabled={loading || !prompt.trim()}
                onClick={() => void sendPrompt()}
                className="dbvolt-btn-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl disabled:opacity-45"
                title={t.aiSendBtn}
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </aside>
  );
}
