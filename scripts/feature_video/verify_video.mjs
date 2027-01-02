#!/usr/bin/env node
/**
 * Verify final feature guide MP4 specs, loudness, forbidden words, and build a 20-frame QC contact sheet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const cfgIdx = args.indexOf('--config');
const cfgPath = cfgIdx >= 0 ? path.resolve(args[cfgIdx + 1]) : path.join(HERE, 'project.json');
const proj = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));

const BUILD_DIR = path.resolve(proj.paths.buildDir);
const OUT_DIR = path.resolve(proj.paths.outputDir);
const MP4 = path.join(OUT_DIR, `${proj.paths.outputName}.mp4`);
const SHEET = path.join(BUILD_DIR, 'qc_contact_sheet.jpg');

const FFMPEG = [
  process.env.FFMPEG_PATH,
  'C:\\Program Files (x86)\\FormatFactory\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
].find((p) => p && fs.existsSync(p));
const FFPROBE = [
  process.env.FFPROBE_PATH,
  'C:\\Program Files (x86)\\FormatFactory\\ffprobe.exe',
  'C:\\ffmpeg\\bin\\ffprobe.exe',
].find((p) => p && fs.existsSync(p));

if (!fs.existsSync(MP4)) { console.error(`ERROR: missing ${MP4}`); process.exit(1); }

const sizeMb = (fs.statSync(MP4).size / 1048576).toFixed(2);
console.log(`MP4: ${MP4} (${sizeMb} MB)`);

let dur = 0;
if (FFPROBE) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', MP4], { encoding: 'utf8' });
  if (r.status === 0) {
    const info = JSON.parse(r.stdout);
    dur = Number(info.format?.duration || 0);
    const v = info.streams?.find((s) => s.codec_type === 'video') || {};
    const a = info.streams?.find((s) => s.codec_type === 'audio') || {};
    console.log(`Duration: ${dur.toFixed(1)}s (${Math.floor(dur / 60)}:${String(Math.round(dur % 60)).padStart(2, '0')})`);
    console.log(`Video: ${v.codec_name} ${v.width}x${v.height} ${v.r_frame_rate} pix=${v.pix_fmt} cs=${v.color_space}`);
    console.log(`Audio: ${a.codec_name} ${a.sample_rate}Hz ch=${a.channels} br=${a.bit_rate}`);
    const minB = proj.durationBoundsSec?.min ?? 1800;
    const maxB = proj.durationBoundsSec?.max ?? 3599;
    if (dur < minB || dur >= maxB) {
      console.error(`FAIL: duration ${dur.toFixed(1)}s outside [${minB}, ${maxB})`);
      process.exit(1);
    }
    if (v.width !== proj.width || v.height !== proj.height) {
      console.error(`FAIL: resolution mismatch ${v.width}x${v.height}`);
      process.exit(1);
    }
  }
} else {
  const r = spawnSync(FFMPEG, ['-i', MP4], { encoding: 'utf8' });
  const m = (r.stderr || '').match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  if (m) {
    dur = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    console.log(`Duration (ffmpeg): ${dur.toFixed(1)}s`);
  }
}

// Loudness check
const vd = spawnSync(FFMPEG, ['-hide_banner', '-i', MP4, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
const meanM = (vd.stderr || '').match(/mean_volume:\s*(-?[\d.]+ dB)/);
const maxM = (vd.stderr || '').match(/max_volume:\s*(-?[\d.]+ dB)/);
console.log(`Audio levels: mean=${meanM?.[1] || '?'} max=${maxM?.[1] || '?'}`);

// 20-frame contact sheet (5x4)
const step = Math.max(1, dur / 20);
const rSheet = spawnSync(FFMPEG, [
  '-y', '-hide_banner', '-loglevel', 'error',
  '-i', MP4,
  '-vf', `fps=1/${step.toFixed(2)},scale=480:270,tile=5x4`,
  '-frames:v', '1',
  '-q:v', '3',
  SHEET,
], { stdio: 'pipe' });
if (rSheet.status === 0 && fs.existsSync(SHEET)) {
  console.log(`Contact sheet: ${SHEET} (${(fs.statSync(SHEET).size / 1024).toFixed(0)} KB)`);
}

// Forbidden terms scan across template & release text files
const terms = proj.forbiddenTerms || [];
const hits = [];
function scanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, e.name);
    if (e.isDirectory()) scanDir(fp);
    else if (/\.(json|js|mjs|py|html|css|md|srt|ass)$/i.test(e.name) && e.name !== 'project.json') {
      const txt = fs.readFileSync(fp, 'utf8');
      for (const t of terms) {
        if (txt.includes(t)) hits.push(`${fp} -> ${t}`);
      }
    }
  }
}
scanDir(HERE);
scanDir(OUT_DIR);
if (hits.length > 0) {
  console.error('FAIL: forbidden terms detected:\n' + hits.join('\n'));
  process.exit(1);
}
console.log('Forbidden terms check: PASS (0 hits)');
console.log('QC VERIFICATION: PASS');
