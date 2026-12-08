import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { search } from '@codemirror/search';
import { afterEach, describe, expect, it } from 'vitest';
import { replaceInEditor } from '../src/lib/replace';

const views: EditorView[] = [];
afterEach(() => { while (views.length) views.pop()?.destroy(); });

function editorWithText(text: string): EditorView {
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: text, extensions: [search()] }) });
  views.push(view);
  return view;
}

describe('页内查找替换', () => {
  it('支持替换当前匹配和全部替换', () => {
    const view = editorWithText('人工智能 A\n人工智能 B');
    expect(replaceInEditor(view, '人工智能', 'AI', false)).toBe(1);
    expect(view.state.doc.toString()).toBe('AI A\n人工智能 B');
    expect(replaceInEditor(view, '人工智能', 'AI', true)).toBe(1);
    expect(view.state.doc.toString()).toBe('AI A\nAI B');
  });

  it('支持空替换文本，并按纯文本处理替换字符串', () => {
    const view = editorWithText('a a');
    expect(replaceInEditor(view, 'a', '', true)).toBe(2);
    expect(view.state.doc.toString()).toBe(' ');

    const literalView = editorWithText('foo');
    expect(replaceInEditor(literalView, 'foo', '$&', true)).toBe(1);
    expect(literalView.state.doc.toString()).toBe('$&');
  });

  it('没有匹配时不修改文档', () => {
    const view = editorWithText('abc');
    expect(replaceInEditor(view, 'missing', 'x', false)).toBe(0);
    expect(replaceInEditor(view, 'missing', 'x', true)).toBe(0);
    expect(view.state.doc.toString()).toBe('abc');
  });
});
