import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Code2,
  Eye,
  EyeOff,
  FilePlus2,
  FolderOpen,
  Loader2,
  Network,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  buildCreateLinkedServerStatements,
  pickBestMssqlOleDbProvider,
  type CreateLinkedServerInput,
  type LinkedServerAuthMode,
} from '../../../shared/linked-servers';
import type { ConnectionProfile } from '../../../shared/types';
import type { TranslationDictionary } from '../i18n/translations';
import {
  executeLinkedServerStatements,
  fetchInstalledOleDbProviders,
  testLinkedServerReachability,
} from '../utils/linked-servers-client';

export interface LinkedServerModalProps {
  open: boolean;
  conn: ConnectionProfile;
  defaultDatabase: string;
  t: TranslationDictionary;
  onClose: () => void;
  onOpenInQueryTab: (title: string, sql: string) => void;
  onCreated: (serverName: string, testWarning?: string) => void;
}

const KNOWN_MSSQL_PROVIDERS: Array<{ id: string; label: string }> = [
  { id: 'MSOLEDBSQL', label: 'MSOLEDBSQL — Microsoft OLE DB Driver for SQL Server' },
  { id: 'MSOLEDBSQL19', label: 'MSOLEDBSQL19 — Microsoft OLE DB Driver 19 for SQL Server' },
  { id: 'SQLNCLI11', label: 'SQLNCLI11 — SQL Server Native Client 11.0' },
  { id: 'SQLOLEDB', label: 'SQLOLEDB — Windows OLE DB Provider for SQL Server' },
  { id: 'MSDASQL', label: 'MSDASQL — OLE DB Provider for ODBC Drivers' },
  { id: 'OraOLEDB.Oracle', label: 'OraOLEDB.Oracle — Oracle Provider for OLE DB' },
];

export function LinkedServerModal({
  open,
  conn,
  defaultDatabase,
  t,
  onClose,
  onOpenInQueryTab,
  onCreated,
}: LinkedServerModalProps): React.JSX.Element | null {
  const [serverName, setServerName] = useState('');
  const [providerChoice, setProviderChoice] = useState('SQLOLEDB');
  const [customProvider, setCustomProvider] = useState('');
  const [product, setProduct] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState(
    conn.dialect === 'mssql' ? '1433' : conn.dialect === 'postgres' ? '5432' : '3306'
  );
  const [defaultCatalog, setDefaultCatalog] = useState(
    conn.dialect === 'mssql' ? 'master' : ''
  );
  const [providerString, setProviderString] = useState('');
  const [sqliteFilePath, setSqliteFilePath] = useState('');

  const [authMode, setAuthMode] = useState<LinkedServerAuthMode>('remote_credentials');
  const [remoteUser, setRemoteUser] = useState(
    conn.dialect === 'mssql' ? 'sa' : conn.dialect === 'postgres' ? 'postgres' : 'root'
  );
  const [remotePassword, setRemotePassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [enableRpc, setEnableRpc] = useState(true);
  const [testAfterCreate, setTestAfterCreate] = useState(true);
  const [createFdwExtension, setCreateFdwExtension] = useState(true);
  const [showSqlPreview, setShowSqlPreview] = useState(false);

  const [installedProviders, setInstalledProviders] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setServerName('');
    setCustomProvider('');
    setProduct('');
    setHost('');
    setPort(conn.dialect === 'mssql' ? '1433' : conn.dialect === 'postgres' ? '5432' : '3306');
    setDefaultCatalog(conn.dialect === 'mssql' ? 'master' : '');
    setProviderString('');
    setSqliteFilePath('');
    setAuthMode('remote_credentials');
    setRemoteUser(
      conn.dialect === 'mssql' ? 'sa' : conn.dialect === 'postgres' ? 'postgres' : 'root'
    );
    setRemotePassword('');
    setShowPassword(false);
    setEnableRpc(true);
    setTestAfterCreate(true);
    setCreateFdwExtension(true);
    setErrorMsg(null);
    setSubmitting(false);

    if (conn.dialect === 'mssql' && typeof window !== 'undefined' && window.dbvolt) {
      let active = true;
      void fetchInstalledOleDbProviders(window.dbvolt, conn.id, defaultDatabase).then((list) => {
        if (!active) return;
        setInstalledProviders(list);
        if (list.length > 0) {
          setProviderChoice(pickBestMssqlOleDbProvider(list));
        } else {
          setProviderChoice('SQLOLEDB');
        }
      });
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [conn.dialect, conn.id, defaultDatabase, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open, submitting]);

  const effectiveProvider =
    providerChoice === '__custom__' ? customProvider.trim() || 'MSOLEDBSQL' : providerChoice;

  const installedUpperSet = useMemo(
    () => new Set(installedProviders.map((p) => p.toUpperCase())),
    [installedProviders]
  );

  const formInput: CreateLinkedServerInput = useMemo(
    () => ({
      serverName: serverName.trim() || 'REMOTE_SERVER',
      provider: effectiveProvider,
      product,
      host,
      port,
      defaultCatalog,
      providerString,
      authMode,
      remoteUser,
      remotePassword,
      enableRpc,
      createFdwExtension,
      sqliteFilePath,
    }),
    [
      authMode,
      createFdwExtension,
      defaultCatalog,
      effectiveProvider,
      enableRpc,
      host,
      port,
      product,
      providerString,
      remotePassword,
      remoteUser,
      serverName,
      sqliteFilePath,
    ]
  );

  const realStatements = useMemo(
    () => buildCreateLinkedServerStatements(conn.dialect, formInput),
    [conn.dialect, formInput]
  );

  const previewStatements = useMemo(() => {
    if (showPassword || !remotePassword) {
      return realStatements;
    }
    return buildCreateLinkedServerStatements(conn.dialect, {
      ...formInput,
      remotePassword: '••••••••',
    });
  }, [conn.dialect, formInput, remotePassword, realStatements, showPassword]);

  if (!open) return null;

  const isNamedInstance = conn.dialect === 'mssql' && host.includes('\\');
  const needsProviderString =
    conn.dialect === 'mssql' &&
    (providerChoice === 'MSDASQL' ||
      providerChoice === '__custom__' ||
      providerChoice === 'MSOLEDBSQL19');

  const canSubmit =
    !submitting &&
    Boolean(serverName.trim()) &&
    (conn.dialect === 'sqlite'
      ? Boolean(sqliteFilePath.trim())
      : Boolean(host.trim() || providerString.trim()));

  const handleBrowseSqlite = async (): Promise<void> => {
    const picked = await window.dbvolt?.connections?.pickSqliteFile?.();
    if (picked) {
      setSqliteFilePath(picked);
      if (!serverName.trim()) {
        const base = picked
          .split(/[/\\]/)
          .pop()
          ?.replace(/\.(sqlite3?|db3?)$/i, '')
          ?.replace(/[^a-zA-Z0-9_]/g, '_');
        if (base) setServerName(base);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!canSubmit || !window.dbvolt) return;

    const finalName = serverName.trim();
    const execDb = conn.dialect === 'mssql' ? 'master' : defaultDatabase;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const statements = buildCreateLinkedServerStatements(conn.dialect, {
        ...formInput,
        serverName: finalName,
      });
      await executeLinkedServerStatements(window.dbvolt, conn.id, execDb, statements);

      let testWarning: string | undefined;
      if (conn.dialect === 'mssql' && testAfterCreate) {
        try {
          await testLinkedServerReachability(window.dbvolt, conn.id, execDb, finalName);
        } catch (testErr) {
          testWarning = testErr instanceof Error ? testErr.message : String(testErr);
        }
      }

      onCreated(finalName, testWarning);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="linked-server-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
        }}
      >
        {/* Header */}
        <div
          className="flex shrink-0 items-start justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-start gap-2.5">
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'rgba(59, 130, 246, 0.14)', color: '#60a5fa' }}
            >
              <Network className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="linked-server-modal-title"
                  className="text-sm font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {t.linkedModalTitle}
                </h2>
                <span
                  className="rounded-md px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {conn.name}
                </span>
              </div>
              <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {t.linkedModalSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 text-xs">
          {conn.environment === 'production' && (
            <div
              className="flex items-center gap-2 rounded-xl px-3 py-2 text-[11.5px]"
              style={{
                backgroundColor: 'rgba(244, 63, 94, 0.13)',
                border: '1px solid rgba(244, 63, 94, 0.35)',
                color: '#fda4af',
              }}
            >
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span className="font-medium">PRODUCTION: {conn.name}</span>
            </div>
          )}

          {/* Alias / Server Name */}
          <div>
            <label
              className="mb-1 block text-[11.5px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {t.linkedAliasLabel} *
            </label>
            <input
              type="text"
              autoFocus
              required
              value={serverName}
              onChange={(e) => setServerName(e.target.value)}
              placeholder={t.linkedAliasPlaceholder}
              className="w-full rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {conn.dialect === 'sqlite' ? (
            <div>
              <label
                className="mb-1 block text-[11.5px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                {t.sqliteFileLabel} *
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={sqliteFilePath}
                  onChange={(e) => setSqliteFilePath(e.target.value)}
                  placeholder="D:\data\archive.sqlite"
                  className="min-w-0 flex-1 rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => void handleBrowseSqlite()}
                  className="flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{t.browseFile}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* MSSQL Provider Picker */}
              {conn.dialect === 'mssql' && (
                <div>
                  <label
                    className="mb-1 block text-[11.5px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.linkedProviderLabel}
                  </label>
                  <select
                    value={providerChoice}
                    onChange={(e) => setProviderChoice(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {KNOWN_MSSQL_PROVIDERS.map((p) => {
                      const isInstalled = installedUpperSet.has(p.id.toUpperCase());
                      return (
                        <option key={p.id} value={p.id}>
                          {p.label}
                          {isInstalled ? ` (${t.linkedProviderInstalledBadge})` : ''}
                        </option>
                      );
                    })}
                    {installedProviders
                      .filter(
                        (ip) =>
                          !KNOWN_MSSQL_PROVIDERS.some(
                            (kp) => kp.id.toUpperCase() === ip.toUpperCase()
                          )
                      )
                      .map((extra) => (
                        <option key={extra} value={extra}>
                          {extra} ({t.linkedProviderInstalledBadge})
                        </option>
                      ))}
                    <option value="__custom__">Custom OLE DB Provider...</option>
                  </select>

                  {providerChoice === '__custom__' && (
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customProvider}
                        onChange={(e) => setCustomProvider(e.target.value)}
                        placeholder="Provider (e.g. Microsoft.ACE.OLEDB.12.0)"
                        className="rounded-xl px-3 py-1.5 font-mono-tabular text-xs focus:outline-none"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <input
                        type="text"
                        value={product}
                        onChange={(e) => setProduct(e.target.value)}
                        placeholder="Product name (optional)"
                        className="rounded-xl px-3 py-1.5 font-mono-tabular text-xs focus:outline-none"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Host + Port */}
              <div className="grid grid-cols-12 gap-2.5">
                <div className="col-span-9">
                  <label
                    className="mb-1 block text-[11.5px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.linkedHostLabel} *
                  </label>
                  <input
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder={t.linkedHostPlaceholder}
                    className="w-full rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
                <div className="col-span-3">
                  <label
                    className="mb-1 block text-[11.5px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.portLabel}
                  </label>
                  <input
                    type="text"
                    disabled={isNamedInstance}
                    value={isNamedInstance ? '' : port}
                    onChange={(e) => setPort(e.target.value)}
                    placeholder="1433"
                    className="w-full rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none disabled:opacity-45"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>
              </div>

              {/* Default Catalog + Optional Provider String */}
              <div className={needsProviderString ? 'grid grid-cols-2 gap-2.5' : ''}>
                <div>
                  <label
                    className="mb-1 block text-[11.5px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.linkedDefaultCatalogLabel}
                  </label>
                  <input
                    type="text"
                    value={defaultCatalog}
                    onChange={(e) => setDefaultCatalog(e.target.value)}
                    placeholder={conn.dialect === 'mssql' ? 'master' : 'remote_db'}
                    className="w-full rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                {needsProviderString && (
                  <div>
                    <label
                      className="mb-1 block text-[11.5px] font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.linkedProviderStringLabel}
                    </label>
                    <input
                      type="text"
                      value={providerString}
                      onChange={(e) => setProviderString(e.target.value)}
                      placeholder={
                        providerChoice === 'MSOLEDBSQL19'
                          ? 'TrustServerCertificate=yes;'
                          : 'DRIVER={...};SERVER=...;'
                      }
                      className="w-full rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Authentication / Login Mapping */}
              {conn.dialect === 'mssql' && (
                <div>
                  <label
                    className="mb-1 block text-[11.5px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {t.linkedAuthModeLabel}
                  </label>
                  <select
                    value={authMode}
                    onChange={(e) => setAuthMode(e.target.value as LinkedServerAuthMode)}
                    className="w-full rounded-xl px-3 py-2 text-xs focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <option value="remote_credentials">{t.linkedAuthRemoteCreds}</option>
                    <option value="self_impersonate">{t.linkedAuthSelfImpersonate}</option>
                    <option value="no_security">{t.linkedAuthNoSecurity}</option>
                  </select>
                </div>
              )}

              {(conn.dialect !== 'mssql' || authMode === 'remote_credentials') && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      className="mb-1 block text-[11.5px] font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.linkedRemoteUserLabel}
                    </label>
                    <input
                      type="text"
                      value={remoteUser}
                      onChange={(e) => setRemoteUser(e.target.value)}
                      placeholder="sa"
                      className="w-full rounded-xl px-3 py-2 font-mono-tabular text-xs focus:outline-none"
                      style={{
                        backgroundColor: 'var(--bg-control)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div>
                    <label
                      className="mb-1 block text-[11.5px] font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.linkedRemotePassLabel}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={remotePassword}
                        onChange={(e) => setRemotePassword(e.target.value)}
                        className="w-full rounded-xl py-2 pr-8 pl-3 font-mono-tabular text-xs focus:outline-none"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          border: '1px solid var(--border-hairline)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setShowPassword((v) => !v)}
                        title={showPassword ? t.hidePasswordTooltip : t.showPasswordTooltip}
                        className="absolute right-2 rounded p-1 hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {showPassword ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Dialect Options */}
              {conn.dialect === 'mssql' && (
                <div className="space-y-1.5 pt-0.5">
                  <label className="flex cursor-pointer items-center gap-2 select-none">
                    <input
                      type="checkbox"
                      checked={enableRpc}
                      onChange={(e) => setEnableRpc(e.target.checked)}
                      className="rounded accent-[var(--accent)]"
                    />
                    <span style={{ color: 'var(--text-secondary)' }}>{t.linkedEnableRpcCheck}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 select-none">
                    <input
                      type="checkbox"
                      checked={testAfterCreate}
                      onChange={(e) => setTestAfterCreate(e.target.checked)}
                      className="rounded accent-[var(--accent)]"
                    />
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {t.linkedTestAfterCreateCheck}
                    </span>
                  </label>
                </div>
              )}

              {conn.dialect === 'postgres' && (
                <label className="flex cursor-pointer items-center gap-2 pt-0.5 select-none">
                  <input
                    type="checkbox"
                    checked={createFdwExtension}
                    onChange={(e) => setCreateFdwExtension(e.target.checked)}
                    className="rounded accent-[var(--accent)]"
                  />
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {t.linkedCreateFdwExtCheck}
                  </span>
                </label>
              )}
            </>
          )}

          {/* Collapsible SQL Preview */}
          <div>
            <button
              type="button"
              onClick={() => setShowSqlPreview((v) => !v)}
              className="flex items-center gap-1.5 text-[11.5px] font-medium transition-colors hover:underline"
              style={{ color: 'var(--accent-text)' }}
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>{showSqlPreview ? t.linkedHideSqlPreview : t.linkedShowSqlPreview}</span>
            </button>

            {showSqlPreview && (
              <pre
                className="mt-2 max-h-40 overflow-auto rounded-xl p-3 font-mono-tabular text-[11px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-app)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {previewStatements.join('\n\n')}
              </pre>
            )}
          </div>

          {/* Inline Error Banner */}
          {errorMsg && (
            <div
              className="flex items-start gap-2 rounded-xl px-3 py-2 text-[11.5px]"
              style={{
                backgroundColor: 'rgba(248, 113, 113, 0.12)',
                border: '1px solid rgba(248, 113, 113, 0.35)',
                color: 'var(--status-err)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              onOpenInQueryTab(
                `add_linked_${(serverName.trim() || 'server').toLowerCase()}.sql`,
                realStatements.join('\n\n')
              );
              onClose();
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>{t.linkedOpenInEditorBtn}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-xl px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              {t.cancel}
            </button>

            <button
              type="submit"
              disabled={!canSubmit}
              className="flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{submitting ? t.linkedCreatingBtn : t.linkedCreateBtn}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
