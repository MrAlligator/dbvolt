import type { DbDialect } from './types';

export interface SqlStatementRange {
  from: number;
  to: number;
  startLine: number;
  endLine: number;
  sql: string;
}

const STATEMENT_STARTERS = new Set([
  'SELECT',
  'WITH',
  'INSERT',
  'UPDATE',
  'DELETE',
  'MERGE',
  'EXEC',
  'EXECUTE',
  'DECLARE',
  'USE',
  'CREATE',
  'ALTER',
  'DROP',
  'TRUNCATE',
  'GRANT',
  'REVOKE',
  'PRAGMA',
  'EXPLAIN',
  'SHOW',
  'DESCRIBE',
  'DESC',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
]);

const CTE_MAIN_DML = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE']);

function isIdentChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    (c >= 48 && c <= 57) ||
    c === 95 ||
    c === 64 ||
    c === 35
  );
}

function isWordStart(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

function parseStandaloneGoLineAt(doc: string, lineStart: number): number | null {
  let lineEnd = doc.indexOf('\n', lineStart);
  if (lineEnd === -1) lineEnd = doc.length;
  const rawLine = doc.slice(lineStart, lineEnd).replace(/\r$/, '');
  if (/^\s*GO(?:\s+\d+)?\s*(?:--.*)?$/i.test(rawLine)) {
    return lineEnd;
  }
  return null;
}

export function extractSqlStatementsWithRanges(
  doc: string,
  dialect: DbDialect = 'mssql'
): SqlStatementRange[] {
  const len = doc.length;
  if (len === 0) return [];

  // Precompute line break offsets so offset -> 1-based line lookup is O(log N)
  const lineStarts: number[] = [0];
  for (let i = 0; i < len; i++) {
    if (doc.charCodeAt(i) === 10) {
      lineStarts.push(i + 1);
    }
  }

  const lineAtOffset = (offset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid] <= offset) {
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return Math.max(1, hi + 1);
  };

  const results: SqlStatementRange[] = [];

  let stmtStart = -1;
  let stmtLastCodeEnd = -1;
  let parenDepth = 0;
  let sawBlankLineSinceLastToken = false;
  let newlineCountInGap = 0;
  let awaitingCteMainDml = false;

  const finalizeStatement = (endExclusive: number): void => {
    if (stmtStart === -1 || stmtLastCodeEnd === -1) {
      stmtStart = -1;
      stmtLastCodeEnd = -1;
      parenDepth = 0;
      sawBlankLineSinceLastToken = false;
      newlineCountInGap = 0;
      awaitingCteMainDml = false;
      return;
    }
    const finalEnd = Math.max(stmtLastCodeEnd, endExclusive);
    const trimmedRight = doc.slice(stmtStart, finalEnd).replace(/\s+$/, '');
    const actualEnd = stmtStart + trimmedRight.length;
    if (trimmedRight.trim().length > 0) {
      results.push({
        from: stmtStart,
        to: actualEnd,
        startLine: lineAtOffset(stmtStart),
        endLine: lineAtOffset(Math.max(stmtStart, actualEnd - 1)),
        sql: trimmedRight,
      });
    }
    stmtStart = -1;
    stmtLastCodeEnd = -1;
    parenDepth = 0;
    sawBlankLineSinceLastToken = false;
    newlineCountInGap = 0;
    awaitingCteMainDml = false;
  };

  let i = 0;
  while (i < len) {
    // Check standalone MSSQL GO line at start of line when parenDepth === 0
    if (
      dialect === 'mssql' &&
      parenDepth === 0 &&
      (i === 0 || doc.charCodeAt(i - 1) === 10)
    ) {
      const goEnd = parseStandaloneGoLineAt(doc, i);
      if (goEnd !== null) {
        if (stmtStart !== -1) {
          finalizeStatement(stmtLastCodeEnd);
        }
        i = goEnd < len && doc.charCodeAt(goEnd) === 10 ? goEnd + 1 : goEnd;
        continue;
      }
    }

    const ch = doc[i];
    const next = i + 1 < len ? doc[i + 1] : '';

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      if (ch === '\n') {
        newlineCountInGap++;
        if (newlineCountInGap >= 2 && stmtStart !== -1) {
          sawBlankLineSinceLastToken = true;
        }
      }
      i++;
      continue;
    }

    // Line comment --
    if (ch === '-' && next === '-') {
      let end = doc.indexOf('\n', i + 2);
      if (end === -1) end = len;
      i = end;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      const close = doc.indexOf('*/', i + 2);
      i = close === -1 ? len : close + 2;
      continue;
    }

    // Check if a blank line separates two semicolon-less top-level statements
    if (
      stmtStart !== -1 &&
      sawBlankLineSinceLastToken &&
      parenDepth === 0 &&
      !awaitingCteMainDml &&
      isWordStart(ch)
    ) {
      let wEnd = i + 1;
      while (wEnd < len && isIdentChar(doc[wEnd])) wEnd++;
      const upperWord = doc.slice(i, wEnd).toUpperCase();
      if (STATEMENT_STARTERS.has(upperWord)) {
        finalizeStatement(stmtLastCodeEnd);
      }
    }

    const isFirstTokenOfStmt = stmtStart === -1;
    if (isFirstTokenOfStmt) {
      stmtStart = i;
    }
    newlineCountInGap = 0;
    sawBlankLineSinceLastToken = false;

    // Single-quoted string '...'
    if (ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (doc[j] === '\\' && dialect === 'mysql') {
          j += 2;
          continue;
        }
        if (doc[j] === "'") {
          if (j + 1 < len && doc[j + 1] === "'") {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      stmtLastCodeEnd = j;
      i = j;
      continue;
    }

    // Double-quoted identifier "..."
    if (ch === '"') {
      let j = i + 1;
      while (j < len) {
        if (doc[j] === '"') {
          if (j + 1 < len && doc[j + 1] === '"') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      stmtLastCodeEnd = j;
      i = j;
      continue;
    }

    // Bracketed identifier [...]
    if (ch === '[') {
      let j = i + 1;
      while (j < len) {
        if (doc[j] === ']') {
          if (j + 1 < len && doc[j + 1] === ']') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      stmtLastCodeEnd = j;
      i = j;
      continue;
    }

    // Backtick identifier `...`
    if (ch === '`') {
      let j = i + 1;
      while (j < len) {
        if (doc[j] === '`') {
          if (j + 1 < len && doc[j + 1] === '`') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      stmtLastCodeEnd = j;
      i = j;
      continue;
    }

    // PostgreSQL dollar-quoted string $tag$...$tag$
    if (ch === '$' && dialect === 'postgres') {
      const m = doc.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) {
        const tag = m[0];
        const closeIdx = doc.indexOf(tag, i + tag.length);
        const nextPos = closeIdx === -1 ? len : closeIdx + tag.length;
        stmtLastCodeEnd = nextPos;
        i = nextPos;
        continue;
      }
    }

    if (ch === '(') {
      parenDepth++;
      stmtLastCodeEnd = i + 1;
      i++;
      continue;
    }

    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      stmtLastCodeEnd = i + 1;
      i++;
      continue;
    }

    if (ch === ';' && parenDepth === 0) {
      stmtLastCodeEnd = i + 1;
      finalizeStatement(i + 1);
      i++;
      continue;
    }

    // Word / identifier token
    if (isWordStart(ch)) {
      let wEnd = i + 1;
      while (wEnd < len && isIdentChar(doc[wEnd])) wEnd++;
      const upperWord = doc.slice(i, wEnd).toUpperCase();
      if (isFirstTokenOfStmt && upperWord === 'WITH') {
        awaitingCteMainDml = true;
      } else if (awaitingCteMainDml && parenDepth === 0 && CTE_MAIN_DML.has(upperWord)) {
        awaitingCteMainDml = false;
      }
      stmtLastCodeEnd = wEnd;
      i = wEnd;
      continue;
    }

    stmtLastCodeEnd = i + 1;
    i++;
  }

  if (stmtStart !== -1) {
    finalizeStatement(stmtLastCodeEnd);
  }

  return results;
}

export function findStatementAtOffset(
  statements: SqlStatementRange[],
  cursorOffset: number,
  doc?: string
): SqlStatementRange | null {
  if (statements.length === 0) return null;
  if (statements.length === 1) return statements[0];

  // 1. Direct containment (cursor inside or right at the end of a statement)
  for (const stmt of statements) {
    if (cursorOffset >= stmt.from && cursorOffset <= stmt.to) {
      return stmt;
    }
  }

  // 2. Cursor is in trailing spaces on the exact same line right after a statement's ending `;`
  if (doc) {
    for (const stmt of statements) {
      if (cursorOffset > stmt.to) {
        const between = doc.slice(stmt.to, cursorOffset);
        if (!between.includes('\n') && between.trim().length === 0) {
          return stmt;
        }
      }
    }
  }

  // 3. Cursor is on a blank/comment line between statements: prefer the closest statement
  let best: SqlStatementRange = statements[0];
  let bestDist = Infinity;
  for (const stmt of statements) {
    const dist =
      cursorOffset < stmt.from
        ? stmt.from - cursorOffset
        : cursorOffset - stmt.to;
    if (dist < bestDist) {
      bestDist = dist;
      best = stmt;
    }
  }
  return best;
}
