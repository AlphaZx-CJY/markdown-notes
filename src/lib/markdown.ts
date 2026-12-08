import DOMPurify from 'dompurify';
import { marked } from 'marked';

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

marked.use({
  gfm: true,
  extensions: [
    {
      name: 'wikilink',
      level: 'inline',
      start(source) {
        const index = source.indexOf('[[');
        return index < 0 ? undefined : index;
      },
      tokenizer(source) {
        const match = /^\[\[([^|\]\n]+)(?:\|([^\]\n]+))?\]\]/.exec(source);
        if (!match) return undefined;
        return {
          type: 'wikilink',
          raw: match[0],
          targetId: match[1].trim(),
          label: match[2]?.trim() || match[1].trim(),
        };
      },
      renderer(token) {
        const link = token as unknown as { targetId: string; label: string };
        return `<a href="#/note/${encodeURIComponent(link.targetId)}" class="wiki-link" data-note-id="${escapeHtml(link.targetId)}">${escapeHtml(link.label)}</a>`;
      },
    },
  ],
});

export function renderMarkdown(content: string): string {
  const rendered = marked.parse(content, { async: false, gfm: true }) as string;
  const withSafeAssetPaths = rendered.replace(
    /src=(["'])asset:([a-zA-Z0-9_-]+)\1/g,
    'src=$1./__asset__/$2$1',
  );
  const sanitized = DOMPurify.sanitize(withSafeAssetPaths, {
    USE_PROFILES: { html: true },
    ADD_TAGS: ['video', 'source'],
    ADD_ATTR: ['controls', 'preload', 'playsinline'],
    FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form'],
  });
  return sanitized.replace(
    /src=(["'])\.\/__asset__\/([a-zA-Z0-9_-]+)\1/g,
    'data-asset-id="$2"',
  );
}

export function assetIdFromSource(source: string): string | null {
  const match = /^(?:\.\/)?__asset__\/([a-zA-Z0-9_-]+)$/.exec(source);
  return match?.[1] ?? null;
}

export function imageMarkdown(assetId: string, name: string): string {
  const alt = name.replace(/[\[\]\n]/g, ' ').trim();
  return `![${alt}](asset:${assetId})`;
}

export function videoMarkdown(assetId: string, name: string): string {
  const title = name.replace(/["<>\n]/g, ' ');
  return `<video controls preload="metadata" src="asset:${assetId}" title="${title}"></video>`;
}

export function directVideoMarkdown(url: string, name = '视频'): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('在线视频仅支持 HTTPS 直链。');
  return `<video controls preload="metadata" src="${escapeHtml(parsed.href)}" title="${escapeHtml(name)}"></video>`;
}
