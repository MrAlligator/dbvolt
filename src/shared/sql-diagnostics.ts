import { extractSqlStatementsWithRanges } from './sql-statements';
import type {
  DatabaseSchemaBundle,
  DbDialect,
  SchemaBundleObject,
  UiLanguage,
} from './types';

export type SqlDiagnosticCode =
  | 'UNKNOWN_DATABASE'
  | 'UNKNOWN_TABLE'
  | 'UNKNOWN_ALIAS'
  | 'UNKNOWN_COLUMN'
  | 'DIALECT_SYNTAX'
  | 'ORPHAN_CLAUSE'
  | 'TRAILING_COMMA'
  | 'UNCLOSED_STRING'
  | 'UNMATCHED_PAREN';

export interface SqlDiagnostic {
  from: number;
  to: number;
  line: number;
  severity: 'error' | 'warning';
  code: SqlDiagnosticCode;
  message: string;
}

export interface AnalyzeSqlDiagnosticsOptions {
  dialect?: DbDialect;
  language?: UiLanguage;
  activeDatabase?: string | null;
  availableDatabases?: string[];
  activeBundle?: DatabaseSchemaBundle | null;
  bundlesByDb?: Record<string, DatabaseSchemaBundle>;
  activeCursorOffset?: number;
}

type DiagTokenKind =
  | 'word'
  | 'string'
  | 'quotedIdent'
  | 'number'
  | 'punct'
  | 'op';

interface DiagToken {
  kind: DiagTokenKind;
  raw: string;
  upper: string;
  from: number;
  to: number;
  closed: boolean;
}

const CLAUSE_STOPWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'OUTER',
  'APPLY',
  'ON',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'SET',
  'VALUES',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'INTO',
  'UPDATE',
  'DELETE',
  'INSERT',
  'MERGE',
  'USING',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'GO',
  'AS',
  'WITH',
  'AND',
  'OR',
  'RETURNING',
  'OUTPUT',
  'OPTION',
  'FOR',
]);

const BUILTIN_CORRELATION_SOURCES = new Set(['inserted', 'deleted', 'new', 'old']);

const PSEUDO_COLUMNS = new Set(['rowid', '_rowid_', 'oid', 'ctid', 'xmin', 'xmax']);

const SYSTEM_SCHEMAS = new Set([
  'sys',
  'information_schema',
  'pg_catalog',
  'pg_toast',
  'mysql',
  'performance_schema',
]);

const SYSTEM_TABLES = new Set([
  'sqlite_master',
  'sqlite_schema',
  'sqlite_temp_master',
  'sqlite_temp_schema',
  'dual',
]);

function stripQuotes(raw: string): string {
  if (
    (raw.startsWith('[') && raw.endsWith(']')) ||
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith('`') && raw.endsWith('`'))
  ) {
    return raw.slice(1, -1);
  }
  return raw;
}

function isIdentToken(tok: DiagToken | undefined): boolean {
  return Boolean(tok && (tok.kind === 'word' || tok.kind === 'quotedIdent'));
}

function tokenizeSliceWithOffsets(
  doc: string,
  sliceFrom: number,
  sliceTo: number,
  dialect: DbDialect
): DiagToken[] {
  const tokens: DiagToken[] = [];
  let i = sliceFrom;

  while (i < sliceTo) {
    const ch = doc[i];
    const next = i + 1 < sliceTo ? doc[i + 1] : '';

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    // Line comment
    if (ch === '-' && next === '-') {
      let end = doc.indexOf('\n', i + 2);
      if (end === -1 || end > sliceTo) end = sliceTo;
      i = end;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const close = doc.indexOf('*/', i + 2);
      i = close === -1 || close + 2 > sliceTo ? sliceTo : close + 2;
      continue;
    }

    // String literal '...' or N'...'
    if (ch === "'" || ((ch === 'N' || ch === 'n') && next === "'")) {
      const start = i;
      let j = ch === "'" ? i + 1 : i + 2;
      let closed = false;
      while (j < sliceTo) {
        if (doc[j] === '\\' && dialect === 'mysql') {
          j += 2;
          continue;
        }
        if (doc[j] === "'") {
          if (j + 1 < sliceTo && doc[j + 1] === "'") {
            j += 2;
            continue;
          }
          closed = true;
          j++;
          break;
        }
        j++;
      }
      const end = Math.min(j, sliceTo);
      const raw = doc.slice(start, end);
      tokens.push({ kind: 'string', raw, upper: raw, from: start, to: end, closed });
      i = end;
      continue;
    }

    // Quoted identifier [...], "...", `...`
    if (ch === '[' || ch === '"' || ch === '`') {
      const start = i;
      const closeChar = ch === '[' ? ']' : ch;
      let j = i + 1;
      let closed = false;
      while (j < sliceTo) {
        if (doc[j] === closeChar) {
          if (j + 1 < sliceTo && doc[j + 1] === closeChar) {
            j += 2;
            continue;
          }
          closed = true;
          j++;
          break;
        }
        j++;
      }
      const end = Math.min(j, sliceTo);
      const raw = doc.slice(start, end);
      tokens.push({
        kind: 'quotedIdent',
        raw,
        upper: stripQuotes(raw).toUpperCase(),
        from: start,
        to: end,
        closed,
      });
      i = end;
      continue;
    }

    // PostgreSQL dollar-quoted string
    if (ch === '$' && dialect === 'postgres') {
      const m = doc.slice(i, sliceTo).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) {
        const tag = m[0];
        const closeIdx = doc.indexOf(tag, i + tag.length);
        const closed = closeIdx !== -1 && closeIdx + tag.length <= sliceTo;
        const end = closed ? closeIdx + tag.length : sliceTo;
        const raw = doc.slice(i, end);
        tokens.push({ kind: 'string', raw, upper: raw, from: i, to: end, closed });
        i = end;
        continue;
      }
    }

    // Numbers
    if (ch >= '0' && ch <= '9') {
      const start = i;
      let j = i + 1;
      while (j < sliceTo && ((doc[j] >= '0' && doc[j] <= '9') || doc[j] === '.')) {
        j++;
      }
      const raw = doc.slice(start, j);
      tokens.push({ kind: 'number', raw, upper: raw, from: start, to: j, closed: true });
      i = j;
      continue;
    }

    // Words / identifiers / @variables / #temp
    if (
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= 'a' && ch <= 'z') ||
      ch === '_' ||
      ch === '@' ||
      ch === '#'
    ) {
      const start = i;
      let j = i + 1;
      while (j < sliceTo) {
        const c = doc[j];
        if (
          (c >= 'A' && c <= 'Z') ||
          (c >= 'a' && c <= 'z') ||
          (c >= '0' && c <= '9') ||
          c === '_' ||
          c === '@' ||
          c === '#' ||
          c === '$'
        ) {
          j++;
        } else {
          break;
        }
      }
      const raw = doc.slice(start, j);
      tokens.push({
        kind: 'word',
        raw,
        upper: raw.toUpperCase(),
        from: start,
        to: j,
        closed: true,
      });
      i = j;
      continue;
    }

    if (ch === '(' || ch === ')' || ch === ',' || ch === ';' || ch === '.' || ch === '*') {
      tokens.push({ kind: 'punct', raw: ch, upper: ch, from: i, to: i + 1, closed: true });
      i++;
      continue;
    }

    tokens.push({ kind: 'op', raw: ch, upper: ch, from: i, to: i + 1, closed: true });
    i++;
  }

  return tokens;
}

function detectOrphanOpeningClause(
  tokens: DiagToken[]
): { phrase: string; from: number; to: number } | null {
  const t0 = tokens[0];
  if (!t0 || t0.kind !== 'word') return null;
  const u0 = t0.upper;
  const t1 = tokens[1];
  const t2 = tokens[2];
  const u1 = t1?.kind === 'word' ? t1.upper : '';
  const u2 = t2?.kind === 'word' ? t2.upper : '';

  if (
    (u0 === 'LEFT' || u0 === 'RIGHT' || u0 === 'INNER' || u0 === 'FULL' || u0 === 'CROSS') &&
    u1 === 'OUTER' &&
    u2 === 'JOIN'
  ) {
    return { phrase: `${u0} OUTER JOIN`, from: t0.from, to: t2.to };
  }
  if (
    (u0 === 'LEFT' || u0 === 'RIGHT' || u0 === 'INNER' || u0 === 'FULL' || u0 === 'CROSS') &&
    (u1 === 'JOIN' || u1 === 'APPLY')
  ) {
    return { phrase: `${u0} ${u1}`, from: t0.from, to: t1.to };
  }
  if (u0 === 'OUTER' && u1 === 'APPLY') {
    return { phrase: 'OUTER APPLY', from: t0.from, to: t1.to };
  }
  if ((u0 === 'GROUP' || u0 === 'ORDER') && u1 === 'BY') {
    return { phrase: `${u0} BY`, from: t0.from, to: t1.to };
  }
  if (
    u0 === 'JOIN' ||
    u0 === 'ON' ||
    u0 === 'WHERE' ||
    u0 === 'AND' ||
    u0 === 'OR' ||
    u0 === 'HAVING' ||
    u0 === 'FROM' ||
    u0 === 'LIMIT' ||
    u0 === 'OFFSET'
  ) {
    return { phrase: u0, from: t0.from, to: t0.to };
  }
  return null;
}

function skipBalancedParens(tokens: DiagToken[], openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    if (tokens[i].raw === '(') depth++;
    else if (tokens[i].raw === ')') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return tokens.length;
}

function lookupOwnerBundle(
  segments: string[],
  dialect: DbDialect,
  activeBundle: DatabaseSchemaBundle | null | undefined,
  bundlesByDb: Record<string, DatabaseSchemaBundle> | undefined
): { ownerBundle: DatabaseSchemaBundle | null; schemaFilter: string | null } {
  const findDbBundle = (dbLower: string): DatabaseSchemaBundle | null => {
    if (activeBundle && activeBundle.database.toLowerCase() === dbLower) {
      return activeBundle;
    }
    if (bundlesByDb) {
      const found = Object.entries(bundlesByDb).find(
        ([k, b]) => k.toLowerCase() === dbLower || b?.database?.toLowerCase() === dbLower
      );
      return found ? found[1] : null;
    }
    return null;
  };

  if (segments.length === 3) {
    return {
      ownerBundle: findDbBundle(segments[0].toLowerCase()),
      schemaFilter: segments[1] ? segments[1].toLowerCase() : null,
    };
  }
  if (segments.length === 2) {
    if (dialect === 'mysql') {
      return {
        ownerBundle: findDbBundle(segments[0].toLowerCase()),
        schemaFilter: null,
      };
    }
    return {
      ownerBundle: activeBundle ?? null,
      schemaFilter: segments[0].toLowerCase(),
    };
  }
  return {
    ownerBundle: activeBundle ?? null,
    schemaFilter: null,
  };
}

function resolveObjectInBundles(
  segments: string[],
  dialect: DbDialect,
  activeBundle: DatabaseSchemaBundle | null | undefined,
  bundlesByDb: Record<string, DatabaseSchemaBundle> | undefined
): {
  ownerBundle: DatabaseSchemaBundle | null;
  matchedObject: SchemaBundleObject | null;
} {
  if (segments.length === 0 || segments.length >= 4) {
    return { ownerBundle: null, matchedObject: null };
  }
  const bareName = segments[segments.length - 1];
  if (!bareName || bareName.startsWith('#') || bareName.startsWith('@')) {
    return { ownerBundle: null, matchedObject: null };
  }
  const bareLower = bareName.toLowerCase();
  const { ownerBundle, schemaFilter } = lookupOwnerBundle(
    segments,
    dialect,
    activeBundle,
    bundlesByDb
  );

  if (!ownerBundle) {
    return { ownerBundle: null, matchedObject: null };
  }

  const match =
    ownerBundle.objects.find((obj) => {
      if (obj.name.toLowerCase() !== bareLower) return false;
      if (schemaFilter && obj.schema && obj.schema.toLowerCase() !== schemaFilter) {
        return false;
      }
      return true;
    }) ?? null;

  return { ownerBundle, matchedObject: match };
}

function formatMessage(
  lang: UiLanguage,
  code: SqlDiagnosticCode,
  arg1 = '',
  arg2 = ''
): string {
  if (lang === 'id') {
    switch (code) {
      case 'UNKNOWN_DATABASE':
        return `Database '${arg1}' tidak ditemukan pada koneksi ini.`;
      case 'UNKNOWN_TABLE':
        return `Tabel atau view '${arg1}' tidak ditemukan di database '${arg2}'.`;
      case 'UNKNOWN_ALIAS':
        return `Alias atau tabel '${arg1}' tidak terdaftar pada kueri ini.`;
      case 'UNKNOWN_COLUMN':
        return `Kolom '${arg1}' tidak ditemukan pada tabel '${arg2}'.`;
      case 'DIALECT_SYNTAX':
        return arg2 || arg1;
      case 'ORPHAN_CLAUSE':
        return `Klausa '${arg1}' terputus dari kueri utama (cek tanda ';' di atasnya).`;
      case 'TRAILING_COMMA':
        return `Koma berlebih sebelum '${arg1}'.`;
      case 'UNCLOSED_STRING':
        return `Tanda kutip teks (string) belum ditutup.`;
      case 'UNMATCHED_PAREN':
        return `Tanda kurung '${arg1}' tidak memiliki pasangan.`;
    }
  }

  switch (code) {
    case 'UNKNOWN_DATABASE':
      return `Database '${arg1}' does not exist on this connection.`;
    case 'UNKNOWN_TABLE':
      return `Table or view '${arg1}' does not exist in database '${arg2}'.`;
    case 'UNKNOWN_ALIAS':
      return `Unknown table or alias '${arg1}' in this statement.`;
    case 'UNKNOWN_COLUMN':
      return `Column '${arg1}' does not exist on '${arg2}'.`;
    case 'DIALECT_SYNTAX':
      return arg1;
    case 'ORPHAN_CLAUSE':
      return `Unexpected '${arg1}' at start of statement (check for a premature ';' above).`;
    case 'TRAILING_COMMA':
      return `Trailing comma before '${arg1}'.`;
    case 'UNCLOSED_STRING':
      return `Unclosed string literal.`;
    case 'UNMATCHED_PAREN':
      return `Unmatched parenthesis '${arg1}'.`;
  }
}

export function extractReferencedSqlDatabases(
  doc: string,
  dialect: DbDialect = 'mssql'
): string[] {
  if (!doc.trim() || dialect === 'sqlite') return [];
  const found = new Map<string, string>();
  const stmts = extractSqlStatementsWithRanges(doc, dialect);

  for (const stmt of stmts) {
    const tokens = tokenizeSliceWithOffsets(doc, stmt.from, stmt.to, dialect);
    if (tokens.length === 0) continue;

    if (tokens[0].kind === 'word' && tokens[0].upper === 'USE' && isIdentToken(tokens[1])) {
      const db = stripQuotes(tokens[1].raw).trim();
      if (db) found.set(db.toLowerCase(), db);
    }

    for (let i = 0; i < tokens.length; i++) {
      const tk = tokens[i];
      if (
        tk.kind === 'word' &&
        (tk.upper === 'FROM' ||
          tk.upper === 'JOIN' ||
          tk.upper === 'APPLY' ||
          tk.upper === 'UPDATE' ||
          tk.upper === 'INTO' ||
          tk.upper === 'USING')
      ) {
        let p = i + 1;
        if (!isIdentToken(tokens[p])) continue;
        const segs: string[] = [stripQuotes(tokens[p].raw)];
        p++;
        while (p < tokens.length && tokens[p].raw === '.') {
          p++;
          if (p < tokens.length && tokens[p].raw === '.') {
            segs.push('');
            p++;
          }
          if (p < tokens.length && isIdentToken(tokens[p])) {
            segs.push(stripQuotes(tokens[p].raw));
            p++;
          } else {
            break;
          }
        }
        if (segs.length === 3 && segs[0]) {
          found.set(segs[0].toLowerCase(), segs[0]);
        } else if (dialect === 'mysql' && segs.length === 2 && segs[0]) {
          found.set(segs[0].toLowerCase(), segs[0]);
        }
      }
    }
  }

  return [...found.values()];
}

export function analyzeSqlDiagnostics(
  doc: string,
  options: AnalyzeSqlDiagnosticsOptions = {}
): SqlDiagnostic[] {
  const dialect: DbDialect = options.dialect ?? 'mssql';
  const lang: UiLanguage = options.language ?? 'en';
  if (!doc.trim()) return [];

  const lineStarts: number[] = [0];
  for (let i = 0; i < doc.length; i++) {
    if (doc.charCodeAt(i) === 10) {
      lineStarts.push(i + 1);
    }
  }
  const lineAt = (offset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid] <= offset) lo = mid + 1;
      else hi = mid - 1;
    }
    return Math.max(1, hi + 1);
  };

  const stmts = extractSqlStatementsWithRanges(doc, dialect);
  const diagnostics: SqlDiagnostic[] = [];
  const createdTablesInDoc = new Set<string>();
  const availableDbSet =
    options.availableDatabases && options.availableDatabases.length > 0
      ? new Set(options.availableDatabases.map((d) => d.toLowerCase()))
      : null;
  const effectiveActiveDbName =
    options.activeDatabase?.trim() || options.activeBundle?.database || '';
  const effectiveActiveDbLower = effectiveActiveDbName.toLowerCase();
  let currentActiveBundle: DatabaseSchemaBundle | null | undefined = options.activeBundle;

  for (const stmt of stmts) {
    const tokens = tokenizeSliceWithOffsets(doc, stmt.from, stmt.to, dialect);
    if (tokens.length === 0) continue;

    // Track USE <database> context shifts across batches in the same script
    if (tokens[0].kind === 'word' && tokens[0].upper === 'USE' && isIdentToken(tokens[1])) {
      const useDbClean = stripQuotes(tokens[1].raw);
      const useDbLower = useDbClean.toLowerCase();
      if (dialect === 'postgres' || dialect === 'sqlite') {
        const engineLabel = dialect === 'postgres' ? 'PostgreSQL' : 'SQLite';
        diagnostics.push({
          from: tokens[0].from,
          to: tokens[1].to,
          line: lineAt(tokens[0].from),
          severity: 'error',
          code: 'DIALECT_SYNTAX',
          message: formatMessage(
            lang,
            'DIALECT_SYNTAX',
            `'USE ${useDbClean}' is not supported in ${engineLabel}.`,
            `Perintah 'USE ${useDbClean}' tidak didukung pada ${engineLabel}.`
          ),
        });
      } else if (availableDbSet && !availableDbSet.has(useDbLower)) {
        diagnostics.push({
          from: tokens[1].from,
          to: tokens[1].to,
          line: lineAt(tokens[1].from),
          severity: 'error',
          code: 'UNKNOWN_DATABASE',
          message: formatMessage(lang, 'UNKNOWN_DATABASE', useDbClean),
        });
        // Keep currentActiveBundle intact so tables below are also checked against the active connection DB
      } else if (options.activeBundle?.database.toLowerCase() === useDbLower) {
        currentActiveBundle = options.activeBundle;
      } else if (options.bundlesByDb) {
        const hit = Object.entries(options.bundlesByDb).find(
          ([k, b]) => k.toLowerCase() === useDbLower || b?.database?.toLowerCase() === useDbLower
        );
        currentActiveBundle = hit ? hit[1] : null;
      } else {
        currentActiveBundle = null;
      }
    }

    // Record CREATE [TEMP|TEMPORARY] TABLE [IF NOT EXISTS] <[schema.]name> so subsequent SELECTs in the same script recognize it
    if (tokens[0].kind === 'word' && tokens[0].upper === 'CREATE') {
      let cIdx = 1;
      if (
        tokens[cIdx]?.kind === 'word' &&
        (tokens[cIdx].upper === 'TEMP' || tokens[cIdx].upper === 'TEMPORARY')
      ) {
        cIdx++;
      }
      if (tokens[cIdx]?.kind === 'word' && tokens[cIdx].upper === 'TABLE') {
        cIdx++;
        while (
          tokens[cIdx]?.kind === 'word' &&
          (tokens[cIdx].upper === 'IF' ||
            tokens[cIdx].upper === 'NOT' ||
            tokens[cIdx].upper === 'EXISTS')
        ) {
          cIdx++;
        }
        let lastCreated = '';
        while (cIdx < tokens.length && (isIdentToken(tokens[cIdx]) || tokens[cIdx].raw === '.')) {
          if (isIdentToken(tokens[cIdx])) {
            lastCreated = stripQuotes(tokens[cIdx].raw).toLowerCase();
          }
          cIdx++;
        }
        if (lastCreated) {
          createdTablesInDoc.add(lastCreated);
        }
      }
    }

    const endsWithSemicolon = tokens[tokens.length - 1].raw === ';';

    // 1. Check unclosed string literals or quoted identifiers first
    const unclosed = tokens.find(
      (tk) => (tk.kind === 'string' || tk.kind === 'quotedIdent') && !tk.closed
    );
    if (unclosed) {
      diagnostics.push({
        from: unclosed.from,
        to: unclosed.to,
        line: lineAt(unclosed.from),
        severity: 'error',
        code: 'UNCLOSED_STRING',
        message: formatMessage(lang, 'UNCLOSED_STRING'),
      });
      // Skip further semantic checks on a statement with an unclosed string
      continue;
    }

    // 2. Check parenthesis balance
    const openParenStack: DiagToken[] = [];
    for (const tk of tokens) {
      if (tk.raw === '(') {
        openParenStack.push(tk);
      } else if (tk.raw === ')') {
        if (openParenStack.length === 0) {
          diagnostics.push({
            from: tk.from,
            to: tk.to,
            line: lineAt(tk.from),
            severity: 'error',
            code: 'UNMATCHED_PAREN',
            message: formatMessage(lang, 'UNMATCHED_PAREN', ')'),
          });
        } else {
          openParenStack.pop();
        }
      }
    }
    for (const unclosedParen of openParenStack) {
      diagnostics.push({
        from: unclosedParen.from,
        to: unclosedParen.to,
        line: lineAt(unclosedParen.from),
        severity: 'error',
        code: 'UNMATCHED_PAREN',
        message: formatMessage(lang, 'UNMATCHED_PAREN', '('),
      });
    }

    // 3. Check orphaned opening continuation clause (e.g. LEFT JOIN / WHERE / ON right after ';')
    const orphan = detectOrphanOpeningClause(tokens);
    if (orphan) {
      diagnostics.push({
        from: orphan.from,
        to: orphan.to,
        line: lineAt(orphan.from),
        severity: 'error',
        code: 'ORPHAN_CLAUSE',
        message: formatMessage(lang, 'ORPHAN_CLAUSE', orphan.phrase),
      });
    }

    // 4. Check trailing comma immediately before FROM / WHERE / GROUP / ORDER / HAVING / LIMIT / ;
    for (let idx = 0; idx < tokens.length - 1; idx++) {
      if (tokens[idx].raw === ',') {
        const nxt = tokens[idx + 1];
        if (
          nxt.raw === ';' ||
          (nxt.kind === 'word' &&
            (nxt.upper === 'FROM' ||
              nxt.upper === 'WHERE' ||
              nxt.upper === 'GROUP' ||
              nxt.upper === 'ORDER' ||
              nxt.upper === 'HAVING' ||
              nxt.upper === 'LIMIT'))
        ) {
          diagnostics.push({
            from: tokens[idx].from,
            to: tokens[idx].to,
            line: lineAt(tokens[idx].from),
            severity: 'error',
            code: 'TRAILING_COMMA',
            message: formatMessage(lang, 'TRAILING_COMMA', nxt.raw),
          });
        }
      }
    }

    // 4b. Check dialect-incompatible syntax (quote styles, SELECT TOP vs LIMIT)
    for (let idx = 0; idx < tokens.length; idx++) {
      const tk = tokens[idx];

      if (tk.kind === 'quotedIdent') {
        if (tk.raw.startsWith('`') && (dialect === 'mssql' || dialect === 'postgres')) {
          const engineLabel = dialect === 'mssql' ? 'SQL Server' : 'PostgreSQL';
          diagnostics.push({
            from: tk.from,
            to: tk.to,
            line: lineAt(tk.from),
            severity: 'error',
            code: 'DIALECT_SYNTAX',
            message: formatMessage(
              lang,
              'DIALECT_SYNTAX',
              `Backtick identifier ${tk.raw} is not valid in ${engineLabel}.`,
              `Tanda kutip backtick ${tk.raw} tidak valid pada ${engineLabel}.`
            ),
          });
        } else if (tk.raw.startsWith('[') && (dialect === 'mysql' || dialect === 'postgres')) {
          const prev = idx > 0 ? tokens[idx - 1] : undefined;
          const isPgArrayBracket =
            dialect === 'postgres' &&
            prev !== undefined &&
            ((prev.kind === 'word' &&
              !CLAUSE_STOPWORDS.has(prev.upper) &&
              prev.upper !== 'DISTINCT' &&
              prev.upper !== 'ALL' &&
              prev.upper !== 'TOP') ||
              (prev.kind === 'quotedIdent' && prev.raw.startsWith('"')) ||
              (prev.kind === 'quotedIdent' && prev.raw.startsWith('[')) ||
              prev.raw === ')');

          if (!isPgArrayBracket) {
            const engineLabel = dialect === 'mysql' ? 'MySQL' : 'PostgreSQL';
            const expectedQuote = dialect === 'mysql' ? '`identifier`' : '"identifier"';
            diagnostics.push({
              from: tk.from,
              to: tk.to,
              line: lineAt(tk.from),
              severity: 'error',
              code: 'DIALECT_SYNTAX',
              message: formatMessage(
                lang,
                'DIALECT_SYNTAX',
                `Bracket identifier ${tk.raw} is not valid in ${engineLabel} (use ${expectedQuote}).`,
                `Tanda kurung siku ${tk.raw} tidak valid pada ${engineLabel} (gunakan ${expectedQuote}).`
              ),
            });
          }
        }
      }

      if (tk.kind === 'word' && tk.upper === 'SELECT' && dialect !== 'mssql') {
        let topIdx = idx + 1;
        if (
          tokens[topIdx]?.kind === 'word' &&
          (tokens[topIdx].upper === 'DISTINCT' || tokens[topIdx].upper === 'ALL')
        ) {
          topIdx++;
        }
        const topTok = tokens[topIdx];
        const afterTop = tokens[topIdx + 1];
        if (
          topTok?.kind === 'word' &&
          topTok.upper === 'TOP' &&
          afterTop &&
          (afterTop.kind === 'number' || afterTop.raw === '(')
        ) {
          const endIdx =
            afterTop.raw === '('
              ? Math.min(tokens.length - 1, Math.max(topIdx + 1, skipBalancedParens(tokens, topIdx + 1) - 1))
              : topIdx + 1;
          diagnostics.push({
            from: topTok.from,
            to: tokens[endIdx].to,
            line: lineAt(topTok.from),
            severity: 'error',
            code: 'DIALECT_SYNTAX',
            message: formatMessage(
              lang,
              'DIALECT_SYNTAX',
              `'SELECT TOP' is SQL Server syntax; use 'LIMIT' in ${dialect.toUpperCase()}.`,
              `'SELECT TOP' adalah sintaks SQL Server; gunakan 'LIMIT' pada ${dialect.toUpperCase()}.`
            ),
          });
        }
      }

      if (tk.kind === 'word' && tk.upper === 'LIMIT' && dialect === 'mssql') {
        const nxt = tokens[idx + 1];
        if (
          nxt &&
          (nxt.kind === 'number' ||
            (nxt.kind === 'word' && nxt.raw.startsWith('@')) ||
            nxt.raw === '(')
        ) {
          diagnostics.push({
            from: tk.from,
            to: nxt.to,
            line: lineAt(tk.from),
            severity: 'error',
            code: 'DIALECT_SYNTAX',
            message: formatMessage(
              lang,
              'DIALECT_SYNTAX',
              `'LIMIT' is not supported in SQL Server; use 'SELECT TOP' or 'OFFSET ... FETCH'.`,
              `'LIMIT' tidak didukung pada SQL Server; gunakan 'SELECT TOP' atau 'OFFSET ... FETCH'.`
            ),
          });
        }
      }
    }

    // 5. Collect all declared tables, CTEs, subqueries, and aliases in this statement
    // Value: SchemaBundleObject (when columns are known) or null (valid opaque alias/CTE/subquery)
    const declaredSources = new Map<string, SchemaBundleObject | null>();
    for (const builtin of BUILTIN_CORRELATION_SOURCES) {
      declaredSources.set(builtin, null);
    }
    const cteNames = new Set<string>();
    const declarationTokenIndices = new Set<number>();
    let hasTableClause = false;

    // 5a. Collect CTE names: WITH cte1 [(cols)] AS (...), cte2 AS (...)
    for (let idx = 0; idx < tokens.length; idx++) {
      if (tokens[idx].kind === 'word' && tokens[idx].upper === 'WITH') {
        let k = idx + 1;
        if (tokens[k]?.kind === 'word' && tokens[k].upper === 'RECURSIVE') {
          k++;
        }
        while (k < tokens.length && isIdentToken(tokens[k])) {
          const cteName = stripQuotes(tokens[k].raw).toLowerCase();
          cteNames.add(cteName);
          declaredSources.set(cteName, null);
          declarationTokenIndices.add(k);
          k++;
          if (tokens[k]?.raw === '(') {
            k = skipBalancedParens(tokens, k);
          }
          if (tokens[k]?.kind === 'word' && tokens[k].upper === 'AS') {
            k++;
          }
          if (tokens[k]?.raw === '(') {
            k = skipBalancedParens(tokens, k);
          }
          if (tokens[k]?.raw === ',') {
            k++;
          } else {
            break;
          }
        }
      }
    }

    // 5b. Collect FROM / JOIN / APPLY / UPDATE / INTO / USING table targets & aliases (at any paren depth!)
    const consumeAliasAt = (
      pos: number,
      resolvedObj: SchemaBundleObject | null
    ): number => {
      let p = pos;
      // Skip MSSQL WITH (NOLOCK) table hint before/after alias if WITH (...) precedes alias
      if (
        tokens[p]?.kind === 'word' &&
        tokens[p].upper === 'WITH' &&
        tokens[p + 1]?.raw === '('
      ) {
        p = skipBalancedParens(tokens, p + 1);
      }
      if (tokens[p]?.kind === 'word' && tokens[p].upper === 'AS') {
        if (isIdentToken(tokens[p + 1])) {
          const aliasName = stripQuotes(tokens[p + 1].raw).toLowerCase();
          declaredSources.set(aliasName, resolvedObj);
          declarationTokenIndices.add(p + 1);
          p += 2;
        }
      } else if (
        isIdentToken(tokens[p]) &&
        !(tokens[p].kind === 'word' && CLAUSE_STOPWORDS.has(tokens[p].upper))
      ) {
        const aliasName = stripQuotes(tokens[p].raw).toLowerCase();
        declaredSources.set(aliasName, resolvedObj);
        declarationTokenIndices.add(p);
        p += 1;
      }
      if (
        tokens[p]?.kind === 'word' &&
        tokens[p].upper === 'WITH' &&
        tokens[p + 1]?.raw === '('
      ) {
        p = skipBalancedParens(tokens, p + 1);
      }
      return p;
    };

    const consumeTableSourceAt = (
      startIdx: number,
      optionsForRef?: { validateExistence?: boolean; registerCreated?: boolean }
    ): number => {
      const validateExistence = optionsForRef?.validateExistence ?? true;
      let p = startIdx;
      if (p >= tokens.length) return p;

      // Derived subquery: FROM (SELECT ...) [AS] sub
      if (tokens[p].raw === '(') {
        const afterParen = skipBalancedParens(tokens, p);
        return consumeAliasAt(afterParen, null);
      }

      if (!isIdentToken(tokens[p])) {
        return p;
      }

      const chainFrom = tokens[p].from;
      let chainTo = tokens[p].to;

      // Identifier or dot-chain: dbo.users / db..users / [SRV].[db].[dbo].[tbl]
      const segments: string[] = [stripQuotes(tokens[p].raw)];
      declarationTokenIndices.add(p);
      p++;

      while (p < tokens.length && tokens[p].raw === '.') {
        declarationTokenIndices.add(p);
        chainTo = tokens[p].to;
        p++;
        if (p < tokens.length && tokens[p].raw === '.') {
          // MSSQL double-dot db..table
          segments.push('');
          declarationTokenIndices.add(p);
          chainTo = tokens[p].to;
          p++;
        }
        if (p < tokens.length && isIdentToken(tokens[p])) {
          segments.push(stripQuotes(tokens[p].raw));
          declarationTokenIndices.add(p);
          chainTo = tokens[p].to;
          p++;
        } else {
          break;
        }
      }

      // Table-valued function call: FROM dbo.fn_split(@x) s
      let isTvf = false;
      if (tokens[p]?.raw === '(') {
        isTvf = true;
        p = skipBalancedParens(tokens, p);
      }

      const bareTable = segments[segments.length - 1] || '';
      const bareLower = bareTable.toLowerCase();

      if (optionsForRef?.registerCreated && bareLower) {
        createdTablesInDoc.add(bareLower);
      }

      const isSystemOrTemp =
        !bareLower ||
        bareTable.startsWith('#') ||
        bareTable.startsWith('@') ||
        SYSTEM_TABLES.has(bareLower) ||
        bareLower.startsWith('pg_') ||
        segments.some((seg) => SYSTEM_SCHEMAS.has(seg.toLowerCase()));

      let resolvedForColumns: SchemaBundleObject | null = null;
      const touchesLiveCursor =
        !endsWithSemicolon &&
        options.activeCursorOffset !== undefined &&
        options.activeCursorOffset >= chainFrom &&
        options.activeCursorOffset <= chainTo;

      if (!isTvf && !cteNames.has(bareLower) && !isSystemOrTemp) {
        if (segments.length >= 4) {
          if (dialect !== 'mssql' && !touchesLiveCursor) {
            diagnostics.push({
              from: chainFrom,
              to: chainTo,
              line: lineAt(chainFrom),
              severity: 'error',
              code: 'DIALECT_SYNTAX',
              message: formatMessage(
                lang,
                'DIALECT_SYNTAX',
                `4-part object reference '${doc.slice(chainFrom, chainTo)}' is only supported in SQL Server.`,
                `Referensi objek 4-bagian '${doc.slice(chainFrom, chainTo)}' hanya didukung pada SQL Server.`
              ),
            });
          }
        } else if (segments.length === 3 && (dialect === 'mysql' || dialect === 'sqlite')) {
          if (!touchesLiveCursor) {
            const engineLabel = dialect === 'mysql' ? 'MySQL' : 'SQLite';
            diagnostics.push({
              from: chainFrom,
              to: chainTo,
              line: lineAt(chainFrom),
              severity: 'error',
              code: 'DIALECT_SYNTAX',
              message: formatMessage(
                lang,
                'DIALECT_SYNTAX',
                `3-part object reference '${doc.slice(chainFrom, chainTo)}' is not supported in ${engineLabel}.`,
                `Referensi objek 3-bagian '${doc.slice(chainFrom, chainTo)}' tidak didukung pada ${engineLabel}.`
              ),
            });
          }
        } else if (
          segments.length === 3 &&
          dialect === 'postgres' &&
          effectiveActiveDbLower &&
          segments[0].toLowerCase() !== effectiveActiveDbLower
        ) {
          if (!touchesLiveCursor) {
            diagnostics.push({
              from: chainFrom,
              to: chainTo,
              line: lineAt(chainFrom),
              severity: 'error',
              code: 'DIALECT_SYNTAX',
              message: formatMessage(
                lang,
                'DIALECT_SYNTAX',
                `Cross-database reference '${segments[0]}' is not allowed in PostgreSQL (active database: '${effectiveActiveDbName}').`,
                `Referensi lintas database '${segments[0]}' tidak diizinkan pada PostgreSQL (database aktif: '${effectiveActiveDbName}').`
              ),
            });
          }
        } else if (
          ((segments.length === 3 && dialect === 'mssql' && segments[0].toLowerCase() !== 'tempdb') ||
            (segments.length === 2 && dialect === 'mysql')) &&
          availableDbSet &&
          segments[0] &&
          !availableDbSet.has(segments[0].toLowerCase())
        ) {
          if (!touchesLiveCursor) {
            diagnostics.push({
              from: chainFrom,
              to: chainTo,
              line: lineAt(chainFrom),
              severity: 'error',
              code: 'UNKNOWN_DATABASE',
              message: formatMessage(lang, 'UNKNOWN_DATABASE', segments[0]),
            });
          }
        } else {
          const { ownerBundle, matchedObject } = resolveObjectInBundles(
            segments,
            dialect,
            currentActiveBundle,
            options.bundlesByDb
          );

          if (matchedObject) {
            resolvedForColumns = matchedObject.columns.length > 0 ? matchedObject : null;
          } else if (
            validateExistence &&
            !createdTablesInDoc.has(bareLower) &&
            ownerBundle &&
            !touchesLiveCursor
          ) {
            diagnostics.push({
              from: chainFrom,
              to: chainTo,
              line: lineAt(chainFrom),
              severity: 'error',
              code: 'UNKNOWN_TABLE',
              message: formatMessage(
                lang,
                'UNKNOWN_TABLE',
                doc.slice(chainFrom, chainTo),
                ownerBundle.database
              ),
            });
          }
        }
      }

      if (bareLower) {
        declaredSources.set(bareLower, resolvedForColumns);
      }

      return consumeAliasAt(p, resolvedForColumns);
    };

    for (let idx = 0; idx < tokens.length; idx++) {
      const tk = tokens[idx];
      if (tk.kind !== 'word') continue;

      if (
        tk.upper === 'FROM' ||
        tk.upper === 'JOIN' ||
        tk.upper === 'APPLY' ||
        tk.upper === 'UPDATE' ||
        tk.upper === 'INTO' ||
        tk.upper === 'USING'
      ) {
        const prevUpper = idx > 0 && tokens[idx - 1].kind === 'word' ? tokens[idx - 1].upper : '';
        // SELECT ... INTO new_tbl creates a new table; INSERT INTO / MERGE INTO references an existing table
        const isSelectIntoNewTable =
          tk.upper === 'INTO' && prevUpper !== 'INSERT' && prevUpper !== 'MERGE';

        if (tk.upper !== 'INTO') {
          hasTableClause = true;
        }
        let nextPos = consumeTableSourceAt(idx + 1, {
          validateExistence: !isSelectIntoNewTable,
          registerCreated: isSelectIntoNewTable,
        });
        // Support comma-separated tables in FROM a, b
        if (tk.upper === 'FROM') {
          while (tokens[nextPos]?.raw === ',') {
            nextPos = consumeTableSourceAt(nextPos + 1, { validateExistence: true });
          }
        }
      } else if (tk.upper === 'TABLE' || tk.upper === 'EXEC' || tk.upper === 'EXECUTE' || tk.upper === 'USE') {
        // Mark DDL/EXEC target dot-chain tokens so they are never treated as column references
        let p = idx + 1;
        if (tokens[p]?.kind === 'word' && tokens[p].upper === 'IF') {
          while (
            p < tokens.length &&
            tokens[p].kind === 'word' &&
            (tokens[p].upper === 'IF' || tokens[p].upper === 'EXISTS' || tokens[p].upper === 'NOT')
          ) {
            p++;
          }
        }
        while (p < tokens.length && (isIdentToken(tokens[p]) || tokens[p].raw === '.')) {
          declarationTokenIndices.add(p);
          p++;
        }
      }
    }

    // 6. Validate qualifier.column and qualifier.* chains when the statement queries tables
    if (hasTableClause) {
      let idx = 0;
      while (idx < tokens.length) {
        if (
          !declarationTokenIndices.has(idx) &&
          isIdentToken(tokens[idx]) &&
          tokens[idx + 1]?.raw === '.'
        ) {
          const chainTokens: DiagToken[] = [tokens[idx]];
          let p = idx + 1;
          while (
            p < tokens.length &&
            tokens[p].raw === '.' &&
            !declarationTokenIndices.has(p + 1) &&
            (isIdentToken(tokens[p + 1]) || tokens[p + 1]?.raw === '*')
          ) {
            chainTokens.push(tokens[p + 1]);
            p += 2;
            if (chainTokens[chainTokens.length - 1].raw === '*') {
              break;
            }
          }

          if (chainTokens.length >= 2) {
            const afterChain = tokens[p];
            const firstRaw = chainTokens[0].raw;
            // Skip function/method calls like dbo.ufn_FormatName(...) or @xml.nodes(...)
            if (afterChain?.raw !== '(' && !firstRaw.startsWith('@')) {
              const qualToken = chainTokens[chainTokens.length - 2];
              const colToken = chainTokens[chainTokens.length - 1];
              const qualClean = stripQuotes(qualToken.raw);
              const qualLower = qualClean.toLowerCase();

              const spanFrom = chainTokens[0].from;
              const spanTo = colToken.to;
              const touchesLiveCursor =
                !endsWithSemicolon &&
                options.activeCursorOffset !== undefined &&
                options.activeCursorOffset >= spanFrom &&
                options.activeCursorOffset <= spanTo;

              if (!touchesLiveCursor) {
                if (!declaredSources.has(qualLower)) {
                  diagnostics.push({
                    from: spanFrom,
                    to: spanTo,
                    line: lineAt(spanFrom),
                    severity: 'error',
                    code: 'UNKNOWN_ALIAS',
                    message: formatMessage(lang, 'UNKNOWN_ALIAS', qualClean),
                  });
                } else if (colToken.raw !== '*') {
                  const resolvedObj = declaredSources.get(qualLower) ?? null;
                  const colClean = stripQuotes(colToken.raw);
                  const colLower = colClean.toLowerCase();
                  if (
                    resolvedObj &&
                    !PSEUDO_COLUMNS.has(colLower) &&
                    !resolvedObj.columns.some((c) => c.name.toLowerCase() === colLower)
                  ) {
                    diagnostics.push({
                      from: qualToken.from,
                      to: colToken.to,
                      line: lineAt(qualToken.from),
                      severity: 'error',
                      code: 'UNKNOWN_COLUMN',
                      message: formatMessage(
                        lang,
                        'UNKNOWN_COLUMN',
                        colClean,
                        resolvedObj.name
                      ),
                    });
                  }
                }
              }
            }
          }

          idx = p;
          continue;
        }
        idx++;
      }
    }
  }

  return diagnostics;
}
