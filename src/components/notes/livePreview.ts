import { syntaxTree } from '@codemirror/language';
import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
  type DecorationSet,
} from '@codemirror/view';
import type { Note } from '../../types';
import { renderMarkdown } from '../../lib/markdown';
import { copyText } from '../../lib/clipboard';
import { showToast } from '../../lib/toast';

export interface LivePreviewOptions {
  getNotes: () => Note[];
  getAssetUrl: (assetId: string) => string | null;
}

export interface SelectionRangeLike {
  from: number;
  to: number;
}

export function overlapsSelection(ranges: readonly SelectionRangeLike[], from: number, to: number): boolean {
  return ranges.some((range) => range.from <= to && range.to >= from);
}

interface ParsedTable {
  rows: string[][];
  separator: string;
}

function splitTableRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '\\' && index + 1 < line.length) {
      current += character + line[index + 1];
      index += 1;
    } else if (character === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += character;
    }
  }
  cells.push(current.trim());
  if (line.trimStart().startsWith('|')) cells.shift();
  if (line.trimEnd().endsWith('|') && !line.trimEnd().endsWith('\\|')) cells.pop();
  return cells;
}

const tableParseCache = new Map<string, ParsedTable | null>();
const TABLE_CACHE_LIMIT = 50;

function parseTableSource(source: string): ParsedTable | null {
  const lines = source.replace(/\r/g, '').split('\n');
  if (lines.length < 2) return null;
  const header = splitTableRow(lines[0]);
  const separatorCells = splitTableRow(lines[1]);
  if (!header.length || header.length !== separatorCells.length) return null;
  if (!separatorCells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')))) return null;
  const rows = lines.slice(2).map(splitTableRow);
  if (rows.some((row) => row.length !== header.length)) return null;
  return { rows: [header, ...rows], separator: lines[1] };
}

export function parseSimpleTable(source: string): ParsedTable | null {
  if (tableParseCache.has(source)) return tableParseCache.get(source)!;
  const parsed = parseTableSource(source);
  tableParseCache.set(source, parsed);
  if (tableParseCache.size > TABLE_CACHE_LIMIT) {
    const oldest = tableParseCache.keys().next().value;
    if (oldest !== undefined) tableParseCache.delete(oldest);
  }
  return parsed;
}

function displayCell(value: string): string {
  return value.replace(/\\\|/g, '|').replace(/\\\\/g, '\\').trim();
}

function editableCell(value: string): boolean {
  return !/[*_`\[<>&]/.test(value);
}

function serializeCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();
}

export function updateSimpleTableCell(
  source: string,
  rowIndex: number,
  columnIndex: number,
  value: string,
): string {
  const parsed = parseSimpleTable(source);
  if (!parsed || !parsed.rows[rowIndex] || columnIndex >= parsed.rows[0].length || columnIndex < 0) {
    throw new Error('表格结构已变化，请在源区域中编辑。');
  }
  const table = { rows: parsed.rows.map((row) => [...row]), separator: parsed.separator };
  const original = table.rows[rowIndex][columnIndex];
  if (!editableCell(original)) throw new Error('含复杂 Markdown 的单元格请在源区域中编辑。');
  table.rows[rowIndex][columnIndex] = serializeCell(value);
  return [
    `| ${table.rows[0].join(' | ')} |`,
    table.separator,
    ...table.rows.slice(1).map((row) => `| ${row.join(' | ')} |`),
  ].join('\n');
}

class WikiLinkWidget extends WidgetType {
  constructor(
    private readonly targetId: string,
    private readonly rawLabel: string,
    private readonly from: number,
    private readonly getNotes: () => Note[],
  ) {
    super();
  }

  private title(): string {
    return this.getNotes().find((note) => note.id === this.targetId)?.title ?? this.rawLabel;
  }

  eq(other: WikiLinkWidget): boolean {
    return this.targetId === other.targetId && this.rawLabel === other.rawLabel && this.title() === other.title();
  }

  toDOM(view: EditorView): HTMLElement {
    const link = document.createElement('span');
    const target = this.getNotes().find((note) => note.id === this.targetId);
    link.className = `cm-wiki-link ${target ? '' : 'broken-link'}`;
    link.textContent = this.title();
    link.contentEditable = 'false';
    link.title = target ? '打开关联笔记 · Alt+点击编辑链接' : '目标笔记不存在 · Alt+点击编辑链接';
    link.addEventListener('click', (event) => {
      event.preventDefault();
      if (event.altKey) {
        view.dispatch({ selection: { anchor: this.from } });
        view.focus();
      } else if (target) {
        window.location.hash = `#/note/${encodeURIComponent(this.targetId)}`;
      }
    });
    return link;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class MediaWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly from: number,
    private readonly getAssetUrl: (assetId: string) => string | null,
  ) {
    super();
  }

  eq(other: MediaWidget): boolean {
    return this.source === other.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const figure = document.createElement('figure');
    figure.className = 'cm-live-media';
    figure.contentEditable = 'false';
    const image = /^!\[([^\]]*)\]\((asset:[a-zA-Z0-9_-]+|https:\/\/[^\s)]+)/.exec(this.source);
    const video = /<video[^>]+src=["'](asset:[a-zA-Z0-9_-]+|https:\/\/[^"']+)["'][^>]*>/i.exec(this.source);
    const source = image?.[2] ?? video?.[1] ?? '';
    const url = source.startsWith('asset:') ? this.getAssetUrl(source.slice(6)) : source;
    let media: HTMLImageElement | HTMLVideoElement;
    if (image) {
      media = document.createElement('img');
      media.alt = image[1] || '图片';
      media.loading = 'lazy';
      media.decoding = 'async';
    } else {
      media = document.createElement('video');
      media.controls = true;
      media.preload = 'metadata';
      media.title = '视频';
    }
    if (url) media.src = url;
    else {
      media.classList.add('missing-asset');
      media.title = '附件不存在或尚未加载';
    }
    figure.append(media);
    const caption = document.createElement('figcaption');
    caption.textContent = image?.[1] || (url ? '视频' : '附件尚未加载');
    figure.append(caption);
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'cm-media-edit';
    edit.textContent = '编辑源';
    edit.title = '编辑此媒体的 Markdown 源文';
    edit.addEventListener('click', (event) => {
      event.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });
    figure.append(edit);
    return figure;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(private readonly checked: boolean, private readonly from: number) {
    super();
  }

  eq(other: CheckboxWidget): boolean {
    return this.checked === other.checked;
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = this.checked;
    input.className = 'cm-task-checkbox';
    input.contentEditable = 'false';
    input.setAttribute('aria-label', this.checked ? '标记为未完成' : '标记为已完成');
    input.addEventListener('change', () => {
      view.dispatch({ changes: { from: this.from, to: this.from + 3, insert: this.checked ? '[ ]' : '[x]' } });
      view.focus();
    });
    return input;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class ListMarkerWidget extends WidgetType {
  constructor(private readonly marker: string, private readonly from: number) {
    super();
  }

  eq(other: ListMarkerWidget): boolean {
    return this.marker === other.marker;
  }

  toDOM(view: EditorView): HTMLElement {
    const marker = document.createElement('span');
    marker.className = 'cm-list-marker';
    marker.contentEditable = 'false';
    marker.textContent = '•';
    marker.title = '点击编辑列表标记';
    marker.addEventListener('click', () => {
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });
    return marker;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class CodeBlockWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly from: number,
    private readonly language: string,
    private readonly code: string,
  ) {
    super();
  }

  eq(other: CodeBlockWidget): boolean {
    return this.source === other.source;
  }

  get estimatedHeight(): number {
    return 54 + this.code.split('\n').length * 23;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('section');
    wrapper.className = 'cm-code-widget';
    wrapper.contentEditable = 'false';
    const header = document.createElement('header');
    header.className = 'cm-code-widget-header';
    const language = document.createElement('span');
    language.className = 'cm-code-language';
    language.textContent = this.language || 'TEXT';
    const actions = document.createElement('div');
    actions.className = 'cm-code-widget-actions';
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'button button-ghost button-sm';
    copy.textContent = '复制代码';
    copy.title = '复制完整代码';
    copy.addEventListener('click', (event) => {
      event.stopPropagation();
      void copyText(this.code)
        .then(() => showToast('代码已复制'))
        .catch((error: Error) => showToast(error.message, 'error'));
    });
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'button button-ghost button-sm';
    edit.textContent = '编辑源码';
    edit.addEventListener('click', () => {
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });
    actions.append(copy, edit);
    header.append(language, actions);

    const body = document.createElement('pre');
    body.className = 'cm-code-widget-body';
    body.title = '点击“编辑源码”修改此代码块';
    const normalized = this.code.replace(/\r\n/g, '\n').replace(/\n$/, '');
    const lines = normalized.split('\n');
    lines.forEach((line, index) => {
      const row = document.createElement('div');
      row.className = 'cm-code-line';
      const number = document.createElement('span');
      number.className = 'cm-code-line-number';
      number.setAttribute('aria-hidden', 'true');
      number.textContent = String(index + 1);
      const content = document.createElement('span');
      content.className = 'cm-code-line-content';
      content.textContent = line || ' ';
      row.append(number, content);
      body.append(row);
    });
    wrapper.append(header, body);
    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class TableWidget extends WidgetType {
  constructor(private readonly source: string, private readonly from: number) {
    super();
  }

  eq(other: TableWidget): boolean {
    return this.source === other.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const table = parseSimpleTable(this.source);
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-live-table-wrap';
    wrapper.contentEditable = 'false';
    if (!table) return wrapper;
    const element = document.createElement('table');
    element.className = 'cm-live-table';
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const tbody = document.createElement('tbody');

    const makeCell = (value: string, rowIndex: number, columnIndex: number, header: boolean) => {
      const cell = document.createElement(header ? 'th' : 'td');
      if (editableCell(value)) {
        cell.contentEditable = 'plaintext-only';
        cell.className = 'cm-table-cell';
        cell.textContent = displayCell(value);
        cell.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            cell.blur();
          }
        });
        cell.addEventListener('blur', () => {
          const nextValue = cell.textContent ?? '';
          if (nextValue === displayCell(value)) return;
          try {
            const nextSource = updateSimpleTableCell(this.source, rowIndex, columnIndex, nextValue);
            view.dispatch({ changes: { from: this.from, to: this.from + this.source.length, insert: nextSource } });
            view.focus();
          } catch (error) {
            cell.textContent = displayCell(value);
            window.dispatchEvent(new CustomEvent('shimo:toast', {
              detail: { message: error instanceof Error ? error.message : '表格更新失败', tone: 'error' },
            }));
          }
        });
      } else {
        cell.className = 'cm-table-cell complex';
        cell.title = '含复杂 Markdown，点击编辑源区域';
        const html = renderMarkdown(value).replace(/^<p>/, '').replace(/<\/p>\n?$/, '');
        cell.innerHTML = html;
        cell.addEventListener('click', () => {
          view.dispatch({ selection: { anchor: this.from } });
          view.focus();
        });
      }
      return cell;
    };

    table.rows[0].forEach((value, column) => headerRow.append(makeCell(value, 0, column, true)));
    thead.append(headerRow);
    table.rows.slice(1).forEach((row, rowIndex) => {
      const tr = document.createElement('tr');
      row.forEach((value, column) => tr.append(makeCell(value, rowIndex + 1, column, false)));
      tbody.append(tr);
    });
    element.append(thead, tbody);
    wrapper.append(element);
    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const refreshLivePreviewEffect = StateEffect.define<null>();

export function refreshLivePreview(view: EditorView): void {
  view.dispatch({ effects: refreshLivePreviewEffect.of(null) });
}

function activeStateRange(state: EditorState, from: number, to: number): boolean {
  return overlapsSelection(state.selection.ranges, from, to);
}

function createBlockPreview(options: LivePreviewOptions) {
  return StateField.define<DecorationSet>({
    create(state) {
      return buildBlockDecorations(state, options);
    },
    update(value, transaction) {
      if (
        transaction.docChanged ||
        transaction.selection ||
        transaction.effects.some((effect) => effect.is(refreshLivePreviewEffect))
      ) {
        return buildBlockDecorations(transaction.state, options);
      }
      return value.map(transaction.changes);
    },
    provide: (field) => [
      EditorView.decorations.from(field),
      EditorView.atomicRanges.of((view) => view.state.field(field)),
    ],
  });
}

function buildBlockDecorations(state: EditorState, options: LivePreviewOptions): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const doc = state.doc;
  const codeBlocks: { from: number; to: number; source: string; language: string; code: string }[] = [];
  syntaxTree(state).iterate({
    enter: (node) => {
      if (node.name !== 'FencedCode') return;
      const info = node.node.getChild('CodeInfo');
      const codeNodes = node.node.getChildren('CodeText');
      codeBlocks.push({
        from: node.from,
        to: node.to,
        source: doc.sliceString(node.from, node.to),
        language: info ? doc.sliceString(info.from, info.to).trim() : '',
        code: codeNodes.length ? doc.sliceString(codeNodes[0].from, codeNodes[codeNodes.length - 1].to) : '',
      });
      return false;
    },
  });
  for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber);
    const containingCode = codeBlocks.find((block) => line.from >= block.from && line.from <= block.to);
    if (containingCode) {
      lineNumber = doc.lineAt(containingCode.to).number;
      continue;
    }
    const nextLine = lineNumber < doc.lines ? doc.line(lineNumber + 1) : null;
    if (nextLine && line.text.includes('|') && nextLine.text.includes('-')) {
      const tableLines = [line.text, nextLine.text];
      let endLineNumber = lineNumber + 2;
      while (endLineNumber <= doc.lines && doc.line(endLineNumber).text.includes('|')) {
        tableLines.push(doc.line(endLineNumber).text);
        endLineNumber += 1;
      }
      const source = tableLines.join('\n');
      const end = doc.line(endLineNumber - 1).to;
      if (parseSimpleTable(source) && !activeStateRange(state, line.from, end)) {
        decorations.push(Decoration.replace({ widget: new TableWidget(source, line.from), block: true }).range(line.from, end));
        lineNumber = endLineNumber - 1;
        continue;
      }
    }
    const isMedia = /^!\[[^\]]*\]\((?:asset:[a-zA-Z0-9_-]+|https:\/\/[^\s)]+)(?:\s+"[^"]*")?\)\s*$/.test(line.text) ||
      (/^<video[^>]+src=["'](?:asset:[a-zA-Z0-9_-]+|https:\/\/[^"']+)["'][^>]*><\/video>\s*$/i.test(line.text));
    if (isMedia && !activeStateRange(state, line.from, line.to)) {
      decorations.push(Decoration.replace({ widget: new MediaWidget(line.text, line.from, options.getAssetUrl), block: true }).range(line.from, line.to));
    }
  }
  for (const block of codeBlocks) {
    if (!activeStateRange(state, block.from, block.to)) {
      decorations.push(Decoration.replace({
        widget: new CodeBlockWidget(block.source, block.from, block.language, block.code),
        block: true,
      }).range(block.from, block.to));
    }
  }
  return Decoration.set(decorations, true);
}

function activeLine(view: EditorView, from: number, to: number): boolean {
  return overlapsSelection(view.state.selection.ranges, from, to);
}

function masked(ranges: SelectionRangeLike[], from: number): boolean {
  return ranges.some((range) => from >= range.from && from < range.to);
}

export function createLivePreview(options: LivePreviewOptions) {
  const inlinePlugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      atomicDecorations: DecorationSet;

      constructor(view: EditorView) {
        const built = this.build(view);
        this.decorations = built.decorations;
        this.atomicDecorations = built.atomicDecorations;
      }

      update(update: ViewUpdate): void {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          update.transactions.some((transaction) =>
            transaction.effects.some((effect) => effect.is(refreshLivePreviewEffect)),
          )
        ) {
          const built = this.build(update.view);
          this.decorations = built.decorations;
          this.atomicDecorations = built.atomicDecorations;
        }
      }

      build(view: EditorView): { decorations: DecorationSet; atomicDecorations: DecorationSet } {
        const decorations: Range<Decoration>[] = [];
        const atomicRanges: Range<Decoration>[] = [];
        const decorationsAt = new Map<string, Range<Decoration>[]>();
        const registeredWidgets = new Set<string>();
        const replacedBlocks: SelectionRangeLike[] = [];
        const doc = view.state.doc;
        const add = (range: Range<Decoration>, atomic = false) => {
          const key = `${range.from}:${range.to}`;
          const existing = decorationsAt.get(key) ?? [];
          if (existing.some((candidate) => candidate.value.eq(range.value))) return;
          existing.push(range);
          decorationsAt.set(key, existing);
          decorations.push(range);
          if (atomic) atomicRanges.push(range);
        };
        const registerWidget = (key: string): boolean => {
          if (registeredWidgets.has(key)) return false;
          registeredWidgets.add(key);
          return true;
        };

        for (const visible of view.visibleRanges) {
          const firstLine = doc.lineAt(visible.from);
          const lastLine = doc.lineAt(visible.to);
          for (let lineNumber = firstLine.number; lineNumber <= lastLine.number; lineNumber += 1) {
            const line = doc.line(lineNumber);
            const nextLine = lineNumber < doc.lines ? doc.line(lineNumber + 1) : null;

            if (nextLine && line.text.includes('|') && nextLine.text.includes('-')) {
              const tableLines = [line.text, nextLine.text];
              let endLineNumber = lineNumber + 2;
              while (endLineNumber <= doc.lines && doc.line(endLineNumber).text.includes('|')) {
                tableLines.push(doc.line(endLineNumber).text);
                endLineNumber += 1;
              }
              const source = tableLines.join('\n');
              const end = doc.line(endLineNumber - 1).to;
              if (parseSimpleTable(source) && !activeLine(view, line.from, end)) {
                replacedBlocks.push({ from: line.from, to: end });
                lineNumber = endLineNumber - 1;
                continue;
              }
            }

            const isMedia = /^!\[[^\]]*\]\((?:asset:[a-zA-Z0-9_-]+|https:\/\/[^\s)]+)(?:\s+"[^"]*")?\)\s*$/.test(line.text) ||
              (/^<video[^>]+src=["'](?:asset:[a-zA-Z0-9_-]+|https:\/\/[^"']+)["'][^>]*><\/video>\s*$/i.test(line.text));
            if (isMedia && !activeLine(view, line.from, line.to)) {
              replacedBlocks.push({ from: line.from, to: line.to });
              continue;
            }

            for (const match of line.text.matchAll(/\[\[([^|\]\n]+)(?:\|([^\]\n]+))?\]\]/g)) {
              const from = line.from + match.index;
              const to = from + match[0].length;
              if (!activeLine(view, from, to) && registerWidget(`wiki:${from}`)) {
                add(Decoration.replace({
                  widget: new WikiLinkWidget(match[1].trim(), match[2]?.trim() || match[1].trim(), from, options.getNotes),
                }).range(from, to), true);
              }
            }

            const task = /^(\s*[-+*]\s+)(\[[ xX]\])(?=\s)/.exec(line.text);
            if (task) {
              const from = line.from + task[1].length;
              if (!activeLine(view, from, from + 3) && registerWidget(`task:${from}`)) {
                add(Decoration.replace({ widget: new CheckboxWidget(task[2] !== '[ ]', from) }).range(from, from + 3), true);
              }
            }
          }

          syntaxTree(view.state).iterate({
            from: visible.from,
            to: visible.to,
            enter: (node) => {
              if (node.name !== 'Document' && masked(replacedBlocks, node.from)) return false;
              const text = doc.sliceString(node.from, node.to);
              const active = activeLine(view, node.from, node.to);
              const heading = /^ATXHeading([1-6])$/.exec(node.name);
              if (node.name === 'FencedCode') return false;
              if (node.name === 'CodeMark') {
                const parent = node.node.parent;
                const blockActive = parent?.name === 'FencedCode' ? activeLine(view, parent.from, parent.to) : active;
                if (!blockActive) add(Decoration.replace({}).range(node.from, node.to), true);
                return;
              }
              if (heading) {
                add(Decoration.mark({ class: `cm-live-heading cm-live-heading-${heading[1]}` }).range(node.from, node.to));
                return;
              }
              if (node.name === 'HeaderMark' || node.name === 'EmphasisMark' || node.name === 'StrikethroughMark' || node.name === 'LinkMark') {
                if (!active) add(Decoration.replace({}).range(node.from, node.to), true);
                return;
              }
              if (node.name === 'StrongEmphasis') add(Decoration.mark({ class: 'cm-strong' }).range(node.from, node.to));
              else if (node.name === 'Emphasis') add(Decoration.mark({ class: 'cm-emphasis' }).range(node.from, node.to));
              else if (node.name === 'Strikethrough') add(Decoration.mark({ class: 'cm-strikethrough' }).range(node.from, node.to));
              else if (node.name === 'CodeText' && node.node.parent?.name !== 'FencedCode') add(Decoration.mark({ class: 'cm-inline-code' }).range(node.from, node.to));
              else if (node.name === 'URL' && !active) add(Decoration.replace({}).range(node.from, node.to), true);
              else if (node.name === 'QuoteMark' && !active) add(Decoration.replace({}).range(node.from, node.to), true);
              else if (node.name === 'ListMark' && !active && /^[-+*]$/.test(text.trim())) {
                add(Decoration.replace({ widget: new ListMarkerWidget(text, node.from) }).range(node.from, node.to), true);
              } else if (node.name === 'Link') add(Decoration.mark({ class: 'cm-markdown-link' }).range(node.from, node.to));
              return;
            },
          });
        }

        return {
          decorations: Decoration.set(decorations, true),
          atomicDecorations: Decoration.set(atomicRanges, true),
        };
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
      provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.atomicDecorations ?? Decoration.none),
    },
  );
  return [createBlockPreview(options), inlinePlugin];
}
