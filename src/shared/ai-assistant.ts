import type { DatabaseSchemaBundle, DbDialect } from './types';

export type AiProviderKind = 'openai' | 'gemini' | 'anthropic' | 'ollama';

export type AiSkillMode = 'generate' | 'explain' | 'optimize' | 'seed' | 'general';

export const AI_SKILL_OPTIONS: Array<{
  id: AiSkillMode;
  labelEn: string;
  labelId: string;
}> = [
  { id: 'generate', labelEn: 'Generate SQL', labelId: 'Buat SQL' },
  { id: 'explain', labelEn: 'Explain', labelId: 'Jelaskan' },
  { id: 'optimize', labelEn: 'Optimize', labelId: 'Optimasi' },
  { id: 'seed', labelEn: 'Sample Data', labelId: 'Data Contoh' },
  { id: 'general', labelEn: 'General', labelId: 'Umum' },
];

export function buildAiSkillInstruction(skill: AiSkillMode = 'generate'): string {
  switch (skill) {
    case 'explain':
      return 'Mode: EXPLAIN. Explain clearly step by step what the SQL or schema does, including joins, filters, and side effects.';
    case 'optimize':
      return 'Mode: OPTIMIZE. Analyze query performance, point out full scans or missing indexes, and provide an optimized SQL rewrite in a ```sql block.';
    case 'seed':
      return 'Mode: SAMPLE DATA. Generate realistic dummy INSERT INTO statements in a ```sql block matching the table columns, data types, and constraints.';
    case 'general':
      return 'Mode: GENERAL DBA. Answer general database administration, architecture, or SQL questions concisely.';
    case 'generate':
    default:
      return 'Mode: GENERATE SQL. Return clean, accurate SQL wrapped in a ```sql code block with a brief explanation.';
  }
}

export interface AiCustomHeader {
  key: string;
  value: string;
}

export interface AiSettingsConfig {
  configName?: string;
  provider: AiProviderKind;
  model: string;
  baseUrl: string;
  hasApiKey: boolean;
  includeSchemaContext: boolean;
  maxOutputTokens?: number | null;
  customHeaders?: AiCustomHeader[];
}

export interface AiSettingsInput {
  configName?: string;
  provider: AiProviderKind;
  model: string;
  baseUrl: string;
  apiKey?: string;
  keepExistingApiKey?: boolean;
  includeSchemaContext: boolean;
  maxOutputTokens?: number | null;
  customHeaders?: AiCustomHeader[];
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiAskRequest {
  messages: AiChatMessage[];
  skill?: AiSkillMode;
  dialect?: DbDialect;
  database?: string | null;
  schemaContext?: string;
  currentSql?: string;
  errorMessage?: string;
}

export interface AiAskResponse {
  reply: string;
  extractedSql: string | null;
  model: string;
}

export interface AiModelOption {
  id: string;
  label: string;
}

export interface AiListModelsRequest {
  provider?: AiProviderKind;
  baseUrl?: string;
  apiKey?: string;
  customHeaders?: AiCustomHeader[];
}

export const AI_PROVIDER_DEFAULTS: Record<
  AiProviderKind,
  { label: string; defaultModel: string; defaultBaseUrl: string; requiresKey: boolean }
> = {
  openai: {
    label: 'OpenAI / Compatible',
    defaultModel: 'gpt-4o-mini',
    defaultBaseUrl: 'https://api.openai.com/v1',
    requiresKey: true,
  },
  gemini: {
    label: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    requiresKey: true,
  },
  anthropic: {
    label: 'Anthropic Claude',
    defaultModel: 'claude-3-5-sonnet-latest',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    requiresKey: true,
  },
  ollama: {
    label: 'Ollama (Local)',
    defaultModel: 'qwen2.5-coder:7b',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    requiresKey: false,
  },
};

export const DEFAULT_AI_SETTINGS: AiSettingsConfig = {
  configName: 'Default',
  provider: 'openai',
  model: AI_PROVIDER_DEFAULTS.openai.defaultModel,
  baseUrl: AI_PROVIDER_DEFAULTS.openai.defaultBaseUrl,
  hasApiKey: false,
  includeSchemaContext: true,
  maxOutputTokens: null,
  customHeaders: [],
};

export function normalizeAiBaseUrl(
  provider: AiProviderKind,
  rawBaseUrl: string
): string {
  const defaultUrl = AI_PROVIDER_DEFAULTS[provider].defaultBaseUrl;
  const trimmed = (rawBaseUrl || defaultUrl).trim().replace(/\/+$/, '');
  if (!trimmed) return defaultUrl;

  if (provider === 'gemini') {
    if (/\/v1(?:beta|alpha)?$/i.test(trimmed)) return trimmed;
    return `${trimmed}/v1beta`;
  }

  if (provider === 'anthropic') {
    if (/\/v1$/i.test(trimmed)) return trimmed;
    return `${trimmed}/v1`;
  }

  // OpenAI / OpenAI-compatible / Ollama
  if (/\/v1$/i.test(trimmed) || /\/chat\/completions$/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}/v1`;
}

export function buildCompactSchemaContext(
  bundle: DatabaseSchemaBundle | null | undefined,
  dialect: DbDialect,
  maxTables = 45,
  priorityTables: string[] = []
): string {
  if (!bundle || bundle.objects.length === 0) return '';
  const allTables = bundle.objects.filter(
    (o) => o.kind === 'table' || o.kind === 'view'
  );
  const prioritySet = new Set(priorityTables.map((t) => t.toLowerCase()));
  const sorted = [...allTables].sort((a, b) => {
    const aFull = `${a.schema}.${a.name}`.toLowerCase();
    const bFull = `${b.schema}.${b.name}`.toLowerCase();
    const aHit = prioritySet.has(aFull) || prioritySet.has(a.name.toLowerCase());
    const bHit = prioritySet.has(bFull) || prioritySet.has(b.name.toLowerCase());
    if (aHit !== bHit) return aHit ? -1 : 1;
    return 0;
  });
  const tables = sorted.slice(0, maxTables);

  const lines: string[] = [`Database: ${bundle.database} (${dialect})`];
  for (const tbl of tables) {
    const colSummary = tbl.columns
      .slice(0, 24)
      .map((c) => {
        const flags: string[] = [];
        if (c.isPrimaryKey) flags.push('PK');
        if (c.foreignKey) {
          flags.push(
            `FK->${c.foreignKey.referencedSchema}.${c.foreignKey.referencedTable}.${c.foreignKey.referencedColumn}`
          );
        }
        return `${c.name} ${c.dataType}${flags.length > 0 ? ` ${flags.join(' ')}` : ''}`;
      })
      .join(', ');
    lines.push(`- ${tbl.schema}.${tbl.name} (${colSummary})`);
  }
  return lines.join('\n');
}

export function findMentionQueryAtCursor(
  text: string,
  cursorOffset: number
): { start: number; query: string } | null {
  const prefix = text.slice(0, Math.max(0, Math.min(cursorOffset, text.length)));
  const m = /(?:^|\s)@([A-Za-z0-9_.:-]*)$/.exec(prefix);
  if (!m) return null;
  const atIndex = prefix.lastIndexOf('@');
  if (atIndex < 0) return null;
  return { start: atIndex, query: m[1] ?? '' };
}

export function extractMentionedTargets(text: string): {
  tables: string[];
  databases: string[];
} {
  const tables: string[] = [];
  const databases: string[] = [];
  const re = /(?:^|\s)@([A-Za-z0-9_.:-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const token = m[1];
    if (!token) continue;
    if (token.toLowerCase().startsWith('db:')) {
      const db = token.slice(3).trim();
      if (db && !databases.includes(db)) databases.push(db);
    } else if (!tables.includes(token)) {
      tables.push(token);
    }
  }
  return { tables, databases };
}

export function extractSqlFromAiResponse(text: string): string | null {
  const fenced = /```(?:sql|tsql|pgsql|mysql|sqlite)?\s*\r?\n([\s\S]*?)```/i.exec(text);
  if (fenced?.[1]?.trim()) {
    return fenced[1].trim();
  }
  return null;
}

export type AiResponseSegment =
  | { kind: 'text'; text: string }
  | { kind: 'sql'; lang: string; code: string };

/** Splits an AI markdown response into explanation prose and fenced SQL/code blocks. */
export function splitAiResponseSegments(content: string): AiResponseSegment[] {
  const segments: AiResponseSegment[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\s*\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    const before = content.slice(lastIndex, match.index).trim();
    if (before) {
      segments.push({ kind: 'text', text: before });
    }
    const lang = (match[1] || 'sql').toUpperCase();
    const code = (match[2] || '').trim();
    if (code) {
      segments.push({ kind: 'sql', lang, code });
    }
    lastIndex = fenceRegex.lastIndex;
  }

  const tail = content.slice(lastIndex).trim();
  if (tail) {
    segments.push({ kind: 'text', text: tail });
  }
  return segments;
}

export interface AiChatSessionEntry extends AiChatMessage {
  extractedSql?: string | null;
}

export interface AiChatSession {
  id: string;
  title: string;
  skill: AiSkillMode;
  database: string | null;
  updatedAt: number;
  messages: AiChatSessionEntry[];
}

export function deriveAiSessionTitle(messages: AiChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user')?.content ?? '';
  const singleLine = firstUser.replace(/\s+/g, ' ').trim();
  if (!singleLine) return 'New AI Chat';
  return singleLine.length > 48 ? `${singleLine.slice(0, 47).trimEnd()}...` : singleLine;
}

export function upsertAiChatSession(
  sessions: AiChatSession[],
  session: AiChatSession,
  maxSessions = 40
): AiChatSession[] {
  const filtered = sessions.filter((s) => s.id !== session.id);
  return [session, ...filtered]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, maxSessions);
}
