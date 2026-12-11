import type { CellValue, ColumnMeta } from '../../../shared/types';

export async function captureGridScreenshot(args: {
  title: string;
  columns: ColumnMeta[];
  rows: CellValue[][];
  isDark: boolean;
  mode: 'clipboard' | 'download';
}): Promise<boolean> {
  const { title, columns, rows, isDark, mode } = args;
  if (typeof document === 'undefined' || columns.length === 0) return false;

  const maxCols = Math.min(columns.length, 14);
  const maxRows = Math.min(rows.length, 30);
  const visibleCols = columns.slice(0, maxCols);
  const visibleRows = rows.slice(0, maxRows);

  const paddingX = 12;
  const colW = 148;
  const headerTopH = 38;
  const colHeaderH = 32;
  const rowH = 26;
  const width = Math.max(420, visibleCols.length * colW);
  const height = headerTopH + colHeaderH + Math.max(1, visibleRows.length) * rowH + 8;

  const canvas = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.scale(dpr, dpr);

  const bg = isDark ? '#0b1220' : '#ffffff';
  const headerBg = isDark ? '#111a2e' : '#f1f5f9';
  const zebraBg = isDark ? '#0f172a' : '#f8fafc';
  const border = isDark ? '#23304a' : '#cbd5e1';
  const textPrimary = isDark ? '#e2e8f0' : '#0f172a';
  const textMuted = isDark ? '#94a3b8' : '#64748b';
  const accent = '#38bdf8';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Title bar
  ctx.fillStyle = headerBg;
  ctx.fillRect(0, 0, width, headerTopH);
  ctx.strokeStyle = border;
  ctx.beginPath();
  ctx.moveTo(0, headerTopH);
  ctx.lineTo(width, headerTopH);
  ctx.stroke();

  ctx.fillStyle = textPrimary;
  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, paddingX, 24);

  ctx.fillStyle = textMuted;
  ctx.font = '11px ui-monospace, Consolas, monospace';
  const metaText = `${rows.length} rows · ${columns.length} cols`;
  const metaW = ctx.measureText(metaText).width;
  ctx.fillText(metaText, width - metaW - paddingX, 23);

  // Column headers
  ctx.fillStyle = headerBg;
  ctx.fillRect(0, headerTopH, width, colHeaderH);
  visibleCols.forEach((col, cIdx) => {
    const x = cIdx * colW;
    ctx.strokeStyle = border;
    ctx.strokeRect(x, headerTopH, colW, colHeaderH);
    ctx.fillStyle = accent;
    ctx.font = '600 11.5px ui-monospace, Consolas, monospace';
    const label = col.name.length > 18 ? `${col.name.slice(0, 17)}…` : col.name;
    ctx.fillText(label, x + 8, headerTopH + 20);
  });

  // Rows
  if (visibleRows.length === 0) {
    ctx.fillStyle = textMuted;
    ctx.font = 'italic 12px system-ui, sans-serif';
    ctx.fillText('No rows returned', paddingX, headerTopH + colHeaderH + 20);
  } else {
    visibleRows.forEach((row, rIdx) => {
      const y = headerTopH + colHeaderH + rIdx * rowH;
      if (rIdx % 2 === 1) {
        ctx.fillStyle = zebraBg;
        ctx.fillRect(0, y, width, rowH);
      }
      visibleCols.forEach((_, cIdx) => {
        const x = cIdx * colW;
        ctx.strokeStyle = border;
        ctx.strokeRect(x, y, colW, rowH);
        const val = row[cIdx];
        const isNull = val === null || val === undefined;
        ctx.fillStyle = isNull ? textMuted : textPrimary;
        ctx.font = isNull
          ? 'italic 11px ui-monospace, Consolas, monospace'
          : '11px ui-monospace, Consolas, monospace';
        const raw = isNull ? 'NULL' : String(val).replace(/\r?\n/g, ' ');
        const clipped = raw.length > 19 ? `${raw.slice(0, 18)}…` : raw;
        ctx.fillText(clipped, x + 8, y + 17);
      });
    });
  }

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return false;

  if (
    mode === 'clipboard' &&
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    } catch {
      // Fallback to download if image clipboard is denied
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[^a-z0-9_-]+/gi, '_') || 'grid'}.png`;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}
