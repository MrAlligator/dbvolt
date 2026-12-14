import {
  pickedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete';
import {
  Annotation,
  StateField,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  LINKED_DEFAULT_CATALOG_SENTINEL,
  type LinkedObjectSummary,
  type LinkedServerInfo,
} from '../../../shared/linked-servers';
import {
  extractSqlStatementsWithRanges,
  findStatementAtOffset,
} from '../../../shared/sql-statements';
import type {
  DatabaseSchemaBundle,
  DbDialect,
  SchemaBundleObject,
} from '../../../shared/types';

export interface SqlCompletionItem {
  label: string;
  apply?: string;
  type: 'database' | 'schema' | 'table' | 'view' | 'column' | 'function' | 'keyword';
  detail?: string;
  boost: number;
}

export interface SqlCompletionEnvironment {
  dialect?: DbDialect;
  availableDatabases?: string[];
  bundlesByDb?: Record<string, DatabaseSchemaBundle>;
  autoAlias?: boolean;
  linkedServers?: LinkedServerInfo[];
  linkedCatalogsByServer?: Record<string, string[]>;
  linkedObjectsByCatalog?: Record<string, LinkedObjectSummary[]>;
}

export interface SmartSqlCompletionConfig extends SqlCompletionEnvironment {
  activeBundle: DatabaseSchemaBundle | null;
  ensureDatabases?: () => Promise<string[]>;
  ensureDatabaseBundle?: (database: string) => Promise<DatabaseSchemaBundle | null>;
  ensureLinkedServers?: () => Promise<LinkedServerInfo[]>;
  ensureLinkedCatalogs?: (serverName: string) => Promise<string[]>;
  ensureLinkedObjects?: (serverName: string, catalog: string) => Promise<LinkedObjectSummary[]>;
}

export interface ExtractedCompletionToken {
  from: number;
  serverQualifier?: string | null;
  dbQualifier: string | null;
  schemaQualifier: string | null;
  qualifier: string | null;
  word: string;
  beforeTokenIdx: number;
}

const IDENT_SEGMENT = `(?:\\[[^\\]]+\\]|"[^"]+"|\`[^\`]+\`|[A-Za-z_][A-Za-z0-9_$]*)`;

const RESERVED_ALIAS_STOPWORDS = new Set([
  'WHERE',
  'ON',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'FULL',
  'CROSS',
  'OUTER',
  'GROUP',
  'ORDER',
  'HAVING',
  'LIMIT',
  'OFFSET',
  'SET',
  'VALUES',
  'UNION',
  'EXCEPT',
  'INTERSECT',
  'GO',
  'AS',
  'WITH',
]);

const RESERVED_GENERATED_ALIASES = new Set([
  ...RESERVED_ALIAS_STOPWORDS,
  'IN',
  'IS',
  'BY',
  'OR',
  'TO',
  'IF',
  'DO',
  'NO',
  'AT',
  'OF',
  'SELECT',
  'FROM',
  'AND',
  'NOT',
  'NULL',
  'END',
  'TOP',
  'ALL',
  'ANY',
  'USE',
  'FOR',
  'INTO',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
]);

export function generateTableAlias(
  rawTableName: string,
  usedAliases?: ReadonlySet<string>
): string {
  const bare = stripIdentQuotes(rawTableName).split('.').pop() || rawTableName;
  // Strip common Hungarian table/view prefixes like tbl_, tbv_, vw_, or tbvSales -> Sales
  let cleaned = bare.replace(/^(?:tbl_|tbv_|vw_|v_|t_)/i, '');
  const camelPrefix = /^(?:tbl|tbv|vw)([A-Z].*)$/.exec(cleaned);
  if (camelPrefix) {
    cleaned = camelPrefix[1];
  }

  // Split into words by snake_case or camelCase/PascalCase boundaries
  const words = cleaned
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);

  if (words.length === 0) {
    return 't';
  }

  const usedLower = new Set<string>();
  if (usedAliases) {
    for (const a of usedAliases) {
      usedLower.add(a.toLowerCase());
    }
  }

  const isReserved = (cand: string): boolean =>
    RESERVED_GENERATED_ALIASES.has(cand.toUpperCase());
  const isAvailable = (cand: string): boolean =>
    Boolean(cand) && !isReserved(cand) && !usedLower.has(cand.toLowerCase());

  // 1. Primary acronym (1st letter of each word, or 1st letter for single word)
  const primary =
    words.length > 1
      ? words.map((w) => w[0].toLowerCase()).join('')
      : words[0][0].toLowerCase();

  if (isAvailable(primary)) {
    return primary;
  }

  // 2. For single-word names (e.g. "units" when "u" is taken, or "assets" when "a" is taken),
  // try 2-letter prefix ("un", "as")
  let baseForNumber = primary;
  if (words.length === 1 && words[0].length >= 2) {
    const twoChar = words[0].slice(0, 2).toLowerCase();
    if (isAvailable(twoChar)) {
      return twoChar;
    }
    baseForNumber = twoChar;
  }

  // 3. Numeric suffix disambiguation (e.g. "on2", "as2", "mr2")
  let seq = 2;
  while (usedLower.has(`${baseForNumber}${seq}`.toLowerCase())) {
    seq++;
  }
  return `${baseForNumber}${seq}`;
}

function collectExplicitAliasesInStatement(fullSql: string, cursorPos: number, dialect?: DbDialect): Set<string> {
  const stmts = extractSqlStatementsWithRanges(fullSql, dialect ?? 'mssql');
  const activeStmt = findStatementAtOffset(stmts, cursorPos, fullSql);
  const scopeSql = activeStmt ? activeStmt.sql : fullSql;

  const used = new Set<string>();
  const refRegex = new RegExp(
    `\\b(?:FROM|JOIN|APPLY)\\s+(?:${IDENT_SEGMENT})(?:\\s*\\.\\s*(?:${IDENT_SEGMENT})?)*\\s+(?:AS\\s+)?([A-Za-z_][A-Za-z0-9_$]*)`,
    'gi'
  );
  let m: RegExpExecArray | null;
  while ((m = refRegex.exec(scopeSql)) !== null) {
    const candidate = m[1];
    if (candidate && !RESERVED_ALIAS_STOPWORDS.has(candidate.toUpperCase())) {
      used.add(candidate.toLowerCase());
    }
  }
  return used;
}

function shouldAttachTableAlias(
  fullSql: string,
  beforeTokenIdx: number,
  cursorPos: number,
  env?: SqlCompletionEnvironment
): boolean {
  if (env?.autoAlias === false) {
    return false;
  }
  const prevKw = detectPrevKeyword(fullSql.slice(0, beforeTokenIdx));
  if (prevKw !== 'FROM' && prevKw !== 'JOIN' && prevKw !== 'APPLY') {
    return false;
  }
  // Do not attach a duplicate alias if an alias word already sits on the same line right after cursor
  const after = fullSql.slice(cursorPos);
  const nextSameLineWord = /^[ \t]+([A-Za-z_][A-Za-z0-9_$]*)/.exec(after);
  if (nextSameLineWord && !RESERVED_ALIAS_STOPWORDS.has(nextSameLineWord[1].toUpperCase())) {
    return false;
  }
  return true;
}

const FUNCTION_LIKE_KEYWORDS = new Set([
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'COALESCE',
  'CAST',
]);

export const sqlCompletionSoftSpaceAnnotation = Annotation.define<number | null>();

export const sqlCompletionSoftSpaceField = StateField.define<number | null>({
  create() {
    return null;
  },
  update(value, tr) {
    const explicit = tr.annotation(sqlCompletionSoftSpaceAnnotation);
    if (explicit !== undefined) {
      return explicit;
    }
    if (tr.docChanged || tr.selection) {
      return null;
    }
    return value;
  },
});

export function applySqlCompletionWithSoftSpace(
  state: EditorState,
  insertBase: string,
  from: number,
  to: number,
  appendSoftSpace: boolean,
  completion?: Completion
): TransactionSpec {
  const nextChar = to < state.doc.length ? state.doc.sliceString(to, to + 1) : '';
  const alreadyHasSpaceOrPunct =
    nextChar === ' ' ||
    nextChar === '\t' ||
    nextChar === ';' ||
    nextChar === ',' ||
    nextChar === ')' ||
    nextChar === '.';
  const shouldAddSpace = appendSoftSpace && !alreadyHasSpaceOrPunct;
  const finalInsert = shouldAddSpace ? `${insertBase} ` : insertBase;
  const endCursor = from + finalInsert.length;

  const annotations = [
    sqlCompletionSoftSpaceAnnotation.of(shouldAddSpace ? endCursor : null),
    ...(completion ? [pickedCompletion.of(completion)] : []),
  ];

  return {
    changes: { from, to, insert: finalInsert },
    selection: { anchor: endCursor },
    annotations,
  };
}

export function handleSoftSpaceBeforeInput(
  state: EditorState,
  from: number,
  to: number,
  text: string
): TransactionSpec | null {
  if (from !== to || from <= 0) {
    return null;
  }
  const softPos = state.field(sqlCompletionSoftSpaceField, false);
  if (softPos === null || softPos === undefined || softPos !== from) {
    return null;
  }
  if (state.doc.sliceString(from - 1, from) !== ' ') {
    return null;
  }
  if (text === ' ' || text === ';' || text === ',' || text === ')' || text === '.') {
    return {
      changes: { from: from - 1, to: from, insert: text },
      selection: { anchor: from - 1 + text.length },
      annotations: sqlCompletionSoftSpaceAnnotation.of(null),
    };
  }
  return null;
}

export function createSqlCompletionSoftSpaceExtension(): Extension {
  return [
    sqlCompletionSoftSpaceField,
    EditorView.inputHandler.of((view, from, to, text) => {
      const spec = handleSoftSpaceBeforeInput(view.state, from, to, text);
      if (!spec) {
        return false;
      }
      view.dispatch(spec);
      return true;
    }),
  ];
}

const CORE_SQL_KEYWORDS = [
  'SELECT',
  'FROM',
  'WHERE',
  'INNER JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'ON',
  'GROUP BY',
  'ORDER BY',
  'HAVING',
  'LIMIT',
  'TOP',
  'DISTINCT',
  'INSERT INTO',
  'VALUES',
  'UPDATE',
  'SET',
  'DELETE FROM',
  'CREATE TABLE',
  'ALTER TABLE',
  'DROP TABLE',
  'BEGIN TRANSACTION',
  'COMMIT',
  'ROLLBACK',
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
  'COALESCE',
  'CAST',
];

function stripIdentQuotes(raw: string): string {
  if (
    (raw.startsWith('[') && raw.endsWith(']')) ||
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith('`') && raw.endsWith('`'))
  ) {
    return raw.slice(1, -1);
  }
  return raw;
}

function mapObjectKind(kind: SchemaBundleObject['kind']): 'table' | 'view' | 'function' {
  if (kind === 'view') return 'view';
  if (kind === 'table') return 'table';
  return 'function';
}

function buildBundleLookup(
  activeBundle: DatabaseSchemaBundle | null,
  bundlesByDb?: Record<string, DatabaseSchemaBundle>
): Map<string, DatabaseSchemaBundle> {
  const map = new Map<string, DatabaseSchemaBundle>();
  if (activeBundle?.database) {
    map.set(activeBundle.database.toLowerCase(), activeBundle);
  }
  if (bundlesByDb) {
    for (const [key, b] of Object.entries(bundlesByDb)) {
      if (!b) continue;
      map.set(key.toLowerCase(), b);
      if (b.database) {
        map.set(b.database.toLowerCase(), b);
      }
    }
  }
  return map;
}

interface BundleObjectIndex {
  byBareLower: Map<string, SchemaBundleObject>;
  byQualLower: Map<string, SchemaBundleObject>;
}

function indexBundleObjects(bundle: DatabaseSchemaBundle): BundleObjectIndex {
  const byBareLower = new Map<string, SchemaBundleObject>();
  const byQualLower = new Map<string, SchemaBundleObject>();
  const defaultLower = bundle.defaultSchema.toLowerCase();

  for (const obj of bundle.objects) {
    const bare = obj.name.toLowerCase();
    if (!byBareLower.has(bare) || obj.schema.toLowerCase() === defaultLower) {
      byBareLower.set(bare, obj);
    }
    byQualLower.set(`${obj.schema.toLowerCase()}.${bare}`, obj);
  }
  return { byBareLower, byQualLower };
}

interface ParsedQueryReferences {
  referencedObjects: SchemaBundleObject[];
  aliasMap: Map<string, SchemaBundleObject>;
}

function parseQueryReferences(
  sql: string,
  activeBundle: DatabaseSchemaBundle | null,
  bundleLookup: Map<string, DatabaseSchemaBundle>
): ParsedQueryReferences {
  const referencedObjects: SchemaBundleObject[] = [];
  const aliasMap = new Map<string, SchemaBundleObject>();

  const indexCache = new Map<DatabaseSchemaBundle, BundleObjectIndex>();
  const getIndex = (b: DatabaseSchemaBundle): BundleObjectIndex => {
    let idx = indexCache.get(b);
    if (!idx) {
      idx = indexBundleObjects(b);
      indexCache.set(b, idx);
    }
    return idx;
  };

  // Matches:
  // 1) db.schema.table [AS] alias
  // 2) db..table [AS] alias (SQL Server default schema shorthand)
  // 3) schema.table OR db.table [AS] alias
  // 4) table [AS] alias
  const refRegex = new RegExp(
    `\\b(?:FROM|JOIN|UPDATE|INTO)\\s+(${IDENT_SEGMENT})(?:\\s*\\.\\s*(?:(${IDENT_SEGMENT})\\s*\\.\\s*(${IDENT_SEGMENT})|\\.\\s*(${IDENT_SEGMENT})|(${IDENT_SEGMENT})))?(?:\\s+(?:AS\\s+)?([A-Za-z_][A-Za-z0-9_$]*))?`,
    'gi'
  );

  let match: RegExpExecArray | null;
  while ((match = refRegex.exec(sql)) !== null) {
    const p1 = stripIdentQuotes(match[1]);
    const threePartSchema = match[2] ? stripIdentQuotes(match[2]) : null;
    const threePartTable = match[3] ? stripIdentQuotes(match[3]) : null;
    const doubleDotTable = match[4] ? stripIdentQuotes(match[4]) : null;
    const twoPartSecond = match[5] ? stripIdentQuotes(match[5]) : null;
    const rawAlias = match[6] ?? null;

    let target: SchemaBundleObject | undefined;

    if (threePartSchema && threePartTable) {
      const dbBundle = bundleLookup.get(p1.toLowerCase());
      if (dbBundle) {
        target = getIndex(dbBundle).byQualLower.get(
          `${threePartSchema.toLowerCase()}.${threePartTable.toLowerCase()}`
        );
      }
    } else if (doubleDotTable) {
      const dbBundle = bundleLookup.get(p1.toLowerCase());
      if (dbBundle) {
        const idx = getIndex(dbBundle);
        target =
          idx.byQualLower.get(
            `${dbBundle.defaultSchema.toLowerCase()}.${doubleDotTable.toLowerCase()}`
          ) ?? idx.byBareLower.get(doubleDotTable.toLowerCase());
      }
    } else if (twoPartSecond) {
      if (activeBundle) {
        target = getIndex(activeBundle).byQualLower.get(
          `${p1.toLowerCase()}.${twoPartSecond.toLowerCase()}`
        );
      }
      if (!target) {
        const dbBundle = bundleLookup.get(p1.toLowerCase());
        if (dbBundle) {
          target = getIndex(dbBundle).byBareLower.get(twoPartSecond.toLowerCase());
        }
      }
    } else if (activeBundle) {
      target = getIndex(activeBundle).byBareLower.get(p1.toLowerCase());
    }

    if (!target) continue;

    if (!referencedObjects.includes(target)) {
      referencedObjects.push(target);
    }
    aliasMap.set(target.name.toLowerCase(), target);

    if (rawAlias && !RESERVED_ALIAS_STOPWORDS.has(rawAlias.toUpperCase())) {
      aliasMap.set(rawAlias.toLowerCase(), target);
    }
  }

  return { referencedObjects, aliasMap };
}

function detectPrevKeyword(textBeforeToken: string): string {
  const trimmed = textBeforeToken.trimEnd();
  const m = /([A-Za-z_]+)\s*$/.exec(trimmed);
  return m ? m[1].toUpperCase() : '';
}

function scoreMatch(candidateLower: string, queryLower: string, baseBoost: number): number | null {
  if (!queryLower) {
    return baseBoost;
  }
  if (candidateLower === queryLower) {
    return baseBoost + 25;
  }
  if (candidateLower.startsWith(queryLower)) {
    return baseBoost + 15;
  }
  const idx = candidateLower.indexOf(queryLower);
  if (idx !== -1) {
    // Substring LIKE '%query%' match; earlier occurrence scores slightly higher.
    return baseBoost + Math.max(1, 10 - Math.min(idx, 9));
  }
  return null;
}

const THREE_DOT_EXPLICIT_RE = new RegExp(
  `(${IDENT_SEGMENT})\\.(${IDENT_SEGMENT})\\.(${IDENT_SEGMENT})\\.([A-Za-z0-9_$]*)$`
);
const THREE_DOT_EMPTY_SCHEMA_RE = new RegExp(
  `(${IDENT_SEGMENT})\\.(${IDENT_SEGMENT})\\.\\.([A-Za-z0-9_$]*)$`
);
const TWO_DOT_EXPLICIT_RE = new RegExp(
  `(${IDENT_SEGMENT})\\.(${IDENT_SEGMENT})\\.([A-Za-z0-9_$]*)$`
);
const DOUBLE_DOT_DEFAULT_SCHEMA_RE = new RegExp(
  `(${IDENT_SEGMENT})\\.\\.([A-Za-z0-9_$]*)$`
);
const ONE_DOT_RE = new RegExp(`(${IDENT_SEGMENT})\\.([A-Za-z0-9_$]*)$`);

export function extractCompletionToken(
  sql: string,
  cursorPos: number
): ExtractedCompletionToken | null {
  const before = sql.slice(0, cursorPos);

  const threeDotMatch = THREE_DOT_EXPLICIT_RE.exec(before);
  if (threeDotMatch) {
    const word = threeDotMatch[4];
    return {
      from: cursorPos - word.length,
      serverQualifier: stripIdentQuotes(threeDotMatch[1]),
      dbQualifier: stripIdentQuotes(threeDotMatch[2]),
      schemaQualifier: stripIdentQuotes(threeDotMatch[3]),
      qualifier: null,
      word,
      beforeTokenIdx: cursorPos - threeDotMatch[0].length,
    };
  }

  const threeDotEmptySchemaMatch = THREE_DOT_EMPTY_SCHEMA_RE.exec(before);
  if (threeDotEmptySchemaMatch) {
    const word = threeDotEmptySchemaMatch[3];
    return {
      from: cursorPos - word.length,
      serverQualifier: stripIdentQuotes(threeDotEmptySchemaMatch[1]),
      dbQualifier: stripIdentQuotes(threeDotEmptySchemaMatch[2]),
      schemaQualifier: '',
      qualifier: null,
      word,
      beforeTokenIdx: cursorPos - threeDotEmptySchemaMatch[0].length,
    };
  }

  const twoDotMatch = TWO_DOT_EXPLICIT_RE.exec(before);
  if (twoDotMatch) {
    const word = twoDotMatch[3];
    return {
      from: cursorPos - word.length,
      serverQualifier: null,
      dbQualifier: stripIdentQuotes(twoDotMatch[1]),
      schemaQualifier: stripIdentQuotes(twoDotMatch[2]),
      qualifier: null,
      word,
      beforeTokenIdx: cursorPos - twoDotMatch[0].length,
    };
  }

  const doubleDotMatch = DOUBLE_DOT_DEFAULT_SCHEMA_RE.exec(before);
  if (doubleDotMatch) {
    const word = doubleDotMatch[2];
    return {
      from: cursorPos - word.length,
      dbQualifier: stripIdentQuotes(doubleDotMatch[1]),
      schemaQualifier: '',
      qualifier: null,
      word,
      beforeTokenIdx: cursorPos - doubleDotMatch[0].length,
    };
  }

  const dotMatch = ONE_DOT_RE.exec(before);
  if (dotMatch) {
    const word = dotMatch[2];
    return {
      from: cursorPos - word.length,
      dbQualifier: null,
      schemaQualifier: null,
      qualifier: stripIdentQuotes(dotMatch[1]),
      word,
      beforeTokenIdx: cursorPos - dotMatch[0].length,
    };
  }

  const wordMatch = /([A-Za-z_][A-Za-z0-9_$]*)$/.exec(before);
  if (wordMatch) {
    return {
      from: cursorPos - wordMatch[1].length,
      dbQualifier: null,
      schemaQualifier: null,
      qualifier: null,
      word: wordMatch[1],
      beforeTokenIdx: cursorPos - wordMatch[1].length,
    };
  }

  return null;
}

export function computeSqlCompletions(
  fullSql: string,
  cursorPos: number,
  bundle: DatabaseSchemaBundle | null,
  env?: SqlCompletionEnvironment
): SqlCompletionItem[] {
  const token = extractCompletionToken(fullSql, cursorPos);
  if (!token) return [];

  const queryLower = token.word.toLowerCase();
  const items: SqlCompletionItem[] = [];
  const bundleLookup = buildBundleLookup(bundle, env?.bundlesByDb);
  const dialect = env?.dialect;
  const attachAlias = shouldAttachTableAlias(fullSql, token.beforeTokenIdx, cursorPos, env);
  const usedAliases = attachAlias
    ? collectExplicitAliasesInStatement(fullSql, cursorPos, dialect)
    : undefined;

  const buildObjectItem = (
    label: string,
    obj: SchemaBundleObject,
    baseDetail: string,
    boost: number
  ): SqlCompletionItem => {
    const kind = mapObjectKind(obj.kind);
    if (attachAlias && (kind === 'table' || kind === 'view')) {
      const alias = generateTableAlias(obj.name, usedAliases);
      return {
        label,
        apply: `${label} ${alias}`,
        type: kind,
        detail: `${baseDetail} → ${alias}`,
        boost,
      };
    }
    return {
      label,
      type: kind,
      detail: baseDetail,
      boost,
    };
  };

  const linkedServerLookup = new Map<string, LinkedServerInfo>();
  for (const srv of env?.linkedServers ?? []) {
    linkedServerLookup.set(srv.name.toLowerCase(), srv);
  }
  const findLinkedObjects = (serverName: string, catalogName: string): LinkedObjectSummary[] => {
    const map = env?.linkedObjectsByCatalog;
    if (!map) return [];
    const exact = `${serverName}::${catalogName}`.toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (k.toLowerCase() === exact) return v;
    }
    return [];
  };
  const findLinkedCatalogs = (serverName: string): string[] => {
    const map = env?.linkedCatalogsByServer;
    if (!map) return [];
    const target = serverName.toLowerCase();
    for (const [k, v] of Object.entries(map)) {
      if (k.toLowerCase() === target) return v;
    }
    return [];
  };

  // 0. 4-part Linked Server reference: server.db.schema.<word> or server.db..<word>
  if (
    token.serverQualifier &&
    token.dbQualifier !== null &&
    token.schemaQualifier !== null
  ) {
    const linkedSrv = linkedServerLookup.get(token.serverQualifier.toLowerCase());
    if (!linkedSrv) return [];
    const objs = findLinkedObjects(
      linkedSrv.name,
      token.dbQualifier || LINKED_DEFAULT_CATALOG_SENTINEL
    );
    const targetSchemaLower =
      token.schemaQualifier === '' ? 'dbo' : token.schemaQualifier.toLowerCase();

    for (let idx = 0; idx < objs.length; idx++) {
      const obj = objs[idx];
      if (obj.schema && obj.schema.toLowerCase() !== targetSchemaLower) continue;
      const score = scoreMatch(obj.name.toLowerCase(), queryLower, 90);
      if (score !== null) {
        const fakeBundleObj: SchemaBundleObject = {
          schema: obj.schema || 'dbo',
          name: obj.name,
          kind: obj.kind,
          columns: [],
        };
        items.push(
          buildObjectItem(
            obj.name,
            fakeBundleObj,
            `${linkedSrv.name}.${token.dbQualifier}.${obj.schema || 'dbo'} · ${obj.kind}`,
            queryLower ? score : 96 - idx * 0.001
          )
        );
      }
    }
    return items.sort((a, b) => b.boost - a.boost);
  }

  // 1. Cross-database 2-dot reference: db.schema.<word>, SQL Server db..<word>, OR LinkedServer.db.<word>
  if (token.dbQualifier !== null && token.schemaQualifier !== null) {
    const linkedSrv = linkedServerLookup.get(token.dbQualifier.toLowerCase());
    if (linkedSrv) {
      const catalogName = token.schemaQualifier || LINKED_DEFAULT_CATALOG_SENTINEL;
      const objs = findLinkedObjects(linkedSrv.name, catalogName);
      const seenSchemas = new Set<string>();
      for (let idx = 0; idx < objs.length; idx++) {
        const obj = objs[idx];
        const schemaName = obj.schema || 'dbo';
        seenSchemas.add(schemaName);

        const qualifiedLabel = `${schemaName}.${obj.name}`;
        const score =
          scoreMatch(obj.name.toLowerCase(), queryLower, 88) ??
          scoreMatch(qualifiedLabel.toLowerCase(), queryLower, 85);
        if (score !== null) {
          const fakeBundleObj: SchemaBundleObject = {
            schema: schemaName,
            name: obj.name,
            kind: obj.kind,
            columns: [],
          };
          items.push(
            buildObjectItem(
              qualifiedLabel,
              fakeBundleObj,
              `${linkedSrv.name}.${catalogName === LINKED_DEFAULT_CATALOG_SENTINEL ? 'default' : catalogName}.${schemaName} · ${obj.kind}`,
              queryLower ? score : 94 - idx * 0.001
            )
          );
        }
      }
      let schIdx = 0;
      for (const schemaName of seenSchemas) {
        const score = scoreMatch(schemaName.toLowerCase(), queryLower, 82);
        if (score !== null) {
          items.push({
            label: schemaName,
            type: 'schema',
            detail: `${linkedSrv.name}.${catalogName} · schema`,
            boost: queryLower ? score : 84 - schIdx * 0.001,
          });
        }
        schIdx++;
      }
      return items.sort((a, b) => b.boost - a.boost);
    }

    const targetBundle = bundleLookup.get(token.dbQualifier.toLowerCase());
    if (!targetBundle) return [];

    const targetSchemaLower =
      token.schemaQualifier === ''
        ? targetBundle.defaultSchema.toLowerCase()
        : token.schemaQualifier.toLowerCase();

    for (let idx = 0; idx < targetBundle.objects.length; idx++) {
      const obj = targetBundle.objects[idx];
      if (obj.schema && obj.schema.toLowerCase() !== targetSchemaLower) {
        continue;
      }
      const score = scoreMatch(obj.name.toLowerCase(), queryLower, 88);
      if (score !== null) {
        items.push(
          buildObjectItem(
            obj.name,
            obj,
            `${targetBundle.database}.${obj.schema || targetBundle.defaultSchema} · ${obj.kind}`,
            queryLower ? score : 95 - idx * 0.001
          )
        );
      }
    }
    return items.sort((a, b) => b.boost - a.boost);
  }

  // 2. Single-dot qualifier: alias.<word>, table.<word>, schema.<word>, OR other_db.<word>
  if (token.qualifier !== null) {
    const qualLower = token.qualifier.toLowerCase();
    const { aliasMap } = parseQueryReferences(fullSql, bundle, bundleLookup);

    // 2a. Check alias (including 3-part cross-DB table aliases) or direct table in active DB
    const aliasedTable =
      aliasMap.get(qualLower) ??
      bundle?.objects.find((o) => o.name.toLowerCase() === qualLower);

    if (aliasedTable && aliasedTable.columns.length > 0) {
      for (let idx = 0; idx < aliasedTable.columns.length; idx++) {
        const col = aliasedTable.columns[idx];
        const score = scoreMatch(col.name.toLowerCase(), queryLower, 90);
        if (score !== null) {
          items.push({
            label: col.name,
            type: 'column',
            detail: `${col.dataType}${col.isPrimaryKey ? ' · PK' : ''}`,
            boost: queryLower ? score : 100 - idx * 0.01,
          });
        }
      }
      return items.sort((a, b) => b.boost - a.boost);
    }

    // 2b. Check schema prefix inside active DB (e.g. dbo. or hr.)
    const activeDbNameLower = bundle?.database?.toLowerCase() ?? '';
    const schemaObjects =
      bundle && (dialect !== 'mysql' || qualLower === activeDbNameLower)
        ? bundle.objects.filter((o) => o.schema.toLowerCase() === qualLower)
        : [];

    if (schemaObjects.length > 0) {
      for (let idx = 0; idx < schemaObjects.length; idx++) {
        const obj = schemaObjects[idx];
        const score = scoreMatch(obj.name.toLowerCase(), queryLower, 85);
        if (score !== null) {
          items.push(
            buildObjectItem(
              obj.name,
              obj,
              `${obj.schema} · ${obj.kind}`,
              queryLower ? score : 92 - idx * 0.001
            )
          );
        }
      }
      return items.sort((a, b) => b.boost - a.boost);
    }

    // 2c. Check cross-database prefix (e.g. SELECT * FROM asset_db. while active DB is emeeting_db)
    const crossDbBundle = bundleLookup.get(qualLower);
    if (crossDbBundle) {
      const flatNamespace = dialect === 'mysql' || dialect === 'sqlite';

      if (flatNamespace) {
        for (let idx = 0; idx < crossDbBundle.objects.length; idx++) {
          const obj = crossDbBundle.objects[idx];
          const score = scoreMatch(obj.name.toLowerCase(), queryLower, 88);
          if (score !== null) {
            items.push(
              buildObjectItem(
                obj.name,
                obj,
                `${crossDbBundle.database} · ${obj.kind}`,
                queryLower ? score : 95 - idx * 0.001
              )
            );
          }
        }
      } else {
        // Multi-schema database (SQL Server / PostgreSQL):
        // Suggest both schema-qualified objects (e.g. dbo.assets for 1-step completion)
        // and distinct schema names (e.g. dbo, audit).
        const seenSchemas = new Set<string>();
        for (let idx = 0; idx < crossDbBundle.objects.length; idx++) {
          const obj = crossDbBundle.objects[idx];
          const schemaName = obj.schema || crossDbBundle.defaultSchema;
          seenSchemas.add(schemaName);

          const qualifiedLabel = `${schemaName}.${obj.name}`;
          const score =
            scoreMatch(obj.name.toLowerCase(), queryLower, 88) ??
            scoreMatch(qualifiedLabel.toLowerCase(), queryLower, 85);

          if (score !== null) {
            items.push(
              buildObjectItem(
                qualifiedLabel,
                obj,
                `${crossDbBundle.database}.${schemaName} · ${obj.kind}`,
                queryLower ? score : 94 - idx * 0.001
              )
            );
          }
        }

        let schIdx = 0;
        for (const schemaName of seenSchemas) {
          const score = scoreMatch(schemaName.toLowerCase(), queryLower, 80);
          if (score !== null) {
            items.push({
              label: schemaName,
              type: 'schema',
              detail: `${crossDbBundle.database} · schema`,
              boost: queryLower ? score : 82 - schIdx * 0.001,
            });
          }
          schIdx++;
        }
      }

      return items.sort((a, b) => b.boost - a.boost);
    }

    // 2d. Check Linked Server prefix (e.g. SELECT * FROM [MMMTRIAL]. or MMMTRIAL.)
    const linkedSrv = linkedServerLookup.get(qualLower);
    if (linkedSrv) {
      const catalogs = findLinkedCatalogs(linkedSrv.name);
      const nonDefaultCatalogs = catalogs.filter((c) => c !== LINKED_DEFAULT_CATALOG_SENTINEL);
      if (nonDefaultCatalogs.length > 0) {
        nonDefaultCatalogs.forEach((cat, idx) => {
          const score = scoreMatch(cat.toLowerCase(), queryLower, 86);
          if (score !== null) {
            items.push({
              label: cat,
              type: 'database',
              detail: `${linkedSrv.name} · catalog`,
              boost: queryLower ? score : 92 - idx * 0.001,
            });
          }
        });
      } else {
        const objs = findLinkedObjects(linkedSrv.name, LINKED_DEFAULT_CATALOG_SENTINEL);
        objs.forEach((obj, idx) => {
          const score = scoreMatch(obj.name.toLowerCase(), queryLower, 88);
          if (score !== null) {
            const fakeBundleObj: SchemaBundleObject = {
              schema: obj.schema || 'dbo',
              name: obj.name,
              kind: obj.kind,
              columns: [],
            };
            items.push(
              buildObjectItem(
                obj.schema ? `${obj.schema}.${obj.name}` : obj.name,
                fakeBundleObj,
                `${linkedSrv.name} · ${obj.kind}`,
                queryLower ? score : 94 - idx * 0.001
              )
            );
          }
        });
      }
      return items.sort((a, b) => b.boost - a.boost);
    }

    return [];
  }

  // 3. Unqualified completion (e.g. SELECT * FROM user, SELECT * FROM asset, WHERE dept)
  if (!queryLower) {
    return [];
  }

  const prevKw = detectPrevKeyword(fullSql.slice(0, token.beforeTokenIdx));
  const isTableSlot =
    prevKw === 'FROM' ||
    prevKw === 'JOIN' ||
    prevKw === 'UPDATE' ||
    prevKw === 'INTO' ||
    prevKw === 'TABLE' ||
    prevKw === 'EXEC' ||
    prevKw === 'EXECUTE';

  const { referencedObjects } = parseQueryReferences(fullSql, bundle, bundleLookup);
  const referencedSet = new Set(referencedObjects);

  // Referenced table columns (including cross-DB referenced tables!) get top priority in SELECT / WHERE / ON
  if (!isTableSlot && referencedObjects.length > 0) {
    for (const refObj of referencedObjects) {
      for (const col of refObj.columns) {
        const score = scoreMatch(col.name.toLowerCase(), queryLower, 92);
        if (score !== null) {
          items.push({
            label: col.name,
            type: 'column',
            detail: `${refObj.name} · ${col.dataType}`,
            boost: score,
          });
        }
      }
    }
  }

  if (bundle) {
    // Tables, Views, Procedures, Functions in active database (substring LIKE '%query%')
    for (const obj of bundle.objects) {
      const isDefaultSchema =
        !obj.schema ||
        obj.schema.toLowerCase() === bundle.defaultSchema.toLowerCase();
      const displayLabel = isDefaultSchema ? obj.name : `${obj.schema}.${obj.name}`;
      const baseBoost = isTableSlot ? 88 : 74;

      const nameScore =
        scoreMatch(obj.name.toLowerCase(), queryLower, baseBoost) ??
        scoreMatch(displayLabel.toLowerCase(), queryLower, baseBoost - 4);

      if (nameScore !== null) {
        items.push(buildObjectItem(displayLabel, obj, `${obj.schema} · ${obj.kind}`, nameScore));
      }
    }

    // Columns from other unreferenced tables in active database when not strictly after FROM/JOIN
    if (!isTableSlot) {
      const seenColLabels = new Set(
        items.filter((i) => i.type === 'column').map((i) => i.label.toLowerCase())
      );
      for (const obj of bundle.objects) {
        if (referencedSet.has(obj)) continue;
        for (const col of obj.columns) {
          const lowerCol = col.name.toLowerCase();
          if (seenColLabels.has(lowerCol)) continue;
          const score = scoreMatch(lowerCol, queryLower, 54);
          if (score !== null) {
            seenColLabels.add(lowerCol);
            items.push({
              label: col.name,
              type: 'column',
              detail: `${obj.name} · ${col.dataType}`,
              boost: score,
            });
          }
        }
      }
    }
  }

  // Other databases on the active server connection (e.g. typing "SELECT * FROM asset" -> "asset_db")
  if (env?.availableDatabases && env.availableDatabases.length > 0) {
    const seenDbs = new Set<string>();
    for (const dbName of env.availableDatabases) {
      const dbLower = dbName.toLowerCase();
      if (seenDbs.has(dbLower)) continue;
      seenDbs.add(dbLower);

      const dbScore = scoreMatch(dbLower, queryLower, isTableSlot ? 84 : 60);
      if (dbScore !== null) {
        items.push({
          label: dbName,
          type: 'database',
          detail: 'database',
          boost: dbScore,
        });
      }
    }
  }

  // Linked Servers on the active connection (e.g. typing "SELECT * FROM MMM" -> "MMMTRIAL")
  if (env?.linkedServers && env.linkedServers.length > 0) {
    for (const srv of env.linkedServers) {
      const srvScore = scoreMatch(srv.name.toLowerCase(), queryLower, isTableSlot ? 83 : 58);
      if (srvScore !== null) {
        items.push({
          label: srv.name,
          type: 'database',
          detail: 'Linked Server',
          boost: srvScore,
        });
      }
    }
  }

  // Core SQL Keywords (prefix match only so random built-ins like SUSER_SID don't pollute table searches)
  for (const kw of CORE_SQL_KEYWORDS) {
    if (kw.toLowerCase().startsWith(queryLower)) {
      items.push({
        label: kw,
        type: 'keyword',
        detail: 'SQL',
        boost: isTableSlot ? 15 : 30,
      });
    }
  }

  return items
    .sort((a, b) => b.boost - a.boost || a.label.localeCompare(b.label))
    .slice(0, 60);
}

const TYPE_TO_CM_CLASS: Record<SqlCompletionItem['type'], string> = {
  database: 'namespace',
  schema: 'type',
  table: 'class',
  view: 'interface',
  column: 'property',
  function: 'function',
  keyword: 'keyword',
};

function normalizeCompletionConfig(
  raw: DatabaseSchemaBundle | null | SmartSqlCompletionConfig
): SmartSqlCompletionConfig {
  if (!raw) {
    return { activeBundle: null };
  }
  if ('activeBundle' in raw) {
    return raw;
  }
  return { activeBundle: raw };
}

function collectCrossDatabasesToLoad(
  sql: string,
  token: ExtractedCompletionToken,
  cfg: SmartSqlCompletionConfig
): string[] {
  const availableMap = new Map<string, string>();
  for (const db of cfg.availableDatabases ?? []) {
    availableMap.set(db.toLowerCase(), db);
  }
  const bundleLookup = buildBundleLookup(cfg.activeBundle, cfg.bundlesByDb);
  const linkedServerSet = new Set(
    (cfg.linkedServers ?? []).map((s) => s.name.toLowerCase())
  );
  const toLoad = new Set<string>();

  const considerCandidate = (rawName: string, allowUnknownIfMultiPart: boolean): void => {
    const lower = rawName.toLowerCase();
    if (bundleLookup.has(lower) || linkedServerSet.has(lower)) return;
    const known = availableMap.get(lower);
    if (known) {
      toLoad.add(known);
    } else if (allowUnknownIfMultiPart && (cfg.dialect === 'mssql' || cfg.dialect === 'mysql')) {
      toLoad.add(rawName);
    }
  };

  if (!token.serverQualifier && token.dbQualifier) {
    considerCandidate(token.dbQualifier, true);
  } else if (!token.serverQualifier && token.qualifier) {
    considerCandidate(token.qualifier, false);
  }

  // Also check any cross-DB prefixes referenced in FROM / JOIN / UPDATE / INTO clauses
  // so aliases like "SELECT a. FROM asset_db.dbo.assets a" resolve automatically.
  const clauseDbRegex = new RegExp(
    `\\b(?:FROM|JOIN|UPDATE|INTO)\\s+(${IDENT_SEGMENT})\\s*\\.`,
    'gi'
  );
  let m: RegExpExecArray | null;
  while ((m = clauseDbRegex.exec(sql)) !== null) {
    considerCandidate(stripIdentQuotes(m[1]), false);
  }

  return [...toLoad];
}

export function createSmartSqlCompletionSource(
  getConfig: () => DatabaseSchemaBundle | null | SmartSqlCompletionConfig
): CompletionSource {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const docText = context.state.doc.toString();
    const token = extractCompletionToken(docText, context.pos);

    if (!token) {
      return null;
    }

    const hasDotQualifier =
      Boolean(token.serverQualifier) ||
      token.dbQualifier !== null ||
      token.qualifier !== null;

    if (!hasDotQualifier && token.word.length === 0 && !context.explicit) {
      return null;
    }

    let cfg = normalizeCompletionConfig(getConfig());

    if (
      (!cfg.linkedServers || cfg.linkedServers.length === 0) &&
      cfg.ensureLinkedServers &&
      (hasDotQualifier || token.word.length >= 2)
    ) {
      const servers = await cfg.ensureLinkedServers().catch(() => [] as LinkedServerInfo[]);
      if (context.aborted) {
        return null;
      }
      cfg = {
        ...normalizeCompletionConfig(getConfig()),
        linkedServers: servers,
      };
    }

    const linkedList = cfg.linkedServers ?? [];
    const findLinkedServer = (name: string | null | undefined): LinkedServerInfo | undefined =>
      name ? linkedList.find((s) => s.name.toLowerCase() === name.toLowerCase()) : undefined;

    if (token.serverQualifier) {
      const srv = findLinkedServer(token.serverQualifier);
      if (srv && cfg.ensureLinkedObjects) {
        const catalog = token.dbQualifier || LINKED_DEFAULT_CATALOG_SENTINEL;
        const loadedObjs = await cfg.ensureLinkedObjects(srv.name, catalog).catch(() => []);
        if (context.aborted) return null;
        const refreshed = normalizeCompletionConfig(getConfig());
        cfg = {
          ...refreshed,
          linkedObjectsByCatalog: {
            ...(refreshed.linkedObjectsByCatalog ?? {}),
            [`${srv.name}::${catalog}`]: loadedObjs,
          },
        };
      }
    } else if (token.dbQualifier !== null && token.schemaQualifier !== null) {
      const srv = findLinkedServer(token.dbQualifier);
      if (srv && cfg.ensureLinkedObjects) {
        const catalog = token.schemaQualifier || LINKED_DEFAULT_CATALOG_SENTINEL;
        const loadedObjs = await cfg.ensureLinkedObjects(srv.name, catalog).catch(() => []);
        if (context.aborted) return null;
        const refreshed = normalizeCompletionConfig(getConfig());
        cfg = {
          ...refreshed,
          linkedObjectsByCatalog: {
            ...(refreshed.linkedObjectsByCatalog ?? {}),
            [`${srv.name}::${catalog}`]: loadedObjs,
          },
        };
      }
    } else if (token.qualifier !== null) {
      const srv = findLinkedServer(token.qualifier);
      if (srv) {
        if (cfg.dialect === 'mssql' && cfg.ensureLinkedCatalogs) {
          const cats = await cfg.ensureLinkedCatalogs(srv.name).catch(() => []);
          if (context.aborted) return null;
          const refreshed = normalizeCompletionConfig(getConfig());
          cfg = {
            ...refreshed,
            linkedCatalogsByServer: {
              ...(refreshed.linkedCatalogsByServer ?? {}),
              [srv.name]: cats,
            },
          };
        } else if (cfg.ensureLinkedObjects) {
          const objs = await cfg
            .ensureLinkedObjects(srv.name, LINKED_DEFAULT_CATALOG_SENTINEL)
            .catch(() => []);
          if (context.aborted) return null;
          const refreshed = normalizeCompletionConfig(getConfig());
          cfg = {
            ...refreshed,
            linkedObjectsByCatalog: {
              ...(refreshed.linkedObjectsByCatalog ?? {}),
              [`${srv.name}::${LINKED_DEFAULT_CATALOG_SENTINEL}`]: objs,
            },
          };
        }
      }
    }

    if (
      hasDotQualifier &&
      (!cfg.availableDatabases || cfg.availableDatabases.length === 0) &&
      cfg.ensureDatabases
    ) {
      const dbs = await cfg.ensureDatabases();
      if (context.aborted) {
        return null;
      }
      cfg = {
        ...normalizeCompletionConfig(getConfig()),
        availableDatabases: dbs,
      };
    }

    if (cfg.ensureDatabaseBundle) {
      const missingDbs = collectCrossDatabasesToLoad(docText, token, cfg);
      if (missingDbs.length > 0) {
        const loadedPairs = await Promise.all(
          missingDbs.map(async (dbName) => {
            const loaded = await cfg.ensureDatabaseBundle!(dbName);
            return [dbName, loaded] as const;
          })
        );
        if (context.aborted) {
          return null;
        }
        // Refresh config snapshot after async load and merge newly loaded bundles
        const refreshed = normalizeCompletionConfig(getConfig());
        const mergedBundles: Record<string, DatabaseSchemaBundle> = {
          ...(refreshed.bundlesByDb ?? {}),
        };
        for (const [dbName, bundle] of loadedPairs) {
          if (bundle) {
            mergedBundles[dbName] = bundle;
          }
        }
        cfg = {
          ...refreshed,
          bundlesByDb: mergedBundles,
        };
      }
    }

    const suggestions = computeSqlCompletions(docText, context.pos, cfg.activeBundle, cfg);
    if (suggestions.length === 0) {
      return null;
    }

    const options: Completion[] = suggestions.map((s) => {
      const baseText = s.apply ?? s.label;
      const shouldAppendSoftSpace =
        s.type === 'table' ||
        s.type === 'view' ||
        s.type === 'column' ||
        (s.type === 'keyword' && !FUNCTION_LIKE_KEYWORDS.has(s.label.toUpperCase()));

      const comp: Completion = {
        label: s.label,
        type: TYPE_TO_CM_CLASS[s.type],
        detail: s.detail,
        boost: s.boost,
        apply(view, completion, from, to) {
          view.dispatch(
            applySqlCompletionWithSoftSpace(
              view.state,
              baseText,
              from,
              to,
              shouldAppendSoftSpace,
              completion
            )
          );
        },
      };
      return comp;
    });

    return {
      from: token.from,
      options,
      // Disable CodeMirror's scattered-character fuzzy filter so clean LIKE '%input%'
      // and prefix matches render without underlined S_U_S_E_R noise.
      filter: false,
    };
  };
}
