import { markdown } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createLivePreview,
  overlapsSelection,
  parseSimpleTable,
  updateSimpleTableCell,
} from '../src/components/notes/livePreview';
import { makeNote } from './helpers';

const views: EditorView[] = [];
afterEach(() => {
  while (views.length) views.pop()?.destroy();
});

describe('Live Preview 源文范围与表格', () => {
  it('识别选择区与渲染范围边界', () => {
    expect(overlapsSelection([{ from: 2, to: 2 }], 1, 3)).toBe(true);
    expect(overlapsSelection([{ from: 4, to: 8 }], 1, 3)).toBe(false);
  });

  it('解析标准表格与转义竖线', () => {
    const table = parseSimpleTable('| 名称 | 说明 |\n| --- | ---: |\n| A | 包含 \\| 的内容 |');
    expect(table?.rows).toEqual([['名称', '说明'], ['A', '包含 \\| 的内容']]);
    expect(parseSimpleTable('| A | B |\n| x | y |')).toBeNull();
    expect(parseSimpleTable('| A | B |\n| --- | --- |\n| 少列 |')).toBeNull();
  });

  it('编辑单元格后回写 Markdown 并转义用户输入', () => {
    const source = '| 名称 | 说明 |\n| --- | --- |\n| A | 原文 |';
    const next = updateSimpleTableCell(source, 1, 1, '新 | 内容\n第二行');
    expect(next).toContain('新 \\| 内容 第二行');
    expect(next).toContain('| A |');
    expect(parseSimpleTable(source)?.rows[1][1]).toBe('原文');
    expect(() => updateSimpleTableCell('| A |\n| --- |\n| **复杂** |', 1, 0, '改写')).toThrow('复杂');
  });
});

describe('CodeMirror 即时渲染', () => {
  it('在同一编辑器渲染标题、格式、任务、表格、双链和媒体', () => {
    const note = makeNote({ id: 'target', title: '目标笔记' });
    const source = [
      '# 标题', '', '**粗体**', '', '- [ ] 任务', '',
      '| 名称 | 说明 |', '| --- | --- |', '| A | 原文 |', '',
      '[[target|旧标题]]', '', '![截图](asset:image-1)',
    ].join('\n');
    const extension = createLivePreview({ getNotes: () => [note], getAssetUrl: () => 'blob:test-image' });
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: source, selection: { anchor: 0 }, extensions: [markdown(), extension] }),
    });
    views.push(view);

    expect(view.dom.querySelector('.cm-live-heading')).toBeTruthy();
    expect(view.dom.querySelector('.cm-strong')).toBeTruthy();
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
    expect(view.dom.querySelector('.cm-live-table')).toBeTruthy();
    expect(view.dom.querySelector('.cm-wiki-link')?.textContent).toBe('目标笔记');
    expect(view.dom.querySelector<HTMLImageElement>('.cm-live-media img')?.src).toContain('blob:test-image');
    view.dom.querySelector('.cm-wiki-link')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(window.location.hash).toBe('#/note/target');
    window.location.hash = '';
  });

  it('任务点击只修改对应 Markdown 标记', () => {
    const extension = createLivePreview({ getNotes: () => [], getAssetUrl: () => null });
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: '- [ ] 未完成\n\n', selection: { anchor: 10 }, extensions: [markdown(), extension] }),
    });
    views.push(view);
    view.dom.querySelector<HTMLInputElement>('.cm-task-checkbox')?.dispatchEvent(new Event('change'));
    expect(view.state.doc.toString()).toBe('- [x] 未完成\n\n');
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
    view.dispatch({ selection: { anchor: 2 } });
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
    view.dispatch({ changes: { from: view.state.doc.line(1).to, insert: '新增' } });
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
  });

  it('逐字输入并刷新装饰后只保留一个任务 Widget', () => {
    const extension = createLivePreview({ getNotes: () => [], getAssetUrl: () => null });
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: '', extensions: [markdown(), extension] }),
    });
    views.push(view);
    for (const character of '- [ ] 任务\n\n') {
      view.dispatch({ changes: { from: view.state.doc.length, insert: character } });
    }
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
  });

  it('逐字输入完整任务和表格后装饰不跨行', () => {
    const source = '# 第一篇\n\n这是**人工智能**笔记。\n第三行目标\n\n- [ ] 待办事项\n\n| 名称 | 状态 |\n| --- | --- |\n| 第一项 | 进行中 |';
    const extension = createLivePreview({ getNotes: () => [], getAssetUrl: () => null });
    const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: '', extensions: [markdown(), extension] }) });
    views.push(view);
    for (const character of `${source}\n`) {
      view.dispatch({ changes: { from: view.state.doc.length, insert: character } });
    }
    view.dispatch({ selection: { anchor: 0 } });
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
    expect(view.dom.querySelectorAll('.cm-list-marker')).toHaveLength(1);
  });

  it('任务文字或其他行获得光标时 checkbox 始终保留', () => {
    const source = '- [ ] 任务\n第二行';
    const extension = createLivePreview({ getNotes: () => [], getAssetUrl: () => null });
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: source, selection: { anchor: source.length }, extensions: [markdown(), extension] }),
    });
    views.push(view);
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
    view.dispatch({ selection: { anchor: view.state.doc.line(1).to } });
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
    view.dispatch({ selection: { anchor: view.state.doc.line(2).from } });
    expect(view.dom.querySelectorAll('.cm-task-checkbox')).toHaveLength(1);
  });

  it('围栏代码显示为带标题和边界的整体代码块', () => {
    const source = '```ts\nconst x = 1;\n```\n\n';
    const extension = createLivePreview({ getNotes: () => [], getAssetUrl: () => null });
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: source, selection: { anchor: source.length }, extensions: [markdown(), extension] }),
    });
    views.push(view);
    expect(view.dom.querySelector('.cm-code-widget')).toBeTruthy();
    expect(view.dom.querySelector('.cm-code-line-content')?.textContent).toContain('const x = 1;');
    expect(view.dom.querySelector('.cm-code-line-number')?.textContent).toBe('1');
    expect(view.dom.querySelector('.cm-code-language')?.textContent).toBe('ts');
    expect(view.dom.querySelector('.cm-code-widget-actions')?.textContent).toContain('复制代码');
  });

  it('简单表格单元格失焦后回写源文', () => {
    const source = '| 名称 |\n| --- |\n| 原文 |\n\n';
    const extension = createLivePreview({ getNotes: () => [], getAssetUrl: () => null });
    const view = new EditorView({
      parent: document.body,
      state: EditorState.create({ doc: source, selection: { anchor: source.length }, extensions: [markdown(), extension] }),
    });
    views.push(view);
    const cell = view.dom.querySelector<HTMLElement>('td.cm-table-cell')!;
    cell.textContent = '新内容';
    cell.dispatchEvent(new FocusEvent('blur'));
    expect(view.state.doc.toString()).toContain('新内容');
  });
});
