import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  AI_PROVIDER_DEFAULTS,
  DEFAULT_AI_SETTINGS,
  type AiModelOption,
  type AiProviderKind,
  type AiSettingsConfig,
} from '../../../../shared/ai-assistant';
import type { UiLanguage } from '../../../../shared/types';
import type { TranslationDictionary } from '../../i18n/translations';

interface AiSettingsSectionProps {
  t: TranslationDictionary;
  language: UiLanguage;
  settingsOpen: boolean;
}

/**
 * Settings section for AI assistant provider configuration and keyboard shortcuts reference.
 */
export function AiSettingsSection({
  t,
  language,
  settingsOpen,
}: AiSettingsSectionProps): React.JSX.Element {
  const [aiConfig, setAiConfig] = useState<AiSettingsConfig>(DEFAULT_AI_SETTINGS);
  const [aiApiKey, setAiApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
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
            void window.dbvolt?.ai
              ?.listModels?.()
              .then((m) => {
                if (m) setAvailableModels(m);
              })
              .catch(() => undefined);
          }
        }
      })
      .catch(() => undefined);
  }, [settingsOpen]);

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
              onChange={(e) => setAiConfig((p) => ({ ...p, configName: e.target.value }))}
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
                  // The saved key and headers belong to the previous provider
                  hasApiKey: false,
                  customHeaders: [],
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
                {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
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
              onChange={(e) => setAiConfig((p) => ({ ...p, baseUrl: e.target.value }))}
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
                      const next = (aiConfig.customHeaders ?? []).filter((_, i) => i !== idx);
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

          {/* Available Model Picker */}
          <div className="grid grid-cols-[170px_1fr] items-center gap-3">
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              {language === 'id' ? 'Model Tersedia' : 'Available Model'}
            </span>
            <div className="flex items-center gap-1.5">
              <select
                value={aiConfig.model}
                onChange={(e) => setAiConfig((p) => ({ ...p, model: e.target.value }))}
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
                title={
                  language === 'id' ? 'Muat daftar model tersedia' : 'Load available models'
                }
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
                    maxOutputTokens: e.target.value ? Number(e.target.value) : null,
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
            <label
              className="flex items-center gap-2 text-[11.5px]"
              style={{ color: 'var(--text-secondary)' }}
            >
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
                color: aiStatusMsg.kind === 'ok' ? 'var(--status-ok)' : 'var(--status-err)',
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
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            >
              F5 / Ctrl+Enter
            </kbd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
              {t.shortcutRunNewResult}
            </span>
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            >
              Ctrl+\
            </kbd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
              {t.shortcutNewTab}
            </span>
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            >
              Ctrl+T
            </kbd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
              {t.shortcutOpenSave}
            </span>
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            >
              Ctrl+O / Ctrl+S
            </kbd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
              {t.shortcutFormatSql}
            </span>
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            >
              Ctrl+Shift+F
            </kbd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
              {t.shortcutTogglePanels}
            </span>
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            >
              Ctrl+B / Ctrl+R
            </kbd>
          </div>
          <div className="col-span-2 flex items-center justify-between gap-2">
            <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
              {t.shortcutZoom}
            </span>
            <kbd
              className="shrink-0 rounded px-1.5 py-0.5 font-mono-tabular"
              style={{ backgroundColor: 'var(--bg-hover)' }}
            >
              Ctrl + = / - / 0
            </kbd>
          </div>
        </div>
      </div>
    </div>
  );
}
