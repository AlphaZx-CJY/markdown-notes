import { useEffect, useRef, useState } from 'react';
import { Database, Download, FolderCheck, FolderInput, Globe, HardDrive, History, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { exportZipBackup, importZipBackup } from '../../lib/backup';
import { blogRepositoryUrl, normalizeBlogSettings } from '../../lib/blogConfig';
import { requestBackupPermission, restoreFromBackupDirectory, selectBackupDirectory } from '../../lib/directoryBackup';
import { db } from '../../lib/db';
import { createNote, updateNote } from '../../lib/notes';
import { showToast } from '../../lib/toast';
import { downloadBlob, formatDateTime } from '../../lib/utils';
import type { AppSettings, BackupStatus } from '../../types';
import { Modal } from '../Modal';

interface SettingsDialogProps {
  settings: AppSettings;
  backupStatus: BackupStatus;
  onSync: () => Promise<boolean>;
  blogToken: string;
  onBlogTokenChange: (token: string) => void;
  onClose: () => void;
}

export function SettingsDialog({ settings, backupStatus, onSync, blogToken, onBlogTokenChange, onClose }: SettingsDialogProps) {
  const [busy, setBusy] = useState('');
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const storagePercent = storage ? Math.max(1, Math.min(100, storage.usage / storage.quota * 100)) : 0;
  const fileRef = useRef<HTMLInputElement>(null);
  const markdownFileRef = useRef<HTMLInputElement>(null);
  const [blogRepository, setBlogRepository] = useState(settings.blog?.repository ?? '');
  const [blogBranch, setBlogBranch] = useState(settings.blog?.branch ?? 'main');
  const [blogSiteUrl, setBlogSiteUrl] = useState(settings.blog?.siteUrl ?? '');

  const refreshStorage = async () => {
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.usage !== undefined && estimate.quota !== undefined) setStorage({ usage: estimate.usage, quota: estimate.quota });
  };
  useEffect(() => { void refreshStorage(); }, [busy]);

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    try { await action(); }
    catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      showToast(error instanceof Error ? error.message : '操作失败', 'error');
    } finally { setBusy(''); }
  };

  const saveBlogSettings = async () => {
    const blog = normalizeBlogSettings({ repository: blogRepository, branch: blogBranch, siteUrl: blogSiteUrl });
    await db.settings.put({ ...settings, blog });
    setBlogRepository(blog.repository);
    setBlogBranch(blog.branch);
    setBlogSiteUrl(blog.siteUrl);
    showToast('博客设置已保存');
  };

  const testBlogConnection = async () => {
    if (!blogToken.trim()) throw new Error('请输入 GitHub Token 后再测试连接。');
    const blog = normalizeBlogSettings({ repository: blogRepository, branch: blogBranch, siteUrl: blogSiteUrl });
    const headers = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${blogToken.trim()}`,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const repositoryResponse = await fetch(`https://api.github.com/repos/${blog.repository}`, { headers });
    if (repositoryResponse.status === 401) throw new Error('GitHub Token 无效或已过期。');
    if (!repositoryResponse.ok) throw new Error(`无法读取博客仓库（HTTP ${repositoryResponse.status}）。`);
    const repository = await repositoryResponse.json() as { permissions?: { push?: boolean } };
    if (repository.permissions?.push !== true) throw new Error('Token 没有该仓库的内容写权限，请检查 Contents: Read and write 授权。');
    const branchResponse = await fetch(`https://api.github.com/repos/${blog.repository}/branches/${encodeURIComponent(blog.branch)}`, { headers });
    if (branchResponse.status === 404) throw new Error(`博客分支 ${blog.branch} 不存在。`);
    if (!branchResponse.ok) throw new Error(`无法读取博客分支（HTTP ${branchResponse.status}）。`);
    showToast('连接成功，Token 具有目标仓库内容写权限');
  };

  return (
    <Modal title="应用设置" eyebrow="PREFERENCES" onClose={onClose} wide>
      <div className="settings-layout">
        <section className="settings-section">
          <div className="settings-section-title"><Globe size={19} /><div><h3>个人博客发布</h3><p>文章提交到博客仓库后，由现有 GitHub Actions 使用 blog-generator 构建。</p></div></div>
          <div className="settings-blog-grid">
            <label className="settings-field"><span>博客仓库</span><input className="settings-text-input" aria-label="博客仓库" value={blogRepository} placeholder="AlphaZx-CJY/blog" spellCheck={false} onChange={(event) => setBlogRepository(event.target.value)} /></label>
            <label className="settings-field"><span>分支</span><input className="settings-text-input" aria-label="博客分支" value={blogBranch} placeholder="main" spellCheck={false} onChange={(event) => setBlogBranch(event.target.value)} /></label>
            <label className="settings-field settings-field-wide"><span>博客公开地址</span><input className="settings-text-input" aria-label="博客公开地址" type="url" value={blogSiteUrl} placeholder="https://www.congjiye.com/blog/" onChange={(event) => setBlogSiteUrl(event.target.value)} /></label>
            <label className="settings-field settings-field-wide"><span>GitHub Token（仅内存）</span><input className="settings-text-input" aria-label="GitHub Token" type="password" autoComplete="off" value={blogToken} placeholder="仅授权目标仓库 Contents 读写" onChange={(event) => onBlogTokenChange(event.target.value)} /></label>
          </div>
          <div className="settings-button-row">
            <button className="button button-primary" disabled={!!busy} onClick={() => void run('blog-save', saveBlogSettings)}>保存博客设置</button>
            <button className="button button-ghost" disabled={!!busy} onClick={() => void run('blog-test', testBlogConnection)}>{busy === 'blog-test' ? '正在测试…' : '测试连接'}</button>
            {settings.blog && <a className="button button-ghost" href={settings.blog.siteUrl} target="_blank" rel="noopener noreferrer">打开博客</a>}
            {settings.blog && <a className="button button-ghost" href={blogRepositoryUrl(settings.blog.repository)} target="_blank" rel="noopener noreferrer">博客仓库</a>}
          </div>
          <p className="settings-note">建议使用 fine-grained PAT，只授予目标仓库 Contents: Read and write。Token 不写入数据库或备份，刷新后需重新输入。</p>
        </section>

        <section className="settings-section">
          <div className="settings-section-title"><FolderCheck size={19} /><div><h3>本地目录自动备份</h3><p>应用 → 目录单向同步，不读取目录中的手工修改。</p></div></div>
          <div className={`backup-status-card status-${backupStatus.phase}`}>
            <span className="sync-indicator"><i />{backupStatus.message}</span>
            <strong>{backupStatus.directoryName ?? '尚未选择目录'}</strong>
            <small>最后成功：{formatDateTime(backupStatus.lastBackupAt ?? settings.lastBackupAt)}</small>
          </div>
          <div className="settings-button-row">
            <button className="button button-primary" disabled={!!busy} onClick={() => void run('directory', async () => { await selectBackupDirectory(); showToast('目录备份已配置'); })}><FolderInput size={16} />{settings.directoryHandle ? '更换目录' : '选择备份目录'}</button>
            {settings.directoryHandle && <button className="button button-ghost" disabled={!!busy} onClick={() => void run('permission', async () => { await requestBackupPermission(); })}><ShieldCheck size={16} />恢复授权</button>}
            {settings.directoryHandle && <button className="button button-ghost" disabled={!!busy} onClick={() => void run('sync', async () => { if (await onSync()) showToast('目录备份已完成'); })}><RefreshCw size={16} />立即备份</button>}
          </div>
          <p className="settings-note">目录写入需要 Edge / Chrome 和 HTTPS 或 localhost。浏览器可能在新会话中要求重新授权。</p>
        </section>

        <section className="settings-section">
          <div className="settings-section-title"><HardDrive size={19} /><div><h3>便携备份与恢复</h3><p>ZIP 包含分类、笔记、版本、媒体、双链和编辑统计。</p></div></div>
          <div className="settings-button-row">
            <button className="button button-ghost" disabled={!!busy} onClick={() => void run('export', async () => {
              const blob = await exportZipBackup();
              downloadBlob(blob, `拾墨备份-${new Date().toISOString().slice(0, 10)}.zip`);
              showToast('完整 ZIP 备份已导出');
            })}><Download size={16} />导出 ZIP</button>
            <button className="button button-ghost" disabled={!!busy} onClick={() => fileRef.current?.click()}><Upload size={16} />导入 ZIP</button>
            <button className="button button-ghost" disabled={!!busy} onClick={() => markdownFileRef.current?.click()}><Upload size={16} />导入 Markdown</button>
            <button className="button button-ghost" disabled={!!busy || !window.showDirectoryPicker} onClick={() => void run('restore-directory', async () => {
              if (!window.confirm('将从所选备份目录合并数据。相同 ID 会生成新副本，是否继续？')) return;
              const summary = await restoreFromBackupDirectory();
              showToast(`已恢复 ${summary.notes} 篇笔记、${summary.versions} 个版本`);
            })}><FolderInput size={16} />从目录恢复</button>
          </div>
          <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            if (!window.confirm('导入将采用合并策略，冲突 ID 会生成新副本。是否继续？')) return;
            void run('import', async () => {
              const summary = await importZipBackup(file);
              showToast(`已导入 ${summary.notes} 篇笔记、${summary.assets} 个附件`);
            });
          }} />
          <input ref={markdownFileRef} type="file" accept=".md,.markdown,text/markdown,text/plain" hidden onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            void run('import-markdown', async () => {
              const note = await createNote();
              await updateNote(note.id, {
                title: file.name.replace(/\.(md|markdown)$/i, ''),
                content: await file.text(),
              });
              showToast(`已导入 ${file.name}`);
            });
          }} />
        </section>

        <section className="settings-section settings-split">
          <div>
            <div className="settings-section-title"><History size={19} /><div><h3>自动版本保留</h3><p>手动版本始终保留；0 表示不限制自动版本。</p></div></div>
            <select value={settings.autoVersionLimit} onChange={(event) => void db.settings.put({ ...settings, autoVersionLimit: Number(event.target.value) })}>
              <option value={20}>最近 20 个</option><option value={50}>最近 50 个</option><option value={100}>最近 100 个</option><option value={200}>最近 200 个</option><option value={0}>不限制</option>
            </select>
          </div>
          <div>
            <div className="settings-section-title"><Database size={19} /><div><h3>浏览器存储</h3><p>清理站点数据前请务必导出备份。</p></div></div>
            <div className="storage-meter">
              <span>{storage ? `${(storage.usage / 1024 / 1024).toFixed(1)} MB / ${(storage.quota / 1024 / 1024 / 1024).toFixed(1)} GB` : '正在估算…'}</span>
              <div
                className="storage-progress"
                role="progressbar"
                aria-label="浏览器存储使用率"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(storagePercent)}
              >
                <i style={{ width: `${storagePercent}%` }} />
              </div>
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}
