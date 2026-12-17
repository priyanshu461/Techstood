import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  Text,
  View,
} from 'react-native';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react-native';
import {
  dismissOptionalApkUpdate,
  downloadVerifyAndInstallApk,
  type RemoteApkVersionConfig,
} from '@/lib/apkUpdater';
import { getDesktopBridge } from '@/lib/desktopBridge';
import {
  dismissOptionalOtaUpdate,
  reloadIntoDownloadedOta,
} from '@/lib/otaUpdates';

export type ActiveUpdatePrompt =
  | {
      kind: 'ota';
      updateId?: string;
      description?: string;
      isMandatory: boolean;
      isRollback?: boolean;
    }
  | {
      kind: 'apk';
      remote: RemoteApkVersionConfig;
      installedVersion: string;
      installedBuild: number;
      isMandatory: boolean;
    }
  | {
      kind: 'desktop';
      version: string;
      releaseNotes?: string;
      downloaded: boolean;
      percent?: number;
      errorMessage?: string;
      isMandatory?: boolean;
    };

interface UpdatePromptModalProps {
  prompt: ActiveUpdatePrompt | null;
  onDismiss: () => void;
}

export const UpdatePromptModal: React.FC<UpdatePromptModalProps> = ({
  prompt,
  onDismiss,
}) => {
  const [busy, setBusy] = useState(false);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!prompt) return null;

  const isMandatory = Boolean(prompt.isMandatory);

  const handlePrimaryAction = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setBusy(true);
    try {
      if (prompt.kind === 'ota') {
        await reloadIntoDownloadedOta();
        setSuccessMsg('Update applied! Reloading app...');
        onDismiss();
      } else if (prompt.kind === 'desktop') {
        const bridge = getDesktopBridge();
        if (!bridge) {
          throw new Error('Desktop updater bridge is unavailable.');
        }
        if (prompt.downloaded) {
          await bridge.installUpdate();
        } else {
          await bridge.checkForUpdates();
        }
      } else {
        setDownloadPct(0);
        const { checksumVerified } = await downloadVerifyAndInstallApk(
          prompt.remote,
          (pct) => setDownloadPct(pct),
        );
        setSuccessMsg(
          checksumVerified
            ? 'SHA-256 verified! Complete installation in Android Installer.'
            : 'APK downloaded! Complete installation in Android Installer.',
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Update action failed. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLater = async () => {
    if (isMandatory || busy) return;
    if (prompt.kind === 'ota') {
      await dismissOptionalOtaUpdate(prompt.updateId);
    } else if (prompt.kind === 'apk') {
      await dismissOptionalApkUpdate(prompt.remote.latestBuildNumber);
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setDownloadPct(null);
    onDismiss();
  };

  const pctValue =
    prompt.kind === 'desktop'
      ? (prompt.percent ?? null)
      : downloadPct;

  return (
    <Modal
      visible={Boolean(prompt)}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => {
        if (!isMandatory) {
          void handleLater();
        }
      }}
    >
      <View className="flex-1 items-center justify-center bg-slate-950/75 px-5">
        <View className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl">
          <View
            className={`h-12 w-12 items-center justify-center rounded-2xl ${
              isMandatory ? 'bg-red-50' : 'bg-indigo-50'
            }`}
          >
            {prompt.kind === 'apk' || prompt.kind === 'desktop' ? (
              <Download
                color={isMandatory ? '#D9232D' : '#1E293B'}
                size={24}
              />
            ) : isMandatory ? (
              <AlertTriangle color="#D9232D" size={24} />
            ) : (
              <Sparkles color="#1E293B" size={24} />
            )}
          </View>

          <Text className="mt-4 text-xl font-extrabold text-brand-ink">
            {isMandatory
              ? 'Required Update Needed'
              : prompt.kind === 'desktop'
                ? `Desktop Update v${prompt.version}`
                : prompt.kind === 'apk'
                  ? 'New App Version Available'
                  : 'New Update Available'}
          </Text>

          {prompt.kind === 'ota' ? (
            <>
              <Text className="mt-1.5 text-xs leading-5 text-slate-600">
                {prompt.description ||
                  'A new TechStood update has been downloaded cleanly in the background.'}
              </Text>
              <View className="mt-3 flex-row items-center gap-2 rounded-2xl bg-emerald-50 px-3.5 py-2.5">
                <CheckCircle2 color="#059669" size={16} />
                <Text className="flex-1 text-xs font-bold text-emerald-800">
                  Ready to apply — your session and offline notes stay intact.
                </Text>
              </View>
            </>
          ) : prompt.kind === 'desktop' ? (
            <>
              <Text className="mt-1.5 text-xs leading-5 text-slate-600">
                {prompt.releaseNotes ||
                  'A new release of TechStood Desktop for Windows is ready.'}
              </Text>
              <View className="mt-3 flex-row items-center gap-2 rounded-2xl bg-indigo-50 px-3.5 py-2.5">
                <ShieldCheck color="#4F46E5" size={16} />
                <Text className="flex-1 text-xs font-bold text-indigo-900">
                  {prompt.downloaded
                    ? 'Downloaded in background — click Restart and Install to apply.'
                    : 'Downloading Windows update package in background...'}
                </Text>
              </View>
            </>
          ) : (
            <>
              <Text className="mt-1.5 text-xs leading-5 text-slate-600">
                {prompt.remote.releaseNotes}
              </Text>
              <View className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <Text className="text-[11px] font-bold text-slate-500">
                  Installed: v{prompt.installedVersion} (Build{' '}
                  {prompt.installedBuild})
                </Text>
                <Text className="mt-0.5 text-xs font-extrabold text-brand-ink">
                  Latest: v{prompt.remote.latestVersion} (Build{' '}
                  {prompt.remote.latestBuildNumber})
                </Text>
                <View className="mt-2 flex-row items-center gap-1.5">
                  <ShieldCheck
                    color={prompt.remote.sha256Checksum ? '#059669' : '#64748B'}
                    size={14}
                  />
                  <Text className="text-[10px] font-bold text-slate-600">
                    {prompt.remote.sha256Checksum
                      ? 'Official TechStood APK • SHA-256 checksum verified'
                      : 'Official TechStood HTTPS APK installer'}
                  </Text>
                </View>
              </View>
            </>
          )}

          {pctValue !== null ? (
            <View className="mt-4">
              <View className="flex-row justify-between">
                <Text className="text-[11px] font-bold text-slate-600">
                  {prompt.kind === 'desktop'
                    ? 'Downloading Windows Update...'
                    : 'Downloading APK...'}
                </Text>
                <Text className="text-[11px] font-extrabold text-brand-crimson">
                  {pctValue}%
                </Text>
              </View>
              <View className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <View
                  style={{ width: `${pctValue}%` }}
                  className="h-full rounded-full bg-brand-crimson"
                />
              </View>
            </View>
          ) : null}

          {errorMsg || (prompt.kind === 'desktop' ? prompt.errorMessage : null) ? (
            <View className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5">
              <Text className="text-xs font-semibold text-red-700">
                {errorMsg ||
                  (prompt.kind === 'desktop' ? prompt.errorMessage : '')}
              </Text>
            </View>
          ) : null}

          {successMsg ? (
            <View className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
              <Text className="text-xs font-semibold text-emerald-700">
                {successMsg}
              </Text>
            </View>
          ) : null}

          {prompt.kind !== 'desktop' ||
          prompt.downloaded ||
          Boolean(prompt.errorMessage || errorMsg) ? (
            <Pressable
              onPress={handlePrimaryAction}
              disabled={busy}
              className="mt-5 flex-row items-center justify-center gap-2 rounded-2xl bg-brand-crimson py-3.5"
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <RefreshCw color="#FFFFFF" size={16} />
                  <Text className="text-xs font-extrabold uppercase tracking-wider text-white">
                    {errorMsg ||
                    (prompt.kind === 'desktop' && prompt.errorMessage)
                      ? 'Retry Update'
                      : prompt.kind === 'desktop'
                        ? 'Restart and Install'
                        : prompt.kind === 'apk'
                          ? 'Download & Install APK'
                          : 'Update Now'}
                  </Text>
                </>
              )}
            </Pressable>
          ) : null}

          {!isMandatory ? (
            <Pressable
              onPress={handleLater}
              disabled={busy}
              className="mt-2.5 items-center py-2"
            >
              <Text className="text-xs font-bold text-slate-500">Later</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
};
