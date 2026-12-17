import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { isElectronDesktop } from '@/lib/desktopBridge';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

let initialized = false;

export const initPwaSupport = () => {
  if (
    Platform.OS !== 'web' ||
    typeof window === 'undefined' ||
    isElectronDesktop() ||
    initialized
  ) {
    return;
  }
  initialized = true;

  if (typeof document !== 'undefined') {
    const existingManifest = document.querySelector('link[rel="manifest"]');
    if (!existingManifest) {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = '/manifest.webmanifest';
      document.head.appendChild(link);
    }
  }

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              registration.update().catch(() => undefined);
            }
          });
        }
      })
      .catch(() => {
        // ignore registration issues in dev mode
      });
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    listeners.forEach((cb) => cb());
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    listeners.forEach((cb) => cb());
  });
};

export const usePwaInstall = () => {
  const [canInstall, setCanInstall] = useState<boolean>(
    () => Boolean(deferredPrompt),
  );

  useEffect(() => {
    initPwaSupport();
    const update = () => setCanInstall(Boolean(deferredPrompt));
    listeners.add(update);
    update();
    return () => {
      listeners.delete(update);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      deferredPrompt = null;
      listeners.forEach((cb) => cb());
      return true;
    }
    return false;
  };

  return {
    canInstall: Platform.OS === 'web' && canInstall,
    promptInstall,
  };
};
