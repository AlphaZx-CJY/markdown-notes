import { useEffect, useRef } from 'react';
import { renderMarkdown } from '../../lib/markdown';
import type { Asset, Note } from '../../types';

interface MarkdownPreviewProps {
  content: string;
  assets: Asset[];
  notes: Note[];
  searchQuery?: string;
  activeSearchIndex?: number;
  onSearchCountChange?: (count: number) => void;
  previewRef?: React.RefObject<HTMLDivElement | null>;
}

function highlightText(root: HTMLElement, query: string): number {
  if (!query.trim()) return 0;
  const needle = query.toLocaleLowerCase('zh-CN');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (!node.nodeValue?.toLocaleLowerCase('zh-CN').includes(needle)) return NodeFilter.FILTER_REJECT;
      if (node.parentElement?.closest('script, style, mark')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  let count = 0;
  for (const node of nodes) {
    const text = node.nodeValue ?? '';
    const fragment = document.createDocumentFragment();
    let offset = 0;
    let index = text.toLocaleLowerCase('zh-CN').indexOf(needle, offset);
    while (index >= 0) {
      fragment.append(text.slice(offset, index));
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.dataset.searchIndex = String(count);
      mark.textContent = text.slice(index, index + query.length);
      fragment.append(mark);
      count += 1;
      offset = index + query.length;
      index = text.toLocaleLowerCase('zh-CN').indexOf(needle, offset);
    }
    fragment.append(text.slice(offset));
    node.replaceWith(fragment);
  }
  return count;
}

export function MarkdownPreview({
  content,
  assets,
  notes,
  searchQuery = '',
  activeSearchIndex = 0,
  onSearchCountChange,
  previewRef,
}: MarkdownPreviewProps) {
  const internalRef = useRef<HTMLDivElement>(null);
  const rootRef = previewRef ?? internalRef;
  const countCallbackRef = useRef(onSearchCountChange);
  countCallbackRef.current = onSearchCountChange;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const objectUrls: string[] = [];
    root.innerHTML = renderMarkdown(content);
    const knownNotes = new Set(notes.map((note) => note.id));
    root.querySelectorAll<HTMLAnchorElement>('a').forEach((anchor) => {
      const noteId = anchor.dataset.noteId;
      if (noteId && knownNotes.has(noteId)) {
        anchor.textContent = notes.find((note) => note.id === noteId)?.title ?? anchor.textContent;
      } else if (noteId && !knownNotes.has(noteId)) {
        anchor.classList.add('broken-link');
        anchor.title = '关联的笔记不存在';
        anchor.addEventListener('click', (event) => event.preventDefault());
      } else if (/^https?:\/\//.test(anchor.href)) {
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
      }
    });
    root.querySelectorAll<HTMLImageElement | HTMLVideoElement | HTMLSourceElement>('[data-asset-id]').forEach((element) => {
      const assetId = element.dataset.assetId;
      if (!assetId) return;
      const asset = assets.find((candidate) => candidate.id === assetId);
      if (!asset) {
        element.classList.add('missing-asset');
        element.setAttribute('title', '附件不存在或尚未完成导入');
        if (element instanceof HTMLImageElement) element.alt = '附件不存在';
        return;
      }
      const url = URL.createObjectURL(asset.blob);
      objectUrls.push(url);
      element.setAttribute('src', url);
      if (element instanceof HTMLImageElement) {
        element.loading = 'lazy';
        element.decoding = 'async';
      }
    });
    const count = highlightText(root, searchQuery);
    countCallbackRef.current?.(count);
    return () => {
      // React StrictMode replays effects in development; defer revocation so media
      // requests from the first render are not aborted before the second setup.
      window.setTimeout(() => objectUrls.forEach((url) => URL.revokeObjectURL(url)), 1000);
    };
  }, [assets, content, notes, rootRef, searchQuery]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const hits = root.querySelectorAll<HTMLElement>('mark.search-hit');
    hits.forEach((hit, index) => hit.classList.toggle('active', index === activeSearchIndex));
    hits[activeSearchIndex]?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }, [activeSearchIndex, searchQuery, content, rootRef]);

  return <div className="markdown-preview" ref={rootRef} aria-label="Markdown 预览" />;
}
