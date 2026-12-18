import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sourceDir = path.resolve(__dirname, '../../backend/web-app');
const targetDir = path.resolve(__dirname, '../web-dist');

if (!fs.existsSync(path.join(sourceDir, 'index.html'))) {
  console.error(
    `[prepare-web] Missing ${path.join(sourceDir, 'index.html')}. Run 'npm run build:web' from repository root first.`,
  );
  process.exit(1);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.cpSync(sourceDir, targetDir, {
  recursive: true,
  filter: (src) => !src.endsWith('.map') && !src.endsWith(`${path.sep}sw.js`),
});
console.log(`[prepare-web] Copied Expo web build from ${sourceDir} -> ${targetDir}`);
