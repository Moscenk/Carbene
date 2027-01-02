#!/usr/bin/env node
/**
 * Final compositor for Carbene feature guide videos:
 *  - Burns per-shot ASS subtitles directly onto 1:1 1920x1080 live clips & static plates (zero blurry zoompan!)
 *  - Copies pre-rendered animation clips (hero, montage, 9 chapter bumpers)
 *  - Concatenates all clips losslessly -> video_track.mp4
 *  - Muxes sample-accurate master.wav (AAC 192 kbps 48 kHz stereo +faststart) -> <outputDir>/<outputName>.mp4
 *
 * Usage: node scripts/feature_video/render_video.mjs [--config project.json] [--force]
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
const force = args.includes('--force');

const BUILD_DIR = path.resolve(proj.paths.buildDir);
const OUT_DIR = path.resolve(proj.paths.outputDir);
const OUT_MP4 = path.join(OUT_DIR, `${proj.paths.outputName}.mp4`);
const SEG_DIR = path.join(BUILD_DIR, 'segments');
const LIVE_DIR = path.join(BUILD_DIR, 'live_clips');
const ANIM_DIR = path.join(BUILD_DIR, 'anim_clips');
const PLATE_DIR = path.join(BUILD_DIR, 'plates');
const MASTER_WAV = path.join(BUILD_DIR, 'audio', 'master.wav');
const TL_PATH = path.join(BUILD_DIR, 'timeline.json');
const FPS = proj.fps || 24;
const W = proj.width || 1920;
const H = proj.height || 1080;

fs.mkdirSync(SEG_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const FFMPEG = [
  process.env.FFMPEG_PATH,
  'C:\\Program Files (x86)\\FormatFactory\\ffmpeg.exe',
  'C:\\ffmpeg\\bin\\ffmpeg.exe',
].find((p) => p && fs.existsSync(p));
if (!FFMPEG) { console.error('ERROR: ffmpeg not found'); process.exit(1); }

const tl = JSON.parse(fs.readFileSync(TL_PATH, 'utf8'));
const shotsById = Object.fromEntries(tl.shots.map((s) => [s.id, s]));

function escapeAssPath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function runFf(ffArgs, label, cwd = undefined) {
  const r = spawnSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', ...ffArgs], { stdio: 'pipe', cwd });
  if (r.status !== 0) {
    throw new Error(`ffmpeg failed (${label}): ${r.stderr.toString('utf8').slice(-900)}`);
  }
}

const concatLines = [];
console.log(`Compositing ${tl.clips.length} segments (${W}x${H} @ ${FPS} fps)...`);

for (let i = 0; i < tl.clips.length; i++) {
  const c = tl.clips[i];
  const segPath = path.join(SEG_DIR, `${String(i).padStart(3, '0')}_${c.id}.mp4`);
  concatLines.push(`file '${segPath.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`);

  if (!force && fs.existsSync(segPath) && fs.statSync(segPath).size > 20000) {
    continue;
  }

  if (c.kind === 'anim') {
    const src = path.join(ANIM_DIR, `${c.id}.mp4`);
    if (!fs.existsSync(src)) throw new Error(`Missing anim clip: ${src}`);
    runFf([
      '-i', src,
      '-frames:v', String(c.frames),
      '-vf', `scale=${W}:${H}:flags=lanczos,format=yuv420p`,
      '-r', String(FPS),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-an', segPath,
    ], c.id);
    console.log(`  [seg] ${c.id.padEnd(10)} anim  ${c.frames}f`);
    continue;
  }

  const sh = shotsById[c.id];
  const assRel = path.basename(sh.assFile);
  const assDir = path.dirname(sh.assFile);
  const dur = c.frames / FPS;
  const fadeOutSt = Math.max(0, dur - 0.35).toFixed(3);
  const vf = `scale=${W}:${H}:flags=lanczos,subtitles=${assRel},fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutSt}:d=0.30,format=yuv420p`;

  if (sh.mode === 'live') {
    const src = path.join(LIVE_DIR, `${c.id}.mp4`);
    if (!fs.existsSync(src)) throw new Error(`Missing live clip: ${src}`);
    runFf([
      '-i', src,
      '-vf', vf,
      '-frames:v', String(c.frames),
      '-r', String(FPS),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-an', segPath,
    ], c.id, assDir);
  } else {
    const src = path.join(PLATE_DIR, `${c.id}.png`);
    if (!fs.existsSync(src)) throw new Error(`Missing plate image: ${src}`);
    runFf([
      '-loop', '1', '-framerate', String(FPS), '-i', src,
      '-vf', vf,
      '-frames:v', String(c.frames),
      '-r', String(FPS),
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-an', segPath,
    ], c.id, assDir);
  }
  console.log(`  [seg] ${c.id.padEnd(10)} ${sh.mode.padEnd(5)} ${c.frames}f`);
}

const listPath = path.join(BUILD_DIR, 'concat.txt');
fs.writeFileSync(listPath, concatLines.join('\n') + '\n', 'utf8');

const videoTrack = path.join(BUILD_DIR, 'video_track.mp4');
console.log('Concatenating video segments losslessly...');
runFf(['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', videoTrack], 'concat');

if (!fs.existsSync(MASTER_WAV)) throw new Error(`Missing master audio: ${MASTER_WAV}`);
console.log(`Muxing final MP4 -> ${OUT_MP4}`);
runFf([
  '-i', videoTrack,
  '-i', MASTER_WAV,
  '-map', '0:v:0', '-map', '1:a:0',
  '-c:v', 'copy',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
  '-shortest',
  '-movflags', '+faststart',
  OUT_MP4,
], 'mux');

const mb = (fs.statSync(OUT_MP4).size / 1048576).toFixed(2);
console.log(`DONE: ${OUT_MP4} (${mb} MB)`);
