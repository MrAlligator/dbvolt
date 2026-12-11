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

function stripSqlStringsAndComments(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment --
    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }

    // Single-quoted string (with '' escape)
    if (ch === "'") {
      i++;
      while (i < sql.length) {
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

    // Double-quoted or backtick identifier: keep content spaced so keywords don't collide
    if (ch === '"' || ch === '`' || ch === '[') {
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
    const cleaned = stripSqlStringsAndComments(stmt.sql).replace(/\s+/g, ' ').trim();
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

const WRITE_SQL_HEAD_RE =
  /^(?:INSERT|UPDATE|DELETE|MERGE|REPLACE|UPSERT|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|RENAME|COMMENT\s+ON|CALL|EXEC(?:UTE)?|VACUUM|REINDEX)\b/i;

export function isWriteSqlStatement(sql: string, dialect: DbDialect): boolean {
  const statements = extractSqlStatementsWithRanges(sql, dialect);
  for (const stmt of statements) {
    const cleaned = stripSqlStringsAndComments(stmt.sql).replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    if (WRITE_SQL_HEAD_RE.test(cleaned)) {
      return true;
    }
    // Catch CTEs that terminate in a DML write (WITH ... INSERT/UPDATE/DELETE)
    if (
      /^WITH\b/i.test(cleaned) &&
      /\b(?:INSERT\s+INTO|UPDATE\s+_ident_|DELETE\s+FROM)\b/i.test(cleaned)
    ) {
      return true;
    }
  }
  return false;
}
