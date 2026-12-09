import { describe, expect, it } from 'vitest';
import {
  buildBlogPost,
  createDefaultBlogPostMetadata,
  createPostSlug,
  type BlogPostMetadata,
} from '../src/lib/blogPost';
import type { Asset } from '../src/types';
import { excerpt, localDateKey } from '../src/lib/utils';
import { makeNote } from './helpers';

const baseMetadata: BlogPostMetadata = {
  title: '发布标题',
  slug: 'publish-post',
  date: '2026-12-09',
  category: '技术',
  tags: ['Markdown'],
  summary: '发布摘要',
};

function makeAsset(id: string, name: string): Asset {
  return {
    id,
    noteId: 'note-1',
    name,
    mime: 'application/octet-stream',
    size: 4,
    blob: new Blob(['data']),
    createdAt: 1,
  };
}

function build(
  content: string,
  assets: Asset[] = [],
  publishedLinks: ReadonlyMap<string, string> = new Map(),
  metadata: Partial<BlogPostMetadata> = {},
) {
  return buildBlogPost(
    makeNote({ id: 'note-1', content }),
    { ...baseMetadata, ...metadata },
    assets,
    publishedLinks,
  );
}

function bodyOf(markdown: string): string {
  const separator = '\n---\n\n';
  const separatorIndex = markdown.indexOf(separator);
  return markdown.slice(separatorIndex + separator.length);
}

describe('博客文章转换', () => {
  it('生成 JSON 兼容 YAML frontmatter、GFM 正文和 Markdown 发布文件', async () => {
    const content = [
      '# 标题',
      '',
      '~~删除~~ [外链](https://example.com)',
      '',
      '- [x] 已完成',
      '',
      '| A | B |',
      '| - | - |',
      '| 1 | 2 |',
      '',
      '<https://example.com/a?x=1&y=2>',
    ].join('\n');
    const result = build(content, [], new Map(), {
      title: 'A "quoted" title',
      tags: ['notes', 'YAML "ok"'],
      summary: '摘要 "A"',
    });
    const frontmatter = [
      '---',
      'title: "A \\"quoted\\" title"',
      'date: "2026-12-09"',
      'tags: ["notes","YAML \\"ok\\""]',
      'category: "技术"',
      'summary: "摘要 \\"A\\""',
      'published: true',
      '---',
    ].join('\n');

    expect(result.markdown).toBe(`${frontmatter}\n\n${content}`);
    expect(result.postPath).toBe('posts/publish-post.md');
    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toMatchObject({
      path: 'posts/publish-post.md',
      role: 'post',
    });
    expect(result.files[0].blob.type).toBe('text/markdown;charset=utf-8');
    await expect(result.files[0].blob.text()).resolves.toBe(result.markdown);
  });

  it('将时间戳按本地时区规范化为 YYYY-MM-DD', () => {
    const timestamp = new Date(2026, 11, 9, 23, 30).getTime();

    const result = build('正文', [], new Map(), { date: timestamp });

    expect(result.markdown).toContain(`date: "${localDateKey(timestamp)}"`);
    expect(result.markdown).toMatch(/date: "\d{4}-\d{2}-\d{2}"/);
  });

  it('规范化 slug，并在标题没有 ASCII 字母或数字时稳定回退 note-id', () => {
    expect(createPostSlug(' Héllo, 世界! ', 'note-1')).toBe('hello');
    expect(createPostSlug('React 19 / TypeScript', 'note-1')).toBe('react-19-typescript');
    expect(createPostSlug('中文标题', 'ABC_123')).toBe('note-abc-123');
    expect(createPostSlug('！！！', 'note-1')).toBe('note-note-1');
    expect(createPostSlug('中文', '中文')).toBe('note-untitled');

    const result = build('正文', [], new Map(), { slug: '纯中文' });
    expect(result.postPath).toBe('posts/note-note-1.md');
  });

  it('从 Note 生成默认元数据并复用本地日期和 excerpt', () => {
    const updatedAt = new Date(2026, 1, 2, 12).getTime();
    const note = makeNote({
      id: 'default-note',
      title: '默认标题',
      content: '# 标题\n\n这是一段 **摘要**。',
      updatedAt,
    });

    expect(createDefaultBlogPostMetadata(note, '随笔')).toEqual({
      title: '默认标题',
      slug: 'note-default-note',
      date: localDateKey(updatedAt),
      category: '随笔',
      tags: [],
      summary: excerpt(note.content),
    });
    expect(createDefaultBlogPostMetadata(note).category).toBe('未分类');
  });

  it('转换 Markdown 附件图片、保留 HTTPS 外链并输出附件文件，且不修改原 Note', () => {
    const content = [
      '![截图](asset:image-1)',
      '![外链图](https://example.com/external.png)',
      '[外部链接](https://example.com/a?x=1&y=2)',
    ].join('\n');
    const note = makeNote({ id: 'note-1', content });
    const asset = makeAsset('image-1', 'screen.png');

    const result = buildBlogPost(note, baseMetadata, [asset]);
    const body = bodyOf(result.markdown);

    expect(body).toContain('![截图](/images/posts/publish-post/image-1-screen.png)');
    expect(body).toContain('![外链图](https://example.com/external.png)');
    expect(body).toContain('[外部链接](https://example.com/a?x=1&y=2)');
    expect(result.files).toHaveLength(2);
    expect(result.files[1]).toEqual({
      path: 'images/posts/publish-post/image-1-screen.png',
      blob: asset.blob,
      role: 'asset',
    });
    expect(note.content).toBe(content);
  });

  it('重建本地及 HTTPS 安全 video，仅保留白名单属性并输出视频附件', () => {
    const content = [
      '<video title="本地 &quot;视频&quot;" onerror="alert(1)" src="asset:video-1" playsinline preload="metadata" controls></video>',
      '<video src="https://example.com/movie.mp4" controls></video>',
    ].join('\n');
    const asset = makeAsset('video-1', 'clip.mp4');

    const body = bodyOf(build(content, [asset], new Map(), { slug: 'video-post' }).markdown);

    expect(body).toContain(
      '<video controls preload="metadata" playsinline src="/images/posts/video-post/video-1-clip.mp4" title="本地 &quot;视频&quot;"></video>',
    );
    expect(body).toContain('<video controls src="https://example.com/movie.mp4"></video>');
    expect(body).not.toContain('onerror');
  });

  it('保留可读双链标签，只为已发布目标生成公开链接', () => {
    const content = '[[published|发布文章]]\n[[published]]\n[[draft|草稿标题]]\n[[draft]]';
    const links = new Map([['published', 'https://blog.example/posts/published/']]);

    const body = bodyOf(build(content, [], links).markdown);

    expect(body).toBe(
      '[发布文章](https://blog.example/posts/published/)\n' +
        '[published](https://blog.example/posts/published/)\n' +
        '草稿标题\n' +
        'draft',
    );
    expect(body).not.toContain('[[');
    expect(body).not.toContain(']]');
  });

  it('图片或 video 引用缺失附件时抛出包含 asset id 的明确错误', () => {
    expect(() => build('![缺失](asset:missing-image)')).toThrow(
      /Missing asset "missing-image".*asset:missing-image/,
    );
    expect(() => build('<video controls src="asset:missing-video"></video>')).toThrow(
      /Missing asset "missing-video".*asset:missing-video/,
    );
  });

  it('不转换代码块和行内代码中的 HTML、asset 或双链文本', () => {
    const content = [
      '```html',
      '<script>alert(1)</script>',
      '![示例](asset:missing-in-fence)',
      '<video src="asset:missing-video"></video>',
      '[[draft|代码双链]]',
      '```',
      '',
      '行内 `<img src="asset:missing-inline">`、``![示例](asset:missing-image)`` 和 `[[draft|示例]]`。',
      '',
      '~~~text',
      'asset:missing-in-tilde-fence',
      '~~~',
      '',
      '![真实图片](asset:real-image)',
    ].join('\n');
    const asset = makeAsset('real-image', 'real.png');

    const body = bodyOf(build(content, [asset]).markdown);

    expect(body).toContain('<script>alert(1)</script>');
    expect(body).toContain('![示例](asset:missing-in-fence)');
    expect(body).toContain('<video src="asset:missing-video"></video>');
    expect(body).toContain('[[draft|代码双链]]');
    expect(body).toContain('`<img src="asset:missing-inline">`');
    expect(body).toContain('``![示例](asset:missing-image)``');
    expect(body).toContain('`[[draft|示例]]`');
    expect(body).toContain('asset:missing-in-tilde-fence');
    expect(body).toContain('![真实图片](/images/posts/publish-post/real-image-real.png)');
  });

  it('转义脚本、其他原始 HTML 和危险 video URL，不保留可执行标签或事件属性', () => {
    const content = [
      '<script>alert(1)</script>',
      '<img src="x" onerror="alert(2)">',
      '<a href="javascript:alert(3)">坏链接</a>',
      '<video src="javascript:alert(4)" onload="alert(5)"></video>',
      '<video src="http://example.com/insecure.mp4"></video>',
    ].join('\n');

    const body = bodyOf(build(content).markdown);

    expect(body).not.toContain('<script');
    expect(body).not.toContain('<img');
    expect(body).not.toContain('<a ');
    expect(body).not.toContain('<video');
    expect(body).not.toContain('</video>');
    expect(body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(body).toContain('&lt;img src=&quot;x&quot; onerror=&quot;alert(2)&quot;&gt;');
    expect(body).toContain('&lt;a href=&quot;javascript:alert(3)&quot;&gt;');
    expect(body).toContain('&lt;video src=&quot;javascript:alert(4)&quot;');
    expect(body).toContain('&lt;video src=&quot;http://example.com/insecure.mp4&quot;&gt;');
  });
});
