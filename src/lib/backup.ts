import { db, notifyDataChanged } from './db';
import { remapNoteReferences } from './links';
import { safeFileName, uid } from './utils';
import type {
  Activity,
  BackupAssetManifest,
  BackupManifest,
  ImportSummary,
} from '../types';

export async function buildBackupManifest(): Promise<{
  manifest: BackupManifest;
  assetBlobs: Map<string, Blob>;
}> {
  const [notes, categories, versions, stats, activity, assets] = await Promise.all([
    db.notes.toArray(),
    db.categories.toArray(),
    db.versions.toArray(),
    db.stats.toArray(),
    db.activity.toArray(),
    db.assets.toArray(),
  ]);
  const assetManifests: BackupAssetManifest[] = assets.map((asset) => ({
    id: asset.id,
    noteId: asset.noteId,
    name: asset.name,
    mime: asset.mime,
    size: asset.size,
    createdAt: asset.createdAt,
    path: `assets/${asset.id}/${safeFileName(asset.name)}`,
  }));
  return {
    manifest: {
      schemaVersion: 1,
      application: 'markdown-notes',
      exportedAt: Date.now(),
      notes,
      categories,
      versions,
      stats,
      activity,
      assets: assetManifests,
    },
    assetBlobs: new Map(assets.map((asset) => [asset.id, asset.blob])),
  };
}

function frontMatter(title: string, categoryId: string | null): string {
  const safeTitle = title.replace(/["\r\n]/g, ' ');
  return `---\ntitle: "${safeTitle}"\ncategoryId: ${categoryId ?? 'null'}\n---\n\n`;
}

export async function exportZipBackup(): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const { manifest, assetBlobs } = await buildBackupManifest();
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('categories.json', JSON.stringify(manifest.categories, null, 2));
  zip.file('activity.json', JSON.stringify(manifest.activity, null, 2));
  zip.file('stats.json', JSON.stringify(manifest.stats, null, 2));
  for (const note of manifest.notes) {
    zip.file(`notes/${note.id}/meta.json`, JSON.stringify(note, null, 2));
    zip.file(`notes/${note.id}/note.md`, `${frontMatter(note.title, note.categoryId)}${note.content}`);
  }
  for (const version of manifest.versions) {
    zip.file(`notes/${version.noteId}/versions/${version.id}.json`, JSON.stringify(version, null, 2));
    zip.file(`notes/${version.noteId}/versions/${version.id}.md`, version.content);
  }
  for (const asset of manifest.assets) {
    const blob = assetBlobs.get(asset.id);
    if (blob) zip.file(asset.path, await blob.arrayBuffer());
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export function validateBackupManifest(value: unknown): BackupManifest {
  if (!value || typeof value !== 'object') throw new Error('备份清单不是有效的 JSON 对象。');
  const candidate = value as Partial<BackupManifest>;
  if (candidate.schemaVersion !== 1 || candidate.application !== 'markdown-notes') {
    throw new Error('备份格式或版本不受支持。');
  }
  const collections = ['notes', 'categories', 'versions', 'stats', 'activity', 'assets'] as const;
  for (const key of collections) {
    if (!Array.isArray(candidate[key])) throw new Error(`备份缺少 ${key} 数据。`);
  }
  for (const note of candidate.notes!) {
    if (!note || typeof note.id !== 'string' || typeof note.title !== 'string' || typeof note.content !== 'string') {
      throw new Error('备份中存在无效的笔记记录。');
    }
  }
  for (const asset of candidate.assets!) {
    if (!asset || typeof asset.id !== 'string' || typeof asset.path !== 'string' || asset.path.includes('..')) {
      throw new Error('备份中存在无效的附件记录。');
    }
  }
  return candidate as BackupManifest;
}

export async function importBackup(
  source: BackupManifest,
  loadAsset: (asset: BackupAssetManifest) => Promise<Blob>,
): Promise<ImportSummary> {
  const manifest = validateBackupManifest(source);
  const [existingNotes, existingCategories, existingVersions, existingAssets] = await Promise.all([
    db.notes.toArray(),
    db.categories.toArray(),
    db.versions.toArray(),
    db.assets.toArray(),
  ]);
  const noteIds = new Set(existingNotes.map((item) => item.id));
  const categoryIds = new Set(existingCategories.map((item) => item.id));
  const versionIds = new Set(existingVersions.map((item) => item.id));
  const assetIds = new Set(existingAssets.map((item) => item.id));
  const noteMap = new Map<string, string>();
  const categoryMap = new Map<string, string>();
  const assetMap = new Map<string, string>();
  for (const note of manifest.notes) noteMap.set(note.id, noteIds.has(note.id) ? uid() : note.id);
  for (const category of manifest.categories) {
    categoryMap.set(category.id, categoryIds.has(category.id) ? uid() : category.id);
  }
  for (const asset of manifest.assets) assetMap.set(asset.id, assetIds.has(asset.id) ? uid() : asset.id);
  const referenceMap = new Map([...noteMap, ...assetMap]);

  const assetsWithBlobs = await Promise.all(
    manifest.assets.map(async (asset) => ({ asset, blob: await loadAsset(asset) })),
  );

  await db.transaction(
    'rw',
    [db.notes, db.categories, db.versions, db.stats, db.activity, db.assets],
    async () => {
      for (const category of manifest.categories) {
        await db.categories.add({ ...category, id: categoryMap.get(category.id)! });
      }
      for (const note of manifest.notes) {
        await db.notes.add({
          ...note,
          id: noteMap.get(note.id)!,
          categoryId: note.categoryId ? categoryMap.get(note.categoryId) ?? null : null,
          content: remapNoteReferences(note.content, referenceMap),
        });
      }
      for (const version of manifest.versions) {
        await db.versions.add({
          ...version,
          id: versionIds.has(version.id) ? uid() : version.id,
          noteId: noteMap.get(version.noteId) ?? version.noteId,
          categoryId: version.categoryId ? categoryMap.get(version.categoryId) ?? null : null,
          content: remapNoteReferences(version.content, referenceMap),
        });
      }
      for (const stat of manifest.stats) {
        const noteId = noteMap.get(stat.noteId) ?? stat.noteId;
        const current = await db.stats.get(noteId);
        const recentOpens = [...new Set([...(current?.recentOpens ?? []), ...stat.recentOpens])]
          .sort((left, right) => left - right)
          .slice(-200);
        await db.stats.put({
          noteId,
          openCount: (current?.openCount ?? 0) + stat.openCount,
          recentOpens,
          lastOpenedAt: Math.max(current?.lastOpenedAt ?? 0, stat.lastOpenedAt),
        });
      }
      for (const item of manifest.activity) {
        const noteId = noteMap.get(item.noteId) ?? item.noteId;
        const id = `${item.date}:${noteId}`;
        const current: Activity | undefined = await db.activity.get(id);
        await db.activity.put({
          ...item,
          id,
          noteId,
          editSessions: (current?.editSessions ?? 0) + item.editSessions,
          charactersAdded: (current?.charactersAdded ?? 0) + item.charactersAdded,
          charactersDeleted: (current?.charactersDeleted ?? 0) + item.charactersDeleted,
          lastEditedAt: Math.max(current?.lastEditedAt ?? 0, item.lastEditedAt),
        });
      }
      for (const { asset, blob } of assetsWithBlobs) {
        await db.assets.add({
          ...asset,
          id: assetMap.get(asset.id)!,
          noteId: noteMap.get(asset.noteId) ?? asset.noteId,
          blob: new Blob([blob], { type: asset.mime }),
        });
      }
    },
  );
  notifyDataChanged();
  return {
    notes: manifest.notes.length,
    categories: manifest.categories.length,
    versions: manifest.versions.length,
    assets: manifest.assets.length,
  };
}

export async function importZipBackup(file: File | Blob): Promise<ImportSummary> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) throw new Error('ZIP 中缺少 manifest.json。');
  const manifest = validateBackupManifest(JSON.parse(await manifestFile.async('string')));
  return importBackup(manifest, async (asset) => {
    const zipEntry = zip.file(asset.path);
    if (!zipEntry) throw new Error(`备份缺少附件：${asset.name}`);
    return zipEntry.async('blob');
  });
}
