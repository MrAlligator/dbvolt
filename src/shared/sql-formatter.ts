import { extractSqlStatementsWithRanges } from './sql-statements';
import type { DbDialect } from './types';

export type SqlFormatStyle = 'standard' | 'compact' | 'river';

export interface SqlFormatOptions {
  style?: SqlFormatStyle;
  dialect?: DbDialect;
  tabSize?: 2 | 4;
}

type TokenKind =
  | 'word'
  | 'string'
  | 'quotedIdent'
  | 'number'
  | 'commentLine'
  | 'commentBlock'
  | 'punct'
  | 'op';

interface SqlToken {
  kind: TokenKind;
  raw: string;
  upper: string;
}

const SQL_UPPER_KEYWORDS = new Set([
  'SELECT',
  'DISTINCT',
  'TOP',
  'FROM',
  'WHERE',
  'AND',
  'OR',
  'NOT',
  'IN',
  'EXISTS',
  'IS',
  'NULL',
  'LIKE',
  'ILIKE',
  'BETWEEN',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'OUTER',
  'APPLY',
  'ON',
  'AS',
  'GROUP',
  'BY',
  'HAVING',
  'ORDER',
  'ASC',
  'DESC',
  'LIMIT',
  'OFFSET',
  'FETCH',
  'NEXT',
  'ROWS',
  'ONLY',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
  'MERGE',
  'USING',
  'WHEN',
  'MATCHED',
  'THEN',
  'CASE',
  'ELSE',
  'END',
  'UNION',
  'ALL',
  'EXCEPT',
  'INTERSECT',
  'WITH',
  'CREATE',
  'ALTER',
  'DROP',
  'TRUNCATE',
  'TABLE',
  'VIEW',
  'INDEX',
  'PROCEDURE',
  'FUNCTION',
  'TRIGGER',
  'DATABASE',
  'SCHEMA',
  'IF',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'TRANSACTION',
  'TRAN',
  'DECLARE',
  'EXEC',
  'EXECUTE',
  'USE',
  'RETURNING',
  'OUTPUT',
  'OVER',
  'PARTITION',
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'COALESCE',
  'ISNULL',
  'NULLIF',
  'CAST',
  'CONVERT',
  'GETDATE',
  'NOW',
  'PRIMARY',
  'KEY',
  'FOREIGN',
  'REFERENCES',
  'DEFAULT',
  'CONSTRAINT',
  'UNIQUE',
  'CHECK',
  'AUTO_INCREMENT',
  'IDENTITY',
]);

function tokenizeSql(input: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    const ch = input[i];
    const next = i + 1 < len ? input[i + 1] : '';

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    // Line comment
    if (ch === '-' && next === '-') {
      let end = input.indexOf('\n', i + 2);
      if (end === -1) end = len;
      const raw = input.slice(i, end).replace(/\r$/, '');
      tokens.push({ kind: 'commentLine', raw, upper: raw });
      i = end;
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const close = input.indexOf('*/', i + 2);
      const end = close === -1 ? len : close + 2;
      const raw = input.slice(i, end);
      tokens.push({ kind: 'commentBlock', raw, upper: raw });
      i = end;
      continue;
    }

    // N'...' or '...'
    if (ch === "'" || ((ch === 'N' || ch === 'n') && next === "'")) {
      let j = ch === "'" ? i + 1 : i + 2;
      while (j < len) {
        if (input[j] === "'") {
          if (j + 1 < len && input[j + 1] === "'") {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      const raw = input.slice(i, j);
      tokens.push({ kind: 'string', raw, upper: raw });
      i = j;
      continue;
    }

    // Quoted identifiers: [...], "...", `...`
    if (ch === '[' || ch === '"' || ch === '`') {
      const closeChar = ch === '[' ? ']' : ch;
      let j = i + 1;
      while (j < len) {
        if (input[j] === closeChar) {
          if (j + 1 < len && input[j + 1] === closeChar) {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      const raw = input.slice(i, j);
      tokens.push({ kind: 'quotedIdent', raw, upper: raw });
      i = j;
      continue;
    }

    // Numbers
    if (ch >= '0' && ch <= '9') {
      let j = i + 1;
      while (j < len && ((input[j] >= '0' && input[j] <= '9') || input[j] === '.')) {
        j++;
      }
      const raw = input.slice(i, j);
      tokens.push({ kind: 'number', raw, upper: raw });
      i = j;
      continue;
    }

    // Words / identifiers / @vars / #temp
    if (
      (ch >= 'A' && ch <= 'Z') ||
      (ch >= 'a' && ch <= 'z') ||
      ch === '_' ||
      ch === '@' ||
      ch === '#'
    ) {
      let j = i + 1;
      while (j < len) {
        const c = input[j];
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
      const raw = input.slice(i, j);
      tokens.push({ kind: 'word', raw, upper: raw.toUpperCase() });
      i = j;
      continue;
    }

    // Punctuation
    if (ch === '(' || ch === ')' || ch === ',' || ch === ';' || ch === '.') {
      tokens.push({ kind: 'punct', raw: ch, upper: ch });
      i++;
      continue;
    }

    // Multi-char operators
    const two = ch + next;
    if (
      two === '<>' ||
      two === '!=' ||
      two === '<=' ||
      two === '>=' ||
      two === '::' ||
      two === '+=' ||
      two === '-=' ||
      two === '||'
    ) {
      tokens.push({ kind: 'op', raw: two, upper: two });
      i += 2;
      continue;
    }

    tokens.push({ kind: 'op', raw: ch, upper: ch });
    i++;
  }

  return tokens;
}

const JOIN_MODIFIERS = new Set(['LEFT', 'RIGHT', 'INNER', 'FULL', 'CROSS']);

function matchClauseAt(
  tokens: SqlToken[],
  idx: number
): { phrase: string; firstWord: string; consumed: number; kind: string } | null {
  const t0 = tokens[idx];
  if (!t0 || t0.kind !== 'word') return null;
  const u0 = t0.upper;
  const u1 = tokens[idx + 1]?.kind === 'word' ? tokens[idx + 1].upper : '';
  const u2 = tokens[idx + 2]?.kind === 'word' ? tokens[idx + 2].upper : '';

  if (u0 === 'SELECT') {
    return { phrase: 'SELECT', firstWord: 'SELECT', consumed: 1, kind: 'SELECT' };
  }
  if (u0 === 'FROM') {
    return { phrase: 'FROM', firstWord: 'FROM', consumed: 1, kind: 'FROM' };
  }
  if (JOIN_MODIFIERS.has(u0) && u1 === 'OUTER' && u2 === 'JOIN') {
    return { phrase: `${u0} OUTER JOIN`, firstWord: u0, consumed: 3, kind: 'JOIN' };
  }
  if (JOIN_MODIFIERS.has(u0) && (u1 === 'JOIN' || u1 === 'APPLY')) {
    return { phrase: `${u0} ${u1}`, firstWord: u0, consumed: 2, kind: 'JOIN' };
  }
  if (u0 === 'OUTER' && u1 === 'APPLY') {
    return { phrase: 'OUTER APPLY', firstWord: 'OUTER', consumed: 2, kind: 'JOIN' };
  }
  if (u0 === 'JOIN') {
    return { phrase: 'JOIN', firstWord: 'JOIN', consumed: 1, kind: 'JOIN' };
  }
  if (u0 === 'ON') {
    return { phrase: 'ON', firstWord: 'ON', consumed: 1, kind: 'ON' };
  }
  if (u0 === 'WHERE') {
    return { phrase: 'WHERE', firstWord: 'WHERE', consumed: 1, kind: 'WHERE' };
  }
  if (u0 === 'GROUP' && u1 === 'BY') {
    return { phrase: 'GROUP BY', firstWord: 'GROUP', consumed: 2, kind: 'GROUP_BY' };
  }
  if (u0 === 'HAVING') {
    return { phrase: 'HAVING', firstWord: 'HAVING', consumed: 1, kind: 'HAVING' };
  }
  if (u0 === 'ORDER' && u1 === 'BY') {
    return { phrase: 'ORDER BY', firstWord: 'ORDER', consumed: 2, kind: 'ORDER_BY' };
  }
  if (u0 === 'LIMIT') {
    return { phrase: 'LIMIT', firstWord: 'LIMIT', consumed: 1, kind: 'LIMIT' };
  }
  if (u0 === 'OFFSET') {
    return { phrase: 'OFFSET', firstWord: 'OFFSET', consumed: 1, kind: 'OFFSET' };
  }
  if (u0 === 'UNION' && u1 === 'ALL') {
    return { phrase: 'UNION ALL', firstWord: 'UNION', consumed: 2, kind: 'UNION' };
  }
  if (u0 === 'UNION' || u0 === 'EXCEPT' || u0 === 'INTERSECT') {
    return { phrase: u0, firstWord: u0, consumed: 1, kind: 'UNION' };
  }
  if (u0 === 'INSERT' && u1 === 'INTO') {
    return { phrase: 'INSERT INTO', firstWord: 'INSERT', consumed: 2, kind: 'INSERT' };
  }
  if (u0 === 'UPDATE') {
    return { phrase: 'UPDATE', firstWord: 'UPDATE', consumed: 1, kind: 'UPDATE' };
  }
  if (u0 === 'SET') {
    return { phrase: 'SET', firstWord: 'SET', consumed: 1, kind: 'SET' };
  }
  if (u0 === 'VALUES') {
    return { phrase: 'VALUES', firstWord: 'VALUES', consumed: 1, kind: 'VALUES' };
  }
  if (u0 === 'DELETE' && u1 === 'FROM') {
    return { phrase: 'DELETE FROM', firstWord: 'DELETE', consumed: 2, kind: 'DELETE' };
  }
  return null;
}

function riverPrefix(firstWord: string, fullPhrase: string): string {
  const paddedFirst = firstWord.padStart(6, ' ');
  const rest = fullPhrase.slice(firstWord.length);
  return `${paddedFirst}${rest}`;
}

function shouldOmitSpaceBefore(prev: SqlToken | null, curr: SqlToken): boolean {
  if (!prev) return true;
  if (curr.raw === ',' || curr.raw === ';' || curr.raw === ')' || curr.raw === '.') {
    return true;
  }
  if (prev.raw === '(' || prev.raw === '.' || prev.raw === '::') {
    return true;
  }
  if (curr.raw === '::') {
    return true;
  }
  // Function call or type length: COUNT(*), VARCHAR(50), TOP(100)
  if (
    curr.raw === '(' &&
    prev.kind === 'word' &&
    !['IN', 'AND', 'OR', 'WHERE', 'ON', 'VALUES', 'SET', 'FROM', 'JOIN', 'AS', 'SELECT'].includes(
      prev.upper
    )
  ) {
    return true;
  }
  return false;
}

function formatSingleStatementTokens(
  tokens: SqlToken[],
  style: SqlFormatStyle,
  indent = '  '
): string {
  if (tokens.length === 0) return '';

  const lines: string[] = [];
  let currentLine = '';
  let parenDepth = 0;
  let activeClause = '';
  let prevToken: SqlToken | null = null;
  let waitingFirstSelectItem = false;

  const pushLine = (): void => {
    if (currentLine.trim().length > 0) {
      lines.push(currentLine.replace(/\s+$/, ''));
    }
    currentLine = '';
    prevToken = null;
  };

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];

    if (tok.kind === 'commentLine') {
      pushLine();
      lines.push(tok.raw);
      i++;
      continue;
    }

    if (tok.kind === 'commentBlock') {
      if (currentLine.trim().length > 0) {
        currentLine += ` ${tok.raw}`;
      } else {
        lines.push(tok.raw);
      }
      i++;
      continue;
    }

    if (parenDepth === 0) {
      const clause = matchClauseAt(tokens, i);
      if (clause) {
        // In compact mode, ON stays inline on the JOIN line!
        if (clause.kind === 'ON' && style === 'compact') {
          currentLine += ' ON';
          prevToken = { kind: 'word', raw: 'ON', upper: 'ON' };
          activeClause = 'ON';
          i += clause.consumed;
          continue;
        }

        pushLine();
        activeClause = clause.kind;

        if (style === 'standard') {
          if (clause.kind === 'ON') {
            currentLine = `${indent}ON`;
            waitingFirstSelectItem = false;
          } else if (clause.kind === 'SELECT' || clause.kind === 'SET') {
            currentLine = clause.phrase;
            waitingFirstSelectItem = true;
          } else {
            currentLine = clause.phrase;
            waitingFirstSelectItem = false;
          }
        } else if (style === 'river') {
          currentLine = riverPrefix(clause.firstWord, clause.phrase);
          waitingFirstSelectItem = false;
        } else {
          // compact
          currentLine = clause.phrase;
          waitingFirstSelectItem = false;
        }

        prevToken = { kind: 'word', raw: clause.phrase, upper: clause.phrase };
        i += clause.consumed;
        continue;
      }

      // Top-level AND / OR inside WHERE / HAVING / ON
      if (
        tok.kind === 'word' &&
        (tok.upper === 'AND' || tok.upper === 'OR') &&
        (activeClause === 'WHERE' || activeClause === 'HAVING' || activeClause === 'ON') &&
        prevToken?.upper !== 'BETWEEN'
      ) {
        // Keep BETWEEN x AND y inline!
        // Check if active line has an unmatched BETWEEN
        const hasUnclosedBetween = /\bBETWEEN\s+[^]+$/i.test(currentLine) && !/\bBETWEEN\s+\S+\s+AND\b/i.test(currentLine);
        if (!hasUnclosedBetween && style !== 'compact') {
          pushLine();
          currentLine =
            style === 'river'
              ? riverPrefix(tok.upper, tok.upper)
              : `${indent}${tok.upper}`;
          prevToken = { kind: 'word', raw: tok.upper, upper: tok.upper };
          i++;
          continue;
        }
      }
    }

    if (tok.raw === '(') {
      parenDepth++;
    } else if (tok.raw === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    }

    // Handle stacked SELECT / SET items in standard and river styles
    if (
      waitingFirstSelectItem &&
      style === 'standard' &&
      parenDepth === 0 &&
      !(tok.kind === 'word' && (tok.upper === 'DISTINCT' || tok.upper === 'ALL'))
    ) {
      // Keep SELECT DISTINCT / SELECT TOP (100) on the SELECT header if TOP
      if (tok.kind === 'word' && tok.upper === 'TOP') {
        currentLine += ' TOP';
        prevToken = { kind: 'word', raw: 'TOP', upper: 'TOP' };
        i++;
        continue;
      }
      pushLine();
      currentLine = indent;
      prevToken = null;
      waitingFirstSelectItem = false;
    }

    const formattedText =
      tok.kind === 'word' && SQL_UPPER_KEYWORDS.has(tok.upper) ? tok.upper : tok.raw;

    if (currentLine.length === 0 || currentLine.endsWith(' ')) {
      currentLine += formattedText;
    } else if (shouldOmitSpaceBefore(prevToken, tok)) {
      currentLine += formattedText;
    } else {
      currentLine += ` ${formattedText}`;
    }

    // Comma break for top-level SELECT / SET columns in standard and river styles
    if (
      tok.raw === ',' &&
      parenDepth === 0 &&
      (activeClause === 'SELECT' || activeClause === 'SET') &&
      style !== 'compact'
    ) {
      pushLine();
      currentLine = style === 'river' ? '       ' : indent;
      prevToken = null;
      i++;
      continue;
    }

    prevToken = { ...tok, raw: formattedText };
    i++;
  }

  pushLine();
  return lines.join('\n');
}

export function formatSql(sql: string, options: SqlFormatOptions = {}): string {
  const style: SqlFormatStyle = options.style ?? 'standard';
  const dialect: DbDialect = options.dialect ?? 'mssql';
  const indent = ' '.repeat(options.tabSize === 4 ? 4 : 2);
  if (!sql.trim()) return sql;

  // Preserve leading file comments before first statement if any
  const stmts = extractSqlStatementsWithRanges(sql, dialect);
  if (stmts.length <= 1) {
    return formatSingleStatementTokens(tokenizeSql(sql), style, indent);
  }

  const formattedChunks: string[] = [];
  let prevEnd = 0;

  for (const stmt of stmts) {
    const gap = sql.slice(prevEnd, stmt.from);
    const gapTokens = tokenizeSql(gap);
    const chunkTokens = [...gapTokens, ...tokenizeSql(stmt.sql)];
    const formatted = formatSingleStatementTokens(chunkTokens, style, indent);
    if (formatted) {
      formattedChunks.push(formatted);
    }
    prevEnd = stmt.to;
  }

  const trailing = sql.slice(prevEnd);
  const trailingTokens = tokenizeSql(trailing);
  if (trailingTokens.length > 0) {
    formattedChunks.push(formatSingleStatementTokens(trailingTokens, style, indent));
  }

  return formattedChunks.join('\n\n');
}
