import { describe, expect, it } from 'vitest';
import { extractSqlParameters, substituteSqlParameters } from '../../src/shared/sql-parameters';

describe('SQL Parameter Extraction & Substitution', () => {
  it('extracts :param and ${param} while ignoring strings, comments, casts, and timestamps', () => {
    const sql = `
      -- :ignored_comment
      /* \${ignored_block} */
      SELECT id::text, 'literal :not_a_param', '12:30:00'
      FROM orders
      WHERE code = :jo_code
        AND qty >= \${min_qty}
        AND status = :status
        AND backup_code = :jo_code;
    `;
    const params = extractSqlParameters(sql);
    expect(params.map((p) => p.name)).toEqual(['jo_code', 'min_qty', 'status']);
  });

  it('substitutes string, numeric, NULL, and raw values safely', () => {
    const sql = 'SELECT * FROM orders WHERE code = :code AND qty >= ${qty} AND note = :note AND id IN (${ids});';
    const rendered = substituteSqlParameters(sql, {
      code: { value: "O'Brien" },
      qty: { value: '25.5' },
      note: { value: 'NULL' },
      ids: { value: '1, 2, 3', asRaw: true },
    });
    expect(rendered).toBe(
      "SELECT * FROM orders WHERE code = 'O''Brien' AND qty >= 25.5 AND note = NULL AND id IN (1, 2, 3);"
    );
  });
});
