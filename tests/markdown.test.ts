import { describe, expect, it } from 'vitest';
import { assetIdFromSource, directVideoMarkdown, imageMarkdown, renderMarkdown } from '../src/lib/markdown';

describe('Markdown 渲染安全', () => {
  it('支持 GFM、双链与受控媒体引用', () => {
    const html = renderMarkdown('# 标题\n\n[[note-1|关联]]\n\n![截图](asset:image-1)\n\n<video controls src="asset:video-1"></video>');
    expect(html).toContain('<h1>标题</h1>');
    expect(html).toContain('href="#/note/note-1"');
    expect(html).toContain('data-asset-id="image-1"');
    expect(html).toContain('data-asset-id="video-1"');
    expect(html).toContain('<video');
    expect(assetIdFromSource('./__asset__/image-1')).toBe('image-1');
  });

  it('移除脚本、事件和危险 URL', () => {
    const html = renderMarkdown('<img src="x" onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">坏链接</a><iframe src="https://evil.test"></iframe>');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<iframe>');
  });

  it('不改动代码块中的附件示例', () => {
    const html = renderMarkdown('```html\n<img src="asset:not-real">\n```');
    expect(html).toContain('asset:not-real');
    expect(html).not.toContain('./__asset__/not-real');
  });

  it('转义媒体文件名并仅允许 HTTPS 视频直链', () => {
    expect(imageMarkdown('id', 'a[b]')).toBe('![a b](asset:id)');
    expect(directVideoMarkdown('https://example.com/movie.mp4')).toContain('<video');
    expect(() => directVideoMarkdown('javascript:alert(1)')).toThrow();
  });
});
