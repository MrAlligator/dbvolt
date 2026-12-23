import { extractSqlStatementsWithRanges } from './sql-statements';
import type { DbDialect } from './types';

export type DangerousSqlKind =
  | 'delete_no_where'
  | 'update_no_where'
  | 'truncate_table'
  | 'drop_object';

export interface DangerousSqlFinding {
  kind: DangerousSqlKind;
  line: number;
  snippet: string;
}

function stripSqlStringsAndComments(sql: string, dialect: DbDialect): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment -- (and # in MySQL)
    if ((ch === '-' && next === '-') || (ch === '#' && dialect === 'mysql')) {
      while (i < sql.length && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      if (dialect === 'mysql' && (sql[i + 2] === '!' || sql.startsWith('M!', i + 2))) {
        // MySQL/MariaDB execute the body of /*! ... */, so keep scanning it
        const digits = /^M?!\d*/.exec(sql.slice(i + 2, i + 12));
        i += 2 + (digits?.[0].length ?? 1);
        out += ' ';
        continue;
      }
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }

    // Single-quoted string (with '' escape)
    if (ch === "'") {
      const backslashEscapes =
        dialect === 'mysql' ||
        dialect === 'clickhouse' ||
        (dialect === 'postgres' && /(?:^|[^A-Za-z0-9_])[eE]$/.test(sql.slice(Math.max(0, i - 2), i)));
      i++;
      while (i < sql.length) {
        if (backslashEscapes && sql[i] === '\\') {
          i += 2;
          continue;
        }
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      out += " '' ";
      continue;
    }

    // PostgreSQL dollar-quoted string
    if (ch === '$' && dialect === 'postgres') {
      const tag = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 66))?.[0];
      if (tag) {
        const close = sql.indexOf(tag, i + tag.length);
        i = close === -1 ? sql.length : close + tag.length;
        out += " '' ";
        continue;
      }
    }

    // Double-quoted or backtick identifier: keep content spaced so keywords don't collide
    if (
      ch === '"' ||
      ch === '`' ||
      (ch === '[' && (dialect === 'mssql' || dialect === 'sqlite'))
    ) {
      const close = ch === '[' ? ']' : ch;
      i++;
      while (i < sql.length && sql[i] !== close) i++;
      i++;
      out += ' _ident_ ';
      continue;
    }

    out += ch;
    i++;
  }
  return out;
}

export function detectDangerousSqlStatements(
  sql: string,
  dialect: DbDialect
): DangerousSqlFinding[] {
  const findings: DangerousSqlFinding[] = [];
  const statements = extractSqlStatementsWithRanges(sql, dialect);

  for (const stmt of statements) {
    const cleaned = stripSqlStringsAndComments(stmt.sql, dialect).replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    const snippet = stmt.sql.trim().replace(/\s+/g, ' ').slice(0, 140);

    if (/^DROP\s+(?:TABLE|DATABASE|SCHEMA|VIEW|PROCEDURE|FUNCTION)\b/i.test(cleaned)) {
      findings.push({ kind: 'drop_object', line: stmt.startLine, snippet });
      continue;
    }

    if (/^TRUNCATE\s+TABLE\b/i.test(cleaned)) {
      findings.push({ kind: 'truncate_table', line: stmt.startLine, snippet });
      continue;
    }

    if (/^DELETE\b/i.test(cleaned) && !/\bWHERE\b/i.test(cleaned)) {
      findings.push({ kind: 'delete_no_where', line: stmt.startLine, snippet });
      continue;
    }

    if (/^UPDATE\b/i.test(cleaned) && /\bSET\b/i.test(cleaned) && !/\bWHERE\b/i.test(cleaned)) {
      findings.push({ kind: 'update_no_where', line: stmt.startLine, snippet });
    }
  }

  return findings;
}

/** Statement heads that are allowed on a read-only connection; anything else is blocked. */
const READ_SQL_HEADS = new Set([
  'SELECT', 'WITH', 'FROM', 'VALUES', 'TABLE', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN', 'HELP',
  'EXISTS', 'SUMMARIZE', 'PIVOT', 'UNPIVOT', 'PRAGMA', 'USE', 'SET', 'RESET',
  'BEGIN', 'START', 'COMMIT', 'ROLLBACK', 'SAVE', 'SAVEPOINT', 'RELEASE', 'END', 'ABORT',
  'DECLARE', 'IF', 'ELSE', 'WHILE', 'PRINT', 'RAISERROR', 'THROW', 'RETURN', 'WAITFOR',
  'OPEN', 'FETCH', 'CLOSE', 'DEALLOCATE',
]);

const READ_PROC_RE = /^sp_(?:help\w*|who2?|spaceused|columns|tables|lock|depends)\b/i;

const NOT_IDENT = '(?<![.@#$\\w])';

/** Write keywords anywhere in a statement (T-SQL scripts need no separators between statements). */
const WRITE_SQL_ANYWHERE_RE = new RegExp(
  [
    `${NOT_IDENT}(?:INSERT|DELETE|TRUNCATE)\\b(?!\\s*\\()`,
    `(?<!\\bFOR )(?<!\\bKEY )${NOT_IDENT}UPDATE\\b(?!\\s*\\()`,
    `${NOT_IDENT}(?:DROP|ALTER|CREATE|GRANT|REVOKE|EXEC|EXECUTE|CALL|DBCC|SHUTDOWN)\\b`,
    `${NOT_IDENT}MERGE\\s+(?!JOIN\\b|UNION\\b)\\w`,
    `${NOT_IDENT}INTO\\b(?!\\s*[#@:])`,
    `${NOT_IDENT}(?:BACKUP|RESTORE)\\s+(?:DATABASE|LOG)\\b`,
    '\\bREAD WRITE\\b',
    '\\bSET\\b.*\\btransaction_read_only\\b',
  ].join('|'),
  'i'
);

function isWriteFragment(fragment: string, dialect: DbDialect): boolean {
  const cleaned = fragment.replace(/\s+/g, ' ').replace(/^[ (]+/, '').trim();
  if (!/[A-Za-z_]/.test(cleaned)) return false;
  if (dialect === 'mssql' && READ_PROC_RE.test(cleaned)) return false;

  const head = /^[A-Za-z_]+/.exec(cleaned)?.[0].toUpperCase() ?? '';
  if (!READ_SQL_HEADS.has(head)) return true;
  // Oracle blocks can call any procedure by its bare name
  if (dialect === 'oracle' && (head === 'BEGIN' || head === 'DECLARE')) return true;
  if (dialect !== 'mssql') {
    if (head === 'SHOW' || head === 'DESCRIBE' || head === 'DESC') return false;
    // A plain EXPLAIN only plans the statement; EXPLAIN ANALYZE runs it
    if (head === 'EXPLAIN' && !/\bANALY[SZ]E\b/i.test(cleaned)) return false;
  }
  return WRITE_SQL_ANYWHERE_RE.test(cleaned);
}

const MONGO_READ_COMMANDS = new Set([
  'find', 'aggregate', 'count', 'distinct', 'explain', 'listcollections', 'listdatabases',
  'listindexes', 'dbstats', 'collstats', 'buildinfo', 'ping', 'hello', 'ismaster',
  'serverstatus', 'connectionstatus',
]);

function isMongoWriteCommand(text: string): boolean {
  let command: unknown;
  try {
    command = JSON.parse(text.trim().replace(/;+\s*$/, ''));
  } catch {
    // Not a JSON command: the driver only accepts db.<collection>.find() and "show collections"
    return false;
  }
  if (!command || typeof command !== 'object') return false;
  const name = Object.keys(command)[0]?.toLowerCase() ?? '';
  if (!MONGO_READ_COMMANDS.has(name)) return true;
  return /"\$(?:out|merge)"/.test(JSON.stringify(command));
}

/** True unless every statement is recognised as read-only. */
export function isWriteSqlStatement(sql: string, dialect: DbDialect): boolean {
  if (dialect === 'mongodb') return isMongoWriteCommand(sql);
  const cleaned = stripSqlStringsAndComments(sql, dialect);
  const separator = dialect === 'mssql' ? /;|^[ \t]*GO(?:[ \t]+\d+)?[ \t]*\r?$/im : /;/;
  return cleaned.split(separator).some((part) => isWriteFragment(part, dialect));
}
