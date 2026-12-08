import { useEffect, useState } from 'react';
import { onBackupStatus, syncDirectoryNow } from '../lib/directoryBackup';
import { db } from '../lib/db';
import type { BackupStatus } from '../types';

export function useBackup(): BackupStatus & { syncNow: () => Promise<boolean> } {
  const [status, setStatus] = useState<BackupStatus>({ phase: 'unconfigured', message: '尚未配置目录备份' });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const unsubscribe = onBackupStatus((next) => {
      if (!disposed) setStatus(next);
    });
    void db.settings.get('app').then((settings) => {
      if (disposed || !settings) return;
      setStatus({
        phase: settings.lastBackupError ? 'error' : settings.directoryHandle ? 'permission' : 'unconfigured',
        message: settings.lastBackupError
          ? `备份失败：${settings.lastBackupError}`
          : settings.directoryHandle
            ? '正在确认目录权限'
            : '尚未配置目录备份',
        directoryName: settings.backupDirectoryName,
        lastBackupAt: settings.lastBackupAt,
      });
      if (settings.directoryHandle && !settings.lastBackupError) void syncDirectoryNow();
    });
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncDirectoryNow(), 1800);
    };
    window.addEventListener('shimo:data-changed', schedule);
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      window.removeEventListener('shimo:data-changed', schedule);
    };
  }, []);

  return { ...status, syncNow: syncDirectoryNow };
}
