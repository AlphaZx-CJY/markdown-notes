import { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import { Check, Clock3, GitCompareArrows, History, RotateCcw } from 'lucide-react';
import type { Asset, Note, NoteVersion } from '../../types';
import { MarkdownPreview } from '../notes/MarkdownPreview';
import { Modal } from '../Modal';

interface VersionHistoryProps {
  currentContent: string;
  versions: NoteVersion[];
  assets: Asset[];
  notes: Note[];
  onClose: () => void;
  onRestore: (version: NoteVersion) => Promise<void>;
}

const kindLabels = { auto: '自动', manual: '手动', restore: '恢复' };

export function VersionHistory({ currentContent, versions, assets, notes, onClose, onRestore }: VersionHistoryProps) {
  const sorted = useMemo(() => [...versions].sort((left, right) => right.createdAt - left.createdAt), [versions]);
  const [selectedId, setSelectedId] = useState(sorted[0]?.id ?? '');
  const [showDiff, setShowDiff] = useState(true);
  const [busy, setBusy] = useState(false);
  const selected = sorted.find((version) => version.id === selectedId) ?? sorted[0];
  const parts = useMemo(() => selected ? diffLines(selected.content, currentContent) : [], [selected, currentContent]);
  const added = parts.filter((part) => part.added).reduce((sum, part) => sum + (part.count ?? 0), 0);
  const removed = parts.filter((part) => part.removed).reduce((sum, part) => sum + (part.count ?? 0), 0);

  const restore = async () => {
    if (!selected) return;
    if (!window.confirm('恢复前会自动保留当前状态。确定恢复所选版本吗？')) return;
    setBusy(true);
    try {
      await onRestore(selected);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="版本时间线" eyebrow="VERSION HISTORY" onClose={onClose} wide className="version-history-modal">
      {!selected ? <div className="empty-state"><History size={30} /><h3>还没有历史版本</h3><p>编辑过程会自动保留快照，也可以按 Ctrl+S 创建命名版本。</p></div> : (
        <div className="version-layout">
          <div className="version-list">
            {sorted.map((version) => (
              <button className={`version-item ${version.id === selected.id ? 'active' : ''}`} key={version.id} onClick={() => setSelectedId(version.id)}>
                <span className={`version-kind kind-${version.kind}`}>{kindLabels[version.kind]}</span>
                <span><strong>{version.label || new Date(version.createdAt).toLocaleString('zh-CN')}</strong><small>{new Date(version.createdAt).toLocaleString('zh-CN')}</small></span>
                {version.id === selected.id && <Check size={15} />}
              </button>
            ))}
          </div>
          <div className="version-detail">
            <div className="version-detail-toolbar">
              <div><Clock3 size={15} /><span>{new Date(selected.createdAt).toLocaleString('zh-CN')}</span><span className="diff-added">+{added}</span><span className="diff-removed">−{removed}</span></div>
              <div>
                <button className="button button-sm button-ghost" onClick={() => setShowDiff((value) => !value)}><GitCompareArrows size={15} />{showDiff ? '阅读版本' : '查看差异'}</button>
                <button className="button button-sm button-primary" disabled={busy} onClick={() => void restore()}><RotateCcw size={15} />{busy ? '恢复中…' : '恢复此版本'}</button>
              </div>
            </div>
            {showDiff ? (
              <div className="version-diff">
                {parts.map((part, index) => <pre key={`${index}:${part.value.slice(0, 12)}`} className={part.added ? 'diff-added' : part.removed ? 'diff-removed' : ''}>{part.value || ' '}</pre>)}
              </div>
            ) : <div className="version-read-preview"><MarkdownPreview content={selected.content} assets={assets} notes={notes} /></div>}
          </div>
        </div>
      )}
    </Modal>
  );
}
