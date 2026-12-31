import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const OUT_DIR = path.resolve(process.argv[2] || 'D:/Carbene/datasets');
fs.mkdirSync(OUT_DIR, { recursive: true });

const UA = 'Carbene-Dataset-Fetcher/1.0';

async function downloadFile(url, destPath, label) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1024) {
    console.log(`[SKIP] ${label} already exists (${(fs.statSync(destPath).size / 1048576).toFixed(1)} MB)`);
    return { ok: true, skipped: true, path: destPath };
  }
  const tmpPath = `${destPath}.part`;
  console.log(`[GET ] ${label} <- ${url}`);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status}`);
    }
    const out = fs.createWriteStream(tmpPath);
    await pipeline(Readable.fromWeb(res.body), out);
    fs.renameSync(tmpPath, destPath);
    const mb = (fs.statSync(destPath).size / 1048576).toFixed(2);
    console.log(`[DONE] ${label} (${mb} MB)`);
    return { ok: true, path: destPath };
  } catch (err) {
    if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
    console.error(`[FAIL] ${label}: ${err.message}`);
    return { ok: false, error: err.message };
  }
}

async function fetchFigshareArticle(articleId, subDir) {
  console.log(`[META] Figshare article ${articleId} -> ${subDir}`);
  try {
    const res = await fetch(`https://api.figshare.com/v2/articles/${articleId}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const files = Array.isArray(data.files) ? data.files : [];
    for (const f of files) {
      if (!f.download_url || !f.name) continue;
      await downloadFile(f.download_url, path.join(OUT_DIR, subDir, f.name), `${subDir}/${f.name}`);
    }
  } catch (err) {
    console.error(`[FAIL] Figshare ${articleId}: ${err.message}`);
  }
}

async function fetchZenodoRecord(recordId, subDir) {
  console.log(`[META] Zenodo record ${recordId} -> ${subDir}`);
  try {
    const res = await fetch(`https://zenodo.org/api/records/${recordId}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const files = Array.isArray(data.files) ? data.files : [];
    for (const f of files) {
      const dl = f.links?.self || f.links?.download;
      const name = f.key || f.filename;
      if (!dl || !name) continue;
      await downloadFile(dl, path.join(OUT_DIR, subDir, name), `${subDir}/${name}`);
    }
  } catch (err) {
    console.error(`[FAIL] Zenodo ${recordId}: ${err.message}`);
  }
}

async function main() {
  console.log(`=== Downloading ALL Open-Source Reaction Datasets to ${OUT_DIR} ===`);
  const directDownloads = [
    ['uspto/USPTO_50K.csv', 'https://deepchemdata.s3.us-west-1.amazonaws.com/datasets/USPTO_50K.csv'],
    ['uspto/USPTO_MIT.csv', 'https://deepchemdata.s3.us-west-1.amazonaws.com/datasets/USPTO_MIT.csv'],
    ['uspto/USPTO_STEREO.csv', 'https://deepchemdata.s3.us-west-1.amazonaws.com/datasets/USPTO_STEREO.csv'],
    ['uspto/USPTO_FULL.csv', 'https://deepchemdata.s3.us-west-1.amazonaws.com/datasets/USPTO_FULL.csv'],
    ['rxn_insight/Rxn-INSIGHT-main.zip', 'https://github.com/mrodobbe/Rxn-INSIGHT/archive/refs/heads/main.zip'],
    ['orderly/ORDerly-main.zip', 'https://github.com/sustainable-processes/ORDerly/archive/refs/heads/main.zip'],
    ['flower/FlowER-main.zip', 'https://github.com/FongMunHong/FlowER/archive/refs/heads/main.zip'],
  ];

  for (const [rel, url] of directDownloads) {
    await downloadFile(url, path.join(OUT_DIR, rel), rel);
  }

  // Figshare & Zenodo full archives (unfiltered)
  await fetchFigshareArticle(23298467, 'orderly_benchmarks');
  await fetchFigshareArticle(23502372, 'orderly_supplementary');
  await fetchFigshareArticle(25046471, 'uspto_localmapper');
  await fetchFigshareArticle(28359407, 'flower_mechanistic');
  await fetchZenodoRecord(10171745, 'rxn_insight_zenodo');

  console.log('=== All open-source reaction dataset downloads finished ===');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
