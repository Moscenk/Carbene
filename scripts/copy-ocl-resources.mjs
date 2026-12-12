import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const publicDir = path.join(root, 'public');
fs.mkdirSync(publicDir, { recursive: true });

const oclRes = path.join(root, 'node_modules', 'openchemlib', 'dist', 'resources.json');
const target = path.join(publicDir, 'ocl_resources.json');
if (fs.existsSync(oclRes)) {
  fs.copyFileSync(oclRes, target);
  console.log('[copy-ocl-resources] Copied ocl_resources.json to public/');
}
