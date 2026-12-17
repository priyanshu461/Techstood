import '../global.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from 'react-native-safe-area-context';
import { PermissionsPromptModal } from '@/components/PermissionsPromptModal';
import {
  UpdatePromptModal,
  type ActiveUpdatePrompt,
} from '@/components/UpdatePromptModal';
import { checkNativeApkUpdate } from '@/lib/apkUpdater';
import { getDesktopBridge } from '@/lib/desktopBridge';
import { checkAndFetchOtaUpdate } from '@/lib/otaUpdates';
import { hasShownPermissionsPrompt } from '@/lib/permissions';
import { initPwaSupport } from '@/lib/pwa';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

const PERIODIC_CHECK_MS = 30 * 60 * 1000;

export default function RootLayout() {
  const session = useAuthStore((s) => s.session);
  const isLoading = useAuthStore((s) => s.isLoading);
  const setSession = useAuthStore((s) => s.setSession);
  const setProfile = useAuthStore((s) => s.setProfile);
  const setLoading = useAuthStore((s) => s.setLoading);
  const fetchProfile = useAuthStore((s) => s.fetchProfile);
  const refreshUnreadNotifications = useAuthStore(
    (s) => s.refreshUnreadNotifications,
  );

  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [activeUpdatePrompt, setActiveUpdatePrompt] =
    useState<ActiveUpdatePrompt | null>(null);
  const lastUpdateCheckAtRef = useRef<number>(0);
  const dismissedDesktopVerRef = useRef<string | null>(null);

  const segments = useSegments();
  const router = useRouter();

  const runBackgroundUpdateChecks = useCallback(
    async (trigger: 'startup' | 'foreground') => {
      const now = Date.now();
      if (
        trigger === 'foreground' &&
        now - lastUpdateCheckAtRef.current < PERIODIC_CHECK_MS
      ) {
        return;
      }
      lastUpdateCheckAtRef.current = now;

      const [apkResult, otaResult] = await Promise.all([
        checkNativeApkUpdate(false),
        checkAndFetchOtaUpdate(trigger),
      ]);

      if (apkResult.status === 'mandatory-update' && apkResult.remote) {
        setActiveUpdatePrompt({
          kind: 'apk',
          remote: apkResult.remote,
          installedVersion: apkResult.installed.version,
          installedBuild: apkResult.installed.buildNumber,
          isMandatory: true,
        });
        return;
      }

      if (
        otaResult.status === 'ready-to-reload' ||
        otaResult.status === 'rollback-to-embedded'
      ) {
        setActiveUpdatePrompt({
          kind: 'ota',
          updateId: otaResult.updateId,
          description: otaResult.description,
          isMandatory: Boolean(otaResult.isMandatory),
          isRollback: otaResult.status === 'rollback-to-embedded',
        });
        return;
      }

      if (apkResult.status === 'optional-update' && apkResult.remote) {
        setActiveUpdatePrompt({
          kind: 'apk',
          remote: apkResult.remote,
          installedVersion: apkResult.installed.version,
          installedBuild: apkResult.installed.buildNumber,
          isMandatory: false,
        });
      }
    },
    [],
  );

  useEffect(() => {
    initPwaSupport();
    void hasShownPermissionsPrompt().then((alreadyShown) => {
      if (!alreadyShown) {
        setShowPermissionsModal(true);
      }
    });

    const startupTimer = setTimeout(() => {
      void runBackgroundUpdateChecks('startup');
    }, 1500);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void runBackgroundUpdateChecks('foreground');
      }
    });

    const desktop = getDesktopBridge();
    const unsubscribeDesktop = desktop
      ? desktop.onUpdateStatus((evt) => {
          const ver = evt.version || 'Latest';
          if (dismissedDesktopVerRef.current === ver && evt.status !== 'downloaded') {
            return;
          }

          if (evt.status === 'downloaded') {
            if (dismissedDesktopVerRef.current === ver) return;
            setActiveUpdatePrompt({
              kind: 'desktop',
              version: ver,
              releaseNotes: evt.releaseNotes,
              downloaded: true,
              percent: 100,
              isMandatory: false,
            });
            return;
          }

          if (evt.status === 'downloading') {
            setActiveUpdatePrompt((prev) =>
              prev?.kind === 'desktop'
                ? {
                    ...prev,
                    version: ver,
                    percent: evt.percent,
                    errorMessage: undefined,
                  }
                : prev,
            );
            return;
          }

          if (evt.status === 'error') {
            setActiveUpdatePrompt((prev) =>
              prev?.kind === 'desktop'
                ? {
                    ...prev,
                    downloaded: false,
                    errorMessage:
                      evt.message || 'Desktop update download failed.',
                  }
                : prev,
            );
          }
        })
      : undefined;

    return () => {
      clearTimeout(startupTimer);
      appStateSub.remove();
      unsubscribeDesktop?.();
    };
  }, [runBackgroundUpdateChecks]);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      try {
        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession();

        if (!active) return;
        setSession(initialSession);
        if (initialSession?.user) {
          await Promise.all([
            fetchProfile(initialSession.user.id, initialSession.user),
            refreshUnreadNotifications(initialSession.user.id),
          ]);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    bootstrap();

    const { data: listener } = supabase.auth.onAuthStateChange(
      async (_event, nextSession) => {
        setSession(nextSession);
        if (nextSession?.user) {
          await Promise.all([
            fetchProfile(nextSession.user.id, nextSession.user),
            refreshUnreadNotifications(nextSession.user.id),
          ]);
        } else {
          setProfile(null);
        }
      },
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [
    fetchProfile,
    refreshUnreadNotifications,
    setLoading,
    setProfile,
    setSession,
  ]);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    if (!session && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (session && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [isLoading, router, segments, session]);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-brand-paper">
        <ActivityIndicator size="large" color="#D9232D" />
      </View>
    );
  }

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <StatusBar style="dark" backgroundColor="#FFFFFF" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="course/[courseId]" />
        <Stack.Screen name="course/player" />
        <Stack.Screen name="course/test/[testId]" />
        <Stack.Screen name="classroom/[sessionId]" />
        <Stack.Screen name="studio/index" />
        <Stack.Screen name="notifications/index" />
        <Stack.Screen name="free-material/index" />
        <Stack.Screen name="edit-profile/index" />
        <Stack.Screen name="settings/index" />
        <Stack.Screen name="legal/index" />
      </Stack>
      <PermissionsPromptModal
        visible={showPermissionsModal}
        onDismiss={() => setShowPermissionsModal(false)}
      />
      <UpdatePromptModal
        prompt={showPermissionsModal ? null : activeUpdatePrompt}
        onDismiss={() => {
          if (activeUpdatePrompt?.kind === 'desktop') {
            dismissedDesktopVerRef.current = activeUpdatePrompt.version;
          }
          setActiveUpdatePrompt(null);
        }}
      />
    </SafeAreaProvider>
  );
}
