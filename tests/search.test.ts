import { describe, expect, it } from 'vitest';
import { normalizeLineTarget, searchNotes } from '../src/lib/search';
import { makeNote } from './helpers';

describe('全局搜索与行号定位', () => {
  it('搜索中文正文并返回准确的行列', () => {
    const note = makeNote({ id: 'n1', title: '阅读', content: 'nothing\n这里包含人工智能\n人工智能 再次出现' });
    const results = searchNotes([note], '人工智能');
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ noteId: 'n1', line: 2, column: 5 });
    expect(results[1]).toMatchObject({ line: 3, column: 1 });
  });

  it('标题优先并支持分类过滤', () => {
    const title = makeNote({ id: 'title', title: 'CUDA 笔记', updatedAt: 1, categoryId: 'tech' });
    const body = makeNote({ id: 'body', title: '其他', content: 'CUDA', updatedAt: 99, categoryId: 'life' });
    expect(searchNotes([body, title], 'cuda')[0].noteId).toBe('title');
    expect(searchNotes([body, title], 'cuda', 'life')).toHaveLength(1);
    expect(searchNotes([body, title], 'cuda', 'life')[0].noteId).toBe('body');
  });

  it('验证行列边界并允许跳到行尾', () => {
    expect(normalizeLineTarget('2:3', 'ab\ncd').target).toEqual({ line: 2, column: 3 });
    expect(normalizeLineTarget('3', 'ab\ncd').error).toContain('1–2');
    expect(normalizeLineTarget('1:4', 'ab').error).toContain('1–3');
    expect(normalizeLineTarget('abc', 'ab').error).toBeTruthy();
  });
});
