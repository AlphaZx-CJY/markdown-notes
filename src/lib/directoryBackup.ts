import { buildBackupManifest, importBackup, validateBackupManifest } from './backup';
import { db } from './db';
import { hashText } from './utils';
import type { BackupManifest, BackupStatus, ImportSummary, SyncState } from '../types';

const STATUS_EVENT = 'shimo:backup-status';
const BACKUP_FOLDER = 'MarkdownNotesBackup';
let activeSync: Promise<boolean> | null = null;
let queuedSync: Promise<boolean> | null = null;

function publishStatus(status: BackupStatus): void {
  window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: status }));
}

export function onBackupStatus(listener: (status: BackupStatus) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<BackupStatus>).detail);
  window.addEventListener(STATUS_EVENT, handler);
  return () => window.removeEventListener(STATUS_EVENT, handler);
}

async function directoryAt(
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
): Promise<FileSystemDirectoryHandle> {
  const segments = path.split('/').filter(Boolean);
  let directory = root;
  for (const segment of segments.slice(0, -1)) {
    directory = await directory.getDirectoryHandle(segment, { create });
  }
  return directory;
}

async function fileHandleAt(
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
): Promise<FileSystemFileHandle> {
  const directory = await directoryAt(root, path, create);
  const name = path.split('/').filter(Boolean).at(-1);
  if (!name) throw new Error('无效备份文件路径。');
  return directory.getFileHandle(name, { create });
}

async function writeFile(root: FileSystemDirectoryHandle, path: string, data: string | Blob): Promise<void> {
  const handle = await fileHandleAt(root, path, true);
  const writable = await handle.createWritable();
  try {
    await writable.write(data);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
}

async function fileExists(root: FileSystemDirectoryHandle, path: string): Promise<boolean> {
  try {
    const handle = await fileHandleAt(root, path, false);
    await handle.getFile();
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return false;
    throw error;
  }
}

async function readManifest(root: FileSystemDirectoryHandle): Promise<BackupManifest | null> {
  try {
    const file = await (await fileHandleAt(root, 'manifest.json', false)).getFile();
    return validateBackupManifest(JSON.parse(await file.text()));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return null;
    throw error;
  }
}

async function moveToTrash(root: FileSystemDirectoryHandle, path: string, timestamp: number): Promise<void> {
  try {
    const source = await (await fileHandleAt(root, path, false)).getFile();
    await writeFile(root, `_trash/${timestamp}/${path}`, source);
    const directory = await directoryAt(root, path, false);
    await directory.removeEntry(path.split('/').at(-1)!);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return;
    throw error;
  }
}

function yamlFrontMatter(title: string, categoryId: string | null): string {
  return `---\ntitle: "${title.replace(/["\r\n]/g, ' ')}"\ncategoryId: ${categoryId ?? 'null'}\n---\n\n`;
}

async function performSync(): Promise<boolean> {
  const settings = await db.settings.get('app');
  const root = settings?.directoryHandle;
  if (!root) {
    publishStatus({ phase: 'unconfigured', message: '尚未选择本地备份目录' });
    return false;
  }
  const permission = (await root.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
  if (permission !== 'granted') {
    publishStatus({
      phase: 'permission',
      message: '点击恢复授权后继续目录备份',
      directoryName: settings.backupDirectoryName,
    });
    return false;
  }

  publishStatus({ phase: 'syncing', message: '正在备份到本地目录', directoryName: settings.backupDirectoryName });
  try {
    const { manifest, assetBlobs } = await buildBackupManifest();
    const previous = await readManifest(root);
    const desired = new Map<string, { data: string | Blob; hash: string }>();
    const addText = (path: string, value: unknown) => {
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      desired.set(path, { data: text, hash: hashText(text) });
    };

    addText('categories.json', manifest.categories);
    addText('activity.json', manifest.activity);
    addText('stats.json', manifest.stats);
    for (const note of manifest.notes) {
      addText(`notes/${note.id}/meta.json`, note);
      addText(`notes/${note.id}/note.md`, `${yamlFrontMatter(note.title, note.categoryId)}${note.content}`);
      const versions = manifest.versions.filter((version) => version.noteId === note.id);
      addText(`notes/${note.id}/versions/index.json`, versions);
      for (const version of versions) {
        addText(`notes/${note.id}/versions/${version.id}.md`, version.content);
      }
    }
    for (const asset of manifest.assets) {
      const blob = assetBlobs.get(asset.id);
      if (blob) {
        desired.set(asset.path, {
          data: blob,
          hash: hashText(`${asset.id}:${asset.size}:${asset.createdAt}:${asset.mime}`),
        });
      }
    }

    const states = new Map((await db.syncStates.toArray()).map((state) => [state.key, state.hash]));
    const previousFiles = new Set(previous?.files ?? []);
    for (const [path, entry] of desired) {
      if (states.get(`file:${path}`) === entry.hash && previousFiles.has(path) && (await fileExists(root, path))) {
        continue;
      }
      await writeFile(root, path, entry.data);
    }

    const trashTimestamp = Date.now();
    for (const path of previousFiles) {
      if (!desired.has(path)) await moveToTrash(root, path, trashTimestamp);
    }

    const files = [...desired.keys()];
    const finalManifest: BackupManifest = { ...manifest, exportedAt: trashTimestamp, files };
    await writeFile(root, 'manifest.json', JSON.stringify(finalManifest, null, 2));
    const nextStates: SyncState[] = [...desired].map(([path, entry]) => ({
      key: `file:${path}`,
      hash: entry.hash,
      updatedAt: trashTimestamp,
    }));
    await db.transaction('rw', [db.syncStates, db.settings], async () => {
      await db.syncStates.clear();
      await db.syncStates.bulkPut(nextStates);
      await db.settings.put({
        ...(await db.settings.get('app'))!,
        lastBackupAt: trashTimestamp,
        lastBackupError: undefined,
      });
    });
    publishStatus({
      phase: 'synced',
      message: '目录备份已完成',
      directoryName: settings.backupDirectoryName,
      lastBackupAt: trashTimestamp,
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : '目录备份失败';
    const current = await db.settings.get('app');
    if (current) await db.settings.put({ ...current, lastBackupError: message });
    publishStatus({
      phase: 'error',
      message: `备份失败：${message}`,
      directoryName: settings.backupDirectoryName,
    });
    return false;
  }
}

export function syncDirectoryNow(): Promise<boolean> {
  if (activeSync) {
    if (!queuedSync) {
      queuedSync = activeSync.then(() => {
        queuedSync = null;
        return syncDirectoryNow();
      });
    }
    return queuedSync;
  }
  activeSync = (async () => {
    if (navigator.locks) {
      return navigator.locks.request('shimo-directory-backup', performSync);
    }
    return performSync();
  })().finally(() => {
    activeSync = null;
  });
  return activeSync;
}

export async function selectBackupDirectory(): Promise<void> {
  if (!window.showDirectoryPicker) {
    throw new Error('当前浏览器不支持目录写入，请使用 Windows 最新版 Edge / Chrome，或导出 ZIP 备份。');
  }
  const selected = await window.showDirectoryPicker({ id: 'shimo-backup', mode: 'readwrite', startIn: 'documents' });
  const root = await selected.getDirectoryHandle(BACKUP_FOLDER, { create: true });
  const current = await db.settings.get('app');
  await db.settings.put({
    ...(current ?? { key: 'app', initialized: true, autoVersionLimit: 100 }),
    directoryHandle: root,
    backupDirectoryName: `${selected.name}/${BACKUP_FOLDER}`,
    lastBackupError: undefined,
  });
  await db.syncStates.clear();
  await syncDirectoryNow();
}

export async function requestBackupPermission(): Promise<boolean> {
  const settings = await db.settings.get('app');
  const root = settings?.directoryHandle;
  if (!root) return false;
  const permission = await root.requestPermission?.({ mode: 'readwrite' });
  if (permission !== 'granted') throw new Error('未获得目录读写权限。');
  return syncDirectoryNow();
}

export async function restoreFromBackupDirectory(): Promise<ImportSummary> {
  if (!window.showDirectoryPicker) throw new Error('当前浏览器不支持读取本地目录。');
  let root = await window.showDirectoryPicker({ id: 'shimo-restore', mode: 'read' });
  let manifest = await readManifest(root);
  if (!manifest) {
    root = await root.getDirectoryHandle(BACKUP_FOLDER);
    manifest = await readManifest(root);
  }
  if (!manifest) throw new Error('所选目录中没有有效的拾墨备份清单。');
  return importBackup(manifest, async (asset) => (await fileHandleAt(root, asset.path, false)).getFile());
}
