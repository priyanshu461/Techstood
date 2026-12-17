import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Bell,
  Camera,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Mic,
  MonitorDown,
  RefreshCw,
  Shield,
  Smartphone,
} from 'lucide-react-native';
import { ResponsiveShell } from '@/components/ResponsiveShell';
import {
  UpdatePromptModal,
  type ActiveUpdatePrompt,
} from '@/components/UpdatePromptModal';
import {
  checkNativeApkUpdate,
  getInstalledAppVersion,
} from '@/lib/apkUpdater';
import {
  getDesktopBridge,
  isElectronDesktop,
} from '@/lib/desktopBridge';
import {
  checkAndFetchOtaUpdate,
  getOtaDiagnostics,
} from '@/lib/otaUpdates';
import {
  checkAppPermissions,
  requestAllAppPermissions,
  type PermissionStatusMap,
  type PermissionStatusValue,
} from '@/lib/permissions';
import { usePwaInstall } from '@/lib/pwa';

const statusBadge = (status: PermissionStatusValue) => {
  if (status === 'granted') {
    return {
      bg: 'bg-emerald-50',
      text: 'text-emerald-700',
      label: 'Allowed',
    };
  }
  if (status === 'denied') {
    return {
      bg: 'bg-red-50',
      text: 'text-red-700',
      label: 'Blocked',
    };
  }
  if (status === 'unsupported') {
    return {
      bg: 'bg-slate-100',
      text: 'text-slate-500',
      label: 'N/A',
    };
  }
  return {
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    label: 'Pending',
  };
};

export default function SettingsScreen() {
  const router = useRouter();
  const { canInstall, promptInstall } = usePwaInstall();
  const [statuses, setStatuses] = useState<PermissionStatusMap>({
    notifications: 'prompt',
    camera: 'prompt',
    microphone: 'prompt',
    photos: 'prompt',
  });
  const [requesting, setRequesting] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);
  const [manualPrompt, setManualPrompt] = useState<ActiveUpdatePrompt | null>(
    null,
  );

  const installedVersion = getInstalledAppVersion();
  const otaDiag = getOtaDiagnostics();

  const handleManualUpdateCheck = async () => {
    setCheckingUpdates(true);
    setUpdateFeedback(null);
    try {
      const desktop = getDesktopBridge();
      if (desktop) {
        const res = await desktop.checkForUpdates();
        if (
          res.status === 'available' ||
          res.status === 'downloading' ||
          res.status === 'downloaded'
        ) {
          setManualPrompt({
            kind: 'desktop',
            version: res.version || installedVersion.version,
            releaseNotes: res.releaseNotes,
            downloaded: res.status === 'downloaded',
            percent: res.percent,
            isMandatory: false,
          });
          return;
        }
        if (res.status === 'disabled-in-dev') {
          setUpdateFeedback(
            res.message ||
              'Desktop auto-updates are active in packaged Windows .exe builds.',
          );
          return;
        }
        if (res.status === 'error') {
          setUpdateFeedback(
            res.message || 'Unable to check desktop updates.',
          );
          return;
        }
        setUpdateFeedback(
          `Windows Desktop app is up to date (v${res.version || installedVersion.version}).`,
        );
        return;
      }

      const [apkResult, otaResult] = await Promise.all([
        checkNativeApkUpdate(true),
        checkAndFetchOtaUpdate('manual'),
      ]);

      if (apkResult.status === 'mandatory-update' && apkResult.remote) {
        setManualPrompt({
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
        setManualPrompt({
          kind: 'ota',
          updateId: otaResult.updateId,
          description: otaResult.description,
          isMandatory: Boolean(otaResult.isMandatory),
          isRollback: otaResult.status === 'rollback-to-embedded',
        });
        return;
      }

      if (apkResult.status === 'optional-update' && apkResult.remote) {
        setManualPrompt({
          kind: 'apk',
          remote: apkResult.remote,
          installedVersion: apkResult.installed.version,
          installedBuild: apkResult.installed.buildNumber,
          isMandatory: false,
        });
        return;
      }

      if (otaResult.status === 'error' || apkResult.status === 'error') {
        setUpdateFeedback(
          otaResult.errorMessage ||
            apkResult.errorMessage ||
            'Unable to reach update servers. Check internet connection.',
        );
        return;
      }

      if (otaResult.status === 'unavailable-in-dev') {
        setUpdateFeedback(
          `Running v${installedVersion.version} (Build ${installedVersion.buildNumber}). OTA updates activate automatically in EAS preview/staging/production builds.`,
        );
        return;
      }

      setUpdateFeedback(
        `You are on the latest version (v${installedVersion.version}, Build ${installedVersion.buildNumber}).`,
      );
    } finally {
      setCheckingUpdates(false);
    }
  };

  const loadStatuses = useCallback(async () => {
    const current = await checkAppPermissions();
    setStatuses(current);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadStatuses();
    }, [loadStatuses]),
  );

  const handleRequestPermissions = async () => {
    setRequesting(true);
    try {
      const updated = await requestAllAppPermissions();
      setStatuses(updated);
      const anyBlocked = Object.values(updated).some((v) => v === 'denied');
      if (anyBlocked && Platform.OS !== 'web') {
        Alert.alert(
          'Permissions Blocked',
          'Some permissions were permanently denied. Open Android/iOS Settings to enable them.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => void Linking.openSettings() },
          ],
        );
      }
    } finally {
      setRequesting(false);
    }
  };

  const handleInstallDesktop = async () => {
    const ok = await promptInstall();
    if (!ok) {
      Alert.alert(
        'Desktop App Installation',
        'In Chrome or Edge on Windows/Mac, click the Install App icon in the address bar to add TechStood to your Desktop & Start Menu.',
      );
    }
  };

  const rows = [
    {
      key: 'notifications' as const,
      icon: Bell,
      title: 'Push & Class Notifications',
      desc: 'Live class alerts, batch assignments, and announcements',
    },
    {
      key: 'camera' as const,
      icon: Camera,
      title: 'Camera Access',
      desc: 'Live stage video interaction and photo doubt capture',
    },
    {
      key: 'microphone' as const,
      icon: Mic,
      title: 'Microphone Access',
      desc: 'Two-way voice speaking when promoted on stage',
    },
    {
      key: 'photos' as const,
      icon: ImageIcon,
      title: 'Photos & File Storage',
      desc: 'Offline PDF notes downloads and profile/banner uploads',
    },
  ];

  return (
    <ResponsiveShell
      title="Settings & Permissions"
      subtitle="Device permissions, security & desktop installation"
      rightSlot={
        <Pressable
          onPress={() => router.back()}
          className="h-10 w-10 items-center justify-center rounded-xl bg-slate-100"
        >
          <ArrowLeft color="#0F172A" size={18} />
        </Pressable>
      }
    >
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <View className="mx-auto w-full max-w-3xl gap-4">
          {/* App Permissions Card */}
          <View className="rounded-3xl border border-slate-200 bg-white p-5">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <Shield color="#D9232D" size={18} />
                <Text className="text-base font-extrabold text-brand-ink">
                  App Permissions
                </Text>
              </View>
              <Pressable
                onPress={loadStatuses}
                className="flex-row items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5"
              >
                <RefreshCw color="#475569" size={13} />
                <Text className="text-[11px] font-bold text-slate-700">
                  Refresh
                </Text>
              </Pressable>
            </View>

            <View className="mt-4 gap-3">
              {rows.map((row) => {
                const IconComp = row.icon;
                const badge = statusBadge(statuses[row.key]);
                return (
                  <View
                    key={row.key}
                    className="flex-row items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3.5"
                  >
                    <View className="flex-1 flex-row items-center gap-3 pr-2">
                      <View className="h-9 w-9 items-center justify-center rounded-xl bg-white">
                        <IconComp color="#D9232D" size={17} />
                      </View>
                      <View className="flex-1">
                        <Text className="text-xs font-extrabold text-brand-ink">
                          {row.title}
                        </Text>
                        <Text className="mt-0.5 text-[11px] text-slate-500">
                          {row.desc}
                        </Text>
                      </View>
                    </View>
                    <View className={`rounded-full px-2.5 py-1 ${badge.bg}`}>
                      <Text
                        className={`text-[10px] font-extrabold uppercase ${badge.text}`}
                      >
                        {badge.label}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>

            <View className="mt-4 flex-row gap-2.5">
              <Pressable
                onPress={handleRequestPermissions}
                disabled={requesting}
                className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-crimson py-3"
              >
                <CheckCircle2 color="#FFFFFF" size={16} />
                <Text className="text-xs font-extrabold text-white">
                  {requesting ? 'Checking...' : 'Grant All Permissions'}
                </Text>
              </Pressable>

              {Platform.OS !== 'web' ? (
                <Pressable
                  onPress={() => void Linking.openSettings()}
                  className="items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3"
                >
                  <Text className="text-xs font-extrabold text-slate-700">
                    OS Settings
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* Desktop & Multi-Platform App Card */}
          <View className="rounded-3xl border border-slate-200 bg-white p-5">
            <View className="flex-row items-center gap-2">
              <Smartphone color="#4F46E5" size={18} />
              <Text className="text-base font-extrabold text-brand-ink">
                Desktop & Mobile App Access
              </Text>
            </View>
            <Text className="mt-1.5 text-xs leading-5 text-slate-600">
              TechStood works across Android, iOS, and Windows/Mac Desktop.
              Administrators and teachers can manage batches, banners, and users
              directly from Desktop Web or install TechStood as a standalone
              Desktop application.
            </Text>

            {!isElectronDesktop() && (Platform.OS === 'web' || canInstall) ? (
              <Pressable
                onPress={handleInstallDesktop}
                className="mt-4 flex-row items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3"
              >
                <MonitorDown color="#FFFFFF" size={16} />
                <Text className="text-xs font-extrabold text-white">
                  Install TechStood Desktop App
                </Text>
              </Pressable>
            ) : isElectronDesktop() ? (
              <View className="mt-3 rounded-2xl border border-indigo-100 bg-indigo-50 p-3">
                <Text className="text-xs font-extrabold text-indigo-900">
                  Running Native Windows Desktop Edition
                </Text>
              </View>
            ) : null}
          </View>

          {/* App Version, OTA Updates & Native APK Diagnostics */}
          <View className="rounded-3xl border border-slate-200 bg-white p-5">
            <View className="flex-row items-center gap-2">
              <Download color="#D9232D" size={18} />
              <Text className="text-base font-extrabold text-brand-ink">
                App Version & Updates
              </Text>
            </View>
            <View className="mt-3 gap-1.5 rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
              <Text className="text-xs font-extrabold text-brand-ink">
                Version: v{installedVersion.version} (Build{' '}
                {installedVersion.buildNumber})
              </Text>
              <Text className="text-[11px] text-slate-600">
                Channel: {otaDiag.channel} • Runtime: {otaDiag.runtimeVersion}
              </Text>
              <Text className="text-[11px] text-slate-500">
                Active Bundle: {otaDiag.updateId}
                {otaDiag.isEmergencyLaunch ? ' (Safe Recovery Active)' : ''}
              </Text>
            </View>

            {updateFeedback ? (
              <View className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <Text className="text-xs font-semibold text-slate-700">
                  {updateFeedback}
                </Text>
              </View>
            ) : null}

            <Pressable
              onPress={handleManualUpdateCheck}
              disabled={checkingUpdates}
              className="mt-4 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-ink py-3"
            >
              {checkingUpdates ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <RefreshCw color="#FFFFFF" size={15} />
              )}
              <Text className="text-xs font-extrabold text-white">
                {checkingUpdates ? 'Checking for Updates...' : 'Check for Updates'}
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
      <UpdatePromptModal
        prompt={manualPrompt}
        onDismiss={() => setManualPrompt(null)}
      />
    </ResponsiveShell>
  );
}
