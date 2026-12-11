import { describe, expect, it } from 'vitest';
import {
  applyClauseSuggestion,
  getClauseSuggestions,
} from '../../src/shared/filter-clause-suggestions';
import type { ColumnMeta } from '../../src/shared/types';

const cols: ColumnMeta[] = [
  { name: 'room_id', dataType: 'int', isPrimaryKey: true },
  { name: 'room_name', dataType: 'varchar(100)' },
  { name: 'capacity', dataType: 'int' },
  { name: 'status', dataType: 'varchar(20)' },
];

describe('filter-clause-suggestions', () => {
  it('suggests matching table columns in WHERE and operators after a column name', () => {
    const colMatches = getClauseSuggestions({
      kind: 'where',
      text: 'room',
      cursorOffset: 4,
      columns: cols,
    });
    expect(colMatches.suggestions.map((s) => s.label)).toEqual(['room_id', 'room_name']);

    const opMatches = getClauseSuggestions({
      kind: 'where',
      text: 'status ',
      cursorOffset: 7,
      columns: cols,
    });
    expect(opMatches.suggestions.some((s) => s.label === '=')).toBe(true);
    expect(opMatches.suggestions.some((s) => s.label === 'LIKE')).toBe(true);
  });

  it('suggests columns after AND/OR in WHERE and ASC/DESC after column in ORDER BY', () => {
    const afterAnd = getClauseSuggestions({
      kind: 'where',
      text: "status = 'active' AND cap",
      cursorOffset: 25,
      columns: cols,
    });
    expect(afterAnd.suggestions.map((s) => s.label)).toEqual(['capacity']);

    const orderDir = getClauseSuggestions({
      kind: 'orderBy',
      text: 'room_id ',
      cursorOffset: 8,
      columns: cols,
    });
    expect(orderDir.suggestions.map((s) => s.label)).toEqual(['DESC', 'ASC']);

    const applied = applyClauseSuggestion(
      "status = 'active' AND cap",
      25,
      afterAnd.suggestions[0]
    );
    expect(applied.nextText).toBe("status = 'active' AND capacity ");
  });
});
