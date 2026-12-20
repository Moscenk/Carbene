interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results?: T[] }>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface Env {
  DB: D1Database;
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
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
  'Cross-Origin-Resource-Policy': 'cross-origin',
};

function jsonResponse(data: unknown, status = 200, cacheSeconds = 60): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds * 5}`,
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
    return jsonResponse((res.results || []).map(mapRow), 200, 300);
  }

  if (/^\d{2,7}-\d{2}-\d$/.test(q)) {
    const params: unknown[] = [q];
    if (hasCat) params.push(category);
    params.push(limit);
    const sql = `SELECT s.* FROM substances s WHERE s.cas = ?${tierFilterSql}${catFilterSql} ORDER BY ${tierOrderSql}s.rowid ASC LIMIT ?`;
    const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
    if (res.results && res.results.length > 0) {
      return jsonResponse(res.results.map(mapRow), 200, 300);
    }
  }

  if (hasCjk(q)) {
    // 全部中文名称均位于 Tier 0（10,000 行），限定 tier = 0 可避免全表扫描 56.7 万行（降低 57× D1 行读消耗）
    const like = `%${q}%`;
    const params: unknown[] = [like, like, like];
    if (hasCat) params.push(category);
    params.push(limit);
    const sql = `
      SELECT s.* FROM substances s
      WHERE s.tier = 0 AND (s.name_zh LIKE ? OR s.aliases_json LIKE ? OR s.formula LIKE ?)
      ${catFilterSql}
      ORDER BY LENGTH(s.name_zh) ASC, s.rowid ASC
      LIMIT ?
    `;
    const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
    return jsonResponse((res.results || []).map(mapRow), 200, 600);
  }

  const ftsQuery = q.length >= 2 ? buildFtsQuery(q) : '';
  if (ftsQuery) {
    try {
      const params: unknown[] = [ftsQuery];
      if (hasCat) params.push(category);
      params.push(limit);
      const sql = `
        SELECT s.* FROM substances_fts f
        JOIN substances s ON s.rowid = f.rowid
        WHERE substances_fts MATCH ?
        ${tierFilterSql}${catFilterSql}
        ORDER BY ${tierOrderSql}bm25(substances_fts)
        LIMIT ?
      `;
      const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
      if (res.results && res.results.length > 0) {
        return jsonResponse(res.results.map(mapRow), 200, 120);
      }
    } catch {
      // fallback to LIKE
    }
  }

  // 兜底查询：仅在 Tier 0（10,000 行）内做子串匹配，严禁对 56.7 万行执行无索引 LIKE 全表扫描
  const like = `%${q}%`;
  const params: unknown[] = [like, like, like];
  if (hasCat) params.push(category);
  params.push(limit);
  const sql = `
    SELECT s.* FROM substances s
    WHERE s.tier = 0 AND (s.name_en LIKE ? OR s.formula LIKE ? OR s.cas LIKE ?)
    ${catFilterSql}
    ORDER BY s.rowid ASC
    LIMIT ?
  `;
  const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
  return jsonResponse((res.results || []).map(mapRow), 200, 300);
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

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/health' || path === '/api' || path === '/api/') {
    return jsonResponse({ ok: true, service: 'carbene-pages-api', version: '0.9.9' }, 200, 60);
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
