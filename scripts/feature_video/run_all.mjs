#!/usr/bin/env node
/**
 * One-command orchestrator for the reusable Carbene feature video template.
 * Runs: build_timeline -> capture_live -> render_plates -> render_anims -> build_audio -> render_video -> make_release -> verify_video
 *
 * Usage: node scripts/feature_video/run_all.mjs [--config project.json] [--skip-existing-live]
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const cfgIdx = args.indexOf('--config');
const cfgPath = cfgIdx >= 0 ? path.resolve(args[cfgIdx + 1]) : path.join(HERE, 'project.json');
const skipLive = args.includes('--skip-existing-live');
const PY = process.env.PYTHON_PATH || 'C:\\Users\\Moscenk\\AppData\\Local\\Programs\\Python\\Python314\\python.exe';

const steps = [
  ['1/8 Build timeline & TTS', PY, [path.join(HERE, 'build_timeline.py'), '--config', cfgPath]],
  ['2/8 Capture live app clips', 'node', [path.join(HERE, 'capture_live.mjs'), '--config', cfgPath, ...(skipLive ? ['--skip-existing'] : [])]],
  ['3/8 Render plates & covers', 'node', [path.join(HERE, 'render_plates.mjs'), '--config', cfgPath]],
  ['4/8 Render motion animations', 'node', [path.join(HERE, 'render_anims.mjs'), '--config', cfgPath]],
  ['5/8 Build master audio', PY, [path.join(HERE, 'build_audio.py'), '--config', cfgPath]],
  ['6/8 Composite final MP4', 'node', [path.join(HERE, 'render_video.mjs'), '--config', cfgPath]],
  ['7/8 Build release kit', PY, [path.join(HERE, 'make_release.py'), '--config', cfgPath]],
  ['8/8 Verify QC & contact sheet', 'node', [path.join(HERE, 'verify_video.mjs'), '--config', cfgPath]],
];

for (const [label, bin, cmdArgs] of steps) {
  console.log(`\n=== ${label} ===`, { cwd: HERE });
  const r = spawnSync(bin, cmdArgs, { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`FAILED at step "${label}" (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}
console.log('\nALL STEPS COMPLETED SUCCESSFULLY.');
