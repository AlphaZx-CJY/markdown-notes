import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { applyMarkdownFormat } from '../src/lib/editorFormat';

const views: EditorView[] = [];
afterEach(() => { while (views.length) views.pop()?.destroy(); });

function editor(doc: string): EditorView {
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, selection: { anchor: 0, head: doc.length } }),
  });
  views.push(view);
  return view;
}

describe('基础 Markdown 格式工具栏', () => {
  it('保留选中文本并应用粗体、斜体和行内代码', () => {
    const bold = editor('格式化文本');
    applyMarkdownFormat(bold, 'bold');
    expect(bold.state.doc.toString()).toBe('**格式化文本**');
    expect(bold.state.selection.main.from).toBe(2);
    expect(bold.state.selection.main.to).toBe(7);

    const italic = editor('文本');
    applyMarkdownFormat(italic, 'italic');
    expect(italic.state.doc.toString()).toBe('*文本*');

    const code = editor('const x = 1');
    applyMarkdownFormat(code, 'inline-code');
    expect(code.state.doc.toString()).toBe('`const x = 1`');
  });

  it('插入链接并选中 URL 便于替换', () => {
    const view = editor('链接文字');
    applyMarkdownFormat(view, 'link');
    expect(view.state.doc.toString()).toBe('[链接文字](https://example.com)');
    expect(view.state.selection.main.from).toBe(7);
    expect(view.state.selection.main.to).toBe(26);
  });

  it('标题前缀可切换，列表和引用支持多行', () => {
    const heading = editor('标题');
    applyMarkdownFormat(heading, 'heading-1');
    expect(heading.state.doc.toString()).toBe('# 标题');
    applyMarkdownFormat(heading, 'heading-1');
    expect(heading.state.doc.toString()).toBe('标题');

    const list = editor('一\n二');
    applyMarkdownFormat(list, 'bullet');
    expect(list.state.doc.toString()).toBe('- 一\n- 二');

    const quote = editor('一\n二');
    applyMarkdownFormat(quote, 'quote');
    expect(quote.state.doc.toString()).toBe('> 一\n> 二');
  });
});
