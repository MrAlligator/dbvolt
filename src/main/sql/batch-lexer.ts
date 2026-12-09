import type { DbDialect } from '../../shared/types';

export interface SqlBatch {
  text: string;
  startLine: number;
  repeatCount: number;
}

export function mapErrorLine(driverLine: number | undefined, batchStartLine: number): number | undefined {
  if (driverLine === undefined || driverLine < 1) {
    return undefined;
  }
  return batchStartLine + driverLine - 1;
}

export function splitSqlBatches(sql: string, dialect: DbDialect, baseStartLine = 1): SqlBatch[] {
  const normalized = sql.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.trim()) {
    return [];
  }

  if (dialect === 'mssql') {
    return splitMssqlGoBatches(normalized, baseStartLine);
  }
  return splitSemicolonAwareBatches(normalized, dialect, baseStartLine);
}

function parseStandaloneGoLine(line: string): number | null {
  let i = 0;
  const len = line.length;
  while (i < len && (line[i] === ' ' || line[i] === '\t')) {
    i++;
  }
  if (i + 2 > len) {
    return null;
  }
  const head = line.slice(i, i + 2).toUpperCase();
  if (head !== 'GO') {
    return null;
  }
  i += 2;
  if (i < len && line[i] !== ' ' && line[i] !== '\t' && !(line[i] === '-' && line[i + 1] === '-') && !(line[i] === '/' && line[i + 1] === '*')) {
    return null;
  }

  while (i < len && (line[i] === ' ' || line[i] === '\t')) {
    i++;
  }

  let repeatCount = 1;
  if (i < len && line[i] >= '0' && line[i] <= '9') {
    const numStart = i;
    while (i < len && line[i] >= '0' && line[i] <= '9') {
      i++;
    }
    const parsed = Number.parseInt(line.slice(numStart, i), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return null;
    }
    repeatCount = parsed;
  }

  while (i < len) {
    if (line[i] === ' ' || line[i] === '\t') {
      i++;
      continue;
    }
    if (line[i] === '-' && line[i + 1] === '-') {
      return repeatCount;
    }
    if (line[i] === '/' && line[i + 1] === '*') {
      const closeIdx = line.indexOf('*/', i + 2);
      if (closeIdx === -1) {
        return null;
      }
      i = closeIdx + 2;
      continue;
    }
    return null;
  }

  return repeatCount;
}

function splitMssqlGoBatches(sql: string, baseStartLine: number): SqlBatch[] {
  const lines = sql.split('\n');
  const batches: SqlBatch[] = [];

  let state: 'normal' | 'single_quote' | 'double_quote' | 'bracket' = 'normal';
  let blockCommentDepth = 0;

  let currentLines: string[] = [];
  let firstNonEmptyLine: number | null = null;

  const flushBatch = (repeatCount: number): void => {
    if (firstNonEmptyLine === null) {
      currentLines = [];
      return;
    }
    while (currentLines.length > 0 && currentLines[0].trim() === '') {
      currentLines.shift();
    }
    while (currentLines.length > 0 && currentLines[currentLines.length - 1].trim() === '') {
      currentLines.pop();
    }
    const text = currentLines.join('\n');
    if (text.trim().length > 0) {
      batches.push({
        text,
        startLine: firstNonEmptyLine,
        repeatCount,
      });
    }
    currentLines = [];
    firstNonEmptyLine = null;
  };

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const lineNumber = baseStartLine + lineIdx;

    if (state === 'normal' && blockCommentDepth === 0) {
      const goRepeat = parseStandaloneGoLine(line);
      if (goRepeat !== null) {
        flushBatch(goRepeat);
        continue;
      }
    }

    if (firstNonEmptyLine === null) {
      if (line.trim().length > 0) {
        firstNonEmptyLine = lineNumber;
        currentLines.push(line);
      }
    } else {
      currentLines.push(line);
    }

    // Advance character state across this line
    let i = 0;
    while (i < line.length) {
      const ch = line[i];
      const next = line[i + 1];

      if (blockCommentDepth > 0) {
        if (ch === '/' && next === '*') {
          blockCommentDepth++;
          i += 2;
          continue;
        }
        if (ch === '*' && next === '/') {
          blockCommentDepth--;
          i += 2;
          continue;
        }
        i++;
        continue;
      }

      if (state === 'single_quote') {
        if (ch === "'" && next === "'") {
          i += 2;
          continue;
        }
        if (ch === "'") {
          state = 'normal';
        }
        i++;
        continue;
      }

      if (state === 'double_quote') {
        if (ch === '"' && next === '"') {
          i += 2;
          continue;
        }
        if (ch === '"') {
          state = 'normal';
        }
        i++;
        continue;
      }

      if (state === 'bracket') {
        if (ch === ']' && next === ']') {
          i += 2;
          continue;
        }
        if (ch === ']') {
          state = 'normal';
        }
        i++;
        continue;
      }

      // state === 'normal'
      if (ch === '-' && next === '-') {
        break; // line comment runs until EOL
      }
      if (ch === '/' && next === '*') {
        blockCommentDepth = 1;
        i += 2;
        continue;
      }
      if (ch === "'") {
        state = 'single_quote';
        i++;
        continue;
      }
      if (ch === '"') {
        state = 'double_quote';
        i++;
        continue;
      }
      if (ch === '[') {
        state = 'bracket';
        i++;
        continue;
      }
      i++;
    }
  }

  flushBatch(1);
  return batches;
}

function matchDollarQuoteTag(sql: string, pos: number): string | null {
  if (sql[pos] !== '$') {
    return null;
  }
  const rest = sql.slice(pos);
  const match = /^\$(?:[A-Za-z_\x80-\xff][A-Za-z0-9_\x80-\xff]*)?\$/.exec(rest);
  return match ? match[0] : null;
}

function isWordChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_$]/.test(ch));
}

function splitSemicolonAwareBatches(sql: string, dialect: DbDialect, baseStartLine: number): SqlBatch[] {
  const batches: SqlBatch[] = [];
  const len = sql.length;
  let i = 0;
  let currentLine = baseStartLine;

  let stmtStartIdx = 0;
  let stmtFirstTokenLine: number | null = null;
  let sawRoutineHeader = false;
  let compoundDepth = 0;
  let caseDepth = 0;
  let prevUpperWord = '';

  const flushStatement = (endExclusive: number): void => {
    const raw = sql.slice(stmtStartIdx, endExclusive);
    const trimmed = raw.trim();
    if (trimmed.length > 0 && hasExecutableTokens(trimmed, dialect)) {
      batches.push({
        text: trimmed,
        startLine: stmtFirstTokenLine ?? currentLine,
        repeatCount: 1,
      });
    }
    stmtStartIdx = endExclusive;
    stmtFirstTokenLine = null;
    sawRoutineHeader = false;
    compoundDepth = 0;
    caseDepth = 0;
    prevUpperWord = '';
  };

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (ch === '\n') {
      currentLine++;
      i++;
      continue;
    }

    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }

    // Line comments: -- or # (MySQL)
    if ((ch === '-' && next === '-') || (dialect === 'mysql' && ch === '#')) {
      while (i < len && sql[i] !== '\n') {
        i++;
      }
      continue;
    }

    // Block comments: /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) {
        if (sql[i] === '\n') {
          currentLine++;
        }
        i++;
      }
      i = Math.min(len, i + 2);
      continue;
    }

    if (stmtFirstTokenLine === null) {
      stmtFirstTokenLine = currentLine;
    }

    // PostgreSQL dollar-quoted strings: $$...$$ or $tag$...$tag$
    if (dialect === 'postgres' && ch === '$') {
      const tag = matchDollarQuoteTag(sql, i);
      if (tag) {
        i += tag.length;
        const closePos = sql.indexOf(tag, i);
        if (closePos === -1) {
          while (i < len) {
            if (sql[i] === '\n') currentLine++;
            i++;
          }
        } else {
          for (let k = i; k < closePos; k++) {
            if (sql[k] === '\n') currentLine++;
          }
          i = closePos + tag.length;
        }
        continue;
      }
    }

    // Single-quoted string
    if (ch === "'") {
      i++;
      while (i < len) {
        if (sql[i] === '\n') {
          currentLine++;
        }
        if (dialect === 'mysql' && sql[i] === '\\') {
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
      continue;
    }

    // Double-quoted or backtick or bracket identifier
    if (ch === '"' || ch === '`' || (dialect === 'sqlite' && ch === '[')) {
      const closeCh = ch === '[' ? ']' : ch;
      i++;
      while (i < len) {
        if (sql[i] === '\n') {
          currentLine++;
        }
        if (sql[i] === closeCh && sql[i + 1] === closeCh) {
          i += 2;
          continue;
        }
        if (sql[i] === closeCh) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Word tokens for compound BEGIN...END tracking (MySQL & SQLite triggers/procedures)
    if (/[A-Za-z_]/.test(ch)) {
      const wordStart = i;
      while (i < len && isWordChar(sql[i])) {
        i++;
      }
      const upper = sql.slice(wordStart, i).toUpperCase();

      if (upper === 'TRIGGER' || upper === 'PROCEDURE' || upper === 'FUNCTION' || upper === 'EVENT') {
        if (prevUpperWord === 'CREATE' || prevUpperWord === 'TEMP' || prevUpperWord === 'TEMPORARY' || prevUpperWord === 'REPLACE') {
          sawRoutineHeader = true;
        }
      } else if (upper === 'CREATE' && prevUpperWord === '') {
        // Track top-level CREATE
      }

      if (dialect === 'sqlite' || dialect === 'mysql') {
        if (upper === 'BEGIN' && sawRoutineHeader) {
          compoundDepth++;
        } else if (upper === 'CASE' && compoundDepth > 0 && prevUpperWord !== 'END') {
          caseDepth++;
        } else if (upper === 'END' && compoundDepth > 0) {
          // Peek next word in MySQL to avoid decrementing compoundDepth on END IF / END LOOP / END WHILE / END REPEAT / END CASE
          const nextWord = peekNextUpperWord(sql, i);
          if (dialect === 'mysql' && (nextWord === 'IF' || nextWord === 'LOOP' || nextWord === 'WHILE' || nextWord === 'REPEAT')) {
            // control-flow END <block>, not compound BEGIN..END
          } else if (dialect === 'mysql' && nextWord === 'CASE' && caseDepth > 0) {
            caseDepth--;
          } else if (caseDepth > 0) {
            caseDepth--;
          } else {
            compoundDepth--;
          }
        }
      }

      prevUpperWord = upper;
      continue;
    }

    if (ch === ';' && compoundDepth === 0) {
      i++;
      flushStatement(i);
      continue;
    }

    i++;
  }

  if (stmtStartIdx < len) {
    flushStatement(len);
  }

  return batches;
}

function peekNextUpperWord(sql: string, fromIdx: number): string {
  let j = fromIdx;
  while (j < sql.length && (sql[j] === ' ' || sql[j] === '\t' || sql[j] === '\n')) {
    j++;
  }
  const start = j;
  while (j < sql.length && isWordChar(sql[j])) {
    j++;
  }
  return sql.slice(start, j).toUpperCase();
}

function hasExecutableTokens(sql: string, dialect: DbDialect): boolean {
  let i = 0;
  const len = sql.length;
  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === ';') {
      i++;
      continue;
    }
    if ((ch === '-' && next === '-') || (dialect === 'mysql' && ch === '#')) {
      while (i < len && sql[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) return false;
      i = end + 2;
      continue;
    }
    return true;
  }
  return false;
}
