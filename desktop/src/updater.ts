import { app, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { DesktopUpdateEvent } from './preload';

let latestStatus: DesktopUpdateEvent = { status: 'not-available' };
let initialized = false;

const normalizeReleaseNotes = (notes: unknown): string | undefined => {
  if (typeof notes === 'string') {
    return notes.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (Array.isArray(notes)) {
    return notes
      .map((entry) =>
        typeof entry === 'object' && entry && 'note' in entry
          ? String((entry as { note?: string }).note ?? '')
          : '',
      )
      .filter(Boolean)
      .join(' ')
      .trim();
  }
  return undefined;
};

export const setupDesktopAutoUpdater = (
  getMainWindow: () => BrowserWindow | null,
) => {
  const emit = (payload: DesktopUpdateEvent) => {
    latestStatus = payload;
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('desktop:update-status', payload);
    }
  };

  if (!app.isPackaged) {
    return {
      checkNow: async (): Promise<DesktopUpdateEvent> => {
        const devStatus: DesktopUpdateEvent = {
          status: 'disabled-in-dev',
          version: app.getVersion(),
          message:
            'Automatic desktop updates activate in packaged TechStood Windows .exe builds.',
        };
        emit(devStatus);
        return devStatus;
      },
      installDownloaded: () => undefined,
      getLatestStatus: () => latestStatus,
    };
  }

  if (!initialized) {
    initialized = true;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;

    autoUpdater.on('checking-for-update', () => {
      emit({ status: 'checking' });
    });

    autoUpdater.on('update-available', (info) => {
      emit({
        status: 'available',
        version: info.version,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes),
      });
    });

    autoUpdater.on('update-not-available', () => {
      emit({ status: 'not-available', version: app.getVersion() });
    });

    autoUpdater.on('download-progress', (progress) => {
      emit({
        status: 'downloading',
        percent: Math.round(progress.percent ?? 0),
        version: latestStatus.version,
        releaseNotes: latestStatus.releaseNotes,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      emit({
        status: 'downloaded',
        version: info.version,
        releaseNotes: normalizeReleaseNotes(info.releaseNotes),
        percent: 100,
      });
    });

    autoUpdater.on('error', (err) => {
      emit({
        status: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to reach desktop update server.',
      });
    });
  }

  const checkNow = async (): Promise<DesktopUpdateEvent> => {
    try {
      emit({ status: 'checking' });
      await autoUpdater.checkForUpdates();
      return latestStatus;
    } catch (err) {
      const failure: DesktopUpdateEvent = {
        status: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Update check failed. Check your internet connection.',
      };
      emit(failure);
      return failure;
    }
  };

  const installDownloaded = () => {
    if (latestStatus.status === 'downloaded') {
      autoUpdater.quitAndInstall(false, true);
    }
  };

  return { checkNow, installDownloaded, getLatestStatus: () => latestStatus };
};
