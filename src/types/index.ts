export interface Category {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  createdAt: number;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  categoryId: string | null;
  pinned: boolean;
  pinnedAt: number | null;
  createdAt: number;
  updatedAt: number;
  revision: number;
  deletedAt?: number | null;
}

export interface Asset {
  id: string;
  noteId: string;
  name: string;
  mime: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

export type VersionKind = 'auto' | 'manual' | 'restore';

export interface NoteVersion {
  id: string;
  noteId: string;
  title: string;
  content: string;
  categoryId: string | null;
  kind: VersionKind;
  label?: string;
  contentHash: string;
  createdAt: number;
}

export interface NoteStats {
  noteId: string;
  openCount: number;
  recentOpens: number[];
  lastOpenedAt: number;
}

export interface Activity {
  id: string;
  date: string;
  noteId: string;
  editSessions: number;
  charactersAdded: number;
  charactersDeleted: number;
  lastEditedAt: number;
}

export type BackupPhase = 'unconfigured' | 'permission' | 'syncing' | 'synced' | 'error';

export interface BlogSettings {
  repository: string;
  branch: string;
  siteUrl: string;
}

export interface BlogPublicationMetadata {
  title: string;
  date: string;
  category: string;
  tags: string[];
  summary: string;
}

export interface BlogPublication {
  id: string;
  noteId: string;
  repository: string;
  branch: string;
  slug: string;
  postPath: string;
  remotePostSha: string;
  commitSha: string;
  commitUrl: string;
  firstPublishedAt: number;
  lastPublishedAt: number;
  lastContentHash: string;
  metadata: BlogPublicationMetadata;
}

export interface AppSettings {
  key: 'app';
  initialized: boolean;
  directoryHandle?: FileSystemDirectoryHandle;
  backupDirectoryName?: string;
  autoVersionLimit: number;
  lastBackupAt?: number;
  lastBackupError?: string;
  blog?: BlogSettings;
}

export interface SyncState {
  key: string;
  hash: string;
  updatedAt: number;
}

export interface BackupStatus {
  phase: BackupPhase;
  message: string;
  directoryName?: string;
  lastBackupAt?: number;
}

export interface SearchResult {
  noteId: string;
  noteTitle: string;
  categoryId: string | null;
  line: number | null;
  column: number;
  snippet: string;
  updatedAt: number;
  titleMatch: boolean;
}

export interface NoteLink {
  targetId: string;
  label: string;
  line: number;
  raw: string;
}

export interface BackupAssetManifest {
  id: string;
  noteId: string;
  name: string;
  mime: string;
  size: number;
  createdAt: number;
  path: string;
}

export interface BackupManifest {
  schemaVersion: 1;
  application: 'markdown-notes';
  exportedAt: number;
  notes: Note[];
  categories: Category[];
  versions: NoteVersion[];
  stats: NoteStats[];
  activity: Activity[];
  assets: BackupAssetManifest[];
  files?: string[];
}

export interface ImportSummary {
  notes: number;
  categories: number;
  versions: number;
  assets: number;
}
