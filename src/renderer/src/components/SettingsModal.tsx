import React, { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  FileCode2,
  Globe,
  Keyboard,
  ListFilter,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  AI_PROVIDER_DEFAULTS,
  DEFAULT_AI_SETTINGS,
  type AiModelOption,
  type AiProviderKind,
  type AiSettingsConfig,
} from '../../../shared/ai-assistant';
import type { SqlFormatStyle } from '../../../shared/sql-formatter';
import type { AppUpdateStatus, UiFontScale, UiLanguage, UiTheme } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { RowLimitControl } from './RowLimitControl';

type SettingsTabId = 'appearance' | 'editor' | 'results' | 'ai';

export function SettingsModal(): React.JSX.Element | null {
  const settingsOpen = useWorkspaceStore((s) => s.settingsOpen);
  const theme = useWorkspaceStore((s) => s.theme);
  const language = useWorkspaceStore((s) => s.language);
  const fontScale = useWorkspaceStore((s) => s.fontScale);
  const defaultRowLimit = useWorkspaceStore((s) => s.defaultRowLimit);
  const sqlFormatStyle = useWorkspaceStore((s) => s.sqlFormatStyle);
  const autoFormatSql = useWorkspaceStore((s) => s.autoFormatSql);
  const autoAliasTables = useWorkspaceStore((s) => s.autoAliasTables);

  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const setUpdateModalOpen = useWorkspaceStore((s) => s.setUpdateModalOpen);
  const setTheme = useWorkspaceStore((s) => s.setTheme);
  const setLanguage = useWorkspaceStore((s) => s.setLanguage);
  const setFontScale = useWorkspaceStore((s) => s.setFontScale);
  const setDefaultRowLimit = useWorkspaceStore((s) => s.setDefaultRowLimit);
  const setSqlFormatStyle = useWorkspaceStore((s) => s.setSqlFormatStyle);
  const setAutoFormatSql = useWorkspaceStore((s) => s.setAutoFormatSql);
  const setAutoAliasTables = useWorkspaceStore((s) => s.setAutoAliasTables);

  const [activeSection, setActiveSection] = useState<SettingsTabId>('appearance');
  const [searchQuery, setSearchQuery] = useState('');
  const [aiConfig, setAiConfig] = useState<AiSettingsConfig>(DEFAULT_AI_SETTINGS);
  const [aiApiKey, setAiApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const updater = window.dbvolt?.updater;
    if (!updater) return;
    void updater.getState().then((s) => setUpdateStatus(s)).catch(() => undefined);
    return updater.onStatus((next) => setUpdateStatus(next));
  }, [settingsOpen]);
  const [aiBusy, setAiBusy] = useState(false);
  const [availableModels, setAvailableModels] = useState<AiModelOption[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);

  const fetchModelsForForm = async (
    prov = aiConfig.provider,
    baseUrl = aiConfig.baseUrl,
    key = aiApiKey
  ): Promise<AiModelOption[]> => {
    const api = window.dbvolt?.ai;
    if (!api?.listModels) return [];
    setLoadingModels(true);
    try {
      const models = await api.listModels({
        provider: prov,
        baseUrl,
        apiKey: key || undefined,
        customHeaders: (aiConfig.customHeaders ?? []).filter((h) => h.key.trim().length > 0),
      });
      setAvailableModels(models);
      if (models.length > 0 && !models.some((m) => m.id === aiConfig.model)) {
        setAiConfig((p) => ({ ...p, model: models[0].id }));
      }
      return models;
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (!settingsOpen) return;
    setAiStatusMsg(null);
    void window.dbvolt?.ai
      ?.getConfig?.()
      .then((cfg) => {
        if (cfg) {
          setAiConfig(cfg);
          if (cfg.hasApiKey || !AI_PROVIDER_DEFAULTS[cfg.provider].requiresKey) {
            void window.dbvolt?.ai?.listModels?.().then((m) => {
              if (m) setAvailableModels(m);
            }).catch(() => undefined);
          }
        }
      })
      .catch(() => undefined);
  }, [settingsOpen]);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, setSettingsOpen]);

  if (!settingsOpen) {
    return null;
  }

  const t = getTranslations(language);

  const themeCards: Array<{
    id: UiTheme;
    title: string;
    desc: string;
    bg: string;
    bar: string;
    accent: string;
  }> = [
    {
      id: 'midnight',
      title: t.themeMidnight,
      desc: t.themeMidnightDesc,
      bg: '#16171d',
      bar: '#1e1f26',
      accent: '#2b7de9',
    },
    {
      id: 'ocean',
      title: t.themeOcean,
      desc: t.themeOceanDesc,
      bg: '#0c1320',
      bar: '#111b2d',
      accent: '#38bdf8',
    },
    {
      id: 'daylight',
      title: t.themeDaylight,
      desc: t.themeDaylightDesc,
      bg: '#f8fafc',
      bar: '#ffffff',
      accent: '#2563eb',
    },
  ];

  const langOptions: Array<{ id: UiLanguage; label: string; tag: string }> = [
    { id: 'en', label: 'English', tag: 'Default' },
    { id: 'id', label: 'Bahasa Indonesia', tag: 'ID' },
  ];

  const fontOptions: Array<{ id: UiFontScale; label: string; sizeHint: string }> = [
    { id: 'compact', label: t.fontCompact, sizeHint: '13px' },
    { id: 'default', label: t.fontDefault, sizeHint: '14px' },
    { id: 'large', label: t.fontLarge, sizeHint: '15.5px' },
    { id: 'xlarge', label: t.fontXLarge, sizeHint: '17px' },
  ];

  const formatStyles: Array<{ id: SqlFormatStyle; title: string; desc: string }> = [
    { id: 'standard', title: t.formatStyleStandard, desc: t.formatStyleStandardDesc },
    { id: 'compact', title: t.formatStyleCompact, desc: t.formatStyleCompactDesc },
    { id: 'river', title: t.formatStyleRiver, desc: t.formatStyleRiverDesc },
  ];

  const navItems: Array<{
    id: SettingsTabId;
    label: string;
    keywords: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'appearance',
      label: t.appearanceSection,
      keywords: 'theme tema font bahasa language appearance tampilan',
      icon: <Palette className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />,
    },
    {
      id: 'editor',
      label: 'SQL Editor',
      keywords: 'sql editor format alias script writer',
      icon: <FileCode2 className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />,
    },
    {
      id: 'results',
      label: t.resultsTab,
      keywords: 'result grid row limit batas baris tabel',
      icon: <Table2 className="h-3.5 w-3.5" style={{ color: '#34d399' }} />,
    },
    {
      id: 'ai',
      label: `${t.aiSettingsSection} & ${t.shortcutsSection}`,
      keywords: 'ai gemini openai claude ollama api key endpoint header token model shortcut pintasan',
      icon: <Sparkles className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />,
    },
  ];

  const handleSaveAiConfig = async (alsoTest: boolean): Promise<void> => {
    setAiBusy(true);
    setAiStatusMsg(null);
    try {
      const api = window.dbvolt?.ai;
      if (!api?.saveConfig) {
        throw new Error(
          language === 'id'
            ? 'API AI belum termuat. Silakan restart `npm run dev` (Ctrl+C lalu jalankan ulang).'
            : 'AI API is not loaded yet. Please restart `npm run dev`.'
        );
      }
      const saved = await api.saveConfig({
        configName: aiConfig.configName || 'Default',
        provider: aiConfig.provider,
        model: aiConfig.model,
        baseUrl: aiConfig.baseUrl,
        apiKey: aiApiKey || undefined,
        keepExistingApiKey: true,
        includeSchemaContext: aiConfig.includeSchemaContext,
        maxOutputTokens: aiConfig.maxOutputTokens ?? null,
        customHeaders: (aiConfig.customHeaders ?? []).filter((h) => h.key.trim().length > 0),
      });
      setAiConfig(saved);
      setAiApiKey('');

      if (alsoTest) {
        const models = await fetchModelsForForm(saved.provider, saved.baseUrl, '');
        setAiStatusMsg({
          kind: 'ok',
          text:
            language === 'id'
              ? `Tersambung ke ${AI_PROVIDER_DEFAULTS[saved.provider].label} (${models.length} model tersedia).`
              : `Connected to ${AI_PROVIDER_DEFAULTS[saved.provider].label} (${models.length} models available).`,
        });
      } else {
        setAiStatusMsg({
          kind: 'ok',
          text:
            language === 'id'
              ? 'Konfigurasi AI berhasil disimpan.'
              : 'AI configuration saved.',
        });
      }
    } catch (err) {
      setAiStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="flex h-[600px] max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header + Search Bar */}
        <div
          className="flex shrink-0 flex-col gap-2.5 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 id="settings-modal-title" className="text-sm font-semibold">
                {t.settingsTitle}
              </h2>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.settingsSubtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label={t.closeWindow}
              className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            className="flex items-center gap-2 rounded-xl px-3 py-1.5"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                const q = e.target.value;
                setSearchQuery(q);
                const lower = q.trim().toLowerCase();
                if (lower) {
                  const hit = navItems.find((n) => n.keywords.includes(lower));
                  if (hit) setActiveSection(hit.id);
                }
              }}
              placeholder={language === 'id' ? 'Cari pengaturan...' : 'Search settings...'}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              style={{ color: 'var(--text-primary)' }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="rounded p-0.5 hover:bg-white/10"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* 2-Column Body: Left Category Tabs + Right Settings Content */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav
            aria-label="Settings Categories"
            className="flex w-52 shrink-0 flex-col gap-1 border-r p-3"
            style={{
              backgroundColor: 'var(--bg-panel)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            {navItems.map((item) => {
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSection(item.id)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: active
                      ? '1px solid var(--btn-primary-border)'
                      : '1px solid transparent',
                  }}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {activeSection === 'appearance' && (
              <div className="space-y-6">
                <div>
                  <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold">
                    <Palette className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>{t.appearanceSection}</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    {themeCards.map((item) => {
                      const selected = theme === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setTheme(item.id)}
                          className="flex flex-col rounded-xl p-2.5 text-left transition-all"
                          style={{
                            backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-control)',
                            border: selected
                              ? '1px solid var(--accent)'
                              : '1px solid var(--border-hairline)',
                          }}
                        >
                          <div
                            className="mb-2 flex h-11 w-full flex-col overflow-hidden rounded-lg border"
                            style={{
                              backgroundColor: item.bg,
                              borderColor: 'rgba(128,128,128,0.22)',
                            }}
                          >
                            <div
                              className="flex h-3.5 items-center gap-1 px-1.5"
                              style={{ backgroundColor: item.bar }}
                            >
                              <span
                                className="h-1.5 w-4 rounded-full"
                                style={{ backgroundColor: item.accent }}
                              />
                              <span
                                className="h-1.5 w-3 rounded-full opacity-40"
                                style={{ backgroundColor: item.accent }}
                              />
                            </div>
                            <div className="flex flex-1 items-center gap-1.5 px-2">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: item.accent }}
                              />
                              <span
                                className="h-1.5 w-10 rounded-full opacity-35"
                                style={{
                                  backgroundColor:
                                    item.id === 'daylight' ? '#334155' : '#cbd5e1',
                                }}
                              />
                            </div>
                          </div>

                          <div className="flex w-full items-center justify-between">
                            <span className="text-xs font-semibold">{item.title}</span>
                            {selected && (
                              <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                            )}
                          </div>
                          <span
                            className="mt-0.5 text-[11px] leading-snug"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {item.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                    <Type className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>{t.fontSizeSection}</span>
                  </div>
                  <p className="mb-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {t.fontSizeDesc}
                  </p>

                  <div className="grid grid-cols-4 gap-2">
                    {fontOptions.map((opt) => {
                      const selected = fontScale === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setFontScale(opt.id)}
                          className="flex flex-col items-start justify-between rounded-xl px-3 py-2 text-left text-xs transition-all"
                          style={{
                            backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-control)',
                            border: selected
                              ? '1px solid var(--accent)'
                              : '1px solid var(--border-hairline)',
                          }}
                        >
                          <div className="flex w-full items-center justify-between gap-1">
                            <span className="truncate font-semibold">{opt.label}</span>
                            {selected && (
                              <Check className="h-3 w-3 shrink-0" style={{ color: 'var(--accent)' }} />
                            )}
                          </div>
                          <span
                            className="mt-0.5 font-mono-tabular text-[10.5px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            SQL {opt.sizeHint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                    <Globe className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>{t.languageSection}</span>
                  </div>
                  <p className="mb-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {t.languageDesc}
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    {langOptions.map((opt) => {
                      const selected = language === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setLanguage(opt.id)}
                          className="flex items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-xs transition-all"
                          style={{
                            backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-control)',
                            border: selected
                              ? '1px solid var(--accent)'
                              : '1px solid var(--border-hairline)',
                          }}
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">{opt.label}</span>
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px]"
                              style={{
                                backgroundColor: 'var(--bg-hover)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {opt.tag}
                            </span>
                          </div>
                          {selected && (
                            <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeSection === 'editor' && (
              <div className="space-y-5">
                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                    <FileCode2 className="h-3.5 w-3.5" style={{ color: '#38bdf8' }} />
                    <span>{t.formatStyleSection}</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2.5">
                    {formatStyles.map((item) => {
                      const selected = sqlFormatStyle === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSqlFormatStyle(item.id)}
                          className="flex flex-col rounded-xl p-3 text-left text-xs transition-all"
                          style={{
                            backgroundColor: selected ? 'var(--accent-soft)' : 'var(--bg-control)',
                            border: selected
                              ? '1px solid var(--accent)'
                              : '1px solid var(--border-hairline)',
                          }}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span className="font-semibold">{item.title}</span>
                            {selected && (
                              <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                            )}
                          </div>
                          <span className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {item.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl p-3"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div>
                      <div className="text-xs font-semibold">{t.autoFormatSqlToggle}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {t.autoFormatSqlHint}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={autoFormatSql}
                      onChange={(e) => setAutoFormatSql(e.target.checked)}
                    />
                  </label>

                  <label
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl p-3"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div>
                      <div className="text-xs font-semibold">{t.autoAliasToggle}</div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {t.autoAliasHint}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={autoAliasTables}
                      onChange={(e) => setAutoAliasTables(e.target.checked)}
                    />
                  </label>
                </div>
              </div>
            )}

            {activeSection === 'results' && (
              <div className="space-y-4">
                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                    <ListFilter className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>{t.defaultRowLimitSection}</span>
                  </div>
                  <p className="mb-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {t.defaultRowLimitDesc}
                  </p>
                  <RowLimitControl
                    value={defaultRowLimit}
                    onChange={setDefaultRowLimit}
                    labelPrefix={t.defaultRowLimitSection}
                    rowsUnit={t.rowsUnit}
                    noLimitLabel="All"
                    customPlaceholder={t.customRowLimitPlaceholder}
                    applyLabel={t.applyRowLimitBtn}
                    ariaLabel={t.defaultRowLimitSection}
                  />
                </div>
              </div>
            )}

            {activeSection === 'ai' && (
              <div className="space-y-5">
                {/* 2-Column Structured AI Configuration Form */}
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Sparkles className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
                      <span>{t.aiSettingsSection}</span>
                    </div>
                  </div>

                  <div className="space-y-3 text-xs">
                    {/* Config Name */}
                    <div className="grid grid-cols-[170px_1fr] items-center gap-3">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {language === 'id' ? 'Nama Konfigurasi' : 'Configuration Name'}
                      </span>
                      <input
                        type="text"
                        value={aiConfig.configName ?? 'Default'}
                        onChange={(e) =>
                          setAiConfig((p) => ({ ...p, configName: e.target.value }))
                        }
                        className="w-full rounded-lg px-3 py-1.5 text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>

                    {/* Provider */}
                    <div className="grid grid-cols-[170px_1fr] items-center gap-3">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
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
                        className="w-56 rounded-lg px-3 py-1.5 text-xs outline-none"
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
                    </div>

                    {/* API Key */}
                    <div className="grid grid-cols-[170px_1fr] items-center gap-3">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        API Key {aiConfig.hasApiKey ? '(saved)' : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type={showApiKey ? 'text' : 'password'}
                          value={aiApiKey}
                          onChange={(e) => setAiApiKey(e.target.value)}
                          placeholder={
                            aiConfig.hasApiKey
                              ? '•••••••••••••••• (keep existing)'
                              : 'Paste your API key...'
                          }
                          className="min-w-0 flex-1 rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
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
                          {showApiKey ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Endpoint */}
                    <div className="grid grid-cols-[170px_1fr] items-center gap-3">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Endpoint
                      </span>
                      <input
                        type="text"
                        value={aiConfig.baseUrl}
                        onChange={(e) =>
                          setAiConfig((p) => ({ ...p, baseUrl: e.target.value }))
                        }
                        placeholder={AI_PROVIDER_DEFAULTS[aiConfig.provider].defaultBaseUrl}
                        className="w-full rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>

                    {/* Custom Headers */}
                    <div className="grid grid-cols-[170px_1fr] items-start gap-3">
                      <span className="pt-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {language === 'id' ? 'Header Kustom' : 'Custom Headers'}
                      </span>
                      <div className="space-y-1.5">
                        {(aiConfig.customHeaders ?? []).map((hdr, idx) => (
                          <div key={idx} className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={hdr.key}
                              placeholder="Header-Name"
                              onChange={(e) => {
                                const next = [...(aiConfig.customHeaders ?? [])];
                                next[idx] = { ...next[idx], key: e.target.value };
                                setAiConfig((p) => ({ ...p, customHeaders: next }));
                              }}
                              className="w-40 rounded-lg px-2.5 py-1 font-mono text-xs outline-none"
                              style={{
                                backgroundColor: 'var(--bg-control)',
                                border: '1px solid var(--border-hairline)',
                                color: 'var(--text-primary)',
                              }}
                            />
                            <input
                              type="text"
                              value={hdr.value}
                              placeholder="Value"
                              onChange={(e) => {
                                const next = [...(aiConfig.customHeaders ?? [])];
                                next[idx] = { ...next[idx], value: e.target.value };
                                setAiConfig((p) => ({ ...p, customHeaders: next }));
                              }}
                              className="min-w-0 flex-1 rounded-lg px-2.5 py-1 font-mono text-xs outline-none"
                              style={{
                                backgroundColor: 'var(--bg-control)',
                                border: '1px solid var(--border-hairline)',
                                color: 'var(--text-primary)',
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = (aiConfig.customHeaders ?? []).filter(
                                  (_, i) => i !== idx
                                );
                                setAiConfig((p) => ({ ...p, customHeaders: next }));
                              }}
                              className="rounded p-1 text-rose-400 hover:bg-rose-500/15"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setAiConfig((p) => ({
                              ...p,
                              customHeaders: [...(p.customHeaders ?? []), { key: '', value: '' }],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <Plus className="h-3 w-3" />
                          <span>{language === 'id' ? 'Tambah header' : 'Add header'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Available Model Picker (Antigravity-style) */}
                    <div className="grid grid-cols-[170px_1fr] items-center gap-3">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {language === 'id' ? 'Model Tersedia' : 'Available Model'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={aiConfig.model}
                          onChange={(e) =>
                            setAiConfig((p) => ({ ...p, model: e.target.value }))
                          }
                          className="min-w-0 flex-1 rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {availableModels.length === 0 ? (
                            <option value={aiConfig.model}>
                              {aiConfig.model} (klik Muat Model)
                            </option>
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
                          onClick={() => {
                            setAiStatusMsg(null);
                            void fetchModelsForForm().catch((err) => {
                              setAiStatusMsg({
                                kind: 'err',
                                text: err instanceof Error ? err.message : String(err),
                              });
                            });
                          }}
                          title={language === 'id' ? 'Muat daftar model tersedia' : 'Load available models'}
                          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                          <span>{language === 'id' ? 'Muat' : 'Fetch'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Max Output Tokens */}
                    <div className="grid grid-cols-[170px_1fr] items-start gap-3">
                      <span className="pt-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {language === 'id' ? 'Token Output Maksimum' : 'Max Output Tokens'}
                      </span>
                      <div>
                        <input
                          type="number"
                          min={256}
                          max={1000000}
                          value={aiConfig.maxOutputTokens ?? ''}
                          onChange={(e) =>
                            setAiConfig((p) => ({
                              ...p,
                              maxOutputTokens: e.target.value
                                ? Number(e.target.value)
                                : null,
                            }))
                          }
                          placeholder={
                            language === 'id'
                              ? 'Otomatis (opsional, 256-1000000)'
                              : 'Automatic (optional, 256-1000000)'
                          }
                          className="w-full rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>

                    {/* Schema Context Toggle */}
                    <div className="grid grid-cols-[170px_1fr] items-center gap-3">
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {language === 'id' ? 'Konteks Skema' : 'Schema Context'}
                      </span>
                      <label className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                        <input
                          type="checkbox"
                          checked={aiConfig.includeSchemaContext}
                          onChange={(e) =>
                            setAiConfig((p) => ({
                              ...p,
                              includeSchemaContext: e.target.checked,
                            }))
                          }
                        />
                        <span>
                          {language === 'id'
                            ? 'Sertakan metadata tabel & kolom (tanpa isi baris data)'
                            : 'Include table & column metadata (never row data)'}
                        </span>
                      </label>
                    </div>

                    {aiStatusMsg && (
                      <div
                        className="rounded-xl px-3 py-2 text-[11.5px]"
                        style={{
                          backgroundColor:
                            aiStatusMsg.kind === 'ok'
                              ? 'rgba(52, 211, 153, 0.12)'
                              : 'rgba(248, 113, 113, 0.12)',
                          border: `1px solid ${
                            aiStatusMsg.kind === 'ok'
                              ? 'rgba(52, 211, 153, 0.35)'
                              : 'rgba(248, 113, 113, 0.35)'
                          }`,
                          color:
                            aiStatusMsg.kind === 'ok'
                              ? 'var(--status-ok)'
                              : 'var(--status-err)',
                        }}
                      >
                        {aiStatusMsg.text}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={aiBusy}
                        onClick={() => void handleSaveAiConfig(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-45"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {aiBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>{language === 'id' ? 'Uji & Simpan' : 'Test & Save'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={aiBusy}
                        onClick={() => void handleSaveAiConfig(false)}
                        className="dbvolt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold disabled:opacity-45"
                      >
                        {language === 'id' ? 'Terapkan' : 'Apply'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Shortcuts Section */}
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
                    <Keyboard className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                    <span>{t.shortcutsSection}</span>
                  </div>

                  <div
                    className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-xl p-3 text-[11.5px]"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.shortcutRun}
                      </span>
                      <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        F5 / Ctrl+Enter
                      </kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.shortcutRunNewResult}
                      </span>
                      <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        Ctrl+\
                      </kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.shortcutNewTab}
                      </span>
                      <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        Ctrl+T
                      </kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.shortcutOpenSave}
                      </span>
                      <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        Ctrl+O / Ctrl+S
                      </kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.shortcutFormatSql}
                      </span>
                      <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        Ctrl+Shift+F
                      </kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.shortcutTogglePanels}
                      </span>
                      <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        Ctrl+B / Ctrl+R
                      </kbd>
                    </div>
                    <div className="col-span-2 flex items-center justify-between gap-2">
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {t.shortcutZoom}
                      </span>
                      <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                        Ctrl + = / - / 0
                      </kbd>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex min-w-0 items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span className="font-mono-tabular">
              DBVolt v{updateStatus?.currentVersion ?? '0.1.0'}
            </span>
            {window.dbvolt?.updater && (
              <>
                <span>·</span>
                {updateStatus?.state === 'available' ? (
                  <button
                    type="button"
                    onClick={() => setUpdateModalOpen(true)}
                    className="rounded-md px-2 py-0.5 font-semibold hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-text)',
                    }}
                  >
                    {language === 'id'
                      ? `Update v${updateStatus.availableVersion ?? ''} tersedia (Lihat)`
                      : `Update v${updateStatus.availableVersion ?? ''} available (View)`}
                  </button>
                ) : updateStatus?.state === 'downloaded' ? (
                  <button
                    type="button"
                    onClick={() => setUpdateModalOpen(true)}
                    className="rounded-md px-2 py-0.5 font-semibold text-emerald-400 hover:bg-emerald-500/15"
                  >
                    {language === 'id'
                      ? `Restart untuk update v${updateStatus.availableVersion ?? ''}`
                      : `Restart to install v${updateStatus.availableVersion ?? ''}`}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={updateStatus?.state === 'checking' || updateStatus?.state === 'downloading'}
                    onClick={() => void window.dbvolt?.updater?.check().then((s) => setUpdateStatus(s))}
                    title={updateStatus?.message}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
                    style={{
                      color:
                        updateStatus?.state === 'error'
                          ? '#f87171'
                          : 'var(--text-secondary)',
                    }}
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${updateStatus?.state === 'checking' ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {updateStatus?.state === 'checking'
                        ? language === 'id'
                          ? 'Memeriksa...'
                          : 'Checking...'
                        : updateStatus?.state === 'downloading'
                          ? `${language === 'id' ? 'Mengunduh' : 'Downloading'} ${updateStatus.progressPercent ?? 0}%`
                            : updateStatus?.state === 'not-available'
                              ? language === 'id'
                                ? 'Sudah versi terbaru'
                                : 'Up to date'
                              : updateStatus?.state === 'dev'
                                ? language === 'id'
                                  ? 'Mode Dev (update nonaktif)'
                                  : 'Dev mode'
                                : updateStatus?.state === 'error'
                                  ? language === 'id'
                                    ? 'Gagal cek update (hover untuk detail)'
                                    : 'Update check failed (hover for details)'
                                  : language === 'id'
                                    ? 'Cek Update'
                                    : 'Check for Updates'}
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            {window.dbvolt?.windowControls?.restart && (
              <button
                type="button"
                onClick={() => void window.dbvolt?.windowControls?.restart?.()}
                title={
                  language === 'id'
                    ? 'Tutup dan buka ulang aplikasi DBVolt'
                    : 'Close and relaunch DBVolt'
                }
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-control)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{language === 'id' ? 'Restart Aplikasi' : 'Restart App'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="dbvolt-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold"
            >
              {t.done}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
