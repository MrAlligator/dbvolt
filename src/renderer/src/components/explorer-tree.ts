import type { DbDialect, SchemaObjectSummary } from '../../../shared/types';

export type ExplorerCategoryKind = SchemaObjectSummary['kind'];

export interface ExplorerCategoryGroup {
  kind: ExplorerCategoryKind;
  items: SchemaObjectSummary[];
  count: number;
}

export function dialectUsesSchemas(dialect: DbDialect): boolean {
  return dialect === 'mssql' || dialect === 'postgres';
}

export function getCategoriesForDialect(dialect: DbDialect): ExplorerCategoryKind[] {
  if (dialect === 'sqlite') {
    return ['table', 'view'];
  }
  return ['table', 'view', 'procedure', 'function'];
}

export function groupSchemaObjectsByCategory(
  objects: SchemaObjectSummary[],
  dialect: DbDialect,
  filterText: string
): ExplorerCategoryGroup[] {
  const categories = getCategoriesForDialect(dialect);
  const lowerFilter = filterText.trim().toLowerCase();

  const buckets = new Map<ExplorerCategoryKind, SchemaObjectSummary[]>();
  for (const cat of categories) {
    buckets.set(cat, []);
  }

  for (const obj of objects) {
    if (lowerFilter && !obj.name.toLowerCase().includes(lowerFilter)) {
      continue;
    }
    const bucket = buckets.get(obj.kind);
    if (bucket) {
      bucket.push(obj);
    }
  }

  return categories.map((kind) => {
    const items = (buckets.get(kind) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    );
    return {
      kind,
      items,
      count: items.length,
    };
  });
}
