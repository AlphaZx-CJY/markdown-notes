import { File as NodeFile } from 'node:buffer';
import { beforeEach, describe, expect, it } from 'vitest';
import { exportZipBackup, importZipBackup } from '../src/lib/backup';
import { db } from '../src/lib/db';
import { createNote, initializeDatabase, saveAsset, saveNoteEdit } from '../src/lib/notes';
import { createVersion } from '../src/lib/versions';
import { resetDatabase } from './helpers';

describe('完整备份与冲突恢复', () => {
  beforeEach(resetDatabase);

  it('ZIP 往返保留版本、媒体并重写冲突引用', async () => {
    await initializeDatabase();
    const target = await createNote();
    const source = await createNote();
    // Node's File survives fake-indexeddb structured cloning with Blob methods intact.
    const file = new NodeFile(['fake-image'], '截图.png', { type: 'image/png' }) as unknown as File;
    const asset = await saveAsset(source.id, file);
    const content = `[[${target.id}|目标]]\n![截图](asset:${asset.id})`;
    await saveNoteEdit(source, '来源', content);
    await createVersion(source.id, 'manual', '有媒体版本');
    const zip = await exportZipBackup();
    const summary = await importZipBackup(zip);
    expect(summary.notes).toBe(3);
    expect(summary.assets).toBe(1);

    const notes = await db.notes.toArray();
    const imported = notes.find((note) => note.title === '来源' && note.id !== source.id)!;
    expect(imported).toBeTruthy();
    expect(imported.content).not.toContain(`[[${target.id}|`);
    expect(imported.content).not.toContain(`asset:${asset.id}`);
    const newTargetId = /^\[\[([^|]+)/.exec(imported.content)?.[1];
    const newAssetId = /asset:([^\)]+)/.exec(imported.content)?.[1];
    expect(notes.some((note) => note.id === newTargetId)).toBe(true);
    expect(await db.assets.get(newAssetId!)).toMatchObject({ noteId: imported.id, mime: 'image/png' });
    expect(await db.versions.where('noteId').equals(imported.id).count()).toBe(1);
  });
});
