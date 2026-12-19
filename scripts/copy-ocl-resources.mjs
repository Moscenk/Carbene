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

// 复制 onnxruntime-web 的离线 WASM 运行时（供 Web Demo / Android WebView 离线推理 GraphEdit-BE ONNX）
const ortDist = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const ortTargetDir = path.join(publicDir, 'ort');
const ortFiles = [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
];
if (fs.existsSync(ortDist)) {
  fs.mkdirSync(ortTargetDir, { recursive: true });
  let copied = 0;
  for (const file of ortFiles) {
    const src = path.join(ortDist, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(ortTargetDir, file));
      copied += 1;
    }
  }
  if (copied > 0) {
    console.log(`[copy-ocl-resources] Copied ${copied} onnxruntime-web WASM files to public/ort/`);
  }
}
