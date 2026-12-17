import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  setSearchQuery,
} from '@codemirror/search';
import type { EditorView, Panel } from '@codemirror/view';
import { getWorkspaceStore } from '../store/workspace-store';

const SVG_CHEVRON_RIGHT =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4l4 4-4 4"/></svg>';
const SVG_CHEVRON_DOWN =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>';
const SVG_ARROW_UP =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10l4-4 4 4"/></svg>';
const SVG_ARROW_DOWN =
  '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"/></svg>';
const SVG_CLOSE =
  '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';

function getSearchLabels() {
  const lang = getWorkspaceStore().getState().language;
  if (lang === 'id') {
    return {
      findPlaceholder: 'Cari...',
      replacePlaceholder: 'Ganti...',
      replaceBtn: 'Ganti',
      replaceAllBtn: 'Ganti Semua',
      noResults: 'Tidak ada hasil',
      resultsSuffix: 'hasil',
      toggleReplace: 'Buka/Tutup Ganti',
      matchCase: 'Cocokkan Huruf Besar/Kecil',
      wholeWord: 'Seluruh Kata',
      regexp: 'Ekspresi Reguler',
      prev: 'Sebelumnya (Shift+Enter)',
      next: 'Berikutnya (Enter)',
      close: 'Tutup (Esc)',
    };
  }
  return {
    findPlaceholder: 'Find...',
    replacePlaceholder: 'Replace...',
    replaceBtn: 'Replace',
    replaceAllBtn: 'Replace All',
    noResults: 'No results',
    resultsSuffix: 'results',
    toggleReplace: 'Toggle Replace',
    matchCase: 'Match Case',
    wholeWord: 'Whole Word',
    regexp: 'Regular Expression',
    prev: 'Previous (Shift+Enter)',
    next: 'Next (Enter)',
    close: 'Close (Esc)',
  };
}

function countMatches(view: EditorView, query: SearchQuery): { total: number; current: number } {
  if (!query.search) return { total: 0, current: 0 };
  const cursor = query.getCursor(view.state);
  const sel = view.state.selection.main;
  let total = 0;
  let current = 0;
  let step = cursor.next();
  while (!step.done) {
    total += 1;
    if (step.value.from === sel.from && step.value.to === sel.to) {
      current = total;
    }
    if (total >= 999) break;
    step = cursor.next();
  }
  return { total, current };
}

export function createCompactSearchPanel(view: EditorView): Panel {
  const labels = getSearchLabels();
  const dom = document.createElement('div');
  dom.className = 'cm-compact-search';

  let replaceOpen = false;
  const initQuery = getSearchQuery(view.state);

  let caseSensitive = initQuery.caseSensitive;
  let wholeWord = initQuery.wholeWord;
  let regexp = initQuery.regexp;

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'cm-cs-toggle';
  toggleBtn.title = labels.toggleReplace;
  toggleBtn.innerHTML = SVG_CHEVRON_RIGHT;

  const rowsWrap = document.createElement('div');
  rowsWrap.className = 'cm-cs-rows';

  // --- Find Row ---
  const findRow = document.createElement('div');
  findRow.className = 'cm-cs-row';

  const findBox = document.createElement('div');
  findBox.className = 'cm-cs-input-box';

  const findInput = document.createElement('input');
  findInput.type = 'text';
  findInput.placeholder = labels.findPlaceholder;
  findInput.value = initQuery.search;
  findInput.setAttribute('main-field', 'true');

  const mkFlagBtn = (label: string, title: string, active: boolean, onToggle: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cm-cs-flag${active ? ' is-active' : ''}`;
    btn.textContent = label;
    btn.title = title;
    btn.addEventListener('click', () => {
      onToggle();
      btn.classList.toggle('is-active');
      syncQuery();
    });
    return btn;
  };

  const caseBtn = mkFlagBtn('Aa', labels.matchCase, caseSensitive, () => {
    caseSensitive = !caseSensitive;
  });
  const wordBtn = mkFlagBtn('W', labels.wholeWord, wholeWord, () => {
    wholeWord = !wholeWord;
  });
  const regexBtn = mkFlagBtn('.*', labels.regexp, regexp, () => {
    regexp = !regexp;
  });

  findBox.append(findInput, caseBtn, wordBtn, regexBtn);

  const countSpan = document.createElement('span');
  countSpan.className = 'cm-cs-count';

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'cm-cs-icon-btn';
  prevBtn.title = labels.prev;
  prevBtn.innerHTML = SVG_ARROW_UP;
  prevBtn.addEventListener('click', () => {
    findPrevious(view);
    updateCount();
  });

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'cm-cs-icon-btn';
  nextBtn.title = labels.next;
  nextBtn.innerHTML = SVG_ARROW_DOWN;
  nextBtn.addEventListener('click', () => {
    findNext(view);
    updateCount();
  });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'cm-cs-icon-btn';
  closeBtn.title = labels.close;
  closeBtn.innerHTML = SVG_CLOSE;
  closeBtn.addEventListener('click', () => closeSearchPanel(view));

  findRow.append(findBox, countSpan, prevBtn, nextBtn, closeBtn);

  // --- Replace Row (collapsed by default) ---
  const replaceRow = document.createElement('div');
  replaceRow.className = 'cm-cs-row cm-cs-replace-row';
  replaceRow.style.display = 'none';

  const replaceInput = document.createElement('input');
  replaceInput.type = 'text';
  replaceInput.className = 'cm-cs-replace-input';
  replaceInput.placeholder = labels.replacePlaceholder;
  replaceInput.value = initQuery.replace;

  const replaceOneBtn = document.createElement('button');
  replaceOneBtn.type = 'button';
  replaceOneBtn.className = 'cm-cs-action-btn';
  replaceOneBtn.textContent = labels.replaceBtn;
  replaceOneBtn.addEventListener('click', () => {
    replaceNext(view);
    updateCount();
  });

  const replaceAllBtn = document.createElement('button');
  replaceAllBtn.type = 'button';
  replaceAllBtn.className = 'cm-cs-action-btn';
  replaceAllBtn.textContent = labels.replaceAllBtn;
  replaceAllBtn.addEventListener('click', () => {
    replaceAll(view);
    updateCount();
  });

  replaceRow.append(replaceInput, replaceOneBtn, replaceAllBtn);
  rowsWrap.append(findRow, replaceRow);
  dom.append(toggleBtn, rowsWrap);

  toggleBtn.addEventListener('click', () => {
    replaceOpen = !replaceOpen;
    replaceRow.style.display = replaceOpen ? 'flex' : 'none';
    toggleBtn.innerHTML = replaceOpen ? SVG_CHEVRON_DOWN : SVG_CHEVRON_RIGHT;
    if (replaceOpen) replaceInput.focus();
  });

  function updateCount(): void {
    const q = getSearchQuery(view.state);
    if (!q.search) {
      countSpan.textContent = '';
      return;
    }
    const { total, current } = countMatches(view, q);
    if (total === 0) {
      countSpan.textContent = labels.noResults;
    } else {
      const cap = total >= 999 ? '999+' : String(total);
      countSpan.textContent = current > 0 ? `${current}/${cap}` : `${cap} ${labels.resultsSuffix}`;
    }
  }

  function syncQuery(): void {
    const next = new SearchQuery({
      search: findInput.value,
      replace: replaceInput.value,
      caseSensitive,
      wholeWord,
      regexp,
    });
    view.dispatch({ effects: setSearchQuery.of(next) });
    updateCount();
  }

  findInput.addEventListener('input', syncQuery);
  replaceInput.addEventListener('input', syncQuery);

  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) findPrevious(view);
      else findNext(view);
      updateCount();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeSearchPanel(view);
      view.focus();
    }
  });

  replaceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      replaceNext(view);
      updateCount();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeSearchPanel(view);
      view.focus();
    }
  });

  updateCount();

  return {
    dom,
    top: true,
    mount() {
      findInput.focus();
      findInput.select();
    },
    update(u) {
      if (u.docChanged || u.selectionSet) updateCount();
    },
  };
}
