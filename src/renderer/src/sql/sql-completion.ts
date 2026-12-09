import type {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
} from '@codemirror/autocomplete';
import type { DatabaseSchemaBundle, SchemaBundleObject } from '../../../shared/types';

export interface SqlCompletionItem {
  label: string;
  type: 'table' | 'view' | 'column' | 'function' | 'keyword';
  detail?: string;
  boost: number;
}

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

interface ParsedQueryReferences {
  referencedObjects: SchemaBundleObject[];
  aliasMap: Map<string, SchemaBundleObject>;
}

function parseQueryReferences(
  sql: string,
  bundle: DatabaseSchemaBundle
): ParsedQueryReferences {
  const referencedObjects: SchemaBundleObject[] = [];
  const aliasMap = new Map<string, SchemaBundleObject>();

  const byBareLower = new Map<string, SchemaBundleObject>();
  const byQualLower = new Map<string, SchemaBundleObject>();
  for (const obj of bundle.objects) {
    const bare = obj.name.toLowerCase();
    if (!byBareLower.has(bare) || obj.schema === bundle.defaultSchema) {
      byBareLower.set(bare, obj);
    }
    byQualLower.set(`${obj.schema.toLowerCase()}.${bare}`, obj);
  }

  const ident = `(?:\\[[^\\]]+\\]|"[^"]+"|\`[^\`]+\`|[A-Za-z_][A-Za-z0-9_$]*)`;
  const refRegex = new RegExp(
    `\\b(?:FROM|JOIN|UPDATE|INTO)\\s+(${ident})(?:\\s*\\.\\s*(${ident}))?(?:\\s+(?:AS\\s+)?([A-Za-z_][A-Za-z0-9_$]*))?`,
    'gi'
  );

  let match: RegExpExecArray | null;
  while ((match = refRegex.exec(sql)) !== null) {
    const part1 = stripIdentQuotes(match[1]);
    const part2 = match[2] ? stripIdentQuotes(match[2]) : null;
    const rawAlias = match[3] ?? null;

    const target = part2
      ? byQualLower.get(`${part1.toLowerCase()}.${part2.toLowerCase()}`)
      : byBareLower.get(part1.toLowerCase());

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
    // Substring LIKE '%query%' match! Earlier position scores slightly higher.
    return baseBoost + Math.max(1, 10 - Math.min(idx, 9));
  }
  return null;
}

export function extractCompletionToken(
  sql: string,
  cursorPos: number
): { from: number; qualifier: string | null; word: string; beforeTokenIdx: number } | null {
  const before = sql.slice(0, cursorPos);
  const dotMatch = /([A-Za-z_][A-Za-z0-9_$]*|\[[^\]]+\]|"[^"]+"|`[^`]+`)\.([A-Za-z0-9_$]*)$/.exec(
    before
  );
  if (dotMatch) {
    const qualifier = stripIdentQuotes(dotMatch[1]);
    const word = dotMatch[2];
    return {
      from: cursorPos - word.length,
      qualifier,
      word,
      beforeTokenIdx: cursorPos - dotMatch[0].length,
    };
  }

  const wordMatch = /([A-Za-z_][A-Za-z0-9_$]*)$/.exec(before);
  if (wordMatch) {
    return {
      from: cursorPos - wordMatch[1].length,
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
  bundle: DatabaseSchemaBundle | null
): SqlCompletionItem[] {
  const token = extractCompletionToken(fullSql, cursorPos);
  if (!token) return [];

  const queryLower = token.word.toLowerCase();
  const items: SqlCompletionItem[] = [];

  if (token.qualifier && bundle) {
    const qualLower = token.qualifier.toLowerCase();
    const { aliasMap } = parseQueryReferences(fullSql, bundle);

    // 1. Check alias or direct table name (e.g. a. or assetuser.)
    const aliasedTable =
      aliasMap.get(qualLower) ??
      bundle.objects.find((o) => o.name.toLowerCase() === qualLower);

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

    // 2. Check schema prefix (e.g. dbo. or hr.)
    const schemaObjects = bundle.objects.filter(
      (o) => o.schema.toLowerCase() === qualLower
    );
    for (const obj of schemaObjects) {
      const score = scoreMatch(obj.name.toLowerCase(), queryLower, 85);
      if (score !== null) {
        items.push({
          label: obj.name,
          type:
            obj.kind === 'view'
              ? 'view'
              : obj.kind === 'table'
                ? 'table'
                : 'function',
          detail: `${obj.schema} · ${obj.kind}`,
          boost: score,
        });
      }
    }
    return items.sort((a, b) => b.boost - a.boost);
  }

  // Unqualified completion (e.g. SELECT * FROM user, WHERE dept, etc.)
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

  if (bundle) {
    const { referencedObjects } = parseQueryReferences(fullSql, bundle);
    const referencedSet = new Set(referencedObjects);

    // Referenced table columns get top priority in SELECT / WHERE / ON / ORDER BY
    if (!isTableSlot) {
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

    // Tables, Views, Procedures, Functions (substring LIKE '%query%')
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
        items.push({
          label: displayLabel,
          type:
            obj.kind === 'view'
              ? 'view'
              : obj.kind === 'table'
                ? 'table'
                : 'function',
          detail: `${obj.schema} · ${obj.kind}`,
          boost: nameScore,
        });
      }
    }

    // Columns from other unreferenced tables when not strictly after FROM/JOIN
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
  table: 'class',
  view: 'interface',
  column: 'property',
  function: 'function',
  keyword: 'keyword',
};

export function createSmartSqlCompletionSource(
  getBundle: () => DatabaseSchemaBundle | null
): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const docText = context.state.doc.toString();
    const token = extractCompletionToken(docText, context.pos);

    if (!token) {
      if (!context.explicit) return null;
      return null;
    }

    if (!token.qualifier && token.word.length === 0 && !context.explicit) {
      return null;
    }

    const suggestions = computeSqlCompletions(docText, context.pos, getBundle());
    if (suggestions.length === 0) {
      return null;
    }

    const options: Completion[] = suggestions.map((s) => ({
      label: s.label,
      type: TYPE_TO_CM_CLASS[s.type],
      detail: s.detail,
      boost: s.boost,
    }));

    return {
      from: token.from,
      options,
      // Disable CodeMirror's scattered-character fuzzy filter so clean LIKE '%input%'
      // and prefix matches render without underlined S_U_S_E_R noise.
      filter: false,
    };
  };
}
