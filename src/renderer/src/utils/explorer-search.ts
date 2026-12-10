import type {
  ConnectionProfile,
  DatabaseSchemaBundle,
  DbDialect,
  SchemaObjectSummary,
} from '../../../shared/types';
import { formatDragSqlIdentifier } from './explorer-actions';

export type ExplorerSearchMode = 'similar' | 'exact';

export interface ExplorerSearchOptions {
  mode?: ExplorerSearchMode;
  caseSensitive?: boolean;
}

export interface ExplorerMatchResult {
  matched: boolean;
  score: number;
}

function stripSeparators(value: string): string {
  return value.replace(/[_\-.\s]+/g, '');
}

function isWordBoundary(rawCandidate: string, index: number): boolean {
  if (index <= 0) return true;
  const prev = rawCandidate[index - 1];
  if (prev === '_' || prev === '-' || prev === '.' || prev === ' ') {
    return true;
  }
  const curr = rawCandidate[index];
  const prevIsLower = prev >= 'a' && prev <= 'z';
  const currIsUpper = curr >= 'A' && curr <= 'Z';
  return prevIsLower && currIsUpper;
}

function splitWordTokens(rawCandidate: string, caseSensitive: boolean): string[] {
  const spaced = rawCandidate.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
  return spaced
    .split(/[_\-.\s]+/)
    .filter(Boolean)
    .map((tok) => (caseSensitive ? tok : tok.toLowerCase()));
}

function containsAllLettersWithMultiplicity(haystack: string, needle: string): boolean {
  if (needle.length > haystack.length) return false;
  const counts = new Map<string, number>();
  for (let i = 0; i < haystack.length; i++) {
    const ch = haystack[i];
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  for (let i = 0; i < needle.length; i++) {
    const ch = needle[i];
    const left = counts.get(ch) ?? 0;
    if (left <= 0) return false;
    counts.set(ch, left - 1);
  }
  return true;
}

export function matchExplorerName(
  candidate: string,
  query: string,
  options?: ExplorerSearchOptions
): ExplorerMatchResult {
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return { matched: true, score: 0 };
  }

  const mode: ExplorerSearchMode = options?.mode ?? 'similar';
  const caseSensitive = Boolean(options?.caseSensitive);

  const normCandidate = caseSensitive ? candidate : candidate.toLowerCase();
  const normQuery = caseSensitive ? trimmedQuery : trimmedQuery.toLowerCase();

  if (normCandidate === normQuery) {
    return { matched: true, score: 100 };
  }

  if (mode === 'exact') {
    return { matched: false, score: -1 };
  }

  // Similar / Fuzzy Letter Content Mode
  if (normCandidate.startsWith(normQuery)) {
    return { matched: true, score: 92 };
  }

  if (normCandidate.includes(normQuery)) {
    return { matched: true, score: 85 };
  }

  const strippedCandidate = stripSeparators(normCandidate);
  const strippedQuery = stripSeparators(normQuery);
  if (!strippedQuery) {
    return { matched: true, score: 0 };
  }

  if (strippedCandidate === strippedQuery) {
    return { matched: true, score: 95 };
  }
  if (strippedCandidate.startsWith(strippedQuery)) {
    return { matched: true, score: 88 };
  }
  if (strippedCandidate.includes(strippedQuery)) {
    return { matched: true, score: 80 };
  }

  // Ordered subsequence match with word-boundary or contiguous-chunk anchor
  let qIdx = 0;
  let firstMatchIdx = -1;
  let prevMatchIdx = -2;
  let currentRun = 0;
  let maxContiguousRun = 0;
  let allOnWordBoundaries = true;

  for (let cIdx = 0; cIdx < normCandidate.length && qIdx < strippedQuery.length; cIdx++) {
    if (normCandidate[cIdx] === strippedQuery[qIdx]) {
      if (firstMatchIdx === -1) {
        firstMatchIdx = cIdx;
      }
      if (cIdx === prevMatchIdx + 1) {
        currentRun += 1;
      } else {
        currentRun = 1;
      }
      if (currentRun > maxContiguousRun) {
        maxContiguousRun = currentRun;
      }
      if (!isWordBoundary(candidate, cIdx)) {
        allOnWordBoundaries = false;
      }
      prevMatchIdx = cIdx;
      qIdx++;
    }
  }

  if (qIdx === strippedQuery.length && firstMatchIdx !== -1) {
    const firstAtBoundary = isWordBoundary(candidate, firstMatchIdx);
    const passesQualityGuard =
      strippedQuery.length <= 3
        ? firstAtBoundary || maxContiguousRun >= 2
        : (firstAtBoundary && maxContiguousRun >= 2) ||
          maxContiguousRun >= 3 ||
          allOnWordBoundaries;

    if (passesQualityGuard) {
      return { matched: true, score: 68 + Math.min(10, maxContiguousRun * 2) };
    }
  }

  // Multi-token letter containment (e.g. "access_user" for "users": contains all letters u,s,e,r,s and token "user" shares prefix)
  if (
    strippedQuery.length >= 3 &&
    containsAllLettersWithMultiplicity(strippedCandidate, strippedQuery)
  ) {
    const minStem = Math.min(3, strippedQuery.length);
    const stemPrefix = strippedQuery.slice(0, minStem);
    const tokens = splitWordTokens(candidate, caseSensitive);
    if (tokens.some((tok) => tok.startsWith(stemPrefix) || strippedQuery.startsWith(tok))) {
      return { matched: true, score: 64 };
    }
  }

  return { matched: false, score: -1 };
}

export interface CatalogSearchHit {
  key: string;
  connectionId: string;
  connectionName: string;
  dialect: DbDialect;
  database: string;
  schema: string;
  objectName: string;
  objectKind: SchemaObjectSummary['kind'];
  columnName?: string;
  columnType?: string;
  dragSql: string;
}

interface ScoredHit {
  tier: number;
  score: number;
  hit: CatalogSearchHit;
}

export function searchCatalogBundles(args: {
  query: string;
  connections: ConnectionProfile[];
  schemaBundles: Record<string, DatabaseSchemaBundle>;
  mode?: ExplorerSearchMode;
  caseSensitive?: boolean;
  limit?: number;
}): CatalogSearchHit[] {
  const rawQuery = args.query.trim();
  const mode: ExplorerSearchMode = args.mode ?? 'similar';
  if (rawQuery.length === 0 || (rawQuery.length < 2 && mode !== 'exact')) {
    return [];
  }

  const searchOpts: ExplorerSearchOptions = {
    mode,
    caseSensitive: args.caseSensitive,
  };
  const limit = args.limit ?? 60;
  const connById = new Map<string, ConnectionProfile>();
  for (const c of args.connections) {
    connById.set(c.id, c);
  }

  const hasDotInQuery = rawQuery.includes('.');
  const scored: ScoredHit[] = [];

  for (const [bundleKey, bundle] of Object.entries(args.schemaBundles)) {
    if (!bundle) continue;
    const sepIdx = bundleKey.indexOf('::');
    if (sepIdx <= 0) continue;
    const connId = bundleKey.slice(0, sepIdx);
    const dbName = bundleKey.slice(sepIdx + 2);
    const conn = connById.get(connId);
    if (!conn) continue;

    for (const obj of bundle.objects) {
      const objMatch = matchExplorerName(obj.name, rawQuery, searchOpts);
      const qualifiedMatch =
        !objMatch.matched && hasDotInQuery
          ? matchExplorerName(`${obj.schema}.${obj.name}`, rawQuery, searchOpts)
          : { matched: false, score: -1 };

      if (objMatch.matched || qualifiedMatch.matched) {
        const bestScore = Math.max(objMatch.score, qualifiedMatch.score);
        scored.push({
          tier: 0,
          score: bestScore,
          hit: {
            key: `obj:${connId}::${dbName}::${obj.schema}::${obj.kind}::${obj.name}`,
            connectionId: connId,
            connectionName: conn.name,
            dialect: conn.dialect,
            database: dbName,
            schema: obj.schema,
            objectName: obj.name,
            objectKind: obj.kind,
            dragSql: formatDragSqlIdentifier({
              dialect: conn.dialect,
              kind: 'object',
              schema: obj.schema,
              objectName: obj.name,
            }),
          },
        });
      }

      for (const col of obj.columns ?? []) {
        const colMatch = matchExplorerName(col.name, rawQuery, searchOpts);
        if (colMatch.matched) {
          scored.push({
            tier: 1,
            score: colMatch.score,
            hit: {
              key: `col:${connId}::${dbName}::${obj.schema}::${obj.name}::${col.name}`,
              connectionId: connId,
              connectionName: conn.name,
              dialect: conn.dialect,
              database: dbName,
              schema: obj.schema,
              objectName: obj.name,
              objectKind: obj.kind,
              columnName: col.name,
              columnType: col.dataType,
              dragSql: formatDragSqlIdentifier({
                dialect: conn.dialect,
                kind: 'column',
                schema: obj.schema,
                objectName: obj.name,
                columnName: col.name,
              }),
            },
          });
        }
      }
    }
  }

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if (a.score !== b.score) return b.score - a.score;
    return a.hit.objectName.localeCompare(b.hit.objectName, undefined, { sensitivity: 'base' });
  });

  return scored.slice(0, limit).map((s) => s.hit);
}

export function listUnindexedDatabases(args: {
  connections: ConnectionProfile[];
  databasesByConn: Record<string, string[]>;
  schemaBundles: Record<string, DatabaseSchemaBundle>;
  disconnectedIds?: Record<string, boolean>;
}): Array<{ connectionId: string; database: string }> {
  const out: Array<{ connectionId: string; database: string }> = [];
  const seen = new Set<string>();

  for (const conn of args.connections) {
    if (args.disconnectedIds?.[conn.id]) continue;
    const loadedDbs = args.databasesByConn[conn.id];
    if (!loadedDbs || loadedDbs.length === 0) continue;

    for (const db of loadedDbs) {
      const key = `${conn.id}::${db}`;
      if (!seen.has(key) && !args.schemaBundles[key]) {
        seen.add(key);
        out.push({ connectionId: conn.id, database: db });
      }
    }
  }

  return out;
}
