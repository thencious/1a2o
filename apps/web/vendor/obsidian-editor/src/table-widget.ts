import { isolateHistory, undo, redo } from '@codemirror/commands';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  Facet,
  Prec,
  StateField,
  Transaction,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  WidgetType,
  keymap,
  type DecorationSet,
} from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { matchHighlight } from './highlight';
import { treeGrowthEffect, treeProgressPlugin } from './tree-progress';
import { readOnlyFacet } from './read-only';

// Table cells write through to the Markdown document. Keep focused DOM nodes
// alive across edits, but still apply source changes such as undo and sorting.
type Alignment = '' | 'left' | 'center' | 'right';
interface TableModel {
  header: string[];
  rows: string[][];
  alignments?: Alignment[];
}
const delimiter = { '': '---', left: ':---', center: ':---:', right: '---:' };

function alignment(value: string): Alignment {
  if (value.startsWith(':')) return value.endsWith(':') ? 'center' : 'left';
  return value.endsWith(':') ? 'right' : '';
}

function collectCells(state: EditorState, rowNode: SyntaxNode): string[] {
  // Split the row's raw line on unescaped `|` rather than collecting
  // lezer `TableCell` nodes. lezer emits NO `TableCell` for an empty
  // cell, so a node-based count silently drops blank columns — which
  // is exactly what "Insert column left/right" creates. Counting cells
  // from the pipe-delimited text keeps blank columns (and their
  // positions) intact through the parse → serialize round-trip.
  return splitRowCells(state.doc.lineAt(rowNode.from).text);
}

export function splitRowCells(line: string): string[] {
  let s = line.trim();
  // Strip the optional outer pipes so they don't yield phantom empty
  // leading/trailing cells.
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);

  const cells: string[] = [];
  let buf = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    // A backslash escapes the next char (e.g. `\|` is a literal pipe in
    // a GFM cell) — keep both and don't treat the pipe as a separator.
    if (ch === '\\' && i + 1 < s.length) {
      buf += ch + s[i + 1];
      i++;
      continue;
    }
    if (ch === '|') {
      cells.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  cells.push(buf.trim());
  return cells;
}

function parseTable(state: EditorState, tableNode: SyntaxNode): TableModel | null {
  const header: string[] = [];
  const rows: string[][] = [];

  const cursor = tableNode.cursor();
  if (!cursor.firstChild()) return null;

  do {
    if (cursor.name === 'TableHeader') {
      header.push(...collectCells(state, cursor.node));
    } else if (cursor.name === 'TableRow') {
      rows.push(collectCells(state, cursor.node));
    }
    // TableDelimiter (per-row `|` and whole-line `|---|---|`) is ignored.
  } while (cursor.nextSibling());

  if (header.length === 0) return null;
  const separator = state.doc.line(state.doc.lineAt(tableNode.from).number + 1);
  const alignments = splitRowCells(separator.text).map(alignment);
  return { header, rows, alignments };
}

// Escape cell content so it can't break the row's GFM structure: an
// unescaped `|` would split the cell into two columns, and a stray
// newline would terminate the table. A pipe that's already escaped
// (`\|` — e.g. round-tripping content the parser handed us) is left
// alone so serialize is idempotent.
function escapeCell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/(?<!\\)\|/g, '\\|');
}

export function serializeTable(model: TableModel): string {
  const columnCount = model.header.length;
  const lines: string[] = [];
  lines.push('| ' + model.header.map(escapeCell).join(' | ') + ' |');
  lines.push('| ' + model.header.map((_, col) => delimiter[model.alignments?.[col] ?? '']).join(' | ') + ' |');
  for (const row of model.rows) {
    const padded: string[] = [];
    for (let c = 0; c < columnCount; c++) padded.push(escapeCell(row[c] ?? ''));
    lines.push('| ' + padded.join(' | ') + ' |');
  }
  return lines.join('\n');
}

function readModelFromDom(wrap: HTMLElement): TableModel {
  const header = Array.from(wrap.querySelectorAll<HTMLElement>('thead th')).map(
    readCellSource,
  );
  const rows = Array.from(wrap.querySelectorAll<HTMLElement>('tbody tr')).map(
    (tr) =>
      Array.from(tr.querySelectorAll<HTMLElement>('td')).map(readCellSource),
  );
  const alignments = Array.from(wrap.querySelectorAll<HTMLElement>('thead th'),
    (cell) => cell.style.textAlign as Alignment);
  return { header, rows, alignments };
}

// A cell's raw markdown lives in `dataset.raw` — the source of truth
// that `readModelFromDom` reads when serializing the table back to
// markdown. The inner `.cm-atomic-table-cell-source` element displays
// an escape-stripped view of that raw text so RSS-ingested cells
// don't show `\.` / `\(` / `\-` style literal backslashes in the
// reader; the input handler pulls innerText back to dataset.raw on
// every keystroke (any escapes the user types get preserved there,
// but won't round-trip back through stripEscapes on re-render —
// acceptable tradeoff because the escapes are typically ingestion
// artifacts users don't want to preserve anyway).
function readCellSource(cell: HTMLElement): string {
  return (cell.dataset.raw ?? '').trim();
}

function getCellSource(cell: HTMLElement): HTMLElement | null {
  return cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source');
}

// ---- inline-mark parsing for cell source --------------------------------

// Cells render a subset of inline markdown — bold, italic, strikethrough,
// highlight, and links. No code spans (the `|` inside a backtick would silently
// break row parsing), no lists/blocks (cells are single-line by
// construction), no images (handled by the separate cell-preview strip).
//
// The parser is recursive so `**[text](url)**` nests cleanly, but each
// mark is a straightforward delimiter pair. Highlights share their
// delimiter/flanking rules with the main markdown parser so the same
// source renders consistently inside and outside tables.

type CellToken =
  | { type: 'text'; text: string }
  | { type: 'strong'; delim: '**' | '__'; children: CellToken[] }
  | { type: 'em'; delim: '*' | '_'; children: CellToken[] }
  | { type: 'strike'; children: CellToken[] }
  | { type: 'highlight'; children: CellToken[] }
  | { type: 'link'; textChildren: CellToken[]; url: string };

export function parseCellInline(raw: string): CellToken[] {
  const tokens: CellToken[] = [];
  let textBuf = '';
  let i = 0;

  const flushText = () => {
    if (textBuf.length) {
      tokens.push({ type: 'text', text: textBuf });
      textBuf = '';
    }
  };

  while (i < raw.length) {
    // CommonMark backslash escape — the following char is emitted
    // literally and can't open/close a mark. Pair is consumed.
    if (raw[i] === '\\' && i + 1 < raw.length && /[!-/:-@[-`{-~]/.test(raw[i + 1])) {
      textBuf += raw[i + 1];
      i += 2;
      continue;
    }

    const match = matchCellMarkAt(raw, i);
    if (match) {
      flushText();
      tokens.push(match.token);
      i = match.end;
      continue;
    }

    textBuf += raw[i];
    i++;
  }

  flushText();
  return tokens;
}

function matchCellMarkAt(
  raw: string,
  from: number,
): { token: CellToken; end: number } | null {
  const rest = raw.slice(from);

  // Bold with `**` or `__` — greedy on the outside, lazy on the
  // content so we catch the nearest closer.
  let m = rest.match(/^\*\*([\s\S]+?)\*\*/);
  if (m) {
    return {
      token: { type: 'strong', delim: '**', children: parseCellInline(m[1]) },
      end: from + m[0].length,
    };
  }
  m = rest.match(/^__([\s\S]+?)__/);
  if (m) {
    return {
      token: { type: 'strong', delim: '__', children: parseCellInline(m[1]) },
      end: from + m[0].length,
    };
  }

  // Strikethrough.
  m = rest.match(/^~~([\s\S]+?)~~/);
  if (m) {
    return {
      token: { type: 'strike', children: parseCellInline(m[1]) },
      end: from + m[0].length,
    };
  }

  // Highlight. Keep exact-delimiter and whitespace rules aligned with
  // the main Lezer extension.
  const highlight = matchHighlight(raw, from);
  if (highlight) {
    return {
      token: {
        type: 'highlight',
        children: parseCellInline(
          raw.slice(highlight.contentFrom, highlight.contentTo),
        ),
      },
      end: highlight.end,
    };
  }

  // Link `[text](url)`. Reject empty text / url via `+` quantifiers.
  // `]` and `)` can't appear unescaped inside their respective fields.
  m = rest.match(/^\[([^\]\n]+)\]\(([^\s)"'\n]+)\)/);
  if (m) {
    return {
      token: {
        type: 'link',
        textChildren: parseCellInline(m[1]),
        url: m[2],
      },
      end: from + m[0].length,
    };
  }

  // Italic with `*`. Reject a leading `*` (that would have matched
  // the bold regex above; this guards against pathological inputs
  // like `***` that slip through).
  m = rest.match(/^\*([^*\n]+?)\*/);
  if (m) {
    return {
      token: { type: 'em', delim: '*', children: parseCellInline(m[1]) },
      end: from + m[0].length,
    };
  }

  // Italic with `_`. Avoid triggering inside words like `snake_case`
  // by requiring the char before `_` to not be a word character.
  // (Fallback to true when `_` is at start-of-input.)
  const prev = from > 0 ? raw[from - 1] : '';
  if (!/\w/.test(prev)) {
    m = rest.match(/^_([^_\n]+?)_/);
    if (m) {
      return {
        token: { type: 'em', delim: '_', children: parseCellInline(m[1]) },
        end: from + m[0].length,
      };
    }
  }

  return null;
}

// Build the decorated DOM for a cell's source. The parser strips
// CommonMark backslash escapes inline (so `\*` emits a literal `*`
// text node); the fragment's `textContent` equals the escape-stripped
// raw. The cell's input handler reads `textContent` to update
// `dataset.raw` — round-trip is one-way for escapes (same as the
// pre-markdown-in-cells behavior), but fully preserves every inline
// mark delimiter because those live in `display: none` spans inside
// the DOM rather than being derived on serialize.
function buildCellSourceDom(raw: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  const tokens = parseCellInline(raw);
  for (const tok of tokens) frag.appendChild(renderCellToken(tok));
  return frag;
}

function renderCellToken(tok: CellToken): Node {
  if (tok.type === 'text') {
    return document.createTextNode(tok.text);
  }

  if (tok.type === 'strong') {
    const wrap = document.createElement('span');
    wrap.className = 'cm-atomic-strong-wrap';
    wrap.appendChild(makeCellMark(tok.delim));
    const inner = document.createElement('span');
    inner.className = 'cm-atomic-strong';
    inner.appendChild(renderTokensTo(tok.children));
    wrap.appendChild(inner);
    wrap.appendChild(makeCellMark(tok.delim));
    return wrap;
  }

  if (tok.type === 'em') {
    const wrap = document.createElement('span');
    wrap.className = 'cm-atomic-em-wrap';
    wrap.appendChild(makeCellMark(tok.delim));
    const inner = document.createElement('span');
    inner.className = 'cm-atomic-em';
    inner.appendChild(renderTokensTo(tok.children));
    wrap.appendChild(inner);
    wrap.appendChild(makeCellMark(tok.delim));
    return wrap;
  }

  if (tok.type === 'strike') {
    const wrap = document.createElement('span');
    wrap.className = 'cm-atomic-strike-wrap';
    wrap.appendChild(makeCellMark('~~'));
    const inner = document.createElement('span');
    inner.className = 'cm-atomic-strike';
    inner.appendChild(renderTokensTo(tok.children));
    wrap.appendChild(inner);
    wrap.appendChild(makeCellMark('~~'));
    return wrap;
  }

  if (tok.type === 'highlight') {
    const wrap = document.createElement('span');
    wrap.className = 'cm-atomic-highlight-wrap';
    wrap.appendChild(makeCellMark('=='));
    const inner = document.createElement('span');
    inner.className = 'cm-atomic-highlight';
    inner.appendChild(renderTokensTo(tok.children));
    wrap.appendChild(inner);
    wrap.appendChild(makeCellMark('=='));
    return wrap;
  }

  // Link. Shape mirrors the outer-editor markup: `.cm-atomic-link` on
  // the visible text (picks up link color + external-link icon via
  // `::after`), faint marks for `[`, `]`, `(`, URL, `)`, and highlight
  // uses the same decorated wrapper pattern as the main editor.
  // `data-url`
  // lets the cell-source click handler open the right URL without
  // re-parsing.
  const wrap = document.createElement('span');
  wrap.className = 'cm-atomic-link-wrap';
  wrap.dataset.url = tok.url;
  wrap.appendChild(makeCellMark('['));
  const inner = document.createElement('span');
  inner.className = 'cm-atomic-link';
  inner.appendChild(renderTokensTo(tok.textChildren));
  wrap.appendChild(inner);
  wrap.appendChild(makeCellMark(']'));
  wrap.appendChild(makeCellMark('('));
  const urlMark = makeCellMark(tok.url);
  urlMark.classList.add('cm-atomic-link-url');
  wrap.appendChild(urlMark);
  wrap.appendChild(makeCellMark(')'));
  // Real, clickable external-link icon. A CSS `::after` pseudo can't
  // receive a click (no event target), so the icon is its own
  // non-editable element; the source's delegated click handler opens
  // the URL. `contenteditable=false` keeps it out of caret navigation
  // and out of the cell's serialized text.
  const icon = document.createElement('span');
  icon.className = 'cm-atomic-link-icon';
  icon.contentEditable = 'false';
  icon.setAttribute('aria-hidden', 'true');
  wrap.appendChild(icon);
  return wrap;
}

function renderTokensTo(tokens: CellToken[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const tok of tokens) frag.appendChild(renderCellToken(tok));
  return frag;
}

function makeCellMark(text: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'cm-atomic-mark';
  el.textContent = text;
  return el;
}

// Render a cell source element in its decorated form. Safe to call
// multiple times — overwrites whatever was there.
//
// Marks start collapsed: all `.cm-atomic-mark` descendants (delimiters
// like `**`, `_`, `~~`, `[`, `]`, `(`, `)`, and URL text) are hidden
// via CSS by default. When the caret enters a mark wrap, JS adds an
// `active` class that reveals that wrap's delimiters — mirroring the
// outer editor's cursor-inside-link unfold for every inline mark.
function renderCellSourceDecorated(source: HTMLElement): void {
  const raw = source.parentElement?.dataset.raw ?? '';
  source.replaceChildren(buildCellSourceDom(raw));
}

// Caret utilities — encode positions as character offsets within the
// element's textContent so we can survive the full-DOM re-render that
// follows every keystroke (new marks need to decorate immediately;
// the whole tree rebuilds from scratch).

function getCaretCharOffset(container: HTMLElement): number | null {
  const selection = container.ownerDocument?.defaultView?.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.startContainer)) return null;
  const pre = range.cloneRange();
  pre.selectNodeContents(container);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString().length;
}

function setCaretCharOffset(container: HTMLElement, offset: number): void {
  const doc = container.ownerDocument;
  if (!doc) return;
  const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let target: Text | null = null;
  let targetOffset = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const len = node.data.length;
    if (remaining <= len) {
      target = node;
      targetOffset = remaining;
      break;
    }
    remaining -= len;
    node = walker.nextNode() as Text | null;
  }
  const selection = doc.defaultView?.getSelection();
  if (!selection) return;
  const range = doc.createRange();
  if (target) {
    range.setStart(target, targetOffset);
  } else {
    // Offset past the end — place caret at the container's end.
    range.selectNodeContents(container);
    range.collapse(false);
  }
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

const MARK_WRAP_CLASSES = [
  'cm-atomic-strong-wrap',
  'cm-atomic-em-wrap',
  'cm-atomic-strike-wrap',
  'cm-atomic-link-wrap',
];

function isMarkWrap(el: Element): boolean {
  for (const c of MARK_WRAP_CLASSES) if (el.classList.contains(c)) return true;
  return false;
}

// Reveal the delimiters of whatever mark wrap(s) contain the caret,
// and collapse every other wrap in this cell. Walks from the caret
// anchor up to the source element, flagging every ancestor mark wrap
// so nested marks (bold-containing-italic) all reveal together — the
// user sees the full structure around their caret.
function updateActiveMarkForSource(source: HTMLElement): void {
  // Clear existing `active` classes within this cell only — other
  // cells track their own state via their own focus lifecycle.
  for (const el of source.querySelectorAll('.active')) {
    el.classList.remove('active');
  }

  const doc = source.ownerDocument;
  if (!doc) return;
  const selection = doc.defaultView?.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  const anchor = selection.anchorNode;
  if (!anchor || !source.contains(anchor)) return;

  let node: Node | null = anchor;
  while (node && node !== source) {
    if (node instanceof Element && isMarkWrap(node)) {
      node.classList.add('active');
    }
    node = node.parentNode;
  }
}

function clearActiveMarksInSource(source: HTMLElement): void {
  for (const el of source.querySelectorAll('.active')) {
    el.classList.remove('active');
  }
}

interface CellImage {
  src: string;
  alt: string;
}

// Scan raw markdown for `![alt](url)` occurrences. The regex bans `]`
// inside the alt and whitespace inside the URL so we fail closed on
// malformed sources rather than embedding a broken preview.
function extractCellImages(text: string): CellImage[] {
  const imgs: CellImage[] = [];
  const re = /!\[([^\]]*)\]\(([^\s)"']+)(?:\s+["'][^)]*["'])?\)/g;
  for (const match of text.matchAll(re)) {
    imgs.push({ alt: match[1] || '', src: match[2] });
  }
  return imgs;
}

// Refresh (or remove) the image-preview strip that sits below the
// source line. Mirrors how images render outside tables: the
// `![alt](url)` markdown is the source of truth, but on an inactive
// cell (no focus inside) the raw source hides and only the rendered
// image remains visible. `data-has-image` flips on for that CSS hook.
function refreshCellPreview(cell: HTMLElement): void {
  const existing = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-preview');
  if (existing) existing.remove();

  const text = cell.dataset.raw ?? '';
  const imgs = extractCellImages(text);
  if (imgs.length === 0) {
    delete cell.dataset.hasImage;
    return;
  }
  cell.dataset.hasImage = 'true';

  const preview = document.createElement('div');
  preview.className = 'cm-atomic-table-cell-preview';
  // Preview is visual only — no caret, no contenteditable scope.
  // Keeping it out of contenteditable also means clicking the image
  // won't create a phantom caret position at the preview boundary.
  preview.contentEditable = 'false';

  for (const { src, alt } of imgs) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;
    img.loading = 'lazy';
    img.className = 'cm-atomic-table-cell-image';
    // Clicking the image puts the caret in the source text so the
    // user can edit the underlying markdown — same affordance as
    // clicking a block-level image outside a table.
    img.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const source = getCellSource(cell);
      if (!source) return;
      source.focus();
      placeCaretAtEnd(source);
    });
    preview.appendChild(img);
  }

  cell.appendChild(preview);
}

// ---- position resolution --------------------------------------------

// posAtDOM on a block-replace widget returns the start of the replaced
// range. Walk the tree from there to find the enclosing Table node so
// our dispatch targets the current range (positions shift as the user
// types — we can't rely on the from/to captured at widget creation).
function findCurrentTableRange(
  view: EditorView,
  dom: HTMLElement,
): { from: number; to: number } | null {
  const pos = view.posAtDOM(dom);
  if (pos < 0) return null;
  const tree = syntaxTree(view.state);
  let node: SyntaxNode | null = tree.resolveInner(pos, 1);
  while (node && node.name !== 'Table') node = node.parent;
  if (node) return { from: node.from, to: node.to };

  // Fallback: scan for the nearest Table node containing or starting
  // at pos. Rare — resolveInner + parent walk handles almost every
  // case — but guards against parser edge cases.
  let found: SyntaxNode | null = null;
  tree.iterate({
    enter: (n) => {
      if (n.name !== 'Table') return;
      if (n.from <= pos && n.to >= pos) {
        found = n.node;
        return false;
      }
    },
  });
  if (found) return { from: (found as SyntaxNode).from, to: (found as SyntaxNode).to };
  return null;
}

// ---- DOM helpers ----------------------------------------------------

function placeCaretAtEnd(el: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
}

function getAllCells(wrap: HTMLElement): HTMLElement[] {
  return Array.from(wrap.querySelectorAll<HTMLElement>('th, td'));
}

// ---- widget ---------------------------------------------------------

class TableWidget extends WidgetType {
  constructor(readonly model: TableModel, readonly readOnly: boolean) {
    super();
  }

  updateDOM(wrap: HTMLElement, _view: EditorView, previous: this): boolean {
    if (previous.readOnly !== this.readOnly ||
        previous.model.header.length !== this.model.header.length ||
        previous.model.rows.length !== this.model.rows.length) return false;
    const rows = [this.model.header, ...this.model.rows];
    const table = wrap.querySelector('table');
    if (!table) return false;
    for (const row of table.rows) {
      for (const cell of row.cells) {
        const text = rows[row.rowIndex][cell.cellIndex] ?? '';
        const align = this.model.alignments?.[cell.cellIndex] ?? '';
        if (cell.style.textAlign !== align) cell.style.textAlign = align;
        // While typing, the cell already has the new text and the exact caret.
        if (escapeCell(readCellSource(cell)) === text) continue;
        cell.dataset.raw = text;
        const source = getCellSource(cell);
        if (source) {
          renderCellSourceDecorated(source);
          if (source === document.activeElement) placeCaretAtEnd(source);
        }
        refreshCellPreview(cell);
      }
    }
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-atomic-table';

    const table = document.createElement('table');
    const grid = document.createElement('div');
    grid.className = 'cm-atomic-table-grid';
    grid.appendChild(table);
    wrap.appendChild(grid);

    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    for (const text of this.model.header) {
      headerRow.appendChild(makeCell('th', text, view));
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    const colCount = this.model.header.length;
    for (const row of this.model.rows) {
      const tr = document.createElement('tr');
      for (let c = 0; c < colCount; c++) {
        tr.appendChild(makeCell('td', row[c] ?? '', view));
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    for (const row of table.rows) {
      for (const cell of row.cells) {
        cell.style.textAlign = this.model.alignments?.[cell.cellIndex] ?? '';
        const source = getCellSource(cell);
        source?.setAttribute('aria-label', `${row.rowIndex ? 'Row ' + row.rowIndex : 'Header'}, column ${cell.cellIndex + 1}`);
      }
    }
    if (!this.readOnly) {
      for (const column of [true, false]) {
        const add = document.createElement('button');
        add.type = 'button';
        add.textContent = '+';
        add.className = 'table-append';
        add.title = column ? 'Add column' : 'Add row';
        add.setAttribute('aria-label', add.title);
        add.onmousedown = event => event.preventDefault();
        add.onclick = () => {
          const model = readModelFromDom(wrap);
          if (column) model.header.push('');
          else model.rows.push(model.header.map(() => ''));
          dispatchModel(view, wrap, model, column
            ? { row: 0, col: model.header.length - 1 }
            : { row: model.rows.length, col: 0 });
        };
        grid.appendChild(add);
      }
    }
    return wrap;
  }

  // All cell interactions are handled by the listeners we attach in
  // `makeCell`; tell CM6 to stay out of events within the widget so
  // its own selection/click logic doesn't compete with contenteditable.
  ignoreEvent(): boolean {
    return true;
  }
}

function makeCell(
  tag: 'th' | 'td',
  text: string,
  view: EditorView,
): HTMLElement {
  const cell = document.createElement(tag);
  cell.dataset.raw = text;

  // The cell itself is not contenteditable — only the inner source
  // element is. This keeps the image preview strictly visual (no
  // phantom caret positions around images) while the source text
  // stays in a dedicated editable box above it.
  const readOnly = view.state.facet(readOnlyFacet);
  const source = document.createElement('div');
  source.className = 'cm-atomic-table-cell-source';
  // Read-only cells still show their decorated source but accept no
  // edits — the editing listeners below are skipped entirely.
  source.contentEditable = readOnly ? 'false' : 'true';
  source.spellcheck = !readOnly;
  if (!readOnly) source.setAttribute('role', 'textbox');
  // Decorated DOM on mount. Delimiters (`.cm-atomic-mark`) are
  // `display: none` by default — the caret can't navigate into them,
  // the reader sees a clean rendered view. When the caret enters a
  // mark wrap, JS adds `.active` to reveal that wrap's delimiters —
  // matching the outer-editor cursor-inside-link unfold, applied
  // uniformly to every inline mark inside cells.
  cell.appendChild(source);
  renderCellSourceDecorated(source);

  // All write paths (typing, paste, IME, Tab/Enter navigation, the
  // context menu, focus-routing) live in `attachCellEditing` and are
  // wired only when the cell is editable. Read-only cells keep just the
  // link-open handlers below.
  if (!readOnly) attachCellEditing(view, cell, source);

  // Link open. The external-link icon is rendered as a real
  // `.cm-atomic-link-icon` element (see `renderCellToken`), not a CSS
  // `::after` pseudo — a pseudo-element has no event target, so clicking
  // its painted region dispatched no pointer event and the link never
  // opened. We open on `click` (a proper popup-activation gesture, so
  // `window.open` isn't blocked) and block the caret on `pointerdown`.
  //
  // In read-only mode there's no editable link text to protect, so the
  // whole link (`.cm-atomic-link-wrap`) is the open target — matching
  // the outer editor. In edit mode the open stays scoped to the
  // trailing icon so the text itself remains clickable-to-edit.
  const openTargetFromEvent = (event: Event): HTMLElement | null => {
    const target = event.target;
    if (!(target instanceof Element)) return null;
    const selector = readOnly ? '.cm-atomic-link-wrap' : '.cm-atomic-link-icon';
    return target.closest<HTMLElement>(selector);
  };

  source.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // Block focus / caret placement when pressing the open target; the
    // open happens on the following `click`.
    if (openTargetFromEvent(event)) event.preventDefault();
  });

  source.addEventListener('click', (event) => {
    const hit = openTargetFromEvent(event);
    if (!hit) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const url = hit.closest<HTMLElement>('.cm-atomic-link-wrap')?.dataset.url;
    if (!url) return;
    event.preventDefault();
    event.stopPropagation();
    view.state.facet(tableLinkClickFacet)(url);
  });

  refreshCellPreview(cell);

  return cell;
}

// Wire every write path for an editable cell: typing / paste / IME
// commits, caret-driven mark reveal, Tab/Enter cell navigation, the
// right-click context menu, and focus-routing for clicks that land
// outside the inner source element. Skipped wholesale for read-only
// cells, which keep only the link-open handlers in `makeCell`.
function attachCellEditing(
  view: EditorView,
  cell: HTMLElement,
  source: HTMLElement,
): void {
  let firstEdit = true;
  const commit = () => {
    // Keep spaces in the active source. Trimming here eats the space between
    // two words when each keystroke is followed by a render.
    const raw = (source.textContent ?? '').replace(/[\r\n\u00a0]/g, ' ');
    cell.dataset.raw = raw;
    const offset = getCaretCharOffset(source);
    renderCellSourceDecorated(source);
    if (offset != null) setCaretCharOffset(source, offset);
    updateActiveMarkForSource(source);
    refreshCellPreview(cell);
    const wrap = cell.closest<HTMLElement>('.cm-atomic-table');
    if (wrap && dispatchModel(view, wrap, readModelFromDom(wrap), undefined, firstEdit)) firstEdit = false;
  };

  // IME / dead-key composition. `commit` rebuilds the contenteditable
  // DOM, and doing that mid-composition cancels the composition session
  // — dropping CJK input, accented characters, and dictation. Suppress
  // every update while composing and run one commit when it ends.
  let composing = false;
  source.addEventListener('compositionstart', () => {
    composing = true;
  });
  source.addEventListener('compositionend', () => {
    composing = false;
    commit();
  });

  source.addEventListener('input', (event) => {
    if (composing || (event as InputEvent).isComposing) return;
    commit();
  });

  source.addEventListener('paste', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const clipboard = event.clipboardData?.getData('text/plain') ?? '';
    if (!clipboard) return;
    const grid = clipboardRows(clipboard);
    if (grid.length > 1 || grid[0].length > 1) {
      const wrap = cell.closest<HTMLElement>('.cm-atomic-table');
      if (!wrap) return;
      const model = readModelFromDom(wrap);
      const row = cellRowIndex(cell) + 1, col = cellColIndex(cell);
      const width = grid.reduce((n, parts) => Math.max(n, col + parts.length), model.header.length);
      while (model.header.length < width) model.header.push('');
      while (model.rows.length < row + grid.length - 1) model.rows.push([]);
      const rows = [model.header, ...model.rows];
      grid.forEach((parts, y) => parts.forEach((value, x) => {
        rows[row + y][col + x] = value;
      }));
      dispatchModel(view, wrap, model, { row, col });
      return;
    }
    const text = grid[0][0];
    const sel = source.ownerDocument.defaultView?.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(document.createTextNode(text));
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    commit();
  });

  // Caret-position listeners. `focus` / `mouseup` / `keyup` cover the
  // three ways the caret can land in a new mark without firing an
  // input event (click-to-place, arrow-key nav, tab-into-cell). The
  // update is idempotent — redundant calls cost nothing.
  source.addEventListener('focus', () => {
    firstEdit = true;
    updateActiveMarkForSource(source);
  });
  source.addEventListener('mouseup', () => updateActiveMarkForSource(source));
  source.addEventListener('keyup', () => updateActiveMarkForSource(source));

  // Blur: collapse every active wrap so the reader-resting state
  // hides all delimiters.
  source.addEventListener('blur', () => clearActiveMarksInSource(source));

  source.addEventListener('keydown', (event) => {
    if (composing || event.isComposing) return;
    const key = event.key;
    const mod = event.ctrlKey || event.metaKey;
    const wrap = cell.closest<HTMLElement>('.cm-atomic-table');
    if (!wrap) return;
    const consume = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (mod && !event.altKey && ['z', 'y'].includes(key.toLowerCase())) {
      consume();
      const command = event.shiftKey || key.toLowerCase() === 'y' ? redo : undo;
      command(view);
      if (!source.isConnected) view.focus();
      return;
    }
    if (key === 'Escape' || (key === 'Enter' && mod)) {
      consume();
      leaveTable(view, wrap, false);
      return;
    }
    if (key === 'Tab' || key === 'Enter' || key === 'ArrowDown' || key === 'ArrowUp') {
      consume();
      const backwards = key === 'ArrowUp' || (event.shiftKey && key !== 'ArrowDown');
      const columns = cell.parentElement!.childElementCount;
      const step = key === 'Tab' ? 1 : columns;
      moveCellFocus(view, cell, backwards ? -step : step, key === 'Enter' || key === 'Tab');
    }
  });

  cell.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openCellMenu(view, cell, event.clientX, event.clientY);
  });

  // When the cell has an image and the source is visually hidden,
  // clicks land on the cell/image/empty space but not on the source
  // itself. Route every pointerdown inside the cell to a focus on
  // the source so the user can edit regardless of where they tapped.
  // The image's own pointerdown handler already does this, but
  // covers only image hits — this covers empty padding and the
  // space between/around images.
  cell.addEventListener('pointerdown', (event) => {
    // A click on the editable source — including its inner mark spans
    // and text — must keep the browser's native caret placement. Forcing
    // focus-at-end here would yank the caret to the end of the cell
    // whenever the user clicks a styled run (bold/italic/link). Only
    // intercept clicks that land OUTSIDE the source (cell padding, the
    // image preview, the cell box itself) to route focus into it.
    const target = event.target;
    if (target instanceof Node && source.contains(target)) return;
    event.preventDefault();
    source.focus();
    placeCaretAtEnd(source);
  });
}

// ---- context menu -------------------------------------------------

function cellRowIndex(cell: HTMLElement): number {
  // Rows are indexed within tbody (header isn't a "row" we can
  // insert-above; header context items are column-only).
  const tr = cell.closest<HTMLElement>('tr');
  const tbody = tr?.closest<HTMLElement>('tbody');
  if (!tr || !tbody) return -1;
  return Array.from(tbody.querySelectorAll<HTMLElement>('tr')).indexOf(tr);
}

function cellColIndex(cell: HTMLElement): number {
  const tr = cell.closest<HTMLElement>('tr');
  if (!tr) return -1;
  return Array.from(tr.querySelectorAll<HTMLElement>('th, td')).indexOf(cell);
}

// Cell positions include the header at row zero, like HTMLTableRowElement.rowIndex.
type TablePosition = { row: number; col: number };

export function clipboardRows(text: string): string[][] {
  const rows: string[][] = [[]];
  const data = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  let value = '', quoted = false;
  for (let i = 0; i < data.length; i++) {
    const ch = data[i];
    if (ch === '"' && quoted) {
      if (data[i + 1] === '"') {
        value += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !value && data.includes('\t') && data.indexOf('"', i + 1) >= 0) {
      quoted = true;
    } else if (!quoted && (ch === '\t' || ch === '\n')) {
      rows[rows.length - 1].push(value);
      if (ch === '\n') rows.push([]);
      value = '';
    } else value += ch === '\n' ? ' ' : ch;
  }
  rows[rows.length - 1].push(value);
  return rows;
}

function focusAt(view: EditorView, from: number, { row, col }: TablePosition) {
  const doc = view.state.doc;
  const focus = () => {
    if (doc !== view.state.doc || view.state.facet(readOnlyFacet)) return;
    for (const wrap of view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table')) {
      if (view.posAtDOM(wrap) !== from) continue;
      const cell = wrap.querySelector('table')?.rows[row]?.cells[col];
      const source = cell && getCellSource(cell);
      if (!source) return;
      source.focus({ preventScroll: true });
      placeCaretAtEnd(source);
      cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return true;
    }
  };
  if (!focus()) requestAnimationFrame(focus);
}

export function insertTable(view: EditorView, rows: string[][], sourceMode: boolean) {
  const { state } = view;
  if (state.facet(readOnlyFacet)) return;
  const line = state.doc.lineAt(state.selection.main.to);
  const width = rows.reduce((size, row) => Math.max(size, row.length), 1);
  const header = Array.from({ length: width }, (_, i) => rows[0][i] ?? '');
  const table = serializeTable({ header, rows: rows.slice(1) });
  const from = line.to;
  // Keep prose and the note title outside the table, and leave a caret stop
  // below it even when the table is the last block in the document.
  const before = line.text.trim() ? '\n\n' : from ? '\n' : '';
  const after = from === state.doc.length ? '\n\n' : '\n';
  const start = from + before.length;
  view.dispatch({
    changes: { from, insert: before + table + after },
    selection: { anchor: sourceMode ? start + 2 : start + table.length + 1 },
    scrollIntoView: true,
    annotations: isolateHistory.of('full'),
    userEvent: 'input.table',
  });
  if (sourceMode) view.focus();
  else focusAt(view, start, { row: 0, col: 0 });
}

function dispatchModel(
  view: EditorView,
  wrap: HTMLElement,
  model: TableModel,
  focus?: TablePosition,
  firstEdit = false,
): boolean {
  if (view.state.facet(readOnlyFacet) || !view.dom.contains(wrap)) return false;
  const range = findCurrentTableRange(view, wrap);
  if (!range) return false;
  const insert = serializeTable(model);
  if (view.state.sliceDoc(range.from, range.to) === insert) return false;
  view.dispatch({
    changes: { ...range, insert },
    annotations: focus ? isolateHistory.of('full') : firstEdit ? isolateHistory.of('before') : [],
    userEvent: focus ? 'input.table' : 'input.type',
  });
  if (focus) focusAt(view, range.from, focus);
  return true;
}

function leaveTable(view: EditorView, wrap: HTMLElement, before: boolean) {
  const range = findCurrentTableRange(view, wrap);
  if (!range) return;
  const at = before ? range.from : range.to;
  const boundary = before ? at === 0 : at === view.state.doc.length;
  view.dispatch({
    changes: boundary ? { from: at, insert: '\n' } : undefined,
    selection: { anchor: before ? Math.max(0, at - 1) : at + 1 },
    scrollIntoView: true,
  });
  view.focus();
}

function moveCellFocus(view: EditorView, cell: HTMLElement, step: number, extend: boolean) {
  const wrap = cell.closest<HTMLElement>('.cm-atomic-table');
  if (!wrap) return;
  const cells = getAllCells(wrap);
  const next = cells.indexOf(cell) + step;
  if (next < 0 || (next >= cells.length && !extend)) {
    leaveTable(view, wrap, next < 0);
  } else if (next >= cells.length) {
    const model = readModelFromDom(wrap);
    model.rows.push(model.header.map(() => ''));
    dispatchModel(view, wrap, model, { row: model.rows.length, col: next - cells.length });
  } else {
    const source = getCellSource(cells[next]);
    source?.focus();
    if (source) placeCaretAtEnd(source);
  }
}

export function openCellMenu(
  view: EditorView,
  cell: HTMLElement,
  x: number,
  y: number,
): void {
  const wrap = cell.closest<HTMLElement>('.cm-atomic-table');
  if (!wrap || view.state.facet(readOnlyFacet)) return;
  const row = cellRowIndex(cell) + 1;
  const col = cellColIndex(cell);
  const menu = document.createElement('div');
  menu.className = 'cm-atomic-table-menu';
  menu.setAttribute('popover', 'auto');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Table options');

  const item = (label: string, action: () => void, disabled = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.className = 'cm-atomic-table-menu-item';
    button.textContent = label;
    button.disabled = disabled;
    button.onclick = () => {
      menu.hidePopover();
      if (view.dom.contains(wrap)) action();
    };
    menu.appendChild(button);
    return button;
  };
  const separator = () => {
    const line = document.createElement('div');
    line.className = 'cm-atomic-table-menu-sep';
    menu.appendChild(line);
  };
  const edit = (mutate: (model: TableModel, target: TablePosition) => void) => {
    const model = readModelFromDom(wrap);
    const target = { row, col };
    mutate(model, target);
    if (!dispatchModel(view, wrap, model, target)) getCellSource(cell)?.focus();
  };

  const align = document.createElement('div');
  align.className = 'cm-atomic-table-align';
  menu.appendChild(align);
  for (const side of ['left', 'center', 'right'] as const) {
    const button = item('Align ' + side, () => edit(m => { m.alignments![col] = side; }));
    button.setAttribute('aria-label', button.textContent!);
    button.title = button.textContent!;
    button.textContent = side[0].toUpperCase() + side.slice(1);
    button.setAttribute('aria-checked', String((cell.style.textAlign || 'left') === side));
    button.setAttribute('role', 'menuitemradio');
    align.appendChild(button);
  }
  separator();
  const addRow = (index: number) => edit((m, target) => {
    m.rows.splice(index, 0, m.header.map(() => ''));
    target.row = index + 1;
  });
  if (row) item('Insert row above', () => addRow(row - 1));
  item('Insert row below', () => addRow(row));
  if (row) item('Delete row', () => edit((m, target) => {
    m.rows.splice(row - 1, 1);
    target.row = Math.min(row, m.rows.length);
  }));
  separator();
  const column = (index: number, remove = false) => edit((m, target) => {
    for (const cells of [m.header, ...m.rows, m.alignments!]) {
      if (remove) cells.splice(index, 1);
      else cells.splice(index, 0, '');
    }
    target.col = Math.min(index, m.header.length - 1);
  });
  item('Insert column left', () => column(col));
  item('Insert column right', () => column(col + 1));
  item('Delete column', () => column(col, true), cell.parentElement!.childElementCount === 1);
  if (wrap.querySelectorAll('tbody tr').length > 1) {
    separator();
    for (const order of [1, -1]) {
      item(order === 1 ? 'Sort ascending' : 'Sort descending', () => edit((m, target) => {
        const selected = m.rows[row - 1];
        const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
        m.rows.sort((a, b) => order * collator.compare(a[col], b[col]));
        target.row = m.rows.indexOf(selected) + 1;
      }));
    }
  }
  separator();
  const remove = item('Delete table', () => {
    const range = findCurrentTableRange(view, wrap);
    if (!range) return;
    view.dispatch({
      changes: { ...range, insert: '' },
      selection: { anchor: range.from },
      annotations: isolateHistory.of('full'),
      userEvent: 'delete.table',
    });
    view.focus();
  });
  remove.classList.add('danger');
  wrap.appendChild(menu);
  menu.addEventListener('toggle', event => {
    if ((event as ToggleEvent).newState === 'closed') menu.remove();
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      menu.hidePopover();
      getCellSource(cell)?.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:enabled'));
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
    options[(options.indexOf(document.activeElement as HTMLButtonElement) + options.length + step) % options.length].focus();
  });
  menu.showPopover();
  menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px';
  menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px';
  menu.querySelector('button')?.focus({ preventScroll: true });
}

// Backspace at the line immediately after a table normally deletes
// the `\n` separator and merges the line-below into the table's last
// source line. Lezer then re-parses the merged content as part of
// the table (or mangles it), producing the "swallow" behavior where
// content below the table looks like it's been absorbed as new rows.
//
// Instead, when the caret sits right after a Table and the user hits
// backspace, select the whole Table range — same pattern Obsidian
// uses for treating the table as an atomic unit for deletion. The
// caller can press backspace again to actually delete the selected
// table.
function backspaceAtTableBoundary(view: EditorView): boolean {
  const { state } = view;
  if (state.facet(readOnlyFacet)) return false;
  const sel = state.selection.main;
  if (!sel.empty) return false;
  const pos = sel.head;
  if (pos === 0) return false;

  const tree = syntaxTree(state);
  let tableBefore: SyntaxNode | null = null;

  // Scan a few positions back for a Table whose end is adjacent to
  // the caret. `table.to` is the position just after the table's
  // last character — if the caret sits on the next line, `pos` will
  // be one past `table.to` (the \n separator at `table.to` + start
  // of the line after). Accept both.
  tree.iterate({
    from: Math.max(0, pos - 2),
    to: pos,
    enter: (n) => {
      if (n.name !== 'Table') return;
      if (n.to === pos || n.to + 1 === pos) {
        tableBefore = n.node;
      }
    },
  });

  if (!tableBefore) return false;

  const range: SyntaxNode = tableBefore;
  view.dispatch({
    selection: EditorSelection.range(range.from, range.to),
  });
  return true;
}

// ---- state field ----------------------------------------------------

function buildTableWidgets(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const readOnly = state.facet(readOnlyFacet);
  // Force full-doc parse so tables past the initial parsed region
  // also get the widget treatment. This StateField only rebuilds on
  // doc change; CM6's background parser advancing the tree later
  // doesn't retrigger it, so a partial tree at mount means orphaned
  // `| col |` raw lines for the rest of the session. 200ms budget
  // bounds the worst case on very long atoms.
  const tree =
    ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  const doc = state.doc;

  tree.iterate({
    enter: (node) => {
      if (node.name !== 'Table') return;
      const model = parseTable(state, node.node);
      if (!model) return;

      // Block-replace needs whole-line coverage.
      const startLine = doc.lineAt(node.from);
      const endLine = doc.lineAt(node.to);
      ranges.push(
        Decoration.replace({
          widget: new TableWidget(model, readOnly),
          block: true,
        }).range(startLine.from, endLine.to),
      );
      return false; // don't descend
    },
  });

  return Decoration.set(ranges, true);
}

// Detect whether a doc change could have added, removed, or modified
// a Table node. Two cheap signals:
//
//   1. Any existing table decoration overlaps the changed range
//      (edit to / deletion of an existing table).
//   2. Any line touched by the change contains a pipe `|`. GFM
//      tables are pipe-delimited, so every table line has one and
//      editing one without touching a pipe character is impossible.
//      Prose rarely contains pipes; the occasional false positive
//      is fine because `buildTableWidgets` fails cleanly when
//      lezer didn't emit a Table.
//
// If neither fires, skip the full-doc walk and just map existing
// decorations through the change.
function changeAffectsTables(tr: Transaction, existing: DecorationSet): boolean {
  let affected = false;
  tr.changes.iterChanges((fromA, toA) => {
    if (affected) return;
    existing.between(fromA, toA, () => {
      affected = true;
      return false;
    });
  });
  if (affected) return true;

  const state = tr.state;
  tr.changes.iterChanges((_fromA, _toA, fromB, toB) => {
    if (affected) return;
    const startLine = state.doc.lineAt(fromB);
    const endLine = toB > startLine.to ? state.doc.lineAt(toB) : startLine;
    for (let n = startLine.number; n <= endLine.number; n++) {
      if (state.doc.line(n).text.includes('|')) {
        affected = true;
        break;
      }
    }
  });
  return affected;
}

const tableField = StateField.define<DecorationSet>({
  create: (state) => buildTableWidgets(state),
  update(deco, tr) {
    // Tree-growth effect: lezer's background parser caught up to a
    // region that wasn't parsed when we last built. Rebuild so any
    // newly-visible Table nodes get their widget.
    for (const effect of tr.effects) {
      if (effect.is(treeGrowthEffect)) return buildTableWidgets(tr.state);
    }
    // Reading-mode toggle: rebuild so cells re-render editable / inert.
    if (
      tr.startState.facet(readOnlyFacet) !== tr.state.facet(readOnlyFacet)
    ) {
      return buildTableWidgets(tr.state);
    }
    if (!tr.docChanged) return deco;
    const mapped = deco.map(tr.changes);
    if (!changeAffectsTables(tr, deco)) return mapped;
    return buildTableWidgets(tr.state);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export interface TablesConfig {
  /**
   * Called when the user clicks the external-link icon on a link
   * rendered inside a table cell. Defaults to `window.open(url,
   * '_blank', 'noopener,noreferrer')`.
   */
  onLinkClick?: (url: string) => void;
}

const defaultLinkOpener = (url: string): void => {
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
  } catch {
    // window.open can throw in sandboxed iframes etc.
  }
};

// Per-view facet so `makeCell`'s pointerdown handler can look up the
// current link-click callback. Avoids threading the config through the
// widget constructor and toDOM args.
export const tableLinkClickFacet = Facet.define<
  (url: string) => void,
  (url: string) => void
>({
  combine: (values) => values[0] ?? defaultLinkOpener,
});

export function tables(config: TablesConfig = {}): Extension {
  return [
    tableField,
    treeProgressPlugin,
    ...(config.onLinkClick ? [tableLinkClickFacet.of(config.onLinkClick)] : []),
    // Prec.high so we run before the default Backspace binding.
    Prec.high(keymap.of([{ key: 'Backspace', run: backspaceAtTableBoundary }])),
  ];
}
