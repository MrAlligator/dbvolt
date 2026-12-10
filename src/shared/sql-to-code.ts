export type SqlCodeTarget =
  | 'laravel'
  | 'ci3'
  | 'ci4'
  | 'knex'
  | 'pdo'
  | 'prisma'
  | 'oneline';

const SQL_KEYWORDS = new Set([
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
  'OUTER',
  'CROSS',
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
  'FIRST',
  'ROWS',
  'ROW',
  'ONLY',
  'INSERT',
  'INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE',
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
  'PRIMARY',
  'FOREIGN',
  'KEY',
  'REFERENCES',
  'DEFAULT',
  'CONSTRAINT',
  'UNIQUE',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'WITH',
  'UNION',
  'ALL',
  'INTERSECT',
  'EXCEPT',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'TRANSACTION',
  'TRAN',
  'EXEC',
  'EXECUTE',
  'DECLARE',
  'CAST',
  'CONVERT',
  'COALESCE',
  'ISNULL',
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'OVER',
  'PARTITION',
  'TRUE',
  'FALSE',
]);

function stripIdentifierQuotes(raw: string): string {
  const trimmed = raw.trim();
  return trimmed
    .split('.')
    .map((part) => {
      const p = part.trim();
      if (
        (p.startsWith('[') && p.endsWith(']')) ||
        (p.startsWith('"') && p.endsWith('"')) ||
        (p.startsWith('`') && p.endsWith('`'))
      ) {
        return p.slice(1, -1);
      }
      return p;
    })
    .join('.');
}

function normalizeTableName(rawPath: string): string {
  const clean = stripIdentifierQuotes(rawPath);
  const parts = clean.split('.').filter(Boolean);
  if (parts.length >= 2 && /^(dbo|public)$/i.test(parts[parts.length - 2])) {
    return parts[parts.length - 1];
  }
  if (parts.length >= 3) {
    return parts.slice(-2).join('.');
  }
  return clean;
}

function escapePhpSingleQuote(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function escapeJsSingleQuote(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

interface ParsedLiteral {
  kind: 'string' | 'number' | 'boolean' | 'null' | 'expr';
  value: string | number | boolean | null;
  raw: string;
}

function parseSqlValueToken(rawExpr: string): ParsedLiteral {
  const t = rawExpr.trim();
  if (/^NULL$/i.test(t)) {
    return { kind: 'null', value: null, raw: t };
  }
  if (/^(TRUE|FALSE)$/i.test(t)) {
    return { kind: 'boolean', value: /^TRUE$/i.test(t), raw: t };
  }
  if (/^N?'(?:''|[^'])*'$/i.test(t)) {
    const startIdx = t.toUpperCase().startsWith("N'") ? 2 : 1;
    const inner = t.slice(startIdx, -1).replace(/''/g, "'");
    return { kind: 'string', value: inner, raw: t };
  }
  if (/^-?\d+(?:\.\d+)?$/.test(t) && t.length <= 15) {
    return { kind: 'number', value: Number(t), raw: t };
  }
  return { kind: 'expr', value: t, raw: t };
}

function formatPhpValue(lit: ParsedLiteral, rawHelper: 'laravel' | 'ci'): string {
  switch (lit.kind) {
    case 'null':
      return 'null';
    case 'boolean':
      return lit.value ? 'true' : 'false';
    case 'number':
      return String(lit.value);
    case 'string':
      return `'${escapePhpSingleQuote(String(lit.value))}'`;
    case 'expr':
      return rawHelper === 'laravel'
        ? `DB::raw('${escapePhpSingleQuote(lit.raw)}')`
        : `'${escapePhpSingleQuote(lit.raw)}'`;
  }
}

function formatJsValue(lit: ParsedLiteral): string {
  switch (lit.kind) {
    case 'null':
      return 'null';
    case 'boolean':
      return lit.value ? 'true' : 'false';
    case 'number':
      return String(lit.value);
    case 'string':
      return `'${escapeJsSingleQuote(String(lit.value))}'`;
    case 'expr':
      return `db.raw('${escapeJsSingleQuote(lit.raw)}')`;
  }
}

function stripSqlCommentsAndMinify(sqlText: string, singleLine: boolean): string {
  let out = '';
  let i = 0;
  const len = sqlText.length;

  while (i < len) {
    const ch = sqlText[i];
    const next = sqlText[i + 1];

    // Line comment
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sqlText[i] !== '\n') i++;
      out += ' ';
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(sqlText[i] === '*' && sqlText[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }

    // String or quoted identifier
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const closeChar = ch === '[' ? ']' : ch;
      out += ch;
      i++;
      while (i < len) {
        const c = sqlText[i];
        out += c;
        i++;
        if (c === closeChar) {
          if (sqlText[i] === closeChar) {
            out += sqlText[i];
            i++;
          } else {
            break;
          }
        }
      }
      continue;
    }

    out += ch;
    i++;
  }

  if (singleLine) {
    let collapsed = '';
    let j = 0;
    let prevSpace = false;
    while (j < out.length) {
      const ch = out[j];
      if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
        const closeChar = ch === '[' ? ']' : ch;
        prevSpace = false;
        collapsed += ch;
        j++;
        while (j < out.length) {
          const c = out[j];
          collapsed += c;
          j++;
          if (c === closeChar) {
            if (out[j] === closeChar) {
              collapsed += out[j];
              j++;
            } else {
              break;
            }
          }
        }
        continue;
      }
      if (/\s/.test(ch)) {
        if (!prevSpace && collapsed.length > 0) {
          collapsed += ' ';
          prevSpace = true;
        }
        j++;
        continue;
      }
      if (ch === ';' && collapsed.endsWith(' ')) {
        collapsed = collapsed.slice(0, -1);
      }
      prevSpace = false;
      collapsed += ch;
      j++;
    }
    return collapsed.trim();
  }

  return out.trim();
}

function splitTopLevelByComma(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const closeChar = ch === '[' ? ']' : ch;
      i++;
      while (i < input.length) {
        if (input[i] === closeChar) {
          if (input[i + 1] === closeChar) {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
    i++;
  }

  const tail = input.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

interface TopLevelWordToken {
  word: string;
  upper: string;
  index: number;
  end: number;
}

function scanTopLevelWords(sql: string): TopLevelWordToken[] {
  const tokens: TopLevelWordToken[] = [];
  let depth = 0;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const closeChar = ch === '[' ? ']' : ch;
      i++;
      while (i < sql.length) {
        if (sql[i] === closeChar) {
          if (sql[i + 1] === closeChar) {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      continue;
    }
    if (ch === '(') {
      depth++;
      i++;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (depth === 0 && /[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < sql.length && /[A-Za-z0-9_$#]/.test(sql[i])) i++;
      const word = sql.slice(start, i);
      tokens.push({ word, upper: word.toUpperCase(), index: start, end: i });
      continue;
    }
    i++;
  }

  return tokens;
}

interface ParsedTableRef {
  table: string;
  alias: string | null;
}

function parseTableRef(rawRef: string): ParsedTableRef {
  const trimmed = rawRef.trim();
  // Match: <tablePath> [AS] <alias>
  const tokens = scanTopLevelWords(trimmed);
  const asTok = tokens.find((t) => t.upper === 'AS');
  if (asTok) {
    const tablePart = trimmed.slice(0, asTok.index).trim();
    const aliasPart = stripIdentifierQuotes(trimmed.slice(asTok.end).trim());
    return {
      table: normalizeTableName(tablePart),
      alias: aliasPart || null,
    };
  }

  // Split by whitespace outside brackets/quotes
  const segments: string[] = [];
  let cur = '';
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === '[' || ch === '"' || ch === '`') {
      const close = ch === '[' ? ']' : ch;
      cur += ch;
      i++;
      while (i < trimmed.length) {
        cur += trimmed[i];
        if (trimmed[i] === close) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        segments.push(cur);
        cur = '';
      }
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur) segments.push(cur);

  if (segments.length >= 2) {
    return {
      table: normalizeTableName(segments[0]),
      alias: stripIdentifierQuotes(segments[1]),
    };
  }
  return {
    table: normalizeTableName(trimmed),
    alias: null,
  };
}

interface ParsedJoin {
  kind: 'inner' | 'left' | 'right' | 'cross';
  target: ParsedTableRef;
  onRaw: string;
  simpleEq: { left: string; op: string; right: string } | null;
}

interface ParsedWhereCond {
  connector: 'AND' | 'OR';
  raw: string;
  kind:
    | { type: 'null'; col: string; not: boolean }
    | { type: 'in'; col: string; values: ParsedLiteral[]; not: boolean }
    | { type: 'between'; col: string; low: ParsedLiteral; high: ParsedLiteral; not: boolean }
    | { type: 'like'; col: string; pattern: string; not: boolean }
    | { type: 'cmp'; col: string; op: string; val: ParsedLiteral }
    | { type: 'raw' };
}

interface ParsedSelectQuery {
  distinct: boolean;
  columns: string[];
  from: ParsedTableRef;
  joins: ParsedJoin[];
  wheres: ParsedWhereCond[];
  groupBy: string[];
  havingRaw: string | null;
  orderBy: Array<{ col: string; dir: 'ASC' | 'DESC' }>;
  limit: number | null;
  offset: number | null;
}

function parseSingleWhereCondition(
  rawCond: string,
  connector: 'AND' | 'OR'
): ParsedWhereCond {
  const trimmed = rawCond.trim();

  // IS [NOT] NULL
  const nullMatch = trimmed.match(/^([A-Za-z0-9_.\[\]"`]+)\s+IS\s+(NOT\s+)?NULL$/i);
  if (nullMatch) {
    return {
      connector,
      raw: trimmed,
      kind: {
        type: 'null',
        col: stripIdentifierQuotes(nullMatch[1]),
        not: Boolean(nullMatch[2]),
      },
    };
  }

  // [NOT] IN (...)
  const inMatch = trimmed.match(/^([A-Za-z0-9_.\[\]"`]+)\s+(NOT\s+)?IN\s*\(([\s\S]+)\)$/i);
  if (inMatch) {
    const inner = inMatch[3].trim();
    if (!/^\s*SELECT\b/i.test(inner)) {
      const vals = splitTopLevelByComma(inner).map(parseSqlValueToken);
      return {
        connector,
        raw: trimmed,
        kind: {
          type: 'in',
          col: stripIdentifierQuotes(inMatch[1]),
          values: vals,
          not: Boolean(inMatch[2]),
        },
      };
    }
  }

  // [NOT] BETWEEN a AND b
  const betweenMatch = trimmed.match(
    /^([A-Za-z0-9_.\[\]"`]+)\s+(NOT\s+)?BETWEEN\s+(.+?)\s+AND\s+(.+)$/i
  );
  if (betweenMatch) {
    return {
      connector,
      raw: trimmed,
      kind: {
        type: 'between',
        col: stripIdentifierQuotes(betweenMatch[1]),
        low: parseSqlValueToken(betweenMatch[3]),
        high: parseSqlValueToken(betweenMatch[4]),
        not: Boolean(betweenMatch[2]),
      },
    };
  }

  // [NOT] LIKE '...'
  const likeMatch = trimmed.match(
    /^([A-Za-z0-9_.\[\]"`]+)\s+(NOT\s+)?I?LIKE\s+(N?'(?:''|[^'])*')$/i
  );
  if (likeMatch) {
    const parsed = parseSqlValueToken(likeMatch[3]);
    return {
      connector,
      raw: trimmed,
      kind: {
        type: 'like',
        col: stripIdentifierQuotes(likeMatch[1]),
        pattern: String(parsed.value ?? ''),
        not: Boolean(likeMatch[2]),
      },
    };
  }

  // Binary comparison: col (=|!=|<>|<=|>=|<|>) literal
  const cmpMatch = trimmed.match(
    /^([A-Za-z0-9_.\[\]"`]+)\s*(=|!=|<>|<=|>=|<|>)\s*(.+)$/
  );
  if (cmpMatch) {
    const rhs = parseSqlValueToken(cmpMatch[3]);
    if (rhs.kind !== 'expr') {
      return {
        connector,
        raw: trimmed,
        kind: {
          type: 'cmp',
          col: stripIdentifierQuotes(cmpMatch[1]),
          op: cmpMatch[2] === '<>' ? '!=' : cmpMatch[2],
          val: rhs,
        },
      };
    }
  }

  return { connector, raw: trimmed, kind: { type: 'raw' } };
}

function splitWhereClause(whereRaw: string): ParsedWhereCond[] {
  const words = scanTopLevelWords(whereRaw);
  const conds: ParsedWhereCond[] = [];
  let cursor = 0;
  let currentConnector: 'AND' | 'OR' = 'AND';
  let betweenSkipNextAnd = false;

  for (const tok of words) {
    if (tok.upper === 'BETWEEN') {
      betweenSkipNextAnd = true;
      continue;
    }
    if (tok.upper === 'AND' && betweenSkipNextAnd) {
      betweenSkipNextAnd = false;
      continue;
    }
    if (tok.upper === 'AND' || tok.upper === 'OR') {
      const chunk = whereRaw.slice(cursor, tok.index).trim();
      if (chunk) {
        conds.push(parseSingleWhereCondition(chunk, currentConnector));
      }
      currentConnector = tok.upper as 'AND' | 'OR';
      cursor = tok.end;
    }
  }

  const tail = whereRaw.slice(cursor).trim();
  if (tail) {
    conds.push(parseSingleWhereCondition(tail, currentConnector));
  }
  return conds;
}

function tryParseSelectQuery(cleanSql: string): ParsedSelectQuery | null {
  const stripped = cleanSql.replace(/;+\s*$/, '').trim();
  const words = scanTopLevelWords(stripped);
  if (words.length === 0 || words[0].upper !== 'SELECT') {
    return null;
  }
  // Bail out to raw fallback if top-level UNION / INTERSECT / EXCEPT exists
  if (words.some((w) => w.upper === 'UNION' || w.upper === 'INTERSECT' || w.upper === 'EXCEPT')) {
    return null;
  }

  const fromTok = words.find((w) => w.upper === 'FROM');
  if (!fromTok) return null;

  // Parse SELECT header (DISTINCT, TOP N, columns)
  let selectSlice = stripped.slice(words[0].end, fromTok.index).trim();
  let distinct = false;
  let topLimit: number | null = null;

  const distinctMatch = selectSlice.match(/^DISTINCT\s+/i);
  if (distinctMatch) {
    distinct = true;
    selectSlice = selectSlice.slice(distinctMatch[0].length).trim();
  }

  const topMatch = selectSlice.match(/^TOP\s*\(?\s*(\d+)\s*\)?\s+/i);
  if (topMatch) {
    topLimit = Number(topMatch[1]);
    selectSlice = selectSlice.slice(topMatch[0].length).trim();
  }

  const columns = splitTopLevelByComma(selectSlice);

  // Locate top-level major clause boundaries after FROM
  interface ClauseMark {
    kind:
      | 'FROM'
      | 'JOIN'
      | 'WHERE'
      | 'GROUP'
      | 'HAVING'
      | 'ORDER'
      | 'LIMIT'
      | 'OFFSET'
      | 'FETCH';
    joinKind?: 'inner' | 'left' | 'right' | 'cross';
    startIdx: number;
    bodyStartIdx: number;
  }

  const marks: ClauseMark[] = [
    { kind: 'FROM', startIdx: fromTok.index, bodyStartIdx: fromTok.end },
  ];

  for (let idx = 0; idx < words.length; idx++) {
    const w = words[idx];
    if (w.index <= fromTok.index) continue;

    if (w.upper === 'JOIN') {
      let startIdx = w.index;
      let joinKind: 'inner' | 'left' | 'right' | 'cross' = 'inner';
      const prev1 = words[idx - 1];
      const prev2 = words[idx - 2];
      if (prev1 && prev1.upper === 'OUTER' && prev2 && (prev2.upper === 'LEFT' || prev2.upper === 'RIGHT')) {
        joinKind = prev2.upper === 'LEFT' ? 'left' : 'right';
        startIdx = prev2.index;
      } else if (prev1 && ['INNER', 'LEFT', 'RIGHT', 'CROSS'].includes(prev1.upper)) {
        joinKind = prev1.upper.toLowerCase() as 'inner' | 'left' | 'right' | 'cross';
        startIdx = prev1.index;
      }
      marks.push({ kind: 'JOIN', joinKind, startIdx, bodyStartIdx: w.end });
    } else if (w.upper === 'WHERE') {
      marks.push({ kind: 'WHERE', startIdx: w.index, bodyStartIdx: w.end });
    } else if (w.upper === 'GROUP' && words[idx + 1]?.upper === 'BY') {
      marks.push({
        kind: 'GROUP',
        startIdx: w.index,
        bodyStartIdx: words[idx + 1].end,
      });
    } else if (w.upper === 'HAVING') {
      marks.push({ kind: 'HAVING', startIdx: w.index, bodyStartIdx: w.end });
    } else if (w.upper === 'ORDER' && words[idx + 1]?.upper === 'BY') {
      marks.push({
        kind: 'ORDER',
        startIdx: w.index,
        bodyStartIdx: words[idx + 1].end,
      });
    } else if (w.upper === 'LIMIT') {
      marks.push({ kind: 'LIMIT', startIdx: w.index, bodyStartIdx: w.end });
    } else if (w.upper === 'OFFSET') {
      marks.push({ kind: 'OFFSET', startIdx: w.index, bodyStartIdx: w.end });
    } else if (w.upper === 'FETCH') {
      marks.push({ kind: 'FETCH', startIdx: w.index, bodyStartIdx: w.end });
    }
  }

  let fromRef: ParsedTableRef | null = null;
  const joins: ParsedJoin[] = [];
  let wheres: ParsedWhereCond[] = [];
  let groupBy: string[] = [];
  let havingRaw: string | null = null;
  let orderBy: Array<{ col: string; dir: 'ASC' | 'DESC' }> = [];
  let limit: number | null = topLimit;
  let offset: number | null = null;

  for (let m = 0; m < marks.length; m++) {
    const cur = marks[m];
    const nextStart = m + 1 < marks.length ? marks[m + 1].startIdx : stripped.length;
    const body = stripped.slice(cur.bodyStartIdx, nextStart).trim();

    if (cur.kind === 'FROM') {
      if (body.startsWith('(')) return null; // Subquery in FROM -> raw fallback
      fromRef = parseTableRef(body);
    } else if (cur.kind === 'JOIN') {
      const jWords = scanTopLevelWords(body);
      const onTok = jWords.find((jw) => jw.upper === 'ON');
      const targetSlice = onTok ? body.slice(0, onTok.index).trim() : body;
      if (targetSlice.startsWith('(')) return null;
      const onSlice = onTok ? body.slice(onTok.end).trim() : '';
      const target = parseTableRef(targetSlice);
      const eqMatch = onSlice.match(
        /^([A-Za-z0-9_.\[\]"`]+)\s*(=|!=|<>|<=|>=|<|>)\s*([A-Za-z0-9_.\[\]"`]+)$/
      );
      joins.push({
        kind: cur.joinKind ?? 'inner',
        target,
        onRaw: stripIdentifierQuotes(onSlice),
        simpleEq: eqMatch && !/\b(AND|OR)\b/i.test(onSlice)
          ? {
              left: stripIdentifierQuotes(eqMatch[1]),
              op: eqMatch[2],
              right: stripIdentifierQuotes(eqMatch[3]),
            }
          : null,
      });
    } else if (cur.kind === 'WHERE') {
      wheres = splitWhereClause(body);
    } else if (cur.kind === 'GROUP') {
      groupBy = splitTopLevelByComma(body).map(stripIdentifierQuotes);
    } else if (cur.kind === 'HAVING') {
      havingRaw = body;
    } else if (cur.kind === 'ORDER') {
      orderBy = splitTopLevelByComma(body).map((item) => {
        const mDir = item.trim().match(/^([\s\S]+?)\s+(ASC|DESC)$/i);
        if (mDir) {
          return {
            col: stripIdentifierQuotes(mDir[1]),
            dir: mDir[2].toUpperCase() as 'ASC' | 'DESC',
          };
        }
        return { col: stripIdentifierQuotes(item), dir: 'ASC' as const };
      });
    } else if (cur.kind === 'LIMIT') {
      const mLim = body.match(/^(\d+)(?:\s*,\s*(\d+))?/);
      if (mLim) {
        if (mLim[2]) {
          offset = Number(mLim[1]);
          limit = Number(mLim[2]);
        } else {
          limit = Number(mLim[1]);
        }
      }
    } else if (cur.kind === 'OFFSET') {
      const mOff = body.match(/^(\d+)/);
      if (mOff) offset = Number(mOff[1]);
    } else if (cur.kind === 'FETCH') {
      const mFetch = body.match(/(?:NEXT|FIRST)\s+(\d+)/i);
      if (mFetch) limit = Number(mFetch[1]);
    }
  }

  if (!fromRef) return null;
  return {
    distinct,
    columns,
    from: fromRef,
    joins,
    wheres,
    groupBy,
    havingRaw,
    orderBy,
    limit,
    offset,
  };
}

interface ParsedInsertQuery {
  table: string;
  columns: string[];
  rows: ParsedLiteral[][];
}

function tryParseInsertQuery(cleanSql: string): ParsedInsertQuery | null {
  const stripped = cleanSql.replace(/;+\s*$/, '').trim();
  const match = stripped.match(
    /^INSERT\s+INTO\s+([^\s(]+)\s*\(([^)]+)\)\s*VALUES\s*([\s\S]+)$/i
  );
  if (!match) return null;
  const table = normalizeTableName(match[1]);
  const columns = splitTopLevelByComma(match[2]).map(stripIdentifierQuotes);
  const valuesPart = match[3].trim();
  const tupleChunks = splitTopLevelByComma(valuesPart);
  const rows: ParsedLiteral[][] = [];

  for (const chunk of tupleChunks) {
    const t = chunk.trim();
    if (!t.startsWith('(') || !t.endsWith(')')) return null;
    const vals = splitTopLevelByComma(t.slice(1, -1)).map(parseSqlValueToken);
    if (vals.length !== columns.length) return null;
    rows.push(vals);
  }

  return rows.length > 0 ? { table, columns, rows } : null;
}

interface ParsedUpdateQuery {
  table: string;
  assignments: Array<{ col: string; val: ParsedLiteral }>;
  wheres: ParsedWhereCond[];
}

function tryParseUpdateQuery(cleanSql: string): ParsedUpdateQuery | null {
  const stripped = cleanSql.replace(/;+\s*$/, '').trim();
  const words = scanTopLevelWords(stripped);
  if (words.length === 0 || words[0].upper !== 'UPDATE') return null;
  if (words.some((w) => w.upper === 'JOIN' || w.upper === 'FROM')) return null;

  const setTok = words.find((w) => w.upper === 'SET');
  if (!setTok) return null;
  const whereTok = words.find((w) => w.upper === 'WHERE' && w.index > setTok.index);

  const table = normalizeTableName(stripped.slice(words[0].end, setTok.index));
  const setSlice = stripped
    .slice(setTok.end, whereTok ? whereTok.index : stripped.length)
    .trim();
  const assignments = splitTopLevelByComma(setSlice).map((pair) => {
    const eqIdx = pair.indexOf('=');
    if (eqIdx < 0) return null;
    return {
      col: stripIdentifierQuotes(pair.slice(0, eqIdx)),
      val: parseSqlValueToken(pair.slice(eqIdx + 1)),
    };
  });
  if (assignments.some((a) => a === null)) return null;

  const wheres = whereTok
    ? splitWhereClause(stripped.slice(whereTok.end).trim())
    : [];

  return {
    table,
    assignments: assignments as Array<{ col: string; val: ParsedLiteral }>,
    wheres,
  };
}

interface ParsedDeleteQuery {
  table: string;
  wheres: ParsedWhereCond[];
}

function tryParseDeleteQuery(cleanSql: string): ParsedDeleteQuery | null {
  const stripped = cleanSql.replace(/;+\s*$/, '').trim();
  const words = scanTopLevelWords(stripped);
  if (words.length < 2 || words[0].upper !== 'DELETE') return null;
  const fromTok = words[1].upper === 'FROM' ? words[1] : null;
  if (!fromTok) return null;
  if (words.some((w) => w.upper === 'JOIN')) return null;

  const whereTok = words.find((w) => w.upper === 'WHERE' && w.index > fromTok.index);
  const table = normalizeTableName(
    stripped.slice(fromTok.end, whereTok ? whereTok.index : stripped.length)
  );
  const wheres = whereTok
    ? splitWhereClause(stripped.slice(whereTok.end).trim())
    : [];
  return { table, wheres };
}

function isSimpleColumnSelect(colExpr: string): boolean {
  const clean = stripIdentifierQuotes(colExpr.trim());
  return /^(\*|[A-Za-z_][A-Za-z0-9_]*(\.(\*|[A-Za-z_][A-Za-z0-9_]*))?(\s+AS\s+[A-Za-z_][A-Za-z0-9_]*)?)$/i.test(
    clean
  );
}

function emitLaravelWhere(w: ParsedWhereCond): string {
  const isOr = w.connector === 'OR';
  const k = w.kind;
  if (k.type === 'null') {
    const fn = k.not ? (isOr ? 'orWhereNotNull' : 'whereNotNull') : isOr ? 'orWhereNull' : 'whereNull';
    return `->${fn}('${escapePhpSingleQuote(k.col)}')`;
  }
  if (k.type === 'in') {
    const fn = k.not ? (isOr ? 'orWhereNotIn' : 'whereNotIn') : isOr ? 'orWhereIn' : 'whereIn';
    const arr = k.values.map((v) => formatPhpValue(v, 'laravel')).join(', ');
    return `->${fn}('${escapePhpSingleQuote(k.col)}', [${arr}])`;
  }
  if (k.type === 'between') {
    const fn = k.not
      ? isOr
        ? 'orWhereNotBetween'
        : 'whereNotBetween'
      : isOr
        ? 'orWhereBetween'
        : 'whereBetween';
    return `->${fn}('${escapePhpSingleQuote(k.col)}', [${formatPhpValue(k.low, 'laravel')}, ${formatPhpValue(k.high, 'laravel')}])`;
  }
  if (k.type === 'like') {
    const fn = isOr ? 'orWhere' : 'where';
    const op = k.not ? 'not like' : 'like';
    return `->${fn}('${escapePhpSingleQuote(k.col)}', '${op}', '${escapePhpSingleQuote(k.pattern)}')`;
  }
  if (k.type === 'cmp') {
    const fn = isOr ? 'orWhere' : 'where';
    if (k.op === '=') {
      return `->${fn}('${escapePhpSingleQuote(k.col)}', ${formatPhpValue(k.val, 'laravel')})`;
    }
    return `->${fn}('${escapePhpSingleQuote(k.col)}', '${k.op}', ${formatPhpValue(k.val, 'laravel')})`;
  }
  const fn = isOr ? 'orWhereRaw' : 'whereRaw';
  return `->${fn}('${escapePhpSingleQuote(w.raw)}')`;
}

function buildLaravelCode(cleanSql: string): string {
  const sel = tryParseSelectQuery(cleanSql);
  if (sel) {
    const tbl = sel.from.alias ? `${sel.from.table} as ${sel.from.alias}` : sel.from.table;
    const lines: string[] = [`$rows = DB::table('${escapePhpSingleQuote(tbl)}')`];

    if (sel.distinct) {
      lines.push('    ->distinct()');
    }

    const isStarOnly = sel.columns.length === 1 && sel.columns[0].trim() === '*';
    if (!isStarOnly && sel.columns.length > 0) {
      const colArgs = sel.columns.map((c) => {
        if (isSimpleColumnSelect(c)) {
          const normalized = stripIdentifierQuotes(c).replace(/\s+AS\s+/i, ' as ');
          return `'${escapePhpSingleQuote(normalized)}'`;
        }
        return `DB::raw('${escapePhpSingleQuote(stripIdentifierQuotes(c))}')`;
      });
      lines.push(`    ->select(${colArgs.join(', ')})`);
    }

    for (const j of sel.joins) {
      const jTbl = j.target.alias
        ? `${j.target.table} as ${j.target.alias}`
        : j.target.table;
      const fn =
        j.kind === 'left'
          ? 'leftJoin'
          : j.kind === 'right'
            ? 'rightJoin'
            : j.kind === 'cross'
              ? 'crossJoin'
              : 'join';
      if (j.kind === 'cross') {
        lines.push(`    ->crossJoin('${escapePhpSingleQuote(jTbl)}')`);
      } else if (j.simpleEq) {
        lines.push(
          `    ->${fn}('${escapePhpSingleQuote(jTbl)}', '${escapePhpSingleQuote(j.simpleEq.left)}', '${j.simpleEq.op}', '${escapePhpSingleQuote(j.simpleEq.right)}')`
        );
      } else {
        lines.push(
          `    ->${fn}('${escapePhpSingleQuote(jTbl)}', DB::raw('${escapePhpSingleQuote(j.onRaw)}'))`
        );
      }
    }

    for (const w of sel.wheres) {
      lines.push(`    ${emitLaravelWhere(w)}`);
    }

    if (sel.groupBy.length > 0) {
      const gArgs = sel.groupBy.map((g) => `'${escapePhpSingleQuote(g)}'`).join(', ');
      lines.push(`    ->groupBy(${gArgs})`);
    }
    if (sel.havingRaw) {
      lines.push(`    ->havingRaw('${escapePhpSingleQuote(sel.havingRaw)}')`);
    }
    for (const o of sel.orderBy) {
      lines.push(`    ->orderBy('${escapePhpSingleQuote(o.col)}', '${o.dir.toLowerCase()}')`);
    }
    if (sel.offset !== null) {
      lines.push(`    ->offset(${sel.offset})`);
    }
    if (sel.limit !== null) {
      lines.push(`    ->limit(${sel.limit})`);
    }
    lines.push('    ->get();');
    return lines.join('\n');
  }

  const ins = tryParseInsertQuery(cleanSql);
  if (ins) {
    const formatRow = (row: ParsedLiteral[]): string => {
      const entries = ins.columns
        .map(
          (col, idx) =>
            `    '${escapePhpSingleQuote(col)}' => ${formatPhpValue(row[idx], 'laravel')},`
        )
        .join('\n');
      return `[\n${entries}\n]`;
    };
    const payload =
      ins.rows.length === 1
        ? formatRow(ins.rows[0])
        : `[\n${ins.rows.map((r) => `  ${formatRow(r).replace(/\n/g, '\n  ')}`).join(',\n')}\n]`;
    return `DB::table('${escapePhpSingleQuote(ins.table)}')->insert(${payload});`;
  }

  const upd = tryParseUpdateQuery(cleanSql);
  if (upd) {
    const lines = [`DB::table('${escapePhpSingleQuote(upd.table)}')`];
    for (const w of upd.wheres) {
      lines.push(`    ${emitLaravelWhere(w)}`);
    }
    const patchLines = upd.assignments
      .map(
        (a) =>
          `        '${escapePhpSingleQuote(a.col)}' => ${formatPhpValue(a.val, 'laravel')},`
      )
      .join('\n');
    lines.push(`    ->update([\n${patchLines}\n    ]);`);
    return lines.join('\n');
  }

  const del = tryParseDeleteQuery(cleanSql);
  if (del) {
    const lines = [`DB::table('${escapePhpSingleQuote(del.table)}')`];
    for (const w of del.wheres) {
      lines.push(`    ${emitLaravelWhere(w)}`);
    }
    lines.push('    ->delete();');
    return lines.join('\n');
  }

  return `$rows = DB::select(<<<'SQL'\n${cleanSql.trim()}\nSQL);`;
}

function parseLikeSide(pattern: string): { text: string; side: 'both' | 'before' | 'after' | 'none' } {
  const starts = pattern.startsWith('%');
  const ends = pattern.endsWith('%') && pattern.length > 1;
  if (starts && ends) return { text: pattern.slice(1, -1), side: 'both' };
  if (starts) return { text: pattern.slice(1), side: 'before' };
  if (ends) return { text: pattern.slice(0, -1), side: 'after' };
  return { text: pattern, side: 'none' };
}

function emitCiWhere(w: ParsedWhereCond, version: 'ci3' | 'ci4'): string {
  const isOr = w.connector === 'OR';
  const k = w.kind;
  const whereFn = isOr ? (version === 'ci3' ? 'or_where' : 'orWhere') : 'where';

  if (k.type === 'null') {
    const expr = `${k.col} IS ${k.not ? 'NOT ' : ''}NULL`;
    return `->${whereFn}('${escapePhpSingleQuote(expr)}', null, false)`;
  }
  if (k.type === 'in') {
    const fn = k.not
      ? isOr
        ? version === 'ci3'
          ? 'or_where_not_in'
          : 'orWhereNotIn'
        : version === 'ci3'
          ? 'where_not_in'
          : 'whereNotIn'
      : isOr
        ? version === 'ci3'
          ? 'or_where_in'
          : 'orWhereIn'
        : version === 'ci3'
          ? 'where_in'
          : 'whereIn';
    const arr = k.values.map((v) => formatPhpValue(v, 'ci')).join(', ');
    return `->${fn}('${escapePhpSingleQuote(k.col)}', [${arr}])`;
  }
  if (k.type === 'like') {
    const fn = k.not
      ? isOr
        ? version === 'ci3'
          ? 'or_not_like'
          : 'orNotLike'
        : version === 'ci3'
          ? 'not_like'
          : 'notLike'
      : isOr
        ? version === 'ci3'
          ? 'or_like'
          : 'orLike'
        : 'like';
    const parsed = parseLikeSide(k.pattern);
    return `->${fn}('${escapePhpSingleQuote(k.col)}', '${escapePhpSingleQuote(parsed.text)}', '${parsed.side}')`;
  }
  if (k.type === 'cmp') {
    const key = k.op === '=' ? k.col : `${k.col} ${k.op}`;
    return `->${whereFn}('${escapePhpSingleQuote(key)}', ${formatPhpValue(k.val, 'ci')})`;
  }
  return `->${whereFn}('${escapePhpSingleQuote(w.raw)}', null, false)`;
}

function buildCodeIgniterCode(cleanSql: string, version: 'ci3' | 'ci4'): string {
  const sel = tryParseSelectQuery(cleanSql);
  if (sel) {
    const tbl = sel.from.alias ? `${sel.from.table} ${sel.from.alias}` : sel.from.table;
    const lines: string[] =
      version === 'ci3'
        ? ['$rows = $this->db']
        : [`$rows = $db->table('${escapePhpSingleQuote(tbl)}')`];

    if (sel.distinct) {
      lines.push('    ->distinct()');
    }

    const isStarOnly = sel.columns.length === 1 && sel.columns[0].trim() === '*';
    if (!isStarOnly && sel.columns.length > 0) {
      const selectText = sel.columns.map(stripIdentifierQuotes).join(', ');
      const needsNoEscape = sel.columns.some((c) => !isSimpleColumnSelect(c));
      lines.push(
        needsNoEscape
          ? `    ->select('${escapePhpSingleQuote(selectText)}', false)`
          : `    ->select('${escapePhpSingleQuote(selectText)}')`
      );
    }

    if (version === 'ci3') {
      lines.push(`    ->from('${escapePhpSingleQuote(tbl)}')`);
    }

    for (const j of sel.joins) {
      const jTbl = j.target.alias ? `${j.target.table} ${j.target.alias}` : j.target.table;
      if (j.kind === 'inner') {
        lines.push(
          `    ->join('${escapePhpSingleQuote(jTbl)}', '${escapePhpSingleQuote(j.onRaw)}')`
        );
      } else {
        lines.push(
          `    ->join('${escapePhpSingleQuote(jTbl)}', '${escapePhpSingleQuote(j.onRaw)}', '${j.kind}')`
        );
      }
    }

    for (const w of sel.wheres) {
      lines.push(`    ${emitCiWhere(w, version)}`);
    }

    if (sel.groupBy.length > 0) {
      const gFn = version === 'ci3' ? 'group_by' : 'groupBy';
      const gArgs = sel.groupBy.map((g) => `'${escapePhpSingleQuote(g)}'`).join(', ');
      lines.push(`    ->${gFn}([${gArgs}])`);
    }
    if (sel.havingRaw) {
      lines.push(`    ->having('${escapePhpSingleQuote(sel.havingRaw)}', null, false)`);
    }
    for (const o of sel.orderBy) {
      const oFn = version === 'ci3' ? 'order_by' : 'orderBy';
      lines.push(`    ->${oFn}('${escapePhpSingleQuote(o.col)}', '${o.dir}')`);
    }

    if (version === 'ci3') {
      if (sel.limit !== null) {
        lines.push(
          sel.offset !== null
            ? `    ->limit(${sel.limit}, ${sel.offset})`
            : `    ->limit(${sel.limit})`
        );
      }
      lines.push('    ->get()');
      lines.push('    ->result_array();');
    } else {
      if (sel.limit !== null) {
        lines.push(
          sel.offset !== null
            ? `    ->get(${sel.limit}, ${sel.offset})`
            : `    ->get(${sel.limit})`
        );
      } else {
        lines.push('    ->get()');
      }
      lines.push('    ->getResultArray();');
    }

    return lines.join('\n');
  }

  const ins = tryParseInsertQuery(cleanSql);
  if (ins) {
    const formatRow = (row: ParsedLiteral[]): string => {
      const entries = ins.columns
        .map((col, idx) => `    '${escapePhpSingleQuote(col)}' => ${formatPhpValue(row[idx], 'ci')},`)
        .join('\n');
      return `[\n${entries}\n]`;
    };
    if (version === 'ci3') {
      if (ins.rows.length === 1) {
        return `$this->db->insert('${escapePhpSingleQuote(ins.table)}', ${formatRow(ins.rows[0])});`;
      }
      const batch = `[\n${ins.rows.map((r) => `  ${formatRow(r).replace(/\n/g, '\n  ')}`).join(',\n')}\n]`;
      return `$this->db->insert_batch('${escapePhpSingleQuote(ins.table)}', ${batch});`;
    }
    if (ins.rows.length === 1) {
      return `$db->table('${escapePhpSingleQuote(ins.table)}')->insert(${formatRow(ins.rows[0])});`;
    }
    const batch = `[\n${ins.rows.map((r) => `  ${formatRow(r).replace(/\n/g, '\n  ')}`).join(',\n')}\n]`;
    return `$db->table('${escapePhpSingleQuote(ins.table)}')->insertBatch(${batch});`;
  }

  const upd = tryParseUpdateQuery(cleanSql);
  if (upd) {
    const patchLines = upd.assignments
      .map((a) => `        '${escapePhpSingleQuote(a.col)}' => ${formatPhpValue(a.val, 'ci')},`)
      .join('\n');
    if (version === 'ci3') {
      const lines = ['$this->db'];
      for (const w of upd.wheres) lines.push(`    ${emitCiWhere(w, 'ci3')}`);
      lines.push(`    ->update('${escapePhpSingleQuote(upd.table)}', [\n${patchLines}\n    ]);`);
      return lines.join('\n');
    }
    const lines = [`$db->table('${escapePhpSingleQuote(upd.table)}')`];
    for (const w of upd.wheres) lines.push(`    ${emitCiWhere(w, 'ci4')}`);
    lines.push(`    ->update([\n${patchLines}\n    ]);`);
    return lines.join('\n');
  }

  const del = tryParseDeleteQuery(cleanSql);
  if (del) {
    if (version === 'ci3') {
      const lines = ['$this->db'];
      for (const w of del.wheres) lines.push(`    ${emitCiWhere(w, 'ci3')}`);
      lines.push(`    ->delete('${escapePhpSingleQuote(del.table)}');`);
      return lines.join('\n');
    }
    const lines = [`$db->table('${escapePhpSingleQuote(del.table)}')`];
    for (const w of del.wheres) lines.push(`    ${emitCiWhere(w, 'ci4')}`);
    lines.push('    ->delete();');
    return lines.join('\n');
  }

  return version === 'ci3'
    ? `$rows = $this->db->query(<<<'SQL'\n${cleanSql.trim()}\nSQL)->result_array();`
    : `$rows = $db->query(<<<'SQL'\n${cleanSql.trim()}\nSQL)->getResultArray();`;
}

function emitKnexWhere(w: ParsedWhereCond): string {
  const isOr = w.connector === 'OR';
  const k = w.kind;
  if (k.type === 'null') {
    const fn = k.not ? (isOr ? 'orWhereNotNull' : 'whereNotNull') : isOr ? 'orWhereNull' : 'whereNull';
    return `.${fn}('${escapeJsSingleQuote(k.col)}')`;
  }
  if (k.type === 'in') {
    const fn = k.not ? (isOr ? 'orWhereNotIn' : 'whereNotIn') : isOr ? 'orWhereIn' : 'whereIn';
    const arr = k.values.map(formatJsValue).join(', ');
    return `.${fn}('${escapeJsSingleQuote(k.col)}', [${arr}])`;
  }
  if (k.type === 'between') {
    const fn = k.not
      ? isOr
        ? 'orWhereNotBetween'
        : 'whereNotBetween'
      : isOr
        ? 'orWhereBetween'
        : 'whereBetween';
    return `.${fn}('${escapeJsSingleQuote(k.col)}', [${formatJsValue(k.low)}, ${formatJsValue(k.high)}])`;
  }
  if (k.type === 'like') {
    const fn = isOr ? 'orWhere' : 'where';
    const op = k.not ? 'not like' : 'like';
    return `.${fn}('${escapeJsSingleQuote(k.col)}', '${op}', '${escapeJsSingleQuote(k.pattern)}')`;
  }
  if (k.type === 'cmp') {
    const fn = isOr ? 'orWhere' : 'where';
    if (k.op === '=') {
      return `.${fn}('${escapeJsSingleQuote(k.col)}', ${formatJsValue(k.val)})`;
    }
    return `.${fn}('${escapeJsSingleQuote(k.col)}', '${k.op}', ${formatJsValue(k.val)})`;
  }
  const fn = isOr ? 'orWhereRaw' : 'whereRaw';
  return `.${fn}('${escapeJsSingleQuote(w.raw)}')`;
}

function buildKnexCode(cleanSql: string): string {
  const sel = tryParseSelectQuery(cleanSql);
  if (sel) {
    const tblArg = sel.from.alias
      ? `{ ${sel.from.alias}: '${escapeJsSingleQuote(sel.from.table)}' }`
      : `'${escapeJsSingleQuote(sel.from.table)}'`;
    const lines = [`const rows = await db(${tblArg})`];

    if (sel.distinct) lines.push('  .distinct()');

    const isStarOnly = sel.columns.length === 1 && sel.columns[0].trim() === '*';
    if (!isStarOnly && sel.columns.length > 0) {
      const colArgs = sel.columns.map((c) => {
        if (isSimpleColumnSelect(c)) {
          const normalized = stripIdentifierQuotes(c).replace(/\s+AS\s+/i, ' as ');
          return `'${escapeJsSingleQuote(normalized)}'`;
        }
        return `db.raw('${escapeJsSingleQuote(stripIdentifierQuotes(c))}')`;
      });
      lines.push(`  .select(${colArgs.join(', ')})`);
    }

    for (const j of sel.joins) {
      const jArg = j.target.alias
        ? `{ ${j.target.alias}: '${escapeJsSingleQuote(j.target.table)}' }`
        : `'${escapeJsSingleQuote(j.target.table)}'`;
      const fn =
        j.kind === 'left'
          ? 'leftJoin'
          : j.kind === 'right'
            ? 'rightJoin'
            : j.kind === 'cross'
              ? 'crossJoin'
              : 'join';
      if (j.kind === 'cross') {
        lines.push(`  .crossJoin(${jArg})`);
      } else if (j.simpleEq && j.simpleEq.op === '=') {
        lines.push(
          `  .${fn}(${jArg}, '${escapeJsSingleQuote(j.simpleEq.left)}', '${escapeJsSingleQuote(j.simpleEq.right)}')`
        );
      } else {
        lines.push(`  .${fn}(${jArg}, db.raw('${escapeJsSingleQuote(j.onRaw)}'))`);
      }
    }

    for (const w of sel.wheres) {
      lines.push(`  ${emitKnexWhere(w)}`);
    }
    if (sel.groupBy.length > 0) {
      lines.push(
        `  .groupBy(${sel.groupBy.map((g) => `'${escapeJsSingleQuote(g)}'`).join(', ')})`
      );
    }
    if (sel.havingRaw) {
      lines.push(`  .havingRaw('${escapeJsSingleQuote(sel.havingRaw)}')`);
    }
    for (const o of sel.orderBy) {
      lines.push(`  .orderBy('${escapeJsSingleQuote(o.col)}', '${o.dir.toLowerCase()}')`);
    }
    if (sel.offset !== null) lines.push(`  .offset(${sel.offset})`);
    if (sel.limit !== null) lines.push(`  .limit(${sel.limit})`);

    lines[lines.length - 1] = `${lines[lines.length - 1]};`;
    return lines.join('\n');
  }

  const ins = tryParseInsertQuery(cleanSql);
  if (ins) {
    const formatObj = (row: ParsedLiteral[]): string =>
      `{ ${ins.columns
        .map((c, idx) => `${c}: ${formatJsValue(row[idx])}`)
        .join(', ')} }`;
    const arg =
      ins.rows.length === 1
        ? formatObj(ins.rows[0])
        : `[\n  ${ins.rows.map(formatObj).join(',\n  ')}\n]`;
    return `await db('${escapeJsSingleQuote(ins.table)}').insert(${arg});`;
  }

  const upd = tryParseUpdateQuery(cleanSql);
  if (upd) {
    const lines = [`await db('${escapeJsSingleQuote(upd.table)}')`];
    for (const w of upd.wheres) lines.push(`  ${emitKnexWhere(w)}`);
    const patch = upd.assignments
      .map((a) => `  ${a.col}: ${formatJsValue(a.val)},`)
      .join('\n');
    lines.push(`  .update({\n${patch}\n  });`);
    return lines.join('\n');
  }

  const del = tryParseDeleteQuery(cleanSql);
  if (del) {
    const lines = [`await db('${escapeJsSingleQuote(del.table)}')`];
    for (const w of del.wheres) lines.push(`  ${emitKnexWhere(w)}`);
    lines.push('  .del();');
    return lines.join('\n');
  }

  return `const result = await db.raw(\`\n${cleanSql.trim().replace(/`/g, '\\`')}\n\`);`;
}

function parameterizeSqlForPdo(sqlText: string): {
  sql: string;
  params: Array<string | number>;
} {
  const params: Array<string | number> = [];
  let out = '';
  let i = 0;
  let afterKeywordAllowingPlaceholder = false;

  while (i < sqlText.length) {
    const ch = sqlText[i];

    // String literal -> '?'
    if (ch === "'" || (ch.toUpperCase() === 'N' && sqlText[i + 1] === "'")) {
      const startOffset = ch === "'" ? 1 : 2;
      i += startOffset;
      let val = '';
      while (i < sqlText.length) {
        if (sqlText[i] === "'") {
          if (sqlText[i + 1] === "'") {
            val += "'";
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          val += sqlText[i];
          i++;
        }
      }
      params.push(`'${escapePhpSingleQuote(val)}'`);
      out += '?';
      continue;
    }

    // Quoted identifiers stay intact
    if (ch === '[' || ch === '"' || ch === '`') {
      const close = ch === '[' ? ']' : ch;
      out += ch;
      i++;
      while (i < sqlText.length) {
        out += sqlText[i];
        if (sqlText[i] === close) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Words (don't parameterize TOP N or LIMIT N numbers immediately after TOP/LIMIT/OFFSET/FETCH)
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < sqlText.length && /[A-Za-z0-9_$#]/.test(sqlText[i])) i++;
      const word = sqlText.slice(start, i);
      const up = word.toUpperCase();
      if (['TOP', 'LIMIT', 'OFFSET', 'NEXT', 'FIRST'].includes(up)) {
        afterKeywordAllowingPlaceholder = false;
      } else if (['WHERE', 'AND', 'OR', 'SET', 'VALUES', 'IN', 'BETWEEN', 'HAVING'].includes(up)) {
        afterKeywordAllowingPlaceholder = true;
      }
      out += word;
      continue;
    }

    if (['=', '<', '>', ',', '('].includes(ch)) {
      out += ch;
      i++;
      continue;
    }

    // Numeric literal inside predicate/assignment
    if (
      afterKeywordAllowingPlaceholder &&
      ( /\d/.test(ch) || (ch === '-' && /\d/.test(sqlText[i + 1] ?? '')) )
    ) {
      const prevChar = out[out.length - 1] ?? ' ';
      if (!/[A-Za-z0-9_.]/.test(prevChar)) {
        const start = i;
        if (sqlText[i] === '-') i++;
        while (i < sqlText.length && /[\d.]/.test(sqlText[i])) i++;
        const numRaw = sqlText.slice(start, i);
        if (/^-?\d+(?:\.\d+)?$/.test(numRaw)) {
          params.push(Number(numRaw));
          out += '?';
          continue;
        }
        out += numRaw;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return { sql: out.replace(/;+\s*$/, '').trim(), params };
}

function buildPdoCode(cleanSql: string): string {
  const { sql, params } = parameterizeSqlForPdo(cleanSql);
  const isSelect = /^\s*(?:SELECT|WITH)\b/i.test(sql);
  const lines = [
    `$stmt = $pdo->prepare(<<<'SQL'`,
    sql,
    `SQL);`,
    params.length > 0 ? `$stmt->execute([${params.join(', ')}]);` : '$stmt->execute();',
  ];
  if (isSelect) {
    lines.push('$rows = $stmt->fetchAll(PDO::FETCH_ASSOC);');
  }
  return lines.join('\n');
}

function buildPrismaCode(cleanSql: string): string {
  const trimmed = cleanSql.replace(/;+\s*$/, '').trim().replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
  const isSelect = /^\s*(?:SELECT|WITH)\b/i.test(trimmed);
  const fn = isSelect ? '$queryRaw' : '$executeRaw';
  return `const result = await prisma.${fn}\`\n${trimmed}\n\`;`;
}

export function convertSqlToCode(rawSql: string, target: SqlCodeTarget): string {
  if (target === 'oneline') {
    return stripSqlCommentsAndMinify(rawSql, true);
  }
  const cleanSql = stripSqlCommentsAndMinify(rawSql, false);
  if (!cleanSql) return '';

  switch (target) {
    case 'laravel':
      return buildLaravelCode(cleanSql);
    case 'ci3':
      return buildCodeIgniterCode(cleanSql, 'ci3');
    case 'ci4':
      return buildCodeIgniterCode(cleanSql, 'ci4');
    case 'knex':
      return buildKnexCode(cleanSql);
    case 'pdo':
      return buildPdoCode(cleanSql);
    case 'prisma':
      return buildPrismaCode(cleanSql);
  }
}

export function uppercaseSqlKeywords(sqlText: string): string {
  let out = '';
  let i = 0;

  while (i < sqlText.length) {
    const ch = sqlText[i];
    const next = sqlText[i + 1];

    // Line comment
    if (ch === '-' && next === '-') {
      const start = i;
      while (i < sqlText.length && sqlText[i] !== '\n') i++;
      out += sqlText.slice(start, i);
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < sqlText.length && !(sqlText[i] === '*' && sqlText[i + 1] === '/')) i++;
      i = Math.min(sqlText.length, i + 2);
      out += sqlText.slice(start, i);
      continue;
    }

    // String or quoted identifier
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      const start = i;
      i++;
      while (i < sqlText.length) {
        if (sqlText[i] === close) {
          if (sqlText[i + 1] === close) {
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      out += sqlText.slice(start, i);
      continue;
    }

    // Unquoted word
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < sqlText.length && /[A-Za-z0-9_$#]/.test(sqlText[i])) i++;
      const word = sqlText.slice(start, i);
      const prevChar = start > 0 ? sqlText[start - 1] : '';
      // Do not uppercase column/table names right after '.' (e.g. u.role or dbo.table)
      if (prevChar !== '.' && SQL_KEYWORDS.has(word.toUpperCase())) {
        out += word.toUpperCase();
      } else {
        out += word;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

export function toggleSqlLineComments(sqlBlock: string): string {
  const lines = sqlBlock.split('\n');
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length === 0) return sqlBlock;

  const allCommented = nonEmpty.every((l) => /^\s*--/.test(l));
  if (allCommented) {
    return lines.map((l) => l.replace(/^(\s*)--\s?/, '$1')).join('\n');
  }
  return lines.map((l) => (l.trim().length > 0 ? `-- ${l}` : l)).join('\n');
}

export function wrapSqlAsCountQuery(rawSql: string): string {
  const stripped = stripSqlCommentsAndMinify(rawSql, false).replace(/;+\s*$/, '').trim();
  if (!stripped) return '';

  // Strip top-level trailing ORDER BY (when no TOP/LIMIT/OFFSET) so SQL Server allows subquery wrapping
  const words = scanTopLevelWords(stripped);
  let inner = stripped;
  const hasTopOrLimit = words.some((w) =>
    ['TOP', 'LIMIT', 'OFFSET', 'FETCH'].includes(w.upper)
  );
  if (!hasTopOrLimit) {
    for (let i = words.length - 2; i >= 0; i--) {
      if (words[i].upper === 'ORDER' && words[i + 1]?.upper === 'BY') {
        inner = stripped.slice(0, words[i].index).trim();
        break;
      }
    }
  }

  return `SELECT COUNT(*) AS total_rows\nFROM (\n  ${inner.replace(/\n/g, '\n  ')}\n) AS _dbvolt_cnt;`;
}
