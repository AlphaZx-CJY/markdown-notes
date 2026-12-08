import { useState } from 'react';
import { ArchiveRestore, Trash2 } from 'lucide-react';
import type { Category, Note } from '../../types';
import { formatDateTime } from '../../lib/utils';
import { Modal } from '../Modal';
import { ConfirmDialog } from '../ConfirmDialog';

interface RecycleBinDialogProps {
  notes: Note[];
  categories: Category[];
  onRestore: (noteId: string) => Promise<void>;
  onPurge: (noteId: string) => Promise<void>;
  onEmpty: () => Promise<void>;
  onClose: () => void;
}

export function RecycleBinDialog({ notes, categories, onRestore, onPurge, onEmpty, onClose }: RecycleBinDialogProps) {
  const [purgeTarget, setPurgeTarget] = useState<Note | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const categoryMap = new Map(categories.map((category) => [category.id, category]));

  return (
    <>
      <Modal title="回收站" eyebrow="RECYCLE BIN" onClose={onClose} wide>
        <div className="recycle-summary">
          <p>删除的笔记会保留附件和版本，可随时恢复。彻底删除后无法找回。</p>
          {notes.length > 0 && <button className="button button-ghost" onClick={() => setConfirmEmpty(true)}><Trash2 size={15} />清空回收站（{notes.length}）</button>}
        </div>
        <div className="recycle-list">
          {notes.map((note) => (
            <div className="recycle-item" key={note.id}>
              <div className="recycle-note-copy">
                <strong>{note.title}</strong>
                <span>{categoryMap.get(note.categoryId ?? '')?.name ?? '未分类'} · 删除于 {formatDateTime(note.deletedAt ?? note.updatedAt)}</span>
              </div>
              <div className="recycle-actions">
                <button className="button button-ghost button-sm" onClick={() => void onRestore(note.id)}><ArchiveRestore size={14} />恢复</button>
                <button className="button button-ghost button-sm" onClick={() => setPurgeTarget(note)}><Trash2 size={14} />彻底删除</button>
              </div>
            </div>
          ))}
          {!notes.length && <div className="empty-state"><ArchiveRestore size={30} /><h3>回收站为空</h3><p>删除的笔记会在这里保留，随时可以恢复。</p></div>}
        </div>
      </Modal>
      {purgeTarget && <ConfirmDialog
        title="彻底删除这篇笔记？"
        description={`“${purgeTarget.title}”及其附件、版本和统计将被永久删除，无法恢复。`}
        confirmLabel="彻底删除"
        destructive
        onClose={() => setPurgeTarget(null)}
        onConfirm={() => {
          void onPurge(purgeTarget.id).then(() => setPurgeTarget(null));
        }}
      />}
      {confirmEmpty && <ConfirmDialog
        title="清空回收站？"
        description={`回收站中的 ${notes.length} 篇笔记及其附件、版本和统计将被永久删除，无法恢复。`}
        confirmLabel="清空回收站"
        destructive
        onClose={() => setConfirmEmpty(false)}
        onConfirm={() => {
          void onEmpty().then(() => setConfirmEmpty(false));
        }}
      />}
    </>
  );
}
