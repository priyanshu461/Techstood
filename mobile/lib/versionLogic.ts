export const EXPECTED_PACKAGE_ID = 'com.techstood.edtech';

export const TRUSTED_APK_HOSTS = [
  'expo.dev',
  'artifacts.expo.dev',
  'techstood.onrender.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
] as const;

export interface RemoteApkVersionConfig {
  packageId?: string;
  latestVersion: string;
  latestBuildNumber: number;
  minimumSupportedVersion: string;
  minimumSupportedBuildNumber: number;
  updateRequired: boolean;
  releaseNotes: string;
  apkDownloadUrl: string;
  sha256Checksum?: string;
}

export interface InstalledAppVersion {
  packageId: string;
  version: string;
  buildNumber: number;
}

export const compareSemver = (a: string, b: string): number => {
  const partsA = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const partsB = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = partsA[i] ?? 0;
    const vb = partsB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
};

export const isTrustedHttpsUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_APK_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`),
    );
  } catch {
    return false;
  }
};

export const isVersionBelowMinimum = (
  installed: InstalledAppVersion,
  remote: RemoteApkVersionConfig,
): boolean => {
  const belowMinVersion =
    compareSemver(installed.version, remote.minimumSupportedVersion) < 0;
  const belowMinBuild =
    installed.buildNumber < remote.minimumSupportedBuildNumber;
  return belowMinVersion || belowMinBuild;
};

export const isUpdateNewerThanInstalled = (
  installed: InstalledAppVersion,
  remote: RemoteApkVersionConfig,
): boolean => {
  const semverDiff = compareSemver(remote.latestVersion, installed.version);
  if (semverDiff > 0) return true;
  if (semverDiff < 0) return false;
  return remote.latestBuildNumber > installed.buildNumber;
};

export const evaluateRemoteApkConfig = (
  installed: InstalledAppVersion,
  remote: RemoteApkVersionConfig,
): 'up-to-date' | 'optional-update' | 'mandatory-update' => {
  if (remote.packageId && remote.packageId !== EXPECTED_PACKAGE_ID) {
    throw new Error(
      `Package mismatch (${remote.packageId}). Refusing untrusted update.`,
    );
  }
  if (!remote.apkDownloadUrl || !isTrustedHttpsUrl(remote.apkDownloadUrl)) {
    throw new Error(
      'APK download URL is missing or outside trusted TechStood HTTPS hosts.',
    );
  }

  const mandatory =
    remote.updateRequired || isVersionBelowMinimum(installed, remote);
  if (mandatory) return 'mandatory-update';

  return isUpdateNewerThanInstalled(installed, remote)
    ? 'optional-update'
    : 'up-to-date';
};

