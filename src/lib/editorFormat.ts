import type { EditorView } from '@codemirror/view';

export type FormatKind = 'bold' | 'italic' | 'inline-code' | 'link' | 'heading-1' | 'heading-2' | 'bullet' | 'quote';

export function applyMarkdownFormat(view: EditorView, kind: FormatKind): void {
  if (kind === 'heading-1' || kind === 'heading-2' || kind === 'bullet' || kind === 'quote') {
    const prefix = kind === 'heading-1' ? '# ' : kind === 'heading-2' ? '## ' : kind === 'bullet' ? '- ' : '> ';
    const { from, to } = view.state.selection.main;
    const firstLine = view.state.doc.lineAt(from);
    const lastLine = kind === 'bullet' || kind === 'quote' ? view.state.doc.lineAt(to) : firstLine;
    const changes: { from: number; to?: number; insert: string }[] = [];
    for (let lineNumber = firstLine.number; lineNumber <= lastLine.number; lineNumber += 1) {
      const line = view.state.doc.line(lineNumber);
      if (line.text.startsWith(prefix)) {
        changes.push({ from: line.from, to: line.from + prefix.length, insert: '' });
      } else {
        changes.push({ from: line.from, insert: prefix });
      }
    }
    const changeSet = view.state.changes(changes);
    view.dispatch({ changes: changeSet, selection: view.state.selection.map(changeSet) });
    view.focus();
    return;
  }

  const { from, to } = view.state.selection.main;
  const selected = view.state.doc.sliceString(from, to);
  let before = '';
  let after = '';
  let placeholder = '';
  switch (kind) {
    case 'bold':
      before = after = '**';
      placeholder = '粗体文本';
      break;
    case 'italic':
      before = after = '*';
      placeholder = '斜体文本';
      break;
    case 'inline-code':
      before = after = '`';
      placeholder = '代码';
      break;
    case 'link': {
      const text = selected || '链接文字';
      const insert = `[${text}](https://example.com)`;
      const urlStart = from + text.length + 3;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: urlStart, head: urlStart + 'https://example.com'.length },
      });
      view.focus();
      return;
    }
  }

  const value = selected || placeholder;
  const insert = `${before}${value}${after}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + before.length, head: from + before.length + value.length },
  });
  view.focus();
}
