import { Platform } from 'react-native';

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

export interface TechStoodDesktopBridge {
  getAppInfo: () => Promise<DesktopAppInfo>;
  checkForUpdates: () => Promise<DesktopUpdateEvent>;
  installUpdate: () => Promise<void>;
  onUpdateStatus: (cb: (event: DesktopUpdateEvent) => void) => () => void;
  saveAndOpenPdf: (
    url: string,
    suggestedName: string,
  ) => Promise<{ savedPath: string; canceled?: boolean }>;
  setContentProtection: (enabled: boolean) => Promise<void>;
}

export const getDesktopBridge = (): TechStoodDesktopBridge | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    techstoodDesktop?: TechStoodDesktopBridge;
  };
  return win.techstoodDesktop ?? null;
};

export const isElectronDesktop = (): boolean => Boolean(getDesktopBridge());
