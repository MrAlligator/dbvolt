import type { ColumnMeta } from './types';

export interface ClauseSuggestionItem {
  label: string;
  detail?: string;
  insertText: string;
  kind: 'column' | 'operator' | 'keyword';
  isPrimaryKey?: boolean;
}

const WHERE_OPERATORS: ClauseSuggestionItem[] = [
  { label: '=', detail: 'Equals', insertText: '= ', kind: 'operator' },
  { label: '!=', detail: 'Not equals', insertText: '!= ', kind: 'operator' },
  { label: 'LIKE', detail: 'Pattern match', insertText: "LIKE '%%'", kind: 'operator' },
  { label: 'IN', detail: 'List match', insertText: 'IN ()', kind: 'operator' },
  { label: 'IS NULL', detail: 'Null check', insertText: 'IS NULL ', kind: 'operator' },
  { label: 'IS NOT NULL', detail: 'Not null check', insertText: 'IS NOT NULL ', kind: 'operator' },
  { label: '>', detail: 'Greater than', insertText: '> ', kind: 'operator' },
  { label: '<', detail: 'Less than', insertText: '< ', kind: 'operator' },
  { label: '>=', detail: 'Greater or equal', insertText: '>= ', kind: 'operator' },
  { label: '<=', detail: 'Less or equal', insertText: '<= ', kind: 'operator' },
];

const ORDER_DIRECTIONS: ClauseSuggestionItem[] = [
  { label: 'DESC', detail: 'Descending', insertText: 'DESC', kind: 'keyword' },
  { label: 'ASC', detail: 'Ascending', insertText: 'ASC', kind: 'keyword' },
];

const WHERE_CONNECTORS: ClauseSuggestionItem[] = [
  { label: 'AND', detail: 'Combine conditions', insertText: 'AND ', kind: 'keyword' },
  { label: 'OR', detail: 'Alternative condition', insertText: 'OR ', kind: 'keyword' },
];

function extractTokensBeforeCursor(text: string, cursorOffset: number): {
  currentWord: string;
  tokenStart: number;
  previousWords: string[];
  endsWithSpace: boolean;
} {
  const prefix = text.slice(0, Math.max(0, Math.min(cursorOffset, text.length)));
  const endsWithSpace = /\s$/.test(prefix);
  const match = /([A-Za-z0-9_[\]`".]*)$/.exec(prefix);
  const currentWord = endsWithSpace ? '' : match?.[1] ?? '';
  const tokenStart = prefix.length - currentWord.length;

  const beforeCurrent = prefix.slice(0, tokenStart).trim();
  const previousWords = beforeCurrent
    ? beforeCurrent.split(/\s+/).filter(Boolean)
    : [];

  return { currentWord, tokenStart, previousWords, endsWithSpace };
}

function filterColumnsByPrefix(
  columns: ColumnMeta[],
  query: string
): ClauseSuggestionItem[] {
  const cleanQuery = query.replace(/[[\]`"]/g, '').toLowerCase();
  const scored = columns
    .map((c) => {
      const lower = c.name.toLowerCase();
      if (!cleanQuery) return { col: c, rank: 1 };
      if (lower.startsWith(cleanQuery)) return { col: c, rank: 0 };
      if (lower.includes(cleanQuery)) return { col: c, rank: 1 };
      return null;
    })
    .filter((item): item is { col: ColumnMeta; rank: number } => item !== null)
    .sort((a, b) => a.rank - b.rank || a.col.name.localeCompare(b.col.name));

  return scored.slice(0, 12).map(({ col }) => ({
    label: col.name,
    detail: col.dataType,
    insertText: `${col.name} `,
    kind: 'column',
    isPrimaryKey: col.isPrimaryKey,
  }));
}

export function getClauseSuggestions(args: {
  kind: 'where' | 'orderBy';
  text: string;
  cursorOffset: number;
  columns: ColumnMeta[];
}): {
  tokenStart: number;
  suggestions: ClauseSuggestionItem[];
} {
  const { kind, text, cursorOffset, columns } = args;
  const { currentWord, tokenStart, previousWords, endsWithSpace } =
    extractTokensBeforeCursor(text, cursorOffset);

  const colNameSet = new Set(columns.map((c) => c.name.toLowerCase()));
  const lastPrev = (previousWords[previousWords.length - 1] ?? '')
    .replace(/[[\]`",()]/g, '')
    .toLowerCase();

  if (kind === 'orderBy') {
    if (endsWithSpace && colNameSet.has(lastPrev)) {
      return { tokenStart, suggestions: ORDER_DIRECTIONS };
    }
    if (!endsWithSpace && currentWord) {
      const upper = currentWord.toUpperCase();
      const dirMatches = ORDER_DIRECTIONS.filter((d) =>
        d.label.startsWith(upper)
      );
      if (colNameSet.has(lastPrev) && dirMatches.length > 0) {
        return { tokenStart, suggestions: dirMatches };
      }
    }
    return {
      tokenStart,
      suggestions: filterColumnsByPrefix(columns, currentWord),
    };
  }

  // WHERE clause suggestions
  if (endsWithSpace && colNameSet.has(lastPrev)) {
    return { tokenStart, suggestions: WHERE_OPERATORS };
  }

  const prevUpper = lastPrev.toUpperCase();
  const isAfterConnectorOrOpen =
    previousWords.length === 0 ||
    prevUpper === 'AND' ||
    prevUpper === 'OR' ||
    prevUpper === 'WHERE' ||
    prevUpper === '(';

  if (isAfterConnectorOrOpen || !endsWithSpace) {
    const colSuggestions = filterColumnsByPrefix(columns, currentWord);
    if (!endsWithSpace && currentWord) {
      const kwMatches = WHERE_CONNECTORS.filter((k) =>
        k.label.startsWith(currentWord.toUpperCase())
      );
      if (colSuggestions.length > 0) {
        return { tokenStart, suggestions: colSuggestions };
      }
      if (kwMatches.length > 0) {
        return { tokenStart, suggestions: kwMatches };
      }
    }
    return { tokenStart, suggestions: colSuggestions };
  }

  // After a literal/value + space (not a column name and not an operator)
  const isAfterOperator = [
    '=',
    '!=',
    '<>',
    '>',
    '<',
    '>=',
    '<=',
    'LIKE',
    'IN',
    'NOT',
    'IS',
  ].includes(prevUpper);

  if (isAfterOperator) {
    return { tokenStart, suggestions: [] };
  }

  return { tokenStart, suggestions: WHERE_CONNECTORS };
}

export function applyClauseSuggestion(
  text: string,
  cursorOffset: number,
  suggestion: ClauseSuggestionItem
): { nextText: string; nextCursor: number } {
  const { tokenStart } = extractTokensBeforeCursor(text, cursorOffset);
  const before = text.slice(0, tokenStart);
  const after = text.slice(Math.max(tokenStart, cursorOffset));
  const nextText = `${before}${suggestion.insertText}${after}`;
  const insideQuotes = suggestion.insertText === "LIKE '%%'" || suggestion.insertText === 'IN ()';
  const nextCursor = insideQuotes
    ? before.length + suggestion.insertText.length - (suggestion.insertText === "LIKE '%%'" ? 2 : 1)
    : before.length + suggestion.insertText.length;
  return { nextText, nextCursor };
}
