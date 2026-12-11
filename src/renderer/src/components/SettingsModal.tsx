import React, { useEffect, useState } from 'react';
import { Check, Globe, Keyboard, ListFilter, Palette, Sparkles, Type, X } from 'lucide-react';
import {
  AI_PROVIDER_DEFAULTS,
  DEFAULT_AI_SETTINGS,
  type AiProviderKind,
  type AiSettingsConfig,
} from '../../../shared/ai-assistant';
import type { UiFontScale, UiLanguage, UiTheme } from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { RowLimitControl } from './RowLimitControl';

export function SettingsModal(): React.JSX.Element | null {
  const settingsOpen = useWorkspaceStore((s) => s.settingsOpen);
  const theme = useWorkspaceStore((s) => s.theme);
  const language = useWorkspaceStore((s) => s.language);
  const fontScale = useWorkspaceStore((s) => s.fontScale);
  const defaultRowLimit = useWorkspaceStore((s) => s.defaultRowLimit);

  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsOpen);
  const setTheme = useWorkspaceStore((s) => s.setTheme);
  const setLanguage = useWorkspaceStore((s) => s.setLanguage);
  const setFontScale = useWorkspaceStore((s) => s.setFontScale);
  const setDefaultRowLimit = useWorkspaceStore((s) => s.setDefaultRowLimit);

  const [aiConfig, setAiConfig] = useState<AiSettingsConfig>(DEFAULT_AI_SETTINGS);
  const [aiApiKey, setAiApiKey] = useState('');
  const [aiSavedFlash, setAiSavedFlash] = useState(false);

  useEffect(() => {
    if (!settingsOpen) return;
    void window.dbvolt?.ai?.getConfig?.().then((cfg) => {
      if (cfg) setAiConfig(cfg);
    }).catch(() => undefined);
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

  if (!settingsOpen) return null;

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
      bar: '#1e2029',
      accent: '#6366f1',
    },
    {
      id: 'ocean',
      title: t.themeOcean,
      desc: t.themeOceanDesc,
      bg: '#0f1623',
      bar: '#172133',
      accent: '#38bdf8',
    },
    {
      id: 'daylight',
      title: t.themeDaylight,
      desc: t.themeDaylightDesc,
      bg: '#f5f7fb',
      bar: '#ffffff',
      accent: '#4f46e5',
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={() => setSettingsOpen(false)}
    >
      <div
        className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5 shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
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

        {/* Theme Section */}
        <div className="mt-5">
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
                          backgroundColor: item.id === 'daylight' ? '#334155' : '#cbd5e1',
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
                  <p
                    className="mt-0.5 line-clamp-2 text-[11px] leading-snug"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {item.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Size Section */}
        <div className="mt-5">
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
                    className="mt-0.5 text-[10.5px] font-mono-tabular"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    SQL {opt.sizeHint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Language Section */}
        <div className="mt-5">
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

        {/* Default Query Row Limit Section */}
        <div className="mt-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-0.5 flex items-center gap-1.5 text-xs font-semibold">
              <ListFilter className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
              <span>{t.defaultRowLimitSection}</span>
            </div>
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {t.defaultRowLimitDesc}
            </p>
          </div>
          <RowLimitControl
            value={defaultRowLimit}
            rowsUnit={t.rowsUnit}
            noLimitLabel={t.noLimit}
            customPlaceholder={t.customRowLimitPlaceholder}
            applyLabel={t.applyRowLimitBtn}
            ariaLabel={t.defaultRowLimitSection}
            onChange={setDefaultRowLimit}
          />
        </div>

        {/* Keyboard Shortcuts Reference */}
        <div
          className="mt-5 rounded-xl p-3"
          style={{
            backgroundColor: 'var(--bg-control)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold">
            <Keyboard className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            <span>{t.shortcutsSection}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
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
            <div className="col-span-2 flex items-center justify-between gap-2">
              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                {t.shortcutMultiDbRun}
              </span>
              <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                Ctrl+Alt+Enter
              </kbd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                {t.shortcutNewTab} / {t.shortcutCloseTab}
              </span>
              <kbd className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular" style={{ backgroundColor: 'var(--bg-hover)' }}>
                Ctrl+T / Ctrl+W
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

        {/* AI Assistant Configuration Section */}
        <div className="mt-5">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
            <Sparkles className="h-3.5 w-3.5" style={{ color: '#fbbf24' }} />
            <span>{t.aiSettingsSection}</span>
          </div>
          <p className="mb-2.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {t.aiSettingsDesc}
          </p>

          <div
            className="space-y-2.5 rounded-xl p-3 text-xs"
            style={{
              backgroundColor: 'var(--bg-control)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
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
                  className="w-full rounded-lg px-2 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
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

              <label className="block">
                <span className="mb-1 block text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Model
                </span>
                <input
                  type="text"
                  value={aiConfig.model}
                  onChange={(e) => setAiConfig((p) => ({ ...p, model: e.target.value }))}
                  className="w-full rounded-lg px-2 py-1.5 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  Base URL
                </span>
                <input
                  type="text"
                  value={aiConfig.baseUrl}
                  onChange={(e) => setAiConfig((p) => ({ ...p, baseUrl: e.target.value }))}
                  className="w-full rounded-lg px-2 py-1.5 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                  API Key {aiConfig.hasApiKey ? '(saved)' : ''}
                </span>
                <input
                  type="password"
                  value={aiApiKey}
                  onChange={(e) => setAiApiKey(e.target.value)}
                  placeholder={aiConfig.hasApiKey ? '•••••••• (unchanged)' : 'sk-...'}
                  className="w-full rounded-lg px-2 py-1.5 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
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

              <button
                type="button"
                onClick={() => {
                  void window.dbvolt?.ai
                    ?.saveConfig?.({
                      provider: aiConfig.provider,
                      model: aiConfig.model,
                      baseUrl: aiConfig.baseUrl,
                      apiKey: aiApiKey || undefined,
                      keepExistingApiKey: true,
                      includeSchemaContext: aiConfig.includeSchemaContext,
                    })
                    .then((saved) => {
                      if (saved) setAiConfig(saved);
                      setAiApiKey('');
                      setAiSavedFlash(true);
                      window.setTimeout(() => setAiSavedFlash(false), 1500);
                    })
                    .catch(() => undefined);
                }}
                className="rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: aiSavedFlash ? 'var(--status-ok)' : 'var(--accent-text)',
                }}
              >
                {aiSavedFlash ? t.aiSavedToast : t.aiSaveConfigBtn}
              </button>
            </div>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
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
  );
}
