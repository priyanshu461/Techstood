import { contextBridge, ipcRenderer } from 'electron';

export interface DesktopAppInfo {
  isDesktop: true;
  platform: string;
  arch: string;
  version: string;
  appName: string;
  isPackaged: boolean;
}

export interface DesktopUpdateEvent {
  status:
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error'
    | 'disabled-in-dev';
  version?: string;
  releaseNotes?: string;
  percent?: number;
  message?: string;
}

contextBridge.exposeInMainWorld('techstoodDesktop', {
  getAppInfo: (): Promise<DesktopAppInfo> =>
    ipcRenderer.invoke('desktop:get-app-info'),

  checkForUpdates: (): Promise<DesktopUpdateEvent> =>
    ipcRenderer.invoke('desktop:check-updates'),

  installUpdate: (): Promise<void> =>
    ipcRenderer.invoke('desktop:install-update'),

  onUpdateStatus: (callback: (event: DesktopUpdateEvent) => void): (() => void) => {
    const handler = (
      _ipcEvent: Electron.IpcRendererEvent,
      payload: DesktopUpdateEvent,
    ) => {
      callback(payload);
    };
    ipcRenderer.on('desktop:update-status', handler);
    return () => {
      ipcRenderer.removeListener('desktop:update-status', handler);
    };
  },

  saveAndOpenPdf: (
    url: string,
    suggestedName: string,
  ): Promise<{ savedPath: string; canceled?: boolean }> =>
    ipcRenderer.invoke('desktop:save-and-open-pdf', { url, suggestedName }),

  setContentProtection: (enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('desktop:set-content-protection', Boolean(enabled)),
});
