export interface SqlParameterInfo {
  name: string;
  rawToken: string;
  kind: 'colon' | 'braced';
}

export interface SqlParameterValue {
  value: string;
  asRaw?: boolean;
}

/**
 * Extracts `:param` and `${param}` placeholders from SQL while ignoring:
 * - Single-quoted strings ('...')
 * - Double-quoted identifiers ("...")
 * - Bracketed identifiers ([...])
 * - Line comments (-- ...) and block comments (/* ... *\/)
 * - PostgreSQL type casts (::type)
 * - Time literals (12:30:00)
 */
export function extractSqlParameters(sql: string): SqlParameterInfo[] {
  const seen = new Map<string, SqlParameterInfo>();
  const len = sql.length;
  let i = 0;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    // Single-quoted string
    if (ch === "'") {
      i++;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      continue;
    }
    // Double-quoted or bracketed identifier
    if (ch === '"' || ch === '[') {
      const close = ch === '[' ? ']' : '"';
      i++;
      while (i < len && sql[i] !== close) i++;
      i++;
      continue;
    }

    // ${paramName}
    if (ch === '$' && next === '{') {
      const m = /^\$\{([a-zA-Z_][a-zA-Z0-9_]*)\}/.exec(sql.slice(i));
      if (m) {
        const name = m[1];
        if (!seen.has(name)) {
          seen.set(name, { name, rawToken: m[0], kind: 'braced' });
        }
        i += m[0].length;
        continue;
      }
    }

    // :paramName (ignore ::cast and preceding word/digit like 12:30 or http://)
    if (ch === ':') {
      if (next === ':') {
        i += 2;
        continue;
      }
      const prev = i > 0 ? sql[i - 1] : '';
      if (!/[a-zA-Z0-9_:]/.test(prev)) {
        const m = /^:([a-zA-Z_][a-zA-Z0-9_]*)/.exec(sql.slice(i));
        if (m) {
          const name = m[1];
          if (!seen.has(name)) {
            seen.set(name, { name, rawToken: m[0], kind: 'colon' });
          }
          i += m[0].length;
          continue;
        }
      }
    }

    i++;
  }

  return Array.from(seen.values());
}

function formatParamSqlLiteral(input: SqlParameterValue): string {
  if (input.asRaw) {
    return input.value;
  }
  const trimmed = input.value.trim();
  if (trimmed === '' || trimmed.toUpperCase() === 'NULL') {
    return 'NULL';
  }
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return trimmed;
  }
  if (/^'.*'$/.test(trimmed)) {
    return trimmed;
  }
  return `'${input.value.replace(/'/g, "''")}'`;
}

/**
 * Substitutes `:param` and `${param}` placeholders outside strings/comments.
 */
export function substituteSqlParameters(
  sql: string,
  values: Record<string, SqlParameterValue>
): string {
  const out: string[] = [];
  const len = sql.length;
  let i = 0;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (ch === '-' && next === '-') {
      const start = i;
      i += 2;
      while (i < len && sql[i] !== '\n') i++;
      out.push(sql.slice(start, i));
      continue;
    }
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out.push(sql.slice(start, i));
      continue;
    }
    if (ch === "'") {
      const start = i;
      i++;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      out.push(sql.slice(start, i));
      continue;
    }
    if (ch === '"' || ch === '[') {
      const close = ch === '[' ? ']' : '"';
      const start = i;
      i++;
      while (i < len && sql[i] !== close) i++;
      i++;
      out.push(sql.slice(start, i));
      continue;
    }

    if (ch === '$' && next === '{') {
      const m = /^\$\{([a-zA-Z_][a-zA-Z0-9_]*)\}/.exec(sql.slice(i));
      if (m && Object.prototype.hasOwnProperty.call(values, m[1])) {
        out.push(formatParamSqlLiteral(values[m[1]]));
        i += m[0].length;
        continue;
      }
    }

    if (ch === ':') {
      if (next === ':') {
        out.push('::');
        i += 2;
        continue;
      }
      const prev = i > 0 ? sql[i - 1] : '';
      if (!/[a-zA-Z0-9_:]/.test(prev)) {
        const m = /^:([a-zA-Z_][a-zA-Z0-9_]*)/.exec(sql.slice(i));
        if (m && Object.prototype.hasOwnProperty.call(values, m[1])) {
          out.push(formatParamSqlLiteral(values[m[1]]));
          i += m[0].length;
          continue;
        }
      }
    }

    out.push(ch);
    i++;
  }

  return out.join('');
}
