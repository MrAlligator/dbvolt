import { buildDataMutationStatements } from './sql-mutations';
import type { CellValue, ColumnMeta, DbDialect } from './types';

export interface EditableTableTarget {
  id: string;
  database: string;
  schema: string;
  table: string;
  alias: string | null;
  isPrimaryFrom: boolean;
  isOuterJoined: boolean;
  readOnlyReason?: 'view';
}

export interface ResultColumnLineage {
  colIdx: number;
  resultName: string;
  targetId: string | null;
  dbColumnName: string | null;
  readOnlyReason?: 'expression' | 'ambiguous' | 'computed' | 'non_target' | 'view';
}

export interface QueryEditAnalysis {
  canEdit: boolean;
  queryReadOnlyReason?:
    | 'non_select'
    | 'group_by'
    | 'distinct'
    | 'set_op'
    | 'derived_table';
  targets: EditableTableTarget[];
  columns: ResultColumnLineage[];
}

interface TopWord {
  word: string;
  upper: string;
  index: number;
  end: number;
}

function stripSqlCommentsKeepStrings(sqlText: string): string {
  let out = '';
  let i = 0;
  while (i < sqlText.length) {
    const ch = sqlText[i];
    const next = sqlText[i + 1];
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < sqlText.length && sqlText[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < sqlText.length && !(sqlText[i] === '*' && sqlText[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      out += ch;
      i++;
      while (i < sqlText.length) {
        const c = sqlText[i];
        out += c;
        i++;
        if (c === close) {
          if (sqlText[i] === close) {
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
  return out.trim();
}

function unquotePart(raw: string): string {
  const p = raw.trim();
  if (
    (p.startsWith('[') && p.endsWith(']')) ||
    (p.startsWith('"') && p.endsWith('"')) ||
    (p.startsWith('`') && p.endsWith('`'))
  ) {
    return p.slice(1, -1);
  }
  return p;
}

function splitQualifiedPath(raw: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let i = 0;
  const s = raw.trim();
  while (i < s.length) {
    const ch = s[i];
    if (ch === '[' || ch === '"' || ch === '`') {
      const close = ch === '[' ? ']' : ch;
      cur += ch;
      i++;
      while (i < s.length) {
        cur += s[i];
        if (s[i] === close) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '.') {
      parts.push(unquotePart(cur));
      cur = '';
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur.trim()) {
    parts.push(unquotePart(cur));
  }
  return parts;
}

function scanTopWords(sql: string): TopWord[] {
  const words: TopWord[] = [];
  let depth = 0;
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      i++;
      while (i < sql.length) {
        if (sql[i] === close) {
          if (sql[i + 1] === close) i += 2;
          else {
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
      words.push({ word, upper: word.toUpperCase(), index: start, end: i });
      continue;
    }
    i++;
  }
  return words;
}

function splitTopLevelCommas(input: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      i++;
      while (i < input.length) {
        if (input[i] === close) {
          if (input[i + 1] === close) i += 2;
          else {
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
      items.push(input.slice(start, i).trim());
      start = i + 1;
    }
    i++;
  }
  const tail = input.slice(start).trim();
  if (tail) items.push(tail);
  return items;
}

function defaultSchemaForDialect(dialect: DbDialect, activeDatabase: string): string {
  if (dialect === 'mssql') return 'dbo';
  if (dialect === 'postgres') return 'public';
  if (dialect === 'sqlite') return 'main';
  return activeDatabase;
}

function parseTableClauseTarget(
  rawRef: string,
  dialect: DbDialect,
  activeDatabase: string,
  isPrimaryFrom: boolean,
  isOuterJoined: boolean
): EditableTableTarget | null {
  // Strip SQL Server table hints like WITH (NOLOCK)
  const withoutHints = rawRef.replace(/\s+WITH\s*\([^)]*\)\s*$/i, '').trim();
  if (!withoutHints || withoutHints.startsWith('(')) {
    return null;
  }

  let pathText = withoutHints;
  let alias: string | null = null;

  const words = scanTopWords(withoutHints);
  const asWord = words.find((w) => w.upper === 'AS');
  if (asWord) {
    pathText = withoutHints.slice(0, asWord.index).trim();
    alias = unquotePart(withoutHints.slice(asWord.end).trim()) || null;
  } else {
    // Split tokens outside quotes/brackets
    const tokens: string[] = [];
    let cur = '';
    let i = 0;
    while (i < withoutHints.length) {
      const ch = withoutHints[i];
      if (ch === '[' || ch === '"' || ch === '`') {
        const close = ch === '[' ? ']' : ch;
        cur += ch;
        i++;
        while (i < withoutHints.length) {
          cur += withoutHints[i];
          if (withoutHints[i] === close) {
            i++;
            break;
          }
          i++;
        }
        continue;
      }
      if (/\s/.test(ch)) {
        if (cur) {
          tokens.push(cur);
          cur = '';
        }
        i++;
        continue;
      }
      cur += ch;
      i++;
    }
    if (cur) tokens.push(cur);

    if (tokens.length >= 2) {
      pathText = tokens[0];
      const candAlias = unquotePart(tokens[1]);
      if (!/^(ON|WHERE|ORDER|GROUP|HAVING|LIMIT|OFFSET|FETCH|INNER|LEFT|RIGHT|FULL|CROSS|JOIN)$/i.test(candAlias)) {
        alias = candAlias;
      }
    }
  }

  const parts = splitQualifiedPath(pathText).filter((p) => p !== '');
  if (parts.length === 0 || parts.length > 3) {
    return null;
  }

  let database = activeDatabase;
  let schema = defaultSchemaForDialect(dialect, activeDatabase);
  let table = parts[parts.length - 1];

  if (parts.length === 3) {
    database = parts[0] || activeDatabase;
    schema = parts[1] || schema;
    table = parts[2];
  } else if (parts.length === 2) {
    if (dialect === 'mysql') {
      database = parts[0] || activeDatabase;
      schema = database;
      table = parts[1];
    } else if (dialect === 'sqlite') {
      schema = parts[0] || 'main';
      table = parts[1];
    } else {
      schema = parts[0] || schema;
      table = parts[1];
    }
  }

  const id = `${database ? `${database}.` : ''}${schema}.${table}::${alias ?? table}`;
  return {
    id,
    database,
    schema,
    table,
    alias,
    isPrimaryFrom,
    isOuterJoined,
  };
}

type ParsedProjectionItem =
  | { kind: 'star_all' }
  | { kind: 'star_qualifier'; qualifier: string }
  | { kind: 'column'; qualifier: string | null; dbCol: string; alias: string | null }
  | { kind: 'expression' };

const NILADIC_SQL_KEYWORDS = new Set([
  'NULL',
  'TRUE',
  'FALSE',
  'CURRENT_TIMESTAMP',
  'CURRENT_DATE',
  'CURRENT_TIME',
  'CURRENT_USER',
  'SESSION_USER',
  'SYSTEM_USER',
  'USER',
  'LOCALTIME',
  'LOCALTIMESTAMP',
  'SYSDATE',
  'SYSDATETIME',
  'GETDATE',
]);

function tokenizeTopLevelProjectionAtoms(input: string): string[] {
  const atoms: string[] = [];
  let cur = '';
  let depth = 0;
  let i = 0;
  const s = input.trim();

  while (i < s.length) {
    const ch = s[i];
    if (ch === "'" || ch === '"' || ch === '`' || ch === '[') {
      const close = ch === '[' ? ']' : ch;
      cur += ch;
      i++;
      while (i < s.length) {
        cur += s[i];
        if (s[i] === close) {
          if (s[i + 1] === close) {
            cur += s[i + 1];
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
      cur += ch;
      i++;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      cur += ch;
      i++;
      continue;
    }
    if (depth === 0 && /\s/.test(ch)) {
      if (cur) {
        atoms.push(cur);
        cur = '';
      }
      i++;
      continue;
    }
    cur += ch;
    i++;
  }
  if (cur) atoms.push(cur);
  return atoms;
}

function maskQuotedIdentifiers(raw: string): string {
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === '[' || ch === '"' || ch === '`') {
      const close = ch === '[' ? ']' : ch;
      out += 'Q';
      i++;
      while (i < raw.length) {
        if (raw[i] === close) {
          if (raw[i + 1] === close) i += 2;
          else {
            i++;
            break;
          }
        } else {
          i++;
        }
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function parseProjectionItem(rawItem: string): ParsedProjectionItem {
  const trimmed = rawItem.trim();
  if (trimmed === '*') {
    return { kind: 'star_all' };
  }

  let exprPart = trimmed;
  let alias: string | null = null;

  const atoms = tokenizeTopLevelProjectionAtoms(trimmed);
  if (atoms.length >= 3 && atoms[atoms.length - 2].toUpperCase() === 'AS') {
    alias = unquotePart(atoms[atoms.length - 1]) || null;
    exprPart = atoms.slice(0, -2).join(' ').trim();
  } else if (atoms.length === 2) {
    const lhs = atoms[0];
    const rhsRaw = atoms[1];
    const rhs = unquotePart(rhsRaw);
    const maskedLhs = maskQuotedIdentifiers(lhs);
    if (
      !/[+\-*/=<>|,]$/.test(maskedLhs) &&
      !/^[+\-*/=<>|,]/.test(maskQuotedIdentifiers(rhsRaw)) &&
      !/^(AND|OR|NOT|IS|NULL|ASC|DESC|END)$/i.test(rhs) &&
      !/^(CASE|CAST|DISTINCT|TOP)$/i.test(lhs)
    ) {
      exprPart = lhs;
      alias = rhs;
    }
  }

  if (exprPart.endsWith('.*')) {
    const qParts = splitQualifiedPath(exprPart.slice(0, -2));
    const q = qParts[qParts.length - 1];
    if (q) {
      return { kind: 'star_qualifier', qualifier: q };
    }
  }

  const maskedExpr = maskQuotedIdentifiers(exprPart);
  // Reject function calls, arithmetic, string literals, parens, numeric literals, or remaining whitespace
  if (/[()+\-*/'%]/.test(maskedExpr) || /^\d/.test(maskedExpr) || /\s/.test(maskedExpr)) {
    return { kind: 'expression' };
  }

  const rawSegments: string[] = [];
  let seg = '';
  for (let i = 0; i < exprPart.length; i++) {
    const ch = exprPart[i];
    if (ch === '[' || ch === '"' || ch === '`') {
      const close = ch === '[' ? ']' : ch;
      seg += ch;
      i++;
      while (i < exprPart.length) {
        seg += exprPart[i];
        if (exprPart[i] === close) break;
        i++;
      }
      continue;
    }
    if (ch === '.') {
      rawSegments.push(seg.trim());
      seg = '';
      continue;
    }
    seg += ch;
  }
  if (seg.trim()) rawSegments.push(seg.trim());

  if (rawSegments.length === 1) {
    const rawSingle = rawSegments[0];
    const unquoted = unquotePart(rawSingle);
    const wasQuoted = unquoted !== rawSingle;
    if (!wasQuoted && NILADIC_SQL_KEYWORDS.has(unquoted.toUpperCase())) {
      return { kind: 'expression' };
    }
    return { kind: 'column', qualifier: null, dbCol: unquoted, alias };
  }
  if (rawSegments.length >= 2) {
    return {
      kind: 'column',
      qualifier: unquotePart(rawSegments[rawSegments.length - 2]),
      dbCol: unquotePart(rawSegments[rawSegments.length - 1]),
      alias,
    };
  }

  return { kind: 'expression' };
}

export function analyzeEditableQueryTargets(args: {
  sql: string;
  dialect: DbDialect;
  activeDatabase: string;
  resultColumns: ColumnMeta[];
  catalogColumnsByTargetId?: Record<string, ColumnMeta[]>;
  viewTargetIds?: Set<string>;
}): QueryEditAnalysis {
  const {
    dialect,
    activeDatabase,
    resultColumns,
    catalogColumnsByTargetId = {},
    viewTargetIds,
  } = args;

  const emptyCols = (reason: ResultColumnLineage['readOnlyReason']): ResultColumnLineage[] =>
    resultColumns.map((rc, idx) => ({
      colIdx: idx,
      resultName: rc.name,
      targetId: null,
      dbColumnName: null,
      readOnlyReason: reason,
    }));

  const cleaned = stripSqlCommentsKeepStrings(args.sql).replace(/;+\s*$/, '').trim();
  const words = scanTopWords(cleaned);
  if (words.length === 0) {
    return {
      canEdit: false,
      queryReadOnlyReason: 'non_select',
      targets: [],
      columns: emptyCols('expression'),
    };
  }

  // CTEs (`WITH cte AS (...) SELECT ...`) are derived queries -> mark read-only per Spec §2 Goal 4
  if (words[0].upper === 'WITH') {
    return {
      canEdit: false,
      queryReadOnlyReason: 'derived_table',
      targets: [],
      columns: emptyCols('expression'),
    };
  }

  if (words[0].upper !== 'SELECT') {
    return {
      canEdit: false,
      queryReadOnlyReason: 'non_select',
      targets: [],
      columns: emptyCols('expression'),
    };
  }

  const selectTok = words[0];
  const postSelectWords = words.slice(1);

  if (
    postSelectWords.some((w) =>
      ['UNION', 'INTERSECT', 'EXCEPT'].includes(w.upper)
    )
  ) {
    return {
      canEdit: false,
      queryReadOnlyReason: 'set_op',
      targets: [],
      columns: emptyCols('expression'),
    };
  }

  if (
    postSelectWords.some(
      (w, idx) =>
        (w.upper === 'GROUP' && postSelectWords[idx + 1]?.upper === 'BY') ||
        w.upper === 'HAVING'
    )
  ) {
    return {
      canEdit: false,
      queryReadOnlyReason: 'group_by',
      targets: [],
      columns: emptyCols('expression'),
    };
  }

  const fromTok = postSelectWords.find((w) => w.upper === 'FROM');
  if (!fromTok) {
    return {
      canEdit: false,
      queryReadOnlyReason: 'non_select',
      targets: [],
      columns: emptyCols('expression'),
    };
  }

  let selectHeader = cleaned.slice(selectTok.end, fromTok.index).trim();
  if (/^DISTINCT\b/i.test(selectHeader)) {
    return {
      canEdit: false,
      queryReadOnlyReason: 'distinct',
      targets: [],
      columns: emptyCols('expression'),
    };
  }
  const topMatch = selectHeader.match(/^TOP\s*\(?\s*\d+\s*\)?(?:\s+PERCENT)?\s+/i);
  if (topMatch) {
    selectHeader = selectHeader.slice(topMatch[0].length).trim();
  }

  // Locate FROM and JOIN clauses before WHERE / ORDER / LIMIT / OFFSET / FETCH
  interface TableMark {
    kind: 'FROM' | 'JOIN';
    outer: boolean;
    startIdx: number;
    bodyStartIdx: number;
  }

  const marks: TableMark[] = [
    { kind: 'FROM', outer: false, startIdx: fromTok.index, bodyStartIdx: fromTok.end },
  ];
  let clauseEndIdx = cleaned.length;

  for (let i = 0; i < postSelectWords.length; i++) {
    const w = postSelectWords[i];
    if (w.index <= fromTok.index) continue;

    if (['WHERE', 'ORDER', 'LIMIT', 'OFFSET', 'FETCH', 'FOR'].includes(w.upper)) {
      clauseEndIdx = w.index;
      break;
    }

    if (w.upper === 'JOIN') {
      let startIdx = w.index;
      let outer = false;
      const p1 = postSelectWords[i - 1];
      const p2 = postSelectWords[i - 2];
      if (p1 && p1.upper === 'OUTER' && p2 && ['LEFT', 'RIGHT', 'FULL'].includes(p2.upper)) {
        outer = true;
        startIdx = p2.index;
      } else if (p1 && ['LEFT', 'RIGHT', 'FULL', 'INNER', 'CROSS'].includes(p1.upper)) {
        outer = ['LEFT', 'RIGHT', 'FULL'].includes(p1.upper);
        startIdx = p1.index;
      }
      marks.push({ kind: 'JOIN', outer, startIdx, bodyStartIdx: w.end });
    }
  }

  const targets: EditableTableTarget[] = [];
  for (let m = 0; m < marks.length; m++) {
    const cur = marks[m];
    const nextStart = m + 1 < marks.length ? marks[m + 1].startIdx : clauseEndIdx;
    const rawBody = cleaned.slice(cur.bodyStartIdx, nextStart).trim();
    const bodyWords = scanTopWords(rawBody);
    const onWord = bodyWords.find((bw) => bw.upper === 'ON' || bw.upper === 'USING');
    const refText = onWord ? rawBody.slice(0, onWord.index).trim() : rawBody;

    // Support comma-separated tables (e.g. `FROM users u, user_role ur`) as inner-joined targets
    const commaRefs = splitTopLevelCommas(refText);
    for (let cIdx = 0; cIdx < commaRefs.length; cIdx++) {
      const parsedTarget = parseTableClauseTarget(
        commaRefs[cIdx],
        dialect,
        activeDatabase,
        cur.kind === 'FROM' && cIdx === 0,
        cur.outer && cIdx === 0
      );
      if (!parsedTarget) {
        return {
          canEdit: false,
          queryReadOnlyReason: 'derived_table',
          targets: [],
          columns: emptyCols('expression'),
        };
      }
      if (viewTargetIds?.has(parsedTarget.id)) {
        parsedTarget.readOnlyReason = 'view';
      }
      targets.push(parsedTarget);
    }
  }

  const findTargetByQualifier = (qual: string): EditableTableTarget | null => {
    const lower = qual.toLowerCase();
    return (
      targets.find((t) => t.alias?.toLowerCase() === lower) ??
      targets.find((t) => t.table.toLowerCase() === lower) ??
      null
    );
  };

  const projItems = splitTopLevelCommas(selectHeader).map(parseProjectionItem);

  // Expand projections to align 1-to-1 with resultColumns
  const expandedSpecs: Array<{
    target: EditableTableTarget | null;
    dbCol: string | null;
    reason?: ResultColumnLineage['readOnlyReason'];
  }> = [];
  let hasUnresolvedWildcard = false;

  for (const item of projItems) {
    if (item.kind === 'star_all') {
      if (targets.length === 1) {
        const t0 = targets[0];
        const cat = catalogColumnsByTargetId[t0.id];
        if (cat && cat.length > 0) {
          for (const c of cat) {
            expandedSpecs.push({
              target: t0,
              dbCol: c.name,
              reason: c.isComputed ? 'computed' : t0.readOnlyReason,
            });
          }
        } else if (projItems.length === 1) {
          // Pure `SELECT * FROM single_table` before catalog finishes loading: safe 1-to-1
          for (const rc of resultColumns) {
            expandedSpecs.push({
              target: t0,
              dbCol: rc.name,
              reason: rc.isComputed ? 'computed' : t0.readOnlyReason,
            });
          }
        } else {
          hasUnresolvedWildcard = true;
        }
      } else {
        const allCatsLoaded = targets.every(
          (t) => (catalogColumnsByTargetId[t.id]?.length ?? 0) > 0
        );
        if (allCatsLoaded) {
          for (const t of targets) {
            for (const c of catalogColumnsByTargetId[t.id] ?? []) {
              expandedSpecs.push({
                target: t,
                dbCol: c.name,
                reason: c.isComputed ? 'computed' : t.readOnlyReason,
              });
            }
          }
        } else {
          hasUnresolvedWildcard = true;
        }
      }
    } else if (item.kind === 'star_qualifier') {
      const t = findTargetByQualifier(item.qualifier);
      const cat = t ? catalogColumnsByTargetId[t.id] : undefined;
      if (t && cat && cat.length > 0) {
        for (const c of cat) {
          expandedSpecs.push({
            target: t,
            dbCol: c.name,
            reason: c.isComputed ? 'computed' : t.readOnlyReason,
          });
        }
      } else if (t && targets.length === 1 && projItems.length === 1) {
        for (const rc of resultColumns) {
          expandedSpecs.push({
            target: t,
            dbCol: rc.name,
            reason: rc.isComputed ? 'computed' : t.readOnlyReason,
          });
        }
      } else {
        hasUnresolvedWildcard = true;
      }
    } else if (item.kind === 'column') {
      if (item.qualifier) {
        const t = findTargetByQualifier(item.qualifier);
        if (!t) {
          expandedSpecs.push({ target: null, dbCol: null, reason: 'ambiguous' });
        } else {
          const catList = catalogColumnsByTargetId[t.id];
          const catCol = catList?.find(
            (c) => c.name.toLowerCase() === item.dbCol.toLowerCase()
          );
          if (catList && catList.length > 0 && !catCol) {
            expandedSpecs.push({ target: null, dbCol: null, reason: 'expression' });
          } else {
            expandedSpecs.push({
              target: t,
              dbCol: catCol?.name ?? item.dbCol,
              reason: catCol?.isComputed ? 'computed' : t.readOnlyReason,
            });
          }
        }
      } else if (targets.length === 1) {
        const t0 = targets[0];
        const catList = catalogColumnsByTargetId[t0.id];
        const catCol = catList?.find(
          (c) => c.name.toLowerCase() === item.dbCol.toLowerCase()
        );
        if (catList && catList.length > 0 && !catCol) {
          expandedSpecs.push({ target: null, dbCol: null, reason: 'expression' });
        } else {
          expandedSpecs.push({
            target: t0,
            dbCol: catCol?.name ?? item.dbCol,
            reason: catCol?.isComputed ? 'computed' : t0.readOnlyReason,
          });
        }
      } else {
        const owners = targets.filter((t) =>
          (catalogColumnsByTargetId[t.id] ?? []).some(
            (c) => c.name.toLowerCase() === item.dbCol.toLowerCase()
          )
        );
        if (owners.length === 1) {
          const owner = owners[0];
          const catCol = (catalogColumnsByTargetId[owner.id] ?? []).find(
            (c) => c.name.toLowerCase() === item.dbCol.toLowerCase()
          );
          expandedSpecs.push({
            target: owner,
            dbCol: catCol?.name ?? item.dbCol,
            reason: catCol?.isComputed ? 'computed' : owner.readOnlyReason,
          });
        } else {
          expandedSpecs.push({ target: null, dbCol: null, reason: 'ambiguous' });
        }
      }
    } else {
      expandedSpecs.push({ target: null, dbCol: null, reason: 'expression' });
    }
  }

  // Safety invariant: never align projections if wildcards are unloaded or column counts diverge
  if (hasUnresolvedWildcard || expandedSpecs.length !== resultColumns.length) {
    return {
      canEdit: targets.some((t) => !t.readOnlyReason),
      targets,
      columns: emptyCols('ambiguous'),
    };
  }

  const columns: ResultColumnLineage[] = resultColumns.map((rc, idx) => {
    const spec = expandedSpecs[idx];
    if (!spec || !spec.target || !spec.dbCol) {
      return {
        colIdx: idx,
        resultName: rc.name,
        targetId: null,
        dbColumnName: null,
        readOnlyReason: spec?.reason ?? 'expression',
      };
    }
    if (spec.reason) {
      return {
        colIdx: idx,
        resultName: rc.name,
        targetId: spec.target.id,
        dbColumnName: spec.dbCol,
        readOnlyReason: spec.reason,
      };
    }
    return {
      colIdx: idx,
      resultName: rc.name,
      targetId: spec.target.id,
      dbColumnName: spec.dbCol,
    };
  });

  const hasEditableTarget = targets.some((t) => !t.readOnlyReason);
  return {
    canEdit: hasEditableTarget,
    targets,
    columns,
  };
}

export function computeRowPkSignature(args: {
  row: CellValue[];
  targetId: string;
  keyDbColumns: string[];
  formalPkMode: boolean;
  columnsLineage: ResultColumnLineage[];
}): { signature: string; keyValues: Record<string, CellValue> } | null {
  const { row, targetId, keyDbColumns, formalPkMode, columnsLineage } = args;
  if (keyDbColumns.length === 0) return null;

  const keyValues: Record<string, CellValue> = {};
  const sigParts: string[] = [];
  let nonNullCount = 0;

  for (const keyCol of keyDbColumns) {
    const lineageHit = columnsLineage.find(
      (cl) =>
        cl.targetId === targetId &&
        cl.dbColumnName?.toLowerCase() === keyCol.toLowerCase()
    );
    if (!lineageHit) {
      return null; // Projected query omitted a required key column
    }
    const val = row[lineageHit.colIdx] ?? null;
    if (val === null || val === undefined) {
      if (formalPkMode) {
        // [Builder Call 1] Formal PK cannot be NULL (e.g. unmatched LEFT JOIN row)
        return null;
      }
      keyValues[keyCol] = null;
      sigParts.push('\u0000NULL');
    } else {
      nonNullCount++;
      keyValues[keyCol] = val;
      sigParts.push(`${typeof val}:${String(val)}`);
    }
  }

  // Even in Virtual Key mode, if EVERY key column is NULL (unmatched outer join), lock read-only!
  if (nonNullCount === 0) {
    return null;
  }

  return {
    signature: sigParts.join('\u0001'),
    keyValues,
  };
}

export function compileResultGridMutations(args: {
  dialect: DbDialect;
  activeDatabase: string;
  target: EditableTableTarget;
  targetCatalogColumns: ColumnMeta[];
  keyDbColumns: string[];
  formalPkMode: boolean;
  stagedUpdatesBySignature: Record<
    string,
    {
      keyValues: Record<string, CellValue>;
      changesByDbCol: Record<string, CellValue>;
    }
  >;
  stagedDeleteSignatures: Record<string, Record<string, CellValue>>;
  stagedInserts: Array<{ valuesByDbCol: Record<string, CellValue | undefined> }>;
}): string[] {
  const {
    dialect,
    activeDatabase,
    target,
    targetCatalogColumns,
    keyDbColumns,
    formalPkMode,
    stagedUpdatesBySignature,
    stagedDeleteSignatures,
    stagedInserts,
  } = args;

  const crossDb =
    target.database &&
    activeDatabase &&
    target.database.toLowerCase() !== activeDatabase.toLowerCase()
      ? target.database
      : undefined;

  const deletes = Object.values(stagedDeleteSignatures).map((kv) => ({
    keyValues: kv,
  }));

  const updates = Object.entries(stagedUpdatesBySignature)
    .filter(([sig, entry]) => !stagedDeleteSignatures[sig] && Object.keys(entry.changesByDbCol).length > 0)
    .map(([, entry]) => ({
      keyValues: entry.keyValues,
      changesByCol: entry.changesByDbCol,
    }));

  const inserts = stagedInserts.map((ins) => ({
    valuesByCol: ins.valuesByDbCol,
  }));

  // Ensure columns list passed to buildDataMutationStatements carries accurate PK flags
  const effectiveCols: ColumnMeta[] =
    targetCatalogColumns.length > 0
      ? targetCatalogColumns.map((c) => ({
          ...c,
          isPrimaryKey: formalPkMode
            ? keyDbColumns.some((k) => k.toLowerCase() === c.name.toLowerCase())
            : false,
        }))
      : keyDbColumns.map((k) => ({
          name: k,
          dataType: 'varchar',
          isPrimaryKey: formalPkMode,
        }));

  // Also ensure any edited column not yet in effectiveCols is included
  const knownLower = new Set(effectiveCols.map((c) => c.name.toLowerCase()));
  for (const upd of updates) {
    for (const colName of Object.keys(upd.changesByCol)) {
      if (!knownLower.has(colName.toLowerCase())) {
        knownLower.add(colName.toLowerCase());
        effectiveCols.push({ name: colName, dataType: 'varchar' });
      }
    }
  }
  for (const ins of inserts) {
    for (const colName of Object.keys(ins.valuesByCol)) {
      if (!knownLower.has(colName.toLowerCase())) {
        knownLower.add(colName.toLowerCase());
        effectiveCols.push({ name: colName, dataType: 'varchar' });
      }
    }
  }

  return buildDataMutationStatements({
    dialect,
    database: crossDb,
    schema: target.schema,
    table: target.table,
    columns: effectiveCols,
    virtualKeyColumns: formalPkMode ? undefined : keyDbColumns,
    inserts,
    updates,
    deletes,
  });
}
