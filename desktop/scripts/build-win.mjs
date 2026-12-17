import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopDir = path.resolve(__dirname, '..');

const hasSigningCert = Boolean(process.env.CSC_LINK?.trim());
const binName = process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder';
const ebBin = path.join(desktopDir, 'node_modules', '.bin', binName);

const args = [
  '--win',
  'nsis',
  '--x64',
  '--config',
  'electron-builder.yml',
  '--publish',
  'never',
];

if (!hasSigningCert) {
  console.log(
    '[build-win] CSC_LINK not set; disabling winCodeSign extraction for unsigned local build.',
  );
  args.push('-c.win.signAndEditExecutable=false');
}

const result = spawnSync(ebBin, args, {
  cwd: desktopDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const releaseDir = path.join(desktopDir, 'release');
if (fs.existsSync(releaseDir)) {
  console.log('[build-win] Release artifacts:', fs.readdirSync(releaseDir));
}
