import type { BlogSettings } from '../types';

export function normalizeRepository(value: string): string {
  const input = value.trim().replace(/\/+$/, '').replace(/\.git$/i, '');
  if (/^[\w.-]+\/[\w.-]+$/.test(input)) return input;
  try {
    const url = new URL(input);
    const parts = url.pathname.replace(/\.git$/i, '').split('/').filter(Boolean);
    if (url.protocol === 'https:' && url.hostname === 'github.com' && parts.length === 2 && !url.search && !url.hash) {
      return `${parts[0]}/${parts[1]}`;
    }
  } catch {
    // 统一在下方给出配置错误，避免暴露无关的 URL 解析细节。
  }
  throw new Error('博客仓库格式无效，请输入 owner/repo 或对应的 GitHub 仓库地址。');
}

export function normalizeBranch(value: string): string {
  const branch = value.trim() || 'main';
  if (
    branch.length > 200
    || /[\s~^:?*\\\[\]]/.test(branch)
    || branch.includes('..')
    || branch.includes('//')
    || branch.includes('@{')
    || /^[./]|[./]$/.test(branch)
    || branch.split('/').some((part) => !part || part.startsWith('.') || part.toLowerCase().endsWith('.lock'))
    || branch === '@'
    || branch === 'HEAD'
  ) {
    throw new Error('博客分支名称无效。');
  }
  return branch;
}

export function normalizeSiteUrl(value: string): string {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password || url.search || url.hash) {
      throw new Error('invalid');
    }
    return url.href.replace(/\/+$/, '');
  } catch {
    throw new Error('博客公开地址必须是有效的 HTTPS 地址，且不能包含查询参数或锚点。');
  }
}

export function normalizeBlogSettings(settings: BlogSettings): BlogSettings {
  return {
    repository: normalizeRepository(settings.repository),
    branch: normalizeBranch(settings.branch),
    siteUrl: normalizeSiteUrl(settings.siteUrl),
  };
}

export function blogRepositoryUrl(repository: string): string {
  return `https://github.com/${repository}`;
}

export function blogPostUrl(siteUrl: string, slug: string): string {
  return `${siteUrl.replace(/\/+$/, '')}/posts/${encodeURIComponent(slug)}.html`;
}
