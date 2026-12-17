import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareSemver,
  evaluateRemoteApkConfig,
  isTrustedHttpsUrl,
  type InstalledAppVersion,
  type RemoteApkVersionConfig,
} from '../versionLogic';

const baseRemote: RemoteApkVersionConfig = {
  packageId: 'com.techstood.edtech',
  latestVersion: '1.0.0',
  latestBuildNumber: 1,
  minimumSupportedVersion: '1.0.0',
  minimumSupportedBuildNumber: 1,
  updateRequired: false,
  releaseNotes: 'Baseline build',
  apkDownloadUrl: 'https://expo.dev/artifacts/eas/sample.apk',
  sha256Checksum: '',
};

const baseInstalled: InstalledAppVersion = {
  packageId: 'com.techstood.edtech',
  version: '1.0.0',
  buildNumber: 1,
};

test('compareSemver orders major, minor, and patch segments accurately', () => {
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.2.0', '1.1.9'), 1);
  assert.equal(compareSemver('1.0.9', '1.1.0'), -1);
  assert.equal(compareSemver('2.0', '1.9.9'), 1);
});

test('isTrustedHttpsUrl enforces HTTPS and official TechStood domains', () => {
  assert.equal(isTrustedHttpsUrl('https://expo.dev/artifacts/eas/app.apk'), true);
  assert.equal(isTrustedHttpsUrl('https://artifacts.expo.dev/file.apk'), true);
  assert.equal(isTrustedHttpsUrl('https://techstood.onrender.com/app-version.json'), true);
  assert.equal(isTrustedHttpsUrl('http://techstood.onrender.com/app.apk'), false);
  assert.equal(isTrustedHttpsUrl('https://untrusted.example.com/app.apk'), false);
  assert.equal(isTrustedHttpsUrl('not-a-url'), false);
});

test('evaluateRemoteApkConfig identifies up-to-date, optional, and mandatory releases', () => {
  assert.equal(evaluateRemoteApkConfig(baseInstalled, baseRemote), 'up-to-date');

  assert.equal(
    evaluateRemoteApkConfig(baseInstalled, {
      ...baseRemote,
      latestBuildNumber: 2,
    }),
    'optional-update',
  );

  assert.equal(
    evaluateRemoteApkConfig(baseInstalled, {
      ...baseRemote,
      latestVersion: '1.1.0',
      latestBuildNumber: 2,
    }),
    'optional-update',
  );

  assert.equal(
    evaluateRemoteApkConfig(baseInstalled, {
      ...baseRemote,
      latestVersion: '1.1.0',
      latestBuildNumber: 2,
      minimumSupportedBuildNumber: 2,
    }),
    'mandatory-update',
  );

  assert.equal(
    evaluateRemoteApkConfig(baseInstalled, {
      ...baseRemote,
      updateRequired: true,
    }),
    'mandatory-update',
  );
});

test('evaluateRemoteApkConfig rejects mismatched packageId or untrusted APK URL', () => {
  assert.throws(() =>
    evaluateRemoteApkConfig(baseInstalled, {
      ...baseRemote,
      packageId: 'com.spoofed.app',
    }),
  );

  assert.throws(() =>
    evaluateRemoteApkConfig(baseInstalled, {
      ...baseRemote,
      apkDownloadUrl: 'http://expo.dev/app.apk',
    }),
  );
});

