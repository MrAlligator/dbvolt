import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Database,
  Eye,
  EyeOff,
  FileSpreadsheet,
  HardDrive,
  Link2,
  Pencil,
  Search,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildConnectionUrl,
  parseConnectionUrl,
} from '../../../shared/connection-url';
import type {
  ConnectionEnvironment,
  ConnectionInput,
  DbDialect,
  MssqlAuthType,
} from '../../../shared/types';
import { getTranslations } from '../i18n/translations';
import { useWorkspaceStore } from '../store/workspace-store';
import { CustomSelect } from './CustomSelect';

const DEFAULT_PORTS: Partial<Record<DbDialect, number>> = {
  mssql: 1433,
  postgres: 5432,
  mysql: 3306,
  oracle: 1521,
  mongodb: 27017,
  clickhouse: 8123,
};

const COLOR_SWATCHES: Array<{ id: string; hex: string | undefined; label: string }> = [
  { id: 'none', hex: undefined, label: 'Default' },
  { id: 'green', hex: '#22c55e', label: 'Green' },
  { id: 'amber', hex: '#eab308', label: 'Amber' },
  { id: 'orange', hex: '#f97316', label: 'Orange' },
  { id: 'red', hex: '#ef4444', label: 'Red' },
  { id: 'blue', hex: '#3b82f6', label: 'Blue' },
  { id: 'purple', hex: '#a855f7', label: 'Purple' },
];

interface EngineCardMeta {
  dialect: DbDialect;
  label: string;
  portHint: string;
  accent: string;
  urlPlaceholder: string;
}

const ENGINE_CARDS: EngineCardMeta[] = [
  {
    dialect: 'mssql',
    label: 'SQL Server',
    portHint: 'Port 1433 · T-SQL / Windows Auth',
    accent: '#60a5fa',
    urlPlaceholder: 'mssql://sa:password@localhost:1433/master',
  },
  {
    dialect: 'postgres',
    label: 'PostgreSQL',
    portHint: 'Port 5432 · Schemas & PL/pgSQL',
    accent: '#818cf8',
    urlPlaceholder: 'postgresql://postgres:password@127.0.0.1:5432/postgres',
  },
  {
    dialect: 'mysql',
    label: 'MySQL',
    portHint: 'Port 3306 · MySQL & MariaDB',
    accent: '#38bdf8',
    urlPlaceholder: 'mysql://user:password@127.0.0.1:3306/database',
  },
  {
    dialect: 'sqlite',
    label: 'SQLite',
    portHint: 'Local File · .sqlite / .db',
    accent: '#34d399',
    urlPlaceholder: 'sqlite://D:/data/app.sqlite',
  },
  {
    dialect: 'oracle',
    label: 'Oracle',
    portHint: 'Port 1521 · Thin Mode (No Client)',
    accent: '#f87171',
    urlPlaceholder: 'oracle://system:password@127.0.0.1:1521/ORCLPDB1',
  },
  {
    dialect: 'mongodb',
    label: 'MongoDB',
    portHint: 'Port 27017 · Document & Atlas',
    accent: '#47a248',
    urlPlaceholder: 'mongodb://user:password@127.0.0.1:27017/admin',
  },
  {
    dialect: 'duckdb',
    label: 'DuckDB',
    portHint: 'Local File · .duckdb / :memory:',
    accent: '#fff000',
    urlPlaceholder: 'duckdb://D:/data/analytics.duckdb',
  },
  {
    dialect: 'clickhouse',
    label: 'ClickHouse',
    portHint: 'Port 8123 · OLAP Columnar',
    accent: '#ffcc00',
    urlPlaceholder: 'http://default:password@127.0.0.1:8123/default',
  },
  {
    dialect: 'odbc',
    label: 'Generic ODBC',
    portHint: 'DSN / Connection String',
    accent: '#94a3b8',
    urlPlaceholder: 'DSN=MyDatabase;UID=user;PWD=password',
  },
];

function EngineGlyph({
  dialect,
  accent,
  size = 'md',
}: {
  dialect: DbDialect;
  accent: string;
  size?: 'sm' | 'md';
}): React.JSX.Element {
  const cls = size === 'sm' ? 'h-4 w-4 shrink-0' : 'h-5 w-5 shrink-0';
  switch (dialect) {
    case 'mssql':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <ellipse cx="12" cy="6" rx="7.5" ry="3" stroke={accent} strokeWidth="1.8" />
          <path d="M4.5 6v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3V6" stroke={accent} strokeWidth="1.8" />
          <path d="M4.5 12v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" stroke={accent} strokeWidth="1.8" />
          <path d="M12 9.5l-2 3.5h2l-1 3.5 3-4h-2l1-3z" fill={accent} />
        </svg>
      );
    case 'postgres':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <path
            d="M12 3.5c-4.2 0-7 2.8-7 6.8 0 2.7 1.3 4.8 3.2 5.7.4 1.6.7 3.3 1.8 4.2.9.7 1.7.3 1.7-.9v-2.7c.4.1.9.1 1.3.1 3.8 0 6.5-2.6 6.5-6.4 0-4-2.8-6.8-7.5-6.8z"
            stroke={accent}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="9.6" cy="9.2" r="1" fill={accent} />
          <path d="M15.2 10.5c1.1.3 1.8 1.2 1.8 2.4" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'mysql':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <path
            d="M4 16.5c2.2-5 5.4-8.5 9.6-9.5 2.1-.5 4.2.2 5.4 1.7-1.4.2-2.6.9-3.2 2 1.5.5 2.7 1.6 3.2 3.2-1.8-.3-3.4.3-4.6 1.5-1.5 1.5-3.4 2.1-5.6 1.8-1.8-.2-3.4-.4-4.8-.7z"
            stroke={accent}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="14.5" cy="9.5" r="0.9" fill={accent} />
        </svg>
      );
    case 'sqlite':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <rect x="4" y="3.5" width="16" height="17" rx="3" stroke={accent} strokeWidth="1.8" />
          <path d="M15.5 6.5c-4.2 1.8-6.8 5.2-7.5 10.5" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M9.5 10.5c2-.5 3.8-.3 5.2.6" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'oracle':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <rect x="3" y="7" width="18" height="10" rx="5" stroke={accent} strokeWidth="2.2" />
        </svg>
      );
    case 'mongodb':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <path
            d="M12 3c2.8 3.2 4.5 6.4 4.5 9.8 0 3.2-1.8 5.8-4.5 7.4-2.7-1.6-4.5-4.2-4.5-7.4C7.5 9.4 9.2 6.2 12 3z"
            stroke={accent}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M12 7v14" stroke={accent} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'duckdb':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" stroke={accent} strokeWidth="1.8" />
          <circle cx="10.5" cy="12" r="3" fill={accent} />
          <path d="M14.5 11h4v2h-4z" fill={accent} />
        </svg>
      );
    case 'clickhouse':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <rect x="4" y="5" width="2.5" height="14" rx="1" fill={accent} />
          <rect x="8.5" y="5" width="2.5" height="14" rx="1" fill={accent} />
          <rect x="13" y="5" width="2.5" height="14" rx="1" fill={accent} />
          <rect x="17.5" y="9" width="2.5" height="6" rx="1" fill={accent} />
        </svg>
      );
    case 'odbc':
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" aria-hidden="true">
          <ellipse cx="12" cy="6.5" rx="7" ry="2.5" stroke={accent} strokeWidth="1.8" />
          <path d="M5 6.5v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5" stroke={accent} strokeWidth="1.8" />
          <path d="M5 11.5v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5" stroke={accent} strokeWidth="1.8" />
        </svg>
      );
  }
}

export function ConnectionModal(): React.JSX.Element | null {
  const modal = useWorkspaceStore((s) => s.connectionModal);
  const connections = useWorkspaceStore((s) => s.connections);
  const language = useWorkspaceStore((s) => s.language);
  const closeConnectionModal = useWorkspaceStore((s) => s.closeConnectionModal);
  const saveConnection = useWorkspaceStore((s) => s.saveConnection);
  const duplicateConnection = useWorkspaceStore((s) => s.duplicateConnection);
  const deleteConnection = useWorkspaceStore((s) => s.deleteConnection);
  const setImportConnectionsModalOpen = useWorkspaceStore((s) => s.setImportConnectionsModalOpen);

  const editing = modal.editing;
  const t = getTranslations(language);

  const [step, setStep] = useState<'pick-engine' | 'form'>('pick-engine');
  const [engineSearch, setEngineSearch] = useState('');
  const [formTab, setFormTab] = useState<'connection' | 'ssl' | 'advanced'>('connection');

  const [name, setName] = useState('');
  const [dialect, setDialect] = useState<DbDialect>('mysql');
  const [color, setColor] = useState<string | undefined>(undefined);
  const [groupName, setGroupName] = useState('');
  const [environment, setEnvironment] = useState<ConnectionEnvironment | ''>('');
  const [urlInput, setUrlInput] = useState('');
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState('3306');
  const [database, setDatabase] = useState('');
  const [username, setUsername] = useState('root');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [savePassword, setSavePassword] = useState(true);
  const [domain, setDomain] = useState('');
  const [authType, setAuthType] = useState<MssqlAuthType>('sql');
  const [ssl, setSsl] = useState(false);
  const [sslCaCert, setSslCaCert] = useState('');
  const [sslRejectUnauthorized, setSslRejectUnauthorized] = useState(true);
  const [sshEnabled, setSshEnabled] = useState(false);
  const [sshHost, setSshHost] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUsername, setSshUsername] = useState('');
  const [sshKeyPath, setSshKeyPath] = useState('');
  const [sqlitePath, setSqlitePath] = useState('');
  const [readOnly, setReadOnly] = useState(false);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const applyEngineDefaults = (next: DbDialect): void => {
    setDialect(next);
    setTestResult(null);
    setFormTab('connection');
    setUrlInput('');
    if (next === 'mssql') {
      setHost('localhost');
      setPort('1433');
      setDatabase('master');
      setUsername('sa');
      setAuthType('sql');
    } else if (next === 'postgres') {
      setHost('127.0.0.1');
      setPort('5432');
      setDatabase('postgres');
      setUsername('postgres');
    } else if (next === 'mysql') {
      setHost('127.0.0.1');
      setPort('3306');
      setDatabase('');
      setUsername('root');
    } else {
      setDatabase('main');
    }
  };

  useEffect(() => {
    if (!modal.open) return;
    setTestResult(null);
    setEngineSearch('');
    setFormTab('connection');
    setShowPassword(false);
    setUrlInput('');

    if (editing) {
      setStep('form');
      setName(editing.name);
      setDialect(editing.dialect);
      setColor(editing.color);
      setGroupName(editing.groupName ?? '');
      setEnvironment(editing.environment ?? '');
      setHost(editing.host ?? (editing.dialect === 'mssql' ? 'localhost' : '127.0.0.1'));
      setPort(
        String(
          editing.port ?? (editing.dialect === 'sqlite' ? '' : DEFAULT_PORTS[editing.dialect])
        )
      );
      setDatabase(editing.dialect === 'sqlite' ? 'main' : editing.database);
      setUsername(editing.username ?? '');
      setPassword('');
      setSavePassword(editing.hasPassword || editing.dialect !== 'sqlite');
      setDomain(editing.domain ?? '');
      setAuthType(editing.authType ?? 'sql');
      setSsl(Boolean(editing.ssl));
      setSslCaCert(editing.sslCaCert ?? '');
      setSslRejectUnauthorized(editing.sslRejectUnauthorized ?? true);
      setSshEnabled(Boolean(editing.sshEnabled));
      setSshHost(editing.sshHost ?? '');
      setSshPort(String(editing.sshPort ?? 22));
      setSshUsername(editing.sshUsername ?? '');
      setSshKeyPath(editing.sshKeyPath ?? '');
      setSqlitePath(editing.sqlitePath ?? '');
      setReadOnly(Boolean(editing.readOnly));
    } else {
      // Step 1 first: let user choose Database Engine before entering form!
      setStep('pick-engine');
      setName('');
      setColor(undefined);
      setGroupName(modal.presetGroup ?? '');
      setEnvironment('');
      setPassword('');
      setSavePassword(true);
      setDomain('');
      setSsl(false);
      setSslCaCert('');
      setSslRejectUnauthorized(true);
      setSshEnabled(false);
      setSshHost('');
      setSshPort('22');
      setSshUsername('');
      setSshKeyPath('');
      setSqlitePath('');
      setReadOnly(false);
      applyEngineDefaults('mysql');
    }
  }, [modal.open, editing, modal.presetGroup]);

  const existingGroups = useMemo(() => {
    const set = new Set<string>();
    for (const c of connections) {
      if (c.groupName?.trim()) set.add(c.groupName.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [connections]);

  useEffect(() => {
    if (!modal.open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        closeConnectionModal();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal.open, closeConnectionModal]);

  const engineMeta =
    ENGINE_CARDS.find((c) => c.dialect === dialect) ?? ENGINE_CARDS[0];

  const generatedUrl = useMemo(() => {
    const parsedPort = Number.parseInt(port, 10);
    return buildConnectionUrl({
      dialect,
      host,
      port: Number.isFinite(parsedPort) ? parsedPort : undefined,
      username,
      database,
      ssl,
      authType,
      sqlitePath,
    });
  }, [dialect, host, port, username, database, ssl, authType, sqlitePath]);

  if (!modal.open) return null;

  const handleSelectEngineCard = (chosen: DbDialect): void => {
    if (!editing || chosen !== dialect) {
      applyEngineDefaults(chosen);
    }
    setStep('form');
  };

  const handleApplyUrl = (raw: string): void => {
    const parsed = parseConnectionUrl(raw);
    if (!parsed) return;
    setDialect(parsed.dialect);
    if (parsed.dialect === 'sqlite') {
      if (parsed.sqlitePath) setSqlitePath(parsed.sqlitePath);
      setDatabase('main');
    } else {
      if (parsed.host) setHost(parsed.host);
      if (parsed.port) setPort(String(parsed.port));
      if (parsed.username !== undefined) setUsername(parsed.username);
      if (parsed.password !== undefined) setPassword(parsed.password);
      if (parsed.database !== undefined) setDatabase(parsed.database);
      if (parsed.ssl !== undefined) setSsl(parsed.ssl);
    }
  };

  const handleCopyGeneratedUrl = async (): Promise<void> => {
    await navigator.clipboard.writeText(generatedUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1400);
  };

  const buildInput = (forTestOnly = false): ConnectionInput => {
    const parsedPort = Number.parseInt(port, 10);
    const shouldPersistPw = forTestOnly || savePassword;
    return {
      id: editing?.id,
      name:
        name.trim() ||
        `${engineMeta.label} (${
          dialect === 'sqlite'
            ? sqlitePath.split(/[/\\]/).pop() || 'Local'
            : `${host.trim() || '127.0.0.1'}:${port || DEFAULT_PORTS[dialect]}`
        })`,
      dialect,
      color,
      groupName: groupName.trim() || undefined,
      environment: environment || undefined,
      host: dialect === 'sqlite' ? undefined : host.trim() || '127.0.0.1',
      port:
        dialect === 'sqlite'
          ? undefined
          : Number.isFinite(parsedPort)
            ? parsedPort
            : DEFAULT_PORTS[dialect],
      database:
        dialect === 'sqlite'
          ? 'main'
          : database.trim() || (dialect === 'mssql' ? 'master' : ''),
      username:
        dialect === 'sqlite' || (dialect === 'mssql' && authType === 'windows')
          ? undefined
          : username.trim(),
      domain: dialect === 'mssql' && authType === 'ntlm' ? domain.trim() : undefined,
      authType: dialect === 'mssql' ? authType : undefined,
      ssl: dialect === 'sqlite' ? false : ssl,
      sslCaCert: dialect !== 'sqlite' && ssl && sslCaCert.trim() ? sslCaCert.trim() : undefined,
      sslRejectUnauthorized: dialect !== 'sqlite' && ssl ? sslRejectUnauthorized : undefined,
      sshEnabled: dialect !== 'sqlite' ? sshEnabled : false,
      sshHost: dialect !== 'sqlite' && sshEnabled ? sshHost.trim() : undefined,
      sshPort: dialect !== 'sqlite' && sshEnabled ? Number(sshPort) || 22 : undefined,
      sshUsername: dialect !== 'sqlite' && sshEnabled ? sshUsername.trim() : undefined,
      sshKeyPath: dialect !== 'sqlite' && sshEnabled ? sshKeyPath.trim() : undefined,
      sqlitePath: dialect === 'sqlite' ? sqlitePath.trim() : undefined,
      readOnly,
      password: shouldPersistPw && password.length > 0 ? password : undefined,
      keepExistingPassword: Boolean(
        shouldPersistPw && editing?.hasPassword && password.length === 0
      ),
    };
  };

  const handleBrowseSqlite = async (): Promise<void> => {
    const picked = await window.dbvolt.connections.pickSqliteFile();
    if (picked) {
      setSqlitePath(picked);
      if (!name.trim()) {
        const base = picked.split(/[/\\]/).pop() ?? 'SQLite DB';
        setName(base);
      }
    }
  };

  const handleTest = async (): Promise<void> => {
    if ((dialect === 'sqlite' || dialect === 'duckdb') && !sqlitePath.trim()) {
      setTestResult({ ok: false, text: t.sqlitePathRequired });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await window.dbvolt.connections.test(buildInput(true));
      setTestResult({ ok: true, text: `${t.connectedLabel} (${res.serverVersion})` });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if ((dialect === 'sqlite' || dialect === 'duckdb') && !sqlitePath.trim()) {
      setTestResult({ ok: false, text: t.sqlitePathRequired });
      return;
    }
    setSaving(true);
    try {
      await saveConnection(buildInput(false));
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (): Promise<void> => {
    if (!editing) return;
    await deleteConnection(editing.id);
    closeConnectionModal();
  };

  const handleDuplicate = async (): Promise<void> => {
    if (!editing) return;
    await duplicateConnection(editing.id);
  };

  const fieldStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-control)',
    border: '1px solid var(--border-subtle)',
  };

  const filteredEngines = ENGINE_CARDS.filter((c) =>
    c.label.toLowerCase().includes(engineSearch.trim().toLowerCase())
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conn-modal-title"
      onClick={closeConnectionModal}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-popover)',
          border: '1px solid var(--border-popover)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-3">
          <div>
            <h2 id="conn-modal-title" className="text-[15px] font-semibold">
              {step === 'pick-engine'
                ? t.chooseEngineTitle
                : editing
                  ? t.editConnectionTitle
                  : t.newConnectionTitle}
            </h2>
            {step === 'pick-engine' && (
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.chooseEngineSubtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={closeConnectionModal}
            aria-label={t.closeWindow}
            className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* STEP 1: Choose Database Engine First */}
        {step === 'pick-engine' ? (
          <div className="space-y-4 overflow-y-auto px-5 pb-5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                autoFocus
                value={engineSearch}
                onChange={(e) => setEngineSearch(e.target.value)}
                placeholder={t.searchEnginePlaceholder}
                className="w-full rounded-xl py-2 pr-3 pl-9 text-xs"
                style={fieldStyle}
              />
            </div>

            <div>
              <div
                className="mb-2.5 text-[11px] font-semibold tracking-wider uppercase"
                style={{ color: 'var(--text-muted)' }}
              >
                {t.relationalCategory}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {filteredEngines.map((card) => (
                  <button
                    key={card.dialect}
                    type="button"
                    onClick={() => handleSelectEngineCard(card.dialect)}
                    className="group flex items-center gap-3.5 rounded-xl p-3.5 text-left transition-all hover:bg-[var(--bg-hover)]"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105"
                      style={{
                        backgroundColor: `${card.accent}1a`,
                        border: `1px solid ${card.accent}33`,
                      }}
                    >
                      <EngineGlyph dialect={card.dialect} accent={card.accent} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold">{card.label}</div>
                      <div
                        className="mt-0.5 truncate text-[11px]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {card.portHint}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* STEP 2: DBX-Style Horizontal Connection Form */
          <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
            {/* Sub-Tabs Bar (Koneksi | TLS/SSL | Lanjutan) */}
            <div
              className="border-b px-5 pb-3"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div
                className="inline-flex items-center gap-1 rounded-lg p-0.5"
                style={{ backgroundColor: 'var(--bg-app)' }}
                role="tablist"
              >
                {(
                  [
                    { id: 'connection', label: t.tabConnection },
                    { id: 'ssl', label: t.tabTlsSsl },
                    { id: 'advanced', label: t.tabAdvanced },
                  ] as const
                ).map((tab) => {
                  const active = formTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setFormTab(tab.id)}
                      className="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--bg-control)' : 'transparent',
                        border: active
                          ? '1px solid var(--border-strong)'
                          : '1px solid transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Form Body */}
            <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
              {formTab === 'connection' && (
                <>
                  {/* URL (optional) */}
                  <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                    <label
                      htmlFor="conn-url-input"
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.urlOptionalLabel}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        id="conn-url-input"
                        type="text"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text');
                          if (pasted) {
                            setTimeout(() => handleApplyUrl(pasted), 0);
                          }
                        }}
                        placeholder={engineMeta.urlPlaceholder}
                        className="min-w-0 flex-1 rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                        style={fieldStyle}
                      />
                      <button
                        type="button"
                        onClick={() => handleApplyUrl(urlInput)}
                        title={t.parseUrlTooltip}
                        aria-label={t.parseUrlTooltip}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                        style={fieldStyle}
                      >
                        <Link2 className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                      </button>
                    </div>
                  </div>

                  {/* Generated Connection URL */}
                  <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                    <span
                      className="text-xs font-medium leading-snug"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.generatedUrlLabel}
                    </span>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        readOnly
                        aria-label={t.generatedUrlLabel}
                        value={generatedUrl}
                        className="min-w-0 flex-1 rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                        style={{
                          ...fieldStyle,
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyGeneratedUrl()}
                        title={t.copyUrlTooltip}
                        aria-label={t.copyUrlTooltip}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
                        style={fieldStyle}
                      >
                        {copiedUrl ? (
                          <Check className="h-3.5 w-3.5" style={{ color: 'var(--status-ok)' }} />
                        ) : (
                          <Copy className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Name */}
                  <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                    <label
                      htmlFor="conn-name"
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.nameShortLabel}
                    </label>
                    <input
                      id="conn-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t.nameAutoPlaceholder}
                      className="w-full rounded-lg px-3 py-1.5 text-xs"
                      style={fieldStyle}
                    />
                  </div>

                  {/* Type (click pencil or bar to switch database engine in Step 1) */}
                  <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.typeShortLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => setStep('pick-engine')}
                      title={t.changeEngineTooltip}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      style={fieldStyle}
                    >
                      <span className="flex items-center gap-2">
                        <EngineGlyph
                          dialect={dialect}
                          accent={engineMeta.accent}
                          size="sm"
                        />
                        <span>{engineMeta.label}</span>
                      </span>
                      <Pencil className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
                    </button>
                  </div>

                  {/* Color Swatches */}
                  <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                    <span
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.colorShortLabel}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {COLOR_SWATCHES.map((sw) => {
                        const selected = color === sw.hex;
                        return (
                          <button
                            key={sw.id}
                            type="button"
                            aria-label={`Color ${sw.label}`}
                            onClick={() => setColor(sw.hex)}
                            className="flex h-6 w-6 items-center justify-center rounded-full transition-transform hover:scale-110"
                            style={{
                              backgroundColor: sw.hex ?? 'var(--bg-control)',
                              border: sw.hex
                                ? '2px solid transparent'
                                : '1.5px solid var(--border-strong)',
                              boxShadow: selected
                                ? '0 0 0 2px var(--bg-popover), 0 0 0 4px var(--accent)'
                                : undefined,
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Folder Group & Safety Environment */}
                  <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                    <label
                      htmlFor="conn-group"
                      className="text-xs font-medium"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {t.connGroupLabel}
                    </label>
                    <div className="grid grid-cols-[1fr_150px] items-center gap-2">
                      <div>
                        <input
                          id="conn-group"
                          type="text"
                          list="dbvolt-conn-groups"
                          value={groupName}
                          onChange={(e) => setGroupName(e.target.value)}
                          placeholder={t.ctxGroupPlaceholder}
                          className="w-full rounded-lg px-3 py-1.5 text-xs"
                          style={fieldStyle}
                        />
                        <datalist id="dbvolt-conn-groups">
                          {existingGroups.map((g) => (
                            <option key={g} value={g} />
                          ))}
                        </datalist>
                      </div>
                      <CustomSelect
                        value={environment || 'none'}
                        ariaLabel={t.connEnvironmentLabel}
                        minWidth="100%"
                        options={[
                          { value: 'none', label: t.ctxEnvNone },
                          { value: 'local', label: t.ctxEnvLocal, dotColor: '#34d399' },
                          { value: 'dev', label: t.ctxEnvDev, dotColor: '#38bdf8' },
                          { value: 'staging', label: t.ctxEnvStaging, dotColor: '#fbbf24' },
                          { value: 'production', label: t.ctxEnvProduction, dotColor: '#fb7185' },
                        ]}
                        onChange={(val) =>
                          setEnvironment(
                            val === 'none' ? '' : (val as ConnectionEnvironment)
                          )
                        }
                      />
                    </div>
                  </div>

                  {dialect === 'sqlite' || dialect === 'duckdb' ? (
                    <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                      <label
                        htmlFor="conn-sqlite-path"
                        className="text-xs font-medium"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {t.sqliteFileLabel}
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          id="conn-sqlite-path"
                          type="text"
                          value={sqlitePath}
                          onChange={(e) => setSqlitePath(e.target.value)}
                          placeholder="D:/data/app.sqlite"
                          className="min-w-0 flex-1 rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                          style={fieldStyle}
                        />
                        <button
                          type="button"
                          onClick={() => void handleBrowseSqlite()}
                          className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                          style={fieldStyle}
                        >
                          {t.browseFile}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {dialect === 'mssql' && (
                        <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                          <span
                            className="text-xs font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {t.authenticationLabel}
                          </span>
                          <CustomSelect
                            value={authType}
                            ariaLabel={t.authenticationLabel}
                            minWidth="100%"
                            options={[
                              { value: 'sql', label: t.authSqlLogin },
                              { value: 'windows', label: t.authWindowsIntegrated },
                              { value: 'ntlm', label: t.authNtlmDomain },
                            ]}
                            onChange={(val) => setAuthType(val as MssqlAuthType)}
                          />
                        </div>
                      )}

                      {/* Host + Port side-by-side on one clean row */}
                      <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                        <label
                          htmlFor="conn-host"
                          className="text-xs font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t.hostShortLabel}
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="conn-host"
                            type="text"
                            value={host}
                            onChange={(e) => setHost(e.target.value)}
                            placeholder={
                              dialect === 'mssql' ? 'localhost or .\\SQLEXPRESS' : '127.0.0.1'
                            }
                            className="min-w-0 flex-1 rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                            style={fieldStyle}
                          />
                          <input
                            id="conn-port"
                            type="number"
                            aria-label={t.portLabel}
                            value={port}
                            onChange={(e) => setPort(e.target.value)}
                            placeholder={String(DEFAULT_PORTS[dialect])}
                            className="w-28 shrink-0 rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                            style={fieldStyle}
                          />
                        </div>
                      </div>

                      {!(dialect === 'mssql' && authType === 'windows') && (
                        <>
                          {/* User */}
                          <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                            <label
                              htmlFor="conn-user"
                              className="text-xs font-medium"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {t.userShortLabel}
                            </label>
                            <input
                              id="conn-user"
                              type="text"
                              value={username}
                              onChange={(e) => setUsername(e.target.value)}
                              className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                              style={fieldStyle}
                            />
                          </div>

                          {/* Password with Eye Reveal + Save Password Checkbox */}
                          <div className="grid grid-cols-[140px_1fr] items-start gap-3">
                            <label
                              htmlFor="conn-pass"
                              className="pt-1.5 text-xs font-medium"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {t.passwordLabel}
                            </label>
                            <div className="space-y-2">
                              <div className="relative flex items-center">
                                <input
                                  id="conn-pass"
                                  type={showPassword ? 'text' : 'password'}
                                  value={password}
                                  onChange={(e) => setPassword(e.target.value)}
                                  placeholder={
                                    editing?.hasPassword
                                      ? t.keepStoredPasswordPlaceholder
                                      : ''
                                  }
                                  className="w-full rounded-lg py-1.5 pr-9 pl-3 text-xs"
                                  style={fieldStyle}
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPassword((v) => !v)}
                                  aria-label={
                                    showPassword
                                      ? t.hidePasswordTooltip
                                      : t.showPasswordTooltip
                                  }
                                  title={
                                    showPassword
                                      ? t.hidePasswordTooltip
                                      : t.showPasswordTooltip
                                  }
                                  className="absolute right-2 rounded p-1 transition-colors hover:bg-[var(--bg-hover)]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {showPassword ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>

                              <label
                                className="inline-flex cursor-pointer items-center gap-2 text-xs"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <input
                                  type="checkbox"
                                  checked={savePassword}
                                  onChange={(e) => setSavePassword(e.target.checked)}
                                  className="accent-[var(--accent)]"
                                />
                                <span>{t.savePasswordCheck}</span>
                              </label>
                            </div>
                          </div>
                        </>
                      )}

                      {dialect === 'mssql' && authType === 'ntlm' && (
                        <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                          <label
                            htmlFor="conn-domain"
                            className="text-xs font-medium"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {t.windowsDomainLabel}
                          </label>
                          <input
                            id="conn-domain"
                            type="text"
                            value={domain}
                            onChange={(e) => setDomain(e.target.value)}
                            placeholder="CORP"
                            className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                            style={fieldStyle}
                          />
                        </div>
                      )}

                      {/* Database */}
                      <div className="grid grid-cols-[140px_1fr] items-center gap-3">
                        <label
                          htmlFor="conn-db"
                          className="text-xs font-medium"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {t.databaseShortLabel}
                        </label>
                        <input
                          id="conn-db"
                          type="text"
                          value={database}
                          onChange={(e) => setDatabase(e.target.value)}
                          placeholder={t.optionalPlaceholder}
                          className="w-full rounded-lg px-3 py-1.5 text-xs font-mono-tabular"
                          style={fieldStyle}
                        />
                      </div>
                    </>
                  )}
                </>
              )}

              {formTab === 'ssl' && (
                <div className="space-y-3 py-1">
                  {dialect === 'sqlite' || dialect === 'duckdb' ? (
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      SQLite accesses local files directly and does not use network TLS / SSL sockets.
                    </p>
                  ) : dialect === 'odbc' ? (
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      {language === 'id'
                        ? 'Enkripsi ODBC diatur di DSN atau driver ODBC, bukan di sini.'
                        : 'ODBC encryption is set in the DSN or the ODBC driver, not here.'}
                    </p>
                  ) : (
                    <>
                      <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium">
                        <input
                          type="checkbox"
                          checked={ssl}
                          onChange={(e) => setSsl(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        <span>{t.useSslTls}</span>
                      </label>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {t.tlsTabDescription}
                      </p>

                      {ssl && (
                        <div
                          className="space-y-2.5 rounded-xl border p-3"
                          style={{
                            backgroundColor: 'var(--bg-control)',
                            borderColor: 'var(--border-hairline)',
                          }}
                        >
                          <label className="flex cursor-pointer items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={sslRejectUnauthorized}
                              onChange={(e) => setSslRejectUnauthorized(e.target.checked)}
                              className="accent-[var(--accent)]"
                            />
                            <span>
                              {language === 'id'
                                ? 'Verifikasi Sertifikat Server (Strict SSL)'
                                : 'Verify Server Certificate (rejectUnauthorized)'}
                            </span>
                          </label>
                          <div>
                            <div className="mb-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {dialect === 'oracle'
                                ? 'Oracle Wallet (ewallet.pem)'
                                : 'Custom SSL CA Certificate (PEM)'}
                            </div>
                            {dialect === 'oracle' && (
                              <p className="mb-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                {language === 'id'
                                  ? 'Sertifikat Oracle selalu diperiksa. Mematikan verifikasi hanya melewati pengecekan nama host.'
                                  : 'Oracle certificates are always checked. Turning verification off only skips the host name check.'}
                              </p>
                            )}
                            <textarea
                              rows={3}
                              value={sslCaCert}
                              onChange={(e) => setSslCaCert(e.target.value)}
                              placeholder="-----BEGIN CERTIFICATE-----&#10;...&#10;-----END CERTIFICATE-----"
                              className="w-full resize-none rounded-lg p-2 font-mono text-[11px] outline-none"
                              style={{
                                backgroundColor: 'var(--bg-panel)',
                                border: '1px solid var(--border-hairline)',
                              }}
                            />
                          </div>
                        </div>
                      )}

                      <div
                        className="mt-3 space-y-2.5 rounded-xl border p-3"
                        style={{
                          backgroundColor: 'var(--bg-control)',
                          borderColor: 'var(--border-hairline)',
                        }}
                      >
                        <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium">
                          <input
                            type="checkbox"
                            checked={sshEnabled}
                            onChange={(e) => setSshEnabled(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span>
                            {language === 'id'
                              ? 'Gunakan SSH Tunnel (Bastion / Jump Host)'
                              : 'Use SSH Tunnel (Bastion / Jump Host)'}
                          </span>
                        </label>

                        {sshEnabled && (
                          <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                            <label className="block">
                              <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                SSH Host
                              </span>
                              <input
                                type="text"
                                value={sshHost}
                                onChange={(e) => setSshHost(e.target.value)}
                                placeholder="bastion.example.com"
                                className="w-full rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-panel)',
                                  border: '1px solid var(--border-hairline)',
                                }}
                              />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                SSH Port
                              </span>
                              <input
                                type="number"
                                value={sshPort}
                                onChange={(e) => setSshPort(e.target.value)}
                                placeholder="22"
                                className="w-full rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-panel)',
                                  border: '1px solid var(--border-hairline)',
                                }}
                              />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                SSH Username
                              </span>
                              <input
                                type="text"
                                value={sshUsername}
                                onChange={(e) => setSshUsername(e.target.value)}
                                placeholder="ubuntu"
                                className="w-full rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-panel)',
                                  border: '1px solid var(--border-hairline)',
                                }}
                              />
                            </label>
                            <label className="block">
                              <span className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                Private Key Path
                              </span>
                              <input
                                type="text"
                                value={sshKeyPath}
                                onChange={(e) => setSshKeyPath(e.target.value)}
                                placeholder="C:\Users\you\.ssh\id_ed25519"
                                className="w-full rounded-lg px-2.5 py-1.5 font-mono text-xs outline-none"
                                style={{
                                  backgroundColor: 'var(--bg-panel)',
                                  border: '1px solid var(--border-hairline)',
                                }}
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {formTab === 'advanced' && (
                <div className="space-y-4 py-1">
                  <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={readOnly}
                      onChange={(e) => setReadOnly(e.target.checked)}
                      className="accent-[var(--accent)]"
                    />
                    <span>{t.readOnlyMode}</span>
                  </label>

                  <div
                    className="flex items-start gap-2.5 rounded-xl p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-control)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <ShieldCheck
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: 'var(--status-ok)' }}
                    />
                    <span className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {t.dpapiSecurityNote}
                    </span>
                  </div>
                </div>
              )}

              {testResult && (
                <div
                  role="status"
                  className="rounded-xl px-3.5 py-2 text-xs"
                  style={{
                    backgroundColor: testResult.ok
                      ? 'rgba(52, 211, 153, 0.1)'
                      : 'rgba(248, 113, 113, 0.1)',
                    border: `1px solid ${
                      testResult.ok
                        ? 'rgba(52, 211, 153, 0.35)'
                        : 'rgba(248, 113, 113, 0.35)'
                    }`,
                    color: testResult.ok ? 'var(--status-ok)' : 'var(--status-err)',
                  }}
                >
                  {testResult.text}
                </div>
              )}
            </div>

            {/* Bottom Action Footer (← Back | Duplicate/Delete | Test | Save & Connect) */}
            <div
              className="flex items-center justify-between border-t px-5 py-3.5"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStep('pick-engine')}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                  style={fieldStyle}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{t.backBtn}</span>
                </button>

                {!editing && (
                  <button
                    type="button"
                    onClick={() => setImportConnectionsModalOpen(true)}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                    style={fieldStyle}
                  >
                    {language === 'id' ? 'Impor DBeaver / DBX...' : 'Import DBeaver / DBX...'}
                  </button>
                )}

                {editing && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleDuplicate()}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      style={fieldStyle}
                    >
                      {t.duplicateBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete()}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors"
                      style={{
                        backgroundColor: 'rgba(248, 113, 113, 0.12)',
                        color: 'var(--status-err)',
                      }}
                    >
                      {t.deleteBtn}
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
                  style={fieldStyle}
                >
                  {testing ? t.testingConnection : t.testShortBtn}
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="dbvolt-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? t.savingConnection : t.saveAndConnectBtn}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
