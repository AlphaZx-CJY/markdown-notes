import type { Asset, Note } from '../types';
import { excerpt, localDateKey, safeFileName } from './utils';

export interface BlogPostMetadata {
  title: string;
  slug: string;
  date: string | number | Date;
  category: string;
  tags: string[];
  summary: string;
}

export interface BlogPostFile {
  path: string;
  blob: Blob;
  role: 'post' | 'asset';
}

export interface BuiltBlogPost {
  markdown: string;
  postPath: string;
  files: BlogPostFile[];
}

const MARKDOWN_ASSET_PATTERN = /!\[([^\]\n]*)\]\(\s*asset:([a-zA-Z0-9_-]+)\s*\)/g;
const WIKI_LINK_PATTERN = /\[\[([^|\]\n]+)(?:\|([^\]\n]+))?\]\]/g;
const RAW_HTML_PATTERN = /<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9-]*(?=[\s/>])[^>]*>|<![^>]*>/g;
const VIDEO_OPEN_PATTERN = /^<video(?=\s|\/?>)/i;
const VIDEO_CLOSE_PATTERN = /^<\/video\s*>$/i;

function asciiSlug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function createPostSlug(title: string, noteId: string): string {
  const fromTitle = asciiSlug(title);
  if (fromTitle) return fromTitle;
  return `note-${asciiSlug(noteId) || 'untitled'}`;
}

export function createDefaultBlogPostMetadata(
  note: Note,
  category = '未分类',
): BlogPostMetadata {
  const title = note.title.trim() || '未命名笔记';
  return {
    title,
    slug: createPostSlug(title, note.id),
    date: localDateKey(note.updatedAt),
    category: category.trim() || '未分类',
    tags: [],
    summary: excerpt(note.content),
  };
}

function normalizeDate(value: BlogPostMetadata['date']): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid blog post date: ${String(value)}`);
  }
  return localDateKey(date.getTime());
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;',
    };
    return entities[character];
  });
}

function decodeHtmlAttribute(value: string): string {
  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#039;': "'",
    '&#39;': "'",
    '&#x27;': "'",
  };
  return value.replace(/&(?:amp|lt|gt|quot|#039|#39|#x27);/gi, (entity) => {
    return entities[entity.toLowerCase()];
  });
}

function assetFileName(asset: Asset): string {
  return `${safeFileName(asset.id, 'asset')}-${safeFileName(asset.name)}`;
}

interface SafeVideoTag {
  html: string;
  selfClosing: boolean;
}

function renderSafeVideoTag(
  tag: string,
  resolveAsset: (assetId: string) => string,
): SafeVideoTag | null {
  if (!VIDEO_OPEN_PATTERN.test(tag)) return null;

  const selfClosing = /\/\s*>$/.test(tag);
  const contentEnd = selfClosing ? tag.lastIndexOf('/') : tag.length - 1;
  let index = '<video'.length;
  let source: string | undefined;
  let title: string | undefined;
  let preload: string | undefined;
  let controls = false;
  let playsinline = false;

  while (index < contentEnd) {
    while (index < contentEnd && /\s/.test(tag[index])) index += 1;
    if (index >= contentEnd) break;

    const nameMatch = /^[^\s=<>/]+/.exec(tag.slice(index, contentEnd));
    if (!nameMatch) return null;
    const name = nameMatch[0].toLowerCase();
    index += nameMatch[0].length;
    while (index < contentEnd && /\s/.test(tag[index])) index += 1;

    let value = '';
    if (tag[index] === '=') {
      index += 1;
      while (index < contentEnd && /\s/.test(tag[index])) index += 1;
      const quote = tag[index];
      if (quote === '"' || quote === "'") {
        index += 1;
        const valueStart = index;
        const valueEnd = tag.indexOf(quote, valueStart);
        if (valueEnd < 0 || valueEnd >= contentEnd) return null;
        value = tag.slice(valueStart, valueEnd);
        index = valueEnd + 1;
      } else {
        const valueMatch = /^[^\s<>]+/.exec(tag.slice(index, contentEnd));
        if (!valueMatch) return null;
        value = valueMatch[0];
        index += valueMatch[0].length;
      }
    }

    if (name === 'src') source = decodeHtmlAttribute(value);
    if (name === 'title') title = decodeHtmlAttribute(value);
    if (name === 'controls') controls = true;
    if (name === 'playsinline') playsinline = true;
    if (name === 'preload') {
      const candidate = decodeHtmlAttribute(value).toLowerCase();
      if (candidate === 'none' || candidate === 'metadata' || candidate === 'auto') {
        preload = candidate;
      }
    }
  }

  if (!source) return null;
  const assetMatch = /^asset:([a-zA-Z0-9_-]+)$/.exec(source);
  if (assetMatch) {
    source = resolveAsset(assetMatch[1]);
  } else {
    try {
      if (new URL(source).protocol !== 'https:') return null;
    } catch {
      return null;
    }
  }

  let html = '<video';
  if (controls) html += ' controls';
  if (preload) html += ` preload="${preload}"`;
  if (playsinline) html += ' playsinline';
  html += ` src="${escapeHtml(source)}"`;
  if (title !== undefined) html += ` title="${escapeHtml(title)}"`;
  html += '>';
  return { html, selfClosing };
}

function markdownLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/([\[\]])/g, '\\$1');
}

function markdownDestination(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/([()])/g, '\\$1');
}

function replaceMarkdownReferences(
  value: string,
  resolveAsset: (assetId: string) => string,
  publishedLinks: ReadonlyMap<string, string>,
): string {
  return value
    .replace(MARKDOWN_ASSET_PATTERN, (_raw: string, alt: string, assetId: string) => {
      return `![${alt}](${resolveAsset(assetId)})`;
    })
    .replace(WIKI_LINK_PATTERN, (_raw: string, id: string, explicitLabel?: string) => {
      const targetId = id.trim();
      const label = explicitLabel?.trim() || targetId;
      const publicUrl = publishedLinks.get(targetId);
      if (!publicUrl) return label;
      return `[${markdownLabel(label)}](${markdownDestination(publicUrl)})`;
    });
}

function transformHtmlAndReferences(
  value: string,
  resolveAsset: (assetId: string) => string,
  publishedLinks: ReadonlyMap<string, string>,
): string {
  let result = '';
  let cursor = 0;
  let openSafeVideos = 0;

  for (const match of value.matchAll(RAW_HTML_PATTERN)) {
    const index = match.index;
    const raw = match[0];
    result += replaceMarkdownReferences(value.slice(cursor, index), resolveAsset, publishedLinks);

    if (VIDEO_CLOSE_PATTERN.test(raw) && openSafeVideos > 0) {
      result += '</video>';
      openSafeVideos -= 1;
    } else if (VIDEO_OPEN_PATTERN.test(raw)) {
      const video = renderSafeVideoTag(raw, resolveAsset);
      if (video) {
        result += video.html;
        if (video.selfClosing) result += '</video>';
        else openSafeVideos += 1;
      } else {
        result += escapeHtml(raw);
      }
    } else {
      result += escapeHtml(raw);
    }
    cursor = index + raw.length;
  }

  result += replaceMarkdownReferences(value.slice(cursor), resolveAsset, publishedLinks);
  return result;
}

function findClosingBackticks(value: string, start: number, length: number): number {
  let cursor = start;
  while (cursor < value.length) {
    const next = value.indexOf('`', cursor);
    if (next < 0) return -1;
    let end = next + 1;
    while (value[end] === '`') end += 1;
    if (end - next === length) return next;
    cursor = end;
  }
  return -1;
}

function transformInlineCode(
  value: string,
  transform: (plain: string) => string,
): string {
  let result = '';
  let plainStart = 0;
  let cursor = 0;

  while (cursor < value.length) {
    if (value[cursor] !== '`') {
      cursor += 1;
      continue;
    }
    let runEnd = cursor + 1;
    while (value[runEnd] === '`') runEnd += 1;
    const closingStart = findClosingBackticks(value, runEnd, runEnd - cursor);
    if (closingStart < 0) {
      cursor = runEnd;
      continue;
    }

    result += transform(value.slice(plainStart, cursor));
    const codeEnd = closingStart + (runEnd - cursor);
    result += value.slice(cursor, codeEnd);
    cursor = codeEnd;
    plainStart = codeEnd;
  }

  result += transform(value.slice(plainStart));
  return result;
}

function openingFence(line: string): { marker: string; length: number } | null {
  const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  if (!match) return null;
  return { marker: match[1][0], length: match[1].length };
}

function isClosingFence(line: string, fence: { marker: string; length: number }): boolean {
  const match = /^ {0,3}(`+|~+)[ \t]*\r?$/.exec(line);
  return Boolean(
    match && match[1][0] === fence.marker && match[1].length >= fence.length,
  );
}

function transformOutsideCode(
  content: string,
  transform: (plain: string) => string,
): string {
  let result = '';
  let plain = '';
  let cursor = 0;
  let fence: { marker: string; length: number } | null = null;

  while (cursor < content.length) {
    const newline = content.indexOf('\n', cursor);
    const lineEnd = newline < 0 ? content.length : newline + 1;
    const lineWithEnding = content.slice(cursor, lineEnd);
    const line = newline < 0 ? lineWithEnding : lineWithEnding.slice(0, -1);

    if (fence) {
      result += lineWithEnding;
      if (isClosingFence(line, fence)) fence = null;
    } else {
      const nextFence = openingFence(line);
      if (nextFence) {
        result += transformInlineCode(plain, transform);
        plain = '';
        result += lineWithEnding;
        fence = nextFence;
      } else {
        plain += lineWithEnding;
      }
    }
    cursor = lineEnd;
  }

  result += transformInlineCode(plain, transform);
  return result;
}

export function buildBlogPost(
  note: Note,
  metadata: BlogPostMetadata,
  assets: Asset[] = [],
  publishedLinks: ReadonlyMap<string, string> = new Map(),
): BuiltBlogPost {
  const slug = createPostSlug(metadata.slug || metadata.title, note.id);
  const postPath = `posts/${slug}.md`;
  const assetDirectory = `images/posts/${slug}`;
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  const resolveAsset = (assetId: string): string => {
    const asset = assetsById.get(assetId);
    if (!asset) {
      throw new Error(`Missing asset "${assetId}" referenced as "asset:${assetId}" in note "${note.id}".`);
    }
    return `/${assetDirectory}/${assetFileName(asset)}`;
  };

  const body = transformOutsideCode(note.content, (plain) => {
    return transformHtmlAndReferences(plain, resolveAsset, publishedLinks);
  });
  const frontmatter = [
    '---',
    `title: ${JSON.stringify(metadata.title)}`,
    `date: ${JSON.stringify(normalizeDate(metadata.date))}`,
    `tags: ${JSON.stringify(metadata.tags)}`,
    `category: ${JSON.stringify(metadata.category)}`,
    `summary: ${JSON.stringify(metadata.summary)}`,
    'published: true',
    '---',
  ].join('\n');
  const markdown = `${frontmatter}\n\n${body}`;
  const assetFiles: BlogPostFile[] = assets.map((asset) => ({
    path: `${assetDirectory}/${assetFileName(asset)}`,
    blob: asset.blob,
    role: 'asset',
  }));

  return {
    markdown,
    postPath,
    files: [
      {
        path: postPath,
        blob: new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
        role: 'post',
      },
      ...assetFiles,
    ],
  };
}
