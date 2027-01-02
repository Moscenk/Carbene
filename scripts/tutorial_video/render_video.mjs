#!/usr/bin/env node
/**
 * Final 45-minute tutorial renderer:
 *   - shots: 2400x1350 plate -> zoompan 1080p24 + burn per-shot ASS -> H.264 clip
 *   - concat visuals (hero/montage/bumpers/shots) -> video_track.mp4
 *   - mux master.wav (AAC 192k) -> docs/tutorial/Carbene-v1.0.0-tutorial-1080p.mp4
 * Usage: node render_video.mjs [--only-shots id1,id2] [--skip-clips] [--skip-concat] [--jobs 4]
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, '..', '..');
const WORKSPACE = path.resolve(REPO, '..', '..');
const BUILD = path.join(WORKSPACE, '.tutorial-build');
const CLIPS = path.join(BUILD, 'clips');
const OUT = path.join(WORKSPACE, 'tutorial_video');
const FINAL = path.join(OUT, 'Carbene-v1.0.0-tutorial-1080p.mp4');
const FFMPEG = [ 'C:\\Program Files (x86)\\FormatFactory\\ffmpeg.exe', 'C:\\ffmpeg\\bin\\ffmpeg.exe' ].find((p) => fs.existsSync(p));
const FPS = 24;
const args = process.argv.slice(2);
const argVal = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const onlyShots = argVal('--only-shots', null) ? new Set(argVal('--only-shots').split(',').map((s) => s.trim()).filter(Boolean)) : null;
const skipClips = args.includes('--skip-clips');
const skipConcat = args.includes('--skip-concat');
const skipFinal = args.includes('--skip-final');
const jobs = Math.max(1, parseInt(argVal('--jobs', '4'), 10));
const log = (...a) => console.log('[' + new Date().toISOString().slice(11, 19) + ']', ...a);

function run(cmd, cmdArgs, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, cmdArgs, { cwd: opts.cwd || BUILD, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err = (err + d.toString()).slice(-6000); });
    p.on('error', reject);
    p.on('close', (code) => { if (code === 0) resolve({ code, err }); else reject(new Error(cmd + ' exit ' + code + ': ' + err.slice(-2400))); });
  });
}

function probe(file) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const s = (r.stderr || '') + (r.stdout || '');
  const m = s.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  const d = m ? (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) : null;
  const v = s.match(/Video:.*?(\d{2,5})x(\d{2,5}).*?(\d+(?:\.\d+)?) fps/);
  return { duration: d, size: v ? v[1] + 'x' + v[2] : null, fps: v ? v[3] : null };
}

async function pool(items, limit, fn) {
  let next = 0; const results = new Array(items.length);
  const worker = async () => { while (true) { const i = next++; if (i >= items.length) return; results[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function renderShot(shot) {
  const N = shot.frames; const id = shot.id;
  const hash = [...id].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  const zoomIn = hash % 2 === 0;
  const zexpr = zoomIn ? '1.0+0.026*on/' + (N - 1) : '1.026-0.026*on/' + (N - 1);
  const vf = "zoompan=z='" + zexpr + "':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=" + N + ':s=1920x1080:fps=24,ass=subs/' + id + ".ass,format=yuv420p";
  const out = 'clips/' + id + '.mp4';
  const ffArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', 'plates/' + id + '.png', '-vf', vf, '-frames:v', String(N),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out];
  const t0 = Date.now();
  await run(FFMPEG, ffArgs, { cwd: BUILD });
  const p = probe(path.join(BUILD, out));
  const expect = N / FPS;
  if (p.duration == null || Math.abs(p.duration - expect) > 0.05) throw new Error('shot ' + id + ' duration mismatch: got ' + p.duration + ' expect ' + expect.toFixed(3));
  if (p.size !== '1920x1080') throw new Error('shot ' + id + ' wrong size ' + p.size);
  return { id, dur: p.duration, sec: ((Date.now() - t0) / 1000).toFixed(1) };
}

async function main() {
  if (!FFMPEG) throw new Error('ffmpeg not found');
  if (!fs.existsSync(path.join(BUILD, 'timeline.json'))) throw new Error('timeline.json missing; run build_timeline.py');
  const timeline = JSON.parse(fs.readFileSync(path.join(BUILD, 'timeline.json'), 'utf8'));
  const shots = timeline.shots;
  fs.mkdirSync(CLIPS, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });

  if (!skipClips) {
    const todo = shots.filter((s) => !onlyShots || onlyShots.has(s.id));
    log('Rendering ' + todo.length + ' shot clips with ' + jobs + ' workers...');
    let done = 0; const t0 = Date.now();
    await pool(todo, jobs, async (shot) => {
      const r = await renderShot(shot);
      done++;
      if (done % 4 === 0 || done === todo.length) log('  shot clips ' + done + '/' + todo.length + ' (last ' + r.id + ' ' + r.sec + 's, elapsed ' + ((Date.now() - t0) / 1000).toFixed(0) + 's)');
      return r;
    });
    log('Shot clips done in ' + ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }

  if (!skipConcat) {
    const lines = [];
    for (const c of timeline.clips) {
      if (c.kind === 'shot') {
        lines.push("file 'clips/" + c.id + ".mp4'");
      } else {
        const src = path.join(BUILD, 'anim_clips', c.id + '.mp4');
        if (!fs.existsSync(src)) throw new Error('missing anim clip ' + src);
        fs.copyFileSync(src, path.join(CLIPS, c.id + '.mp4'));
        lines.push("file 'clips/" + c.id + ".mp4'");
      }
    }
    fs.writeFileSync(path.join(BUILD, 'concat_video.txt'), lines.join('\n') + '\n', 'utf8');
    log('Concatenating ' + lines.length + ' clips (stream copy)...');
    try {
      await run(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'concat_video.txt', '-an', '-c', 'copy', '-movflags', '+faststart', 'video_track.mp4'], { cwd: BUILD });
    } catch (e) {
      log('Stream-copy concat failed; re-encoding video_track at veryfast...');
      await run(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'concat_video.txt', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-r', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'video_track.mp4'], { cwd: BUILD });
    }
    const pv = probe(path.join(BUILD, 'video_track.mp4'));
    log('video_track: ' + JSON.stringify(pv));
    if (pv.duration == null || Math.abs(pv.duration - timeline.totalSec) > 0.25) throw new Error('video_track duration mismatch ' + pv.duration + ' vs ' + timeline.totalSec);
  }

  if (!skipFinal) {
    const master = path.join(BUILD, 'audio', 'master.wav');
    if (!fs.existsSync(master)) throw new Error('master audio missing');
    if (!fs.existsSync(path.join(BUILD, 'video_track.mp4'))) throw new Error('video_track.mp4 missing');
    log('Muxing audio + video -> ' + FINAL);
    await run(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-i', 'video_track.mp4', '-i', 'audio/master.wav', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', timeline.totalSec.toFixed(3), '-movflags', '+faststart', '-metadata', 'title=Carbene 1.0.0 完整教程（45 分钟）', '-metadata', 'artist=Carbene / Moscenk', '-metadata', 'comment=Open-source local-first chemistry workbench full tutorial', FINAL], { cwd: BUILD });
    const pf = probe(FINAL);
    log('FINAL: ' + FINAL + '  ' + (fs.statSync(FINAL).size / 1048576).toFixed(1) + ' MB  ' + JSON.stringify(pf));
    if (!pf.duration || Math.abs(pf.duration - timeline.totalSec) > 0.3) throw new Error('final duration mismatch ' + pf.duration);
  }
  log('DONE render_video');
}
main().catch((e) => { console.error('RENDER VIDEO FAILED:', e); process.exit(1); });
