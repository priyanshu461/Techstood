import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pngToIco from 'png-to-ico';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const sourcePng = path.resolve(__dirname, '../../mobile/assets/icon.png');
const assetsDir = path.resolve(__dirname, '../assets');
const targetPng = path.join(assetsDir, 'icon.png');
const targetIco = path.join(assetsDir, 'icon.ico');

if (!fs.existsSync(sourcePng)) {
  console.error(`[prepare-icon] Missing source logo at ${sourcePng}`);
  process.exit(1);
}

fs.mkdirSync(assetsDir, { recursive: true });
fs.copyFileSync(sourcePng, targetPng);

const icoBuffer = await pngToIco(sourcePng);
fs.writeFileSync(targetIco, icoBuffer);
console.log(`[prepare-icon] Generated Windows icon ${targetIco} (${icoBuffer.length} bytes)`);
