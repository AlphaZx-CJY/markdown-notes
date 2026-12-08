import { describe, expect, it } from 'vitest';
import { getBacklinks, getOutgoingLinks, parseNoteLinks, remapNoteReferences } from '../src/lib/links';
import { makeNote } from './helpers';

describe('稳定双链', () => {
  it('解析出链、显示名和源行号', () => {
    const target = makeNote({ id: 'target', title: '新标题' });
    const source = makeNote({ id: 'source', content: '开头\n[[target|旧标题]]' });
    expect(parseNoteLinks(source.content)[0]).toMatchObject({ targetId: 'target', label: '旧标题', line: 2 });
    expect(getOutgoingLinks(source, [source, target])[0].target?.title).toBe('新标题');
    expect(getBacklinks('target', [source, target])[0].source.id).toBe('source');
  });

  it('恢复冲突 ID 时同步重写双链和附件引用', () => {
    const result = remapNoteReferences('[[old|标题]]\n![图](asset:media-old)', new Map([
      ['old', 'new'],
      ['media-old', 'media-new'],
    ]));
    expect(result).toContain('[[new|标题]]');
    expect(result).toContain('asset:media-new');
  });
});
