import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { Linking, Platform } from 'react-native';
import {
  EXPECTED_PACKAGE_ID,
  evaluateRemoteApkConfig,
  isTrustedHttpsUrl,
  type InstalledAppVersion,
  type RemoteApkVersionConfig,
} from '@/lib/versionLogic';

export {
  compareSemver,
  evaluateRemoteApkConfig,
  isTrustedHttpsUrl,
  isUpdateNewerThanInstalled,
  isVersionBelowMinimum,
  type InstalledAppVersion,
  type RemoteApkVersionConfig,
} from '@/lib/versionLogic';

const DEFAULT_VERSION_CHECK_URL =
  process.env.EXPO_PUBLIC_VERSION_CHECK_URL ??
  'https://techstood.onrender.com/app-version.json';

const DISMISSED_APK_KEY = 'techstood_dismissed_apk_build_v1';

export interface ApkCheckOutcome {
  status:
    | 'up-to-date'
    | 'optional-update'
    | 'mandatory-update'
    | 'dismissed'
    | 'unsupported-platform'
    | 'error';
  installed: InstalledAppVersion;
  remote?: RemoteApkVersionConfig;
  errorMessage?: string;
}

export const getInstalledAppVersion = (): InstalledAppVersion => {
  const configVersion = Constants.expoConfig?.version ?? '1.0.0';
  const configBuild = Number(Constants.expoConfig?.android?.versionCode ?? 1);

  const version =
    Platform.OS === 'web'
      ? configVersion
      : Application.nativeApplicationVersion || configVersion;
  const rawBuild =
    Platform.OS === 'web'
      ? configBuild
      : Number(Application.nativeBuildVersion ?? configBuild);
  const buildNumber =
    Number.isFinite(rawBuild) && rawBuild > 0 ? rawBuild : configBuild;

  return {
    packageId: Application.applicationId || EXPECTED_PACKAGE_ID,
    version,
    buildNumber,
  };
};

export const dismissOptionalApkUpdate = async (
  buildNumber?: number,
): Promise<void> => {
  if (!buildNumber) return;
  try {
    await AsyncStorage.setItem(DISMISSED_APK_KEY, String(buildNumber));
  } catch {
    // ignore storage failures
  }
};

/**
 * Fetches remote Android APK version metadata over HTTPS and checks whether
 * an optional or mandatory native APK replacement is needed.
 */
export const checkNativeApkUpdate = async (
  manual = false,
): Promise<ApkCheckOutcome> => {
  const installed = getInstalledAppVersion();
  if (Platform.OS !== 'android') {
    return { status: 'unsupported-platform', installed };
  }

  const checkUrl = DEFAULT_VERSION_CHECK_URL;
  if (!checkUrl.startsWith('https://')) {
    return {
      status: 'error',
      installed,
      errorMessage: 'Version check URL must use HTTPS.',
    };
  }

  try {
    const response = await fetch(`${checkUrl}?t=${Date.now()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Version check failed (HTTP ${response.status})`);
    }

    const remote = (await response.json()) as RemoteApkVersionConfig;
    const verdict = evaluateRemoteApkConfig(installed, remote);

    if (verdict === 'up-to-date') {
      return { status: 'up-to-date', installed, remote };
    }

    const mandatory = verdict === 'mandatory-update';
    if (!mandatory && !manual) {
      const dismissedBuild = await AsyncStorage.getItem(DISMISSED_APK_KEY);
      if (
        dismissedBuild &&
        Number(dismissedBuild) >= remote.latestBuildNumber
      ) {
        return { status: 'dismissed', installed, remote };
      }
    }

    return {
      status: mandatory ? 'mandatory-update' : 'optional-update',
      installed,
      remote,
    };
  } catch (err) {
    return {
      status: 'error',
      installed,
      errorMessage:
        err instanceof Error
          ? err.message
          : 'Unable to check native app version.',
    };
  }
};

const bufferToHex = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += (bytes[i] ?? 0).toString(16).padStart(2, '0');
  }
  return hex;
};

/**
 * Downloads the official TechStood Android APK into cache storage, verifies
 * SHA-256 checksum when configured, and launches Android's official PackageInstaller.
 */
export const downloadVerifyAndInstallApk = async (
  remote: RemoteApkVersionConfig,
  onProgress?: (percent: number) => void,
): Promise<{ checksumVerified: boolean }> => {
  if (Platform.OS !== 'android') {
    throw new Error('APK installation is only supported on Android devices.');
  }
  if (!isTrustedHttpsUrl(remote.apkDownloadUrl)) {
    throw new Error('Untrusted APK download URL rejected.');
  }

  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) {
    throw new Error('Device cache directory is unavailable.');
  }

  const targetUri = `${cacheDir}techstood-${remote.latestVersion}-${remote.latestBuildNumber}.apk`;

  const resumable = FileSystem.createDownloadResumable(
    remote.apkDownloadUrl,
    targetUri,
    {},
    (progress) => {
      if (
        onProgress &&
        progress.totalBytesExpectedToWrite > 0
      ) {
        const pct = Math.min(
          100,
          Math.round(
            (progress.totalBytesWritten / progress.totalBytesExpectedToWrite) *
              100,
          ),
        );
        onProgress(pct);
      }
    },
  );

  const result = await resumable.downloadAsync();
  if (!result || result.status < 200 || result.status >= 300) {
    throw new Error(
      `APK download failed (HTTP ${result?.status ?? 'network error'}).`,
    );
  }

  let checksumVerified = false;
  const expectedSha = (remote.sha256Checksum ?? '').trim().toLowerCase();
  if (expectedSha) {
    if (!/^[a-f0-9]{64}$/.test(expectedSha)) {
      await FileSystem.deleteAsync(result.uri, { idempotent: true });
      throw new Error('Invalid SHA-256 checksum metadata on release server.');
    }

    const fileResponse = await fetch(result.uri);
    const arrayBuffer = await fileResponse.arrayBuffer();
    const digestBuf = await Crypto.digest(
      Crypto.CryptoDigestAlgorithm.SHA256,
      new Uint8Array(arrayBuffer),
    );
    const actualSha = bufferToHex(digestBuf).toLowerCase();

    if (actualSha !== expectedSha) {
      await FileSystem.deleteAsync(result.uri, { idempotent: true });
      throw new Error(
        'Security check failed: APK SHA-256 checksum does not match official release.',
      );
    }
    checksumVerified = true;
  }

  const contentUri = await FileSystem.getContentUriAsync(result.uri);
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: contentUri,
      flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      type: 'application/vnd.android.package-archive',
    });
  } catch {
    // Open unknown-app-sources settings if Android blocks installer launch
    await IntentLauncher.startActivityAsync(
      'android.settings.MANAGE_UNKNOWN_APP_SOURCES',
      {
        data: `package:${EXPECTED_PACKAGE_ID}`,
      },
    ).catch(async () => {
      await Linking.openSettings();
    });
    throw new Error(
      'Enable "Allow from this source" for TechStood in Android Settings, then tap Install again.',
    );
  }

  return { checksumVerified };
};
