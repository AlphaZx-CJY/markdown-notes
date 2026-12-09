import { describe, expect, it } from 'vitest';
import { blogPostUrl, normalizeBlogSettings, normalizeBranch, normalizeRepository, normalizeSiteUrl } from '../src/lib/blogConfig';

describe('博客发布配置', () => {
  it('接受 owner/repo 和标准 GitHub 地址', () => {
    expect(normalizeRepository('AlphaZx-CJY/blog')).toBe('AlphaZx-CJY/blog');
    expect(normalizeRepository('https://github.com/AlphaZx-CJY/blog.git')).toBe('AlphaZx-CJY/blog');
    expect(normalizeRepository('https://github.com/AlphaZx-CJY/blog/')).toBe('AlphaZx-CJY/blog');
    expect(normalizeRepository('https://github.com/AlphaZx-CJY/blog.git/')).toBe('AlphaZx-CJY/blog');
    expect(() => normalizeRepository('https://example.com/owner/repo')).toThrow('博客仓库格式无效');
    expect(() => normalizeRepository('owner/repo/other')).toThrow('博客仓库格式无效');
  });

  it('校验分支并规范化公开地址', () => {
    expect(normalizeBranch('')).toBe('main');
    expect(normalizeBranch('feature/blog')).toBe('feature/blog');
    expect(() => normalizeBranch('bad branch')).toThrow('博客分支名称无效');
    expect(() => normalizeBranch('feature//bad')).toThrow('博客分支名称无效');
    expect(normalizeSiteUrl('https://www.congjiye.com/blog/')).toBe('https://www.congjiye.com/blog');
    expect(() => normalizeSiteUrl('http://www.congjiye.com/blog')).toThrow('HTTPS');
    expect(() => normalizeSiteUrl('https://example.com/blog?x=1')).toThrow('查询参数');
  });

  it('生成规范设置和文章公开地址', () => {
    const settings = normalizeBlogSettings({ repository: 'https://github.com/AlphaZx-CJY/blog', branch: '', siteUrl: 'https://www.congjiye.com/blog/' });
    expect(settings).toEqual({ repository: 'AlphaZx-CJY/blog', branch: 'main', siteUrl: 'https://www.congjiye.com/blog' });
    expect(blogPostUrl(settings.siteUrl, 'hello-world')).toBe('https://www.congjiye.com/blog/posts/hello-world.html');
  });
});
