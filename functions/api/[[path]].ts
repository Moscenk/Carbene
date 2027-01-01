interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run(): Promise<{ success?: boolean; meta?: { last_row_id?: number } }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface Env {
  DB: D1Database;
  GITHUB_FEEDBACK_TOKEN?: string;
  FEEDBACK_ADMIN_TOKEN?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
  params: { path?: string | string[] };
  waitUntil(promise: Promise<unknown>): void;
}

const RELEASE_MODEL_BASE = 'https://github.com/Moscenk/Carbene/releases/download/v0.9.7';

const ALLOWED_MODEL_FILES = new Set<string>([
  'graphedit_be.onnx',
  'retroedit_be.onnx',
  'physchem_gnn.onnx',
  'reactivity_gnn.onnx',
  'barrier_gnn.onnx',
  'spectra_gnn.onnx',
  'condition_gnn.onnx',
  'thermo_gnn.onnx',
  'selectivity_ranker_gnn.onnx',
  'pka_acidbase_gnn.onnx',
  'redox_potential_gnn.onnx',
  'solubility_phase_gnn.onnx',
  'partial_charge_dipole_gnn.onnx',
  'color_optical_gnn.onnx',
  'hazard_gnn.onnx',
  'balancing_stoich_gnn.onnx',
  'frontier_orbital_gnn.onnx',
  'conformer_strain_gnn.onnx',
  'mechanism_step_gnn.onnx',
  'coordination_ligand_gnn.onnx',
  'catalyst_solvent_gnn.onnx',
  'named_reaction_classifier.onnx',
  'forward_ranker_mini.onnx',
  'retro_planner_mini.onnx',
  'transition_state_gnn.onnx',
  'kinetics_arrhenius_gnn.onnx',
  'photochem_excited_gnn.onnx',
  'catalyst_turnover_gnn.onnx',
  'polymer_network_gnn.onnx',
  'solid_state_crystal_gnn.onnx',
  'ensemble_verifier_gnn.onnx',
]);

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
  'Cross-Origin-Resource-Policy': 'cross-origin',
};

function jsonResponse(data: unknown, status = 200, cacheSeconds = 60, queryPath?: string): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${cacheSeconds}, s-maxage=${Math.max(cacheSeconds * 6, 3600)}`,
      ...(queryPath ? { 'X-D1-Query-Path': queryPath } : {}),
      ...CORS_HEADERS,
    },
  });
}

function safeParseJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

interface RawRow {
  id: string;
  name_zh: string;
  name_en: string;
  aliases_json: string;
  cas: string;
  category: string;
  formula: string;
  mw: number;
  smiles: string;
  mp_c: string;
  bp_c: string;
  density: string;
  pka: string;
  solubility: string;
  ghs_json: string;
  ghs_codes_json: string;
  xlogp: number | null;
  safety_tips: string;
  typical_uses: string;
  data_source: string;
  tier: number;
}

function mapRow(r: RawRow) {
  const nameEn = r.name_en || r.name_zh || r.id;
  const nameZh = r.name_zh || nameEn;
  const ghsCodes = safeParseJsonArray(r.ghs_codes_json);
  return {
    id: r.id,
    nameZh,
    nameEn,
    aliases: safeParseJsonArray(r.aliases_json),
    cas: r.cas || '',
    category: r.category || '有机基础原料与中间体',
    formula: r.formula || '',
    mw: Number(r.mw || 0),
    smiles: r.smiles || '',
    mpC: r.mp_c || '—',
    bpC: r.bp_c || '—',
    density: r.density || '—',
    pka: r.pka || '—',
    solubility: r.solubility || '—',
    ghsHazards: safeParseJsonArray(r.ghs_json),
    ghsCodes: ghsCodes.length > 0 ? ghsCodes : undefined,
    xlogp: r.xlogp !== null && r.xlogp !== undefined ? Number(r.xlogp) : undefined,
    safetyTips: r.safety_tips || '',
    typicalUses: r.typical_uses || '',
    dataSource:
      r.data_source ||
      (r.tier === 0 ? 'Carbene Curated Core (v1.0)' : 'PubChemLite (CC-BY-4.0)'),
    tier: Number(r.tier ?? 1),
  };
}

function buildFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .replace(/['"*():^~\\]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 6);
  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

function hasCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

// 静态库统计常量（carbene-kb 仅随版本发布离线导入更新，避免每次打开页面执行全表 COUNT(*) 扫描 56.7 万行）
const STATIC_KB_TOTAL_COUNT = 567468;
const STATIC_KB_TIER0_COUNT = 10000;
const STATIC_KB_TIER1_COUNT = STATIC_KB_TOTAL_COUNT - STATIC_KB_TIER0_COUNT;

async function handleStats(): Promise<Response> {
  return jsonResponse(
    {
      exists: true,
      path: 'Cloudflare D1 (carbene-kb)',
      totalCount: STATIC_KB_TOTAL_COUNT,
      tier0Count: STATIC_KB_TIER0_COUNT,
      tier1Count: STATIC_KB_TIER1_COUNT,
      sizeBytes: 0,
      dbKind: 'cloud_d1_tier1',
      sources: [
        { source: 'Carbene Curated Core (v1.0)', count: STATIC_KB_TIER0_COUNT },
        { source: 'PubChemLite (CC-BY-4.0)', count: STATIC_KB_TIER1_COUNT },
      ],
      extraTables: [],
    },
    200,
    86400
  );
}

async function handleSearch(url: URL, env: Env): Promise<Response> {
  const q = (url.searchParams.get('q') || '').trim();
  const qLower = q.toLowerCase();
  const category = (url.searchParams.get('category') || '').trim();
  const tierMode = (url.searchParams.get('tierMode') || 'tier0_first').trim();
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '50', 10) || 50, 1), 120);

  const hasCat = category !== '' && category !== 'all';
  const tierFilterSql =
    tierMode === 'tier0_only' ? ' AND s.tier = 0' : tierMode === 'tier1_only' ? ' AND s.tier = 1' : '';
  const catFilterSql = hasCat ? ' AND s.category = ?' : '';
  const tierOrderSql = tierMode === 'tier0_first' ? 's.tier ASC, ' : '';

  if (!q) {
    const params: unknown[] = [];
    // 空查询 + tier0_first 时直接读取 Tier 0 前 N 行，避免 ORDER BY s.tier ASC 触发 56.7 万行全表扫描
    const emptyTierSql =
      tierMode === 'tier1_only' ? ' AND s.tier = 1' : ' AND s.tier = 0';
    if (hasCat) params.push(category);
    params.push(limit);
    const sql = `SELECT s.* FROM substances s WHERE 1=1${emptyTierSql}${catFilterSql} ORDER BY s.rowid ASC LIMIT ?`;
    const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
    return jsonResponse((res.results || []).map(mapRow), 200, 600, 'empty-tier0');
  }

  if (/^\d{2,7}-\d{2}-\d$/.test(q)) {
    const params: unknown[] = [q];
    if (hasCat) params.push(category);
    params.push(limit);
    const sql = `SELECT s.* FROM substances s WHERE s.cas = ?${tierFilterSql}${catFilterSql} ORDER BY ${tierOrderSql}s.rowid ASC LIMIT ?`;
    const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
    if (res.results && res.results.length > 0) {
      return jsonResponse(res.results.map(mapRow), 200, 600, 'cas-index');
    }
  }

  if (hasCjk(q)) {
    // 优先使用 idx_sub_name_zh 索引做精确/前缀范围查询（通常仅读数行），严禁无索引 LIKE '%...%' 扫描 10,000 行
    const hi = `${q}\uffff`;
    const params: unknown[] = [q, hi];
    if (hasCat) params.push(category);
    params.push(limit);
    const sqlPrefix = `
      SELECT s.* FROM substances s
      WHERE s.name_zh >= ? AND s.name_zh < ?
      ${tierFilterSql}${catFilterSql}
      ORDER BY LENGTH(s.name_zh) ASC, s.rowid ASC
      LIMIT ?
    `;
    const prefixRes = await env.DB.prepare(sqlPrefix).bind(...params).all<RawRow>();
    if (prefixRes.results && prefixRes.results.length > 0) {
      return jsonResponse(prefixRes.results.map(mapRow), 200, 600, 'cjk-prefix-index');
    }
    const cjkFts = buildFtsQuery(q);
    if (cjkFts) {
      try {
        const ftsParams: unknown[] = [cjkFts, Math.max(limit * 2, 80)];
        if (hasCat) ftsParams.push(category);
        ftsParams.push(limit);
        const sqlFts = `
          SELECT s.* FROM substances s
          JOIN (
            SELECT rowid, bm25(substances_fts) AS rank
            FROM substances_fts
            WHERE substances_fts MATCH ?
            ORDER BY rank
            LIMIT ?
          ) f ON s.rowid = f.rowid
          WHERE 1=1${tierFilterSql}${catFilterSql}
          ORDER BY ${tierOrderSql}f.rank ASC
          LIMIT ?
        `;
        const ftsRes = await env.DB.prepare(sqlFts).bind(...ftsParams).all<RawRow>();
        return jsonResponse((ftsRes.results || []).map(mapRow), 200, 600, 'cjk-fts-bounded');
      } catch {
        // fall through
      }
    }
    return jsonResponse([], 200, 600, 'cjk-miss');
  }

  // Exact/prefix English index fast path (uses idx_sub_name_en COLLATE NOCASE)
  if (qLower.length >= 2) {
    try {
      const exParams: unknown[] = [qLower, `${qLower}\uffff`];
      if (hasCat) exParams.push(category);
      exParams.push(limit);
      const exSql = `
        SELECT s.* FROM substances s
        WHERE s.name_en COLLATE NOCASE >= ? AND s.name_en COLLATE NOCASE < ?
        ${tierFilterSql}${catFilterSql}
        ORDER BY ${tierOrderSql}LENGTH(s.name_en) ASC, s.rowid ASC
        LIMIT ?
      `;
      const exRes = await env.DB.prepare(exSql).bind(...exParams).all<RawRow>();
      if (exRes.results && exRes.results.length >= Math.min(limit, 8)) {
        return jsonResponse(exRes.results.map(mapRow), 200, 600, 'en-prefix-index');
      }
    } catch {
      // continue to bounded FTS
    }
  }

  const ftsQuery = q.length >= 2 ? buildFtsQuery(q) : '';
  if (ftsQuery) {
    try {
      const innerLimit = tierMode === 'tier1_only' ? Math.max(limit * 2, 100) : Math.max(limit * 2, 80);
      const params: unknown[] = [ftsQuery, innerLimit];
      if (hasCat) params.push(category);
      params.push(limit);
      // 先在 substances_fts 内部按 bm25 截断 top-N，再 JOIN substances 排序，杜绝 56.7 万行全表 JOIN 排序！
      const sql = `
        SELECT s.* FROM substances s
        JOIN (
          SELECT rowid, bm25(substances_fts) AS rank
          FROM substances_fts
          WHERE substances_fts MATCH ?
          ORDER BY rank
          LIMIT ?
        ) f ON s.rowid = f.rowid
        WHERE 1=1${tierFilterSql}${catFilterSql}
        ORDER BY ${tierOrderSql}f.rank ASC
        LIMIT ?
      `;
      const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
      if (res.results && res.results.length > 0) {
        return jsonResponse(res.results.map(mapRow), 200, 600, 'fts-bounded');
      }
    } catch {
      // fallback to indexed prefix
    }
  }

  // 兜底查询：使用 idx_sub_name_en 索引前缀扫描（避免无索引 LIKE '%...%' 扫 10,000 行）
  if (qLower.length >= 1) {
    const hi = `${qLower}\uffff`;
    const params: unknown[] = [qLower, hi];
    if (hasCat) params.push(category);
    params.push(limit);
    const sql = `
      SELECT s.* FROM substances s
      WHERE s.name_en COLLATE NOCASE >= ? AND s.name_en COLLATE NOCASE < ?
      ${tierFilterSql}${catFilterSql}
      ORDER BY ${tierOrderSql}s.rowid ASC
      LIMIT ?
    `;
    const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
    return jsonResponse((res.results || []).map(mapRow), 200, 600, 'en-prefix-fallback');
  }
  return jsonResponse([], 200, 600, 'short-empty');
}

async function handleModelProxy(context: PagesContext, filename: string): Promise<Response> {
  if (!ALLOWED_MODEL_FILES.has(filename)) {
    return jsonResponse({ error: `Model not allowed: ${filename}` }, 404, 10);
  }

  const { request } = context;
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(request.url, { method: 'GET' });
  if (request.method === 'GET') {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const upstreamUrl = `${RELEASE_MODEL_BASE}/${filename}`;
  const upstream = await fetch(upstreamUrl, {
    method: request.method === 'HEAD' ? 'HEAD' : 'GET',
    redirect: 'follow',
    headers: { 'User-Agent': 'Carbene-Cloudflare-Pages/1.0' },
  });

  if (!upstream.ok) {
    return jsonResponse(
      { error: `Upstream model fetch failed (${upstream.status})`, upstreamUrl },
      upstream.status === 404 ? 404 : 502,
      10
    );
  }

  const headers = new Headers();
  headers.set('Content-Type', 'application/octet-stream');
  const len = upstream.headers.get('Content-Length');
  if (len) headers.set('Content-Length', len);
  headers.set('Cache-Control', 'public, max-age=2592000, s-maxage=2592000, immutable');
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    headers.set(k, v);
  }

  const resp = new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: 200,
    headers,
  });

  if (request.method === 'GET') {
    context.waitUntil(cache.put(cacheKey, resp.clone()));
  }
  return resp;
}

async function sha256HexPrefix(input: string, len = 16): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const arr = Array.from(new Uint8Array(digest));
  return arr
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, len);
}

function noStoreJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

let feedbackTableReady = false;

async function ensureFeedbackTable(db: D1Database): Promise<void> {
  if (feedbackTableReady) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS reaction_feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        app_version TEXT NOT NULL,
        platform TEXT,
        locale TEXT,
        reaction_title TEXT,
        equation TEXT,
        user_note TEXT,
        report_markdown TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        github_issue_url TEXT,
        client_fingerprint TEXT,
        screenshot_base64 TEXT,
        screenshot_token TEXT
      )`
    )
    .run();
  // 兼容旧版 D1 表结构，幂等补列
  for (const alterSql of [
    `ALTER TABLE reaction_feedback ADD COLUMN screenshot_base64 TEXT`,
    `ALTER TABLE reaction_feedback ADD COLUMN screenshot_token TEXT`,
  ]) {
    try {
      await db.prepare(alterSql).run();
    } catch {
      // duplicate column name — already migrated
    }
  }
  feedbackTableReady = true;
}

function safeBoundedJsonStringify(raw: unknown, maxBytes = 64000): string {
  if (typeof raw !== 'object' || raw === null) return '{}';
  try {
    let serialized = JSON.stringify(raw);
    if (serialized.length <= maxBytes) return serialized;
    const copy: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
    if (Array.isArray(copy.diagnosticLogs)) {
      copy.diagnosticLogs = copy.diagnosticLogs.slice(-15);
      serialized = JSON.stringify(copy);
      if (serialized.length <= maxBytes) return serialized;
    }
    if (Array.isArray(copy.stage2Details)) {
      copy.stage2Details = copy.stage2Details.slice(0, 15).map((d) => String(d).slice(0, 200));
      serialized = JSON.stringify(copy);
      if (serialized.length <= maxBytes) return serialized;
    }
    if (Array.isArray(copy.canvasSpecies)) {
      copy.canvasSpecies = copy.canvasSpecies.slice(0, 10);
      serialized = JSON.stringify(copy);
      if (serialized.length <= maxBytes) return serialized;
    }
    if (Array.isArray(copy.aiCandidates)) {
      copy.aiCandidates = copy.aiCandidates.slice(0, 5);
      serialized = JSON.stringify(copy);
      if (serialized.length <= maxBytes) return serialized;
    }
    return JSON.stringify({
      truncated: true,
      originalLength: serialized.length,
      runtime: copy.runtime,
      timestamp: copy.timestamp,
      hasScreenshot: copy.hasScreenshot,
    });
  } catch {
    return '{}';
  }
}

function randomHexToken(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function handleGetFeedbackScreenshot(idStr: string, url: URL, env: Env): Promise<Response> {
  const id = Number.parseInt(idStr, 10);
  const token = (url.searchParams.get('k') || '').trim();
  if (!Number.isFinite(id) || id <= 0 || token.length < 16) {
    return noStoreJson({ ok: false, error: 'Invalid screenshot request' }, 400);
  }
  await ensureFeedbackTable(env.DB);
  const row = await env.DB.prepare(
    `SELECT screenshot_base64, screenshot_token FROM reaction_feedback WHERE id = ?`
  )
    .bind(id)
    .first<{ screenshot_base64?: string | null; screenshot_token?: string | null }>();
  if (!row?.screenshot_base64 || !row.screenshot_token || row.screenshot_token !== token) {
    return noStoreJson({ ok: false, error: 'Screenshot not found' }, 404);
  }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(row.screenshot_base64);
  if (!m) {
    return noStoreJson({ ok: false, error: 'Corrupt screenshot payload' }, 500);
  }
  return new Response(decodeBase64ToBytes(m[2]), {
    status: 200,
    headers: {
      'Content-Type': m[1],
      'Cache-Control': 'public, max-age=86400',
      ...CORS_HEADERS,
    },
  });
}

async function handleSubmitFeedback(request: Request, env: Env): Promise<Response> {
  const rawBody = await request.text();
  if (rawBody.length === 0) {
    return noStoreJson({ ok: false, error: 'Empty request body' }, 400);
  }
  if (rawBody.length > 524288) {
    return noStoreJson({ ok: false, error: 'Feedback payload exceeds 512 KB limit' }, 413);
  }

  let parsed: Record<string, unknown>;
  try {
    const val = JSON.parse(rawBody);
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      return noStoreJson({ ok: false, error: 'Invalid JSON object' }, 400);
    }
    parsed = val as Record<string, unknown>;
  } catch {
    return noStoreJson({ ok: false, error: 'Malformed JSON body' }, 400);
  }

  const appVersion = String(parsed.appVersion ?? '').trim().slice(0, 64);
  const reportMarkdown = String(parsed.reportMarkdown ?? '').trim().slice(0, 48000);
  if (!appVersion || !reportMarkdown) {
    return noStoreJson({ ok: false, error: 'Missing required appVersion or reportMarkdown' }, 400);
  }

  const platform = String(parsed.platform ?? '').trim().slice(0, 128);
  const locale = String(parsed.locale ?? '').trim().slice(0, 16);
  const reactionTitle = String(parsed.reactionTitle ?? '').trim().slice(0, 240);
  const equation = String(parsed.equation ?? '').trim().slice(0, 320);
  const userNote = String(parsed.userNote ?? '').trim().slice(0, 4000);
  const payloadJson = safeBoundedJsonStringify(parsed.payload, 64000);

  const rawShot = typeof parsed.screenshotDataUrl === 'string' ? parsed.screenshotDataUrl.trim() : '';
  const validShot =
    rawShot.length > 0 &&
    rawShot.length <= 360000 &&
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawShot)
      ? rawShot
      : null;
  const screenshotToken = validShot ? randomHexToken(16) : null;

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const ua = request.headers.get('user-agent') || '';
  const fingerprint = await sha256HexPrefix(`${ip}|${ua}`, 16);

  await ensureFeedbackTable(env.DB);

  const recentRow = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM reaction_feedback WHERE client_fingerprint = ? AND created_at >= datetime('now', '-1 hour')`
  )
    .bind(fingerprint)
    .first<{ cnt?: number }>();
  if (Number(recentRow?.cnt ?? 0) >= 15) {
    return noStoreJson({ ok: false, error: 'Rate limit exceeded (max 15 reports/hour)' }, 429);
  }

  const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const insertRes = await env.DB.prepare(
    `INSERT INTO reaction_feedback (
      created_at, app_version, platform, locale, reaction_title, equation,
      user_note, report_markdown, payload_json, github_issue_url, client_fingerprint,
      screenshot_base64, screenshot_token
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      createdAt,
      appVersion,
      platform,
      locale,
      reactionTitle,
      equation,
      userNote,
      reportMarkdown,
      payloadJson,
      null,
      fingerprint,
      validShot,
      screenshotToken
    )
    .run();

  const feedbackId = Number(insertRes?.meta?.last_row_id ?? 0);
  const screenshotUrl =
    feedbackId > 0 && screenshotToken
      ? `https://carbene.pages.dev/api/feedback/screenshot/${feedbackId}?k=${screenshotToken}`
      : null;
  const fullMarkdown = screenshotUrl
    ? `${reportMarkdown}\n\n### Screenshot\n\n![Feedback Screenshot](${screenshotUrl})`
    : reportMarkdown;
  let issueUrl: string | null = null;

  const ghToken = (env.GITHUB_FEEDBACK_TOKEN || '').trim();
  if (ghToken) {
    try {
      const issueTitle = `[Reaction Bug] ${reactionTitle || equation || 'Untitled'} (${appVersion})`.slice(0, 220);
      const ghResp = await fetch('https://api.github.com/repos/Moscenk/Carbene/issues', {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${ghToken}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Carbene-Feedback-Bot/1.0',
        },
        body: JSON.stringify({
          title: issueTitle,
          body: fullMarkdown,
          labels: ['reaction-bug', 'user-feedback'],
        }),
      });
      if (ghResp.status === 201) {
        const ghJson = (await ghResp.json()) as { html_url?: string };
        if (ghJson.html_url) {
          issueUrl = ghJson.html_url;
          if (feedbackId > 0) {
            await env.DB.prepare(`UPDATE reaction_feedback SET github_issue_url = ? WHERE id = ?`)
              .bind(issueUrl, feedbackId)
              .run();
          }
        }
      }
    } catch {
      // D1 already persisted the feedback safely; ignore GitHub forwarding failure.
    }
  }

  return noStoreJson({
    ok: true,
    id: feedbackId,
    storage: issueUrl ? 'd1+github' : 'd1',
    issueUrl,
  });
}

async function handleListFeedback(request: Request, url: URL, env: Env): Promise<Response> {
  const adminToken = (env.FEEDBACK_ADMIN_TOKEN || '').trim();
  const auth = request.headers.get('authorization') || '';
  if (!adminToken || auth !== `Bearer ${adminToken}`) {
    return noStoreJson({ ok: false, error: 'Forbidden' }, 403);
  }
  await ensureFeedbackTable(env.DB);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '50', 10) || 50, 1), 100);
  const res = await env.DB.prepare(
    `SELECT id, created_at, app_version, platform, locale, reaction_title, equation, user_note, github_issue_url, report_markdown
     FROM reaction_feedback
     ORDER BY id DESC
     LIMIT ?`
  )
    .bind(limit)
    .all();
  return noStoreJson({ ok: true, items: res.results || [] });
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/health' || path === '/api' || path === '/api/') {
    return jsonResponse({ ok: true, service: 'carbene-pages-api', version: '1.6.2' }, 200, 60);
  }
  if (path.startsWith('/api/feedback/screenshot/')) {
    if (request.method !== 'GET') return noStoreJson({ ok: false, error: 'Method not allowed' }, 405);
    try {
      return await handleGetFeedbackScreenshot(path.slice('/api/feedback/screenshot/'.length), url, env);
    } catch (err) {
      return noStoreJson({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }
  if (path === '/api/feedback') {
    try {
      if (request.method === 'POST') return await handleSubmitFeedback(request, env);
      if (request.method === 'GET') return await handleListFeedback(request, url, env);
      return noStoreJson({ ok: false, error: 'Method not allowed' }, 405);
    } catch (err) {
      return noStoreJson(
        { ok: false, error: err instanceof Error ? err.message : String(err) },
        500
      );
    }
  }
  if (path === '/api/substances/stats') {
    return handleStats();
  }
  if (path === '/api/substances/search') {
    const cache = (caches as unknown as { default: Cache }).default;
    const cacheKey = new Request(request.url, { method: 'GET' });
    try {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    } catch {
      // ignore Cache API errors on unsupported origins
    }
    try {
      const resp = await handleSearch(url, env);
      if (resp.ok) {
        context.waitUntil(cache.put(cacheKey, resp.clone()).catch(() => {}));
      }
      return resp;
    } catch (err) {
      return jsonResponse(
        {
          error: 'Cloud KB temporarily unavailable',
          detail: err instanceof Error ? err.message : String(err),
        },
        503,
        15
      );
    }
  }
  if (path.startsWith('/api/models/')) {
    return handleModelProxy(context, path.slice('/api/models/'.length));
  }
  return jsonResponse({ error: 'Not found' }, 404, 10);
}
