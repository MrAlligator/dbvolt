import type { DatabaseSchemaBundle, DbDialect, SchemaBundleObject } from './types';

export interface DataDictionaryOptions {
  dialect?: DbDialect;
  title?: string;
  includeViews?: boolean;
  generatedAt?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeMd(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function selectDictionaryObjects(
  bundle: DatabaseSchemaBundle,
  includeViews: boolean
): SchemaBundleObject[] {
  return bundle.objects
    .filter((o) => o.kind === 'table' || (includeViews && o.kind === 'view'))
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'table' ? -1 : 1;
      return `${a.schema}.${a.name}`.localeCompare(`${b.schema}.${b.name}`);
    });
}

function computeDictionaryStats(objects: SchemaBundleObject[]): {
  tables: number;
  views: number;
  columns: number;
  foreignKeys: number;
} {
  let tables = 0;
  let views = 0;
  let columns = 0;
  let foreignKeys = 0;

  for (const obj of objects) {
    if (obj.kind === 'view') views++;
    else tables++;
    const cols = obj.columns ?? [];
    columns += cols.length;
    for (const c of cols) {
      if (c.foreignKey) foreignKeys++;
    }
  }
  return { tables, views, columns, foreignKeys };
}

/** Generates a Markdown Data Dictionary document from a DatabaseSchemaBundle. */
export function buildDataDictionaryMarkdown(
  bundle: DatabaseSchemaBundle,
  opts?: DataDictionaryOptions
): string {
  const includeViews = opts?.includeViews ?? true;
  const objects = selectDictionaryObjects(bundle, includeViews);
  const stats = computeDictionaryStats(objects);
  const title = opts?.title?.trim() || `Data Dictionary — ${bundle.database}`;
  const generatedAt = opts?.generatedAt || new Date().toISOString().slice(0, 19).replace('T', ' ');
  const dialectLabel = (opts?.dialect || 'sql').toUpperCase();

  const lines: string[] = [
    `# ${title}`,
    '',
    `- **Database:** \`${bundle.database}\``,
    `- **Engine:** ${dialectLabel}`,
    `- **Generated:** ${generatedAt}`,
    `- **Summary:** ${stats.tables} Tables, ${stats.views} Views, ${stats.columns} Columns, ${stats.foreignKeys} Foreign Keys`,
    '',
  ];

  if (objects.length === 0) {
    lines.push('_No tables or views found in schema bundle._');
    return lines.join('\n');
  }

  lines.push('## Objects Overview', '');
  lines.push('| # | Object | Type | Columns |');
  lines.push('| ---: | :--- | :--- | ---: |');
  objects.forEach((obj, idx) => {
    lines.push(
      `| ${idx + 1} | \`${escapeMd(obj.schema)}.${escapeMd(obj.name)}\` | ${obj.kind.toUpperCase()} | ${
        obj.columns?.length ?? 0
      } |`
    );
  });
  lines.push('');

  for (const obj of objects) {
    lines.push(`## ${obj.schema}.${obj.name} (${obj.kind.toUpperCase()})`, '');
    const cols = obj.columns ?? [];
    if (cols.length === 0) {
      lines.push('_No column metadata._', '');
      continue;
    }

    lines.push('| # | Column | Data Type | Nullable | Key | Foreign Key |');
    lines.push('| ---: | :--- | :--- | :--- | :--- | :--- |');
    cols.forEach((col, cIdx) => {
      const nullable = col.nullable === false ? 'NOT NULL' : 'NULL';
      const keyBadge = col.isPrimaryKey ? 'PK' : col.isAutoIncrement ? 'AI' : '';
      const fkText = col.foreignKey
        ? `${col.foreignKey.referencedSchema}.${col.foreignKey.referencedTable}.${col.foreignKey.referencedColumn}`
        : '';
      lines.push(
        `| ${cIdx + 1} | \`${escapeMd(col.name)}\` | \`${escapeMd(col.dataType || '')}\` | ${nullable} | ${keyBadge} | ${
          fkText ? `\`${escapeMd(fkText)}\`` : ''
        } |`
      );
    });
    lines.push('');
  }

  return lines.join('\n');
}

/** Generates a self-contained, print-ready HTML Data Dictionary from a DatabaseSchemaBundle. */
export function buildDataDictionaryHtml(
  bundle: DatabaseSchemaBundle,
  opts?: DataDictionaryOptions
): string {
  const includeViews = opts?.includeViews ?? true;
  const objects = selectDictionaryObjects(bundle, includeViews);
  const stats = computeDictionaryStats(objects);
  const title = opts?.title?.trim() || `Data Dictionary — ${bundle.database}`;
  const generatedAt = opts?.generatedAt || new Date().toISOString().slice(0, 19).replace('T', ' ');
  const dialectLabel = (opts?.dialect || 'sql').toUpperCase();

  const sectionsHtml = objects
    .map((obj) => {
      const cols = obj.columns ?? [];
      const rowsHtml = cols
        .map((col, idx) => {
          const nullable = col.nullable === false ? 'NOT NULL' : 'NULL';
          const pkTag = col.isPrimaryKey ? '<span class="badge pk">PK</span>' : '';
          const fkTag = col.foreignKey
            ? `<span class="badge fk">FK → ${escapeHtml(
                `${col.foreignKey.referencedSchema}.${col.foreignKey.referencedTable}.${col.foreignKey.referencedColumn}`
              )}</span>`
            : '';
          return `<tr>
            <td class="num">${idx + 1}</td>
            <td class="mono">${escapeHtml(col.name)}</td>
            <td class="mono muted">${escapeHtml(col.dataType || '')}</td>
            <td>${nullable}</td>
            <td>${pkTag} ${fkTag}</td>
          </tr>`;
        })
        .join('\n');

      return `<section class="obj-card">
        <div class="obj-header">
          <h2>${escapeHtml(`${obj.schema}.${obj.name}`)}</h2>
          <span class="kind">${escapeHtml(obj.kind.toUpperCase())} · ${cols.length} cols</span>
        </div>
        <table>
          <thead>
            <tr><th>#</th><th>Column</th><th>Data Type</th><th>Nullable</th><th>Keys / Relations</th></tr>
          </thead>
          <tbody>${rowsHtml || '<tr><td colspan="5" class="muted">No columns</td></tr>'}</tbody>
        </table>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { color-scheme: light dark; }
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; padding: 24px; background: #0f172a; color: #e2e8f0; line-height: 1.5; }
    .container { max-width: 1040px; margin: 0 auto; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    .meta { color: #94a3b8; font-size: 13px; margin-bottom: 18px; }
    .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 22px; }
    .stat { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 10px 14px; }
    .stat .k { font-size: 11px; color: #94a3b8; text-transform: uppercase; }
    .stat .v { font-size: 18px; font-weight: 700; color: #f8fafc; }
    .obj-card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; margin-bottom: 16px; overflow: hidden; break-inside: avoid; }
    .obj-header { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; background: #0b1220; border-bottom: 1px solid #334155; }
    .obj-header h2 { margin: 0; font-size: 14px; font-family: ui-monospace, monospace; }
    .kind { font-size: 11px; color: #38bdf8; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { padding: 7px 12px; border-bottom: 1px solid #273549; text-align: left; }
    th { color: #94a3b8; font-weight: 600; font-size: 11px; text-transform: uppercase; }
    .num { width: 36px; color: #64748b; text-align: right; }
    .mono { font-family: ui-monospace, Consolas, monospace; }
    .muted { color: #94a3b8; }
    .badge { display: inline-block; padding: 1px 6px; border-radius: 4px; font-size: 11px; font-weight: 600; margin-right: 4px; }
    .badge.pk { background: rgba(251, 191, 36, 0.18); color: #fbbf24; }
    .badge.fk { background: rgba(56, 189, 248, 0.16); color: #38bdf8; }
    @media print {
      body { background: #fff; color: #0f172a; padding: 0; }
      .stat, .obj-card { background: #fff; border-color: #cbd5e1; }
      .obj-header { background: #f8fafc; border-color: #cbd5e1; }
      .stat .v { color: #0f172a; }
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">Database: <strong>${escapeHtml(bundle.database)}</strong> · Engine: ${escapeHtml(dialectLabel)} · Generated: ${escapeHtml(generatedAt)}</div>
    <div class="stats">
      <div class="stat"><div class="k">Tables</div><div class="v">${stats.tables}</div></div>
      <div class="stat"><div class="k">Views</div><div class="v">${stats.views}</div></div>
      <div class="stat"><div class="k">Columns</div><div class="v">${stats.columns}</div></div>
      <div class="stat"><div class="k">Foreign Keys</div><div class="v">${stats.foreignKeys}</div></div>
    </div>
    ${sectionsHtml}
  </div>
</body>
</html>`;
}
