import { useState } from 'react';
import { ExternalLink, Globe, Send } from 'lucide-react';
import { blogPostUrl } from '../../lib/blogConfig';
import { blogPublicationId, listBlogPublications } from '../../lib/blogPublications';
import { buildBlogPost, createDefaultBlogPostMetadata, type BlogPostMetadata } from '../../lib/blogPost';
import { db } from '../../lib/db';
import { BlogPublishError, publishGitHubBlog } from '../../lib/githubBlog';
import { hashText, localDateKey } from '../../lib/utils';
import type { Asset, BlogPublication, BlogSettings, Note } from '../../types';
import { Modal } from '../Modal';

interface PublishNoteDialogProps {
  note: Note;
  assets: Asset[];
  categoryName: string;
  settings: BlogSettings;
  token: string;
  initialPublication?: BlogPublication;
  onTokenChange: (token: string) => void;
  onPublished: (publication: BlogPublication) => void;
  onClose: () => void;
}

export function PublishNoteDialog({ note, assets, categoryName, settings, token, initialPublication, onTokenChange, onPublished, onClose }: PublishNoteDialogProps) {
  const defaults: BlogPostMetadata = initialPublication
    ? { ...initialPublication.metadata, slug: initialPublication.slug }
    : { ...createDefaultBlogPostMetadata(note, categoryName), date: localDateKey() };
  const [metadata, setMetadata] = useState<BlogPostMetadata>(defaults);
  const [tagsInput, setTagsInput] = useState(defaults.tags.join(', '));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<'path-exists' | 'remote-changed' | null>(null);
  const [allowOverwrite, setAllowOverwrite] = useState(false);
  const [published, setPublished] = useState<BlogPublication | null>(null);

  const update = <K extends keyof BlogPostMetadata>(key: K, value: BlogPostMetadata[K]) => {
    setMetadata((current) => ({ ...current, [key]: value }));
    setError('');
  };

  const publish = async () => {
    if (busy) return;
    setError('');
    setConflict(null);
    if (!token.trim()) {
      setError('请输入仅用于本次浏览器会话的 GitHub Token。');
      return;
    }
    if (!metadata.title.trim()) {
      setError('文章标题不能为空。');
      return;
    }
    if (conflict && !allowOverwrite) {
      setError('请先勾选确认覆盖远端文章。');
      return;
    }

    const nextMetadata: BlogPostMetadata = {
      ...metadata,
      title: metadata.title.trim(),
      category: metadata.category.trim() || '未分类',
      summary: metadata.summary.trim(),
      tags: Array.from(new Set(tagsInput.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean))),
    };
    setBusy(true);
    try {
      const publications = await listBlogPublications(settings);
      const publishedLinks = new Map(publications.map((item) => [item.noteId, blogPostUrl(settings.siteUrl, item.slug)]));
      const built = buildBlogPost(note, nextMetadata, assets, publishedLinks);
      const contentHash = hashText([
        built.markdown,
        ...assets.map((asset) => `${asset.id}:${asset.name}:${asset.size}:${asset.createdAt}`),
      ].join('\n'));
      if (initialPublication?.lastContentHash === contentHash && !allowOverwrite) {
        setError('文章内容和元数据与上次发布一致，无需重复发布。');
        return;
      }

      const result = await publishGitHubBlog({
        target: settings,
        token: token.trim(),
        postPath: built.postPath,
        files: built.files.map((file) => ({ path: file.path, content: file.blob })),
        commitMessage: `docs: publish ${nextMetadata.title}`,
        previousRemoteSha: initialPublication?.remotePostSha,
        allowOverwrite,
      });
      const now = Date.now();
      const publication: BlogPublication = {
        id: blogPublicationId(note.id, settings),
        noteId: note.id,
        repository: settings.repository,
        branch: settings.branch,
        slug: built.postPath.slice('posts/'.length, -'.md'.length),
        postPath: built.postPath,
        remotePostSha: result.remotePostSha,
        commitSha: result.commitSha,
        commitUrl: result.commitUrl,
        firstPublishedAt: initialPublication?.firstPublishedAt ?? now,
        lastPublishedAt: now,
        lastContentHash: contentHash,
        metadata: {
          title: nextMetadata.title,
          date: nextMetadata.date instanceof Date ? localDateKey(nextMetadata.date.getTime()) : String(nextMetadata.date),
          category: nextMetadata.category,
          tags: nextMetadata.tags,
          summary: nextMetadata.summary,
        },
      };
      await db.publications.put(publication);
      setPublished(publication);
      onPublished(publication);
    } catch (caught) {
      if (caught instanceof BlogPublishError && (caught.code === 'path-exists' || caught.code === 'remote-changed')) {
        setConflict(caught.code);
        setAllowOverwrite(false);
      }
      setError(caught instanceof Error ? caught.message : '发布失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  };

  const articleUrl = published ? blogPostUrl(settings.siteUrl, published.slug) : '';
  const actionsUrl = `https://github.com/${settings.repository}/actions`;

  return (
    <Modal title={initialPublication ? '更新博客文章' : '发布到个人博客'} eyebrow="BLOG PUBLISH" onClose={() => { if (!busy) onClose(); }} wide>
      {published ? (
        <div className="publish-success" role="status">
          <Send size={24} />
          <h3>文章提交成功</h3>
          <p>GitHub Actions 正在使用 blog-generator 构建，部署完成后可通过文章链接访问。</p>
          <dl><div><dt>文章路径</dt><dd>{published.postPath}</dd></div><div><dt>提交</dt><dd>{published.commitSha.slice(0, 8)}</dd></div></dl>
          <div className="dialog-actions">
            <a className="button button-ghost" href={published.commitUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />查看提交</a>
            <a className="button button-ghost" href={actionsUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />查看部署</a>
            <a className="button button-primary" href={articleUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} />打开文章</a>
          </div>
        </div>
      ) : (
        <form className="publish-form" onSubmit={(event) => { event.preventDefault(); void publish(); }}>
          <div className="publish-target"><Globe size={16} /><span>{settings.repository}</span><small>{settings.branch} · {settings.siteUrl}</small></div>
          <div className="publish-grid">
            <label className="settings-field settings-field-wide"><span>文章标题</span><input className="settings-text-input" aria-label="博客文章标题" value={metadata.title} onChange={(event) => update('title', event.target.value)} /></label>
            <label className="settings-field"><span>Slug{initialPublication ? '（已锁定）' : ''}</span><input className="settings-text-input" aria-label="博客文章 Slug" value={metadata.slug} disabled={Boolean(initialPublication)} spellCheck={false} onChange={(event) => update('slug', event.target.value)} /></label>
            <label className="settings-field"><span>发布日期</span><input className="settings-text-input" aria-label="博客发布日期" type="date" value={String(metadata.date)} onChange={(event) => update('date', event.target.value)} /></label>
            <label className="settings-field"><span>博客分类</span><input className="settings-text-input" aria-label="博客文章分类" value={metadata.category} onChange={(event) => update('category', event.target.value)} /></label>
            <label className="settings-field"><span>标签（逗号分隔）</span><input className="settings-text-input" aria-label="博客文章标签" value={tagsInput} placeholder="笔记, Markdown" onChange={(event) => setTagsInput(event.target.value)} /></label>
            <label className="settings-field settings-field-wide"><span>摘要</span><textarea className="settings-text-input publish-summary" aria-label="博客文章摘要" value={metadata.summary} rows={3} onChange={(event) => update('summary', event.target.value)} /></label>
            <label className="settings-field settings-field-wide"><span>GitHub Token（仅内存，不保存）</span><input className="settings-text-input" aria-label="发布用 GitHub Token" type="password" autoComplete="off" value={token} placeholder="目标仓库 Contents 读写权限" onChange={(event) => onTokenChange(event.target.value)} /></label>
          </div>
          <p className="settings-note">将发布 {assets.length} 个附件到 images/posts/{metadata.slug || '…'}/，文章和附件合并为一个 Git 提交。</p>
          {conflict && <div className="publish-conflict">
            <p role="alert">{conflict === 'path-exists' ? '远端已存在同名文章，当前笔记尚未关联它。' : '远端文章在上次发布后已被修改。'}</p>
            <label><input type="checkbox" checked={allowOverwrite} onChange={(event) => setAllowOverwrite(event.target.checked)} />我已检查并确认覆盖远端文章</label>
          </div>}
          {error && <p className="publish-error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="button button-ghost" disabled={busy} onClick={onClose}>取消</button>
            <button type="submit" className="button button-primary" disabled={busy || Boolean(conflict && !allowOverwrite)}><Send size={15} />{busy ? '正在提交…' : conflict ? '确认覆盖并发布' : initialPublication ? '更新文章' : '发布文章'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
