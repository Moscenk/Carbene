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

async function handleStats(env: Env): Promise<Response> {
  const tier0 = await env.DB.prepare('SELECT COUNT(*) AS c FROM substances WHERE tier = 0').first<{ c: number }>();
  const total = await env.DB.prepare('SELECT COUNT(*) AS c FROM substances').first<{ c: number }>();
  const t0 = Number(tier0?.c ?? 0);
  const tot = Number(total?.c ?? 0);
  const t1 = Math.max(0, tot - t0);
  return jsonResponse(
    {
      exists: tot > 0,
      path: 'Cloudflare D1 (carbene-kb)',
      totalCount: tot,
      tier0Count: t0,
      tier1Count: t1,
      sizeBytes: 0,
      dbKind: tot > 10000 ? 'cloud_d1_tier1' : 'cloud_d1_tier0',
      sources: [
        { source: 'Carbene Curated Core (v1.0)', count: t0 },
        { source: 'PubChemLite (CC-BY-4.0)', count: t1 },
      ],
      extraTables: [],
    },
    200,
    300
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
    if (hasCat) params.push(category);
    params.push(limit);
    const sql = `SELECT s.* FROM substances s WHERE 1=1${tierFilterSql}${catFilterSql} ORDER BY ${tierOrderSql}s.rowid ASC LIMIT ?`;
    const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
    return jsonResponse((res.results || []).map(mapRow), 200, 120);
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
    const like = `%${q}%`;
    const params: unknown[] = [like, like, like];
    if (hasCat) params.push(category);
    params.push(limit);
    const sql = `
      SELECT s.* FROM substances s
      WHERE (s.name_zh LIKE ? OR s.aliases_json LIKE ? OR s.formula LIKE ?)
      ${tierFilterSql}${catFilterSql}
      ORDER BY ${tierOrderSql}LENGTH(s.name_zh) ASC, s.rowid ASC
      LIMIT ?
    `;
    const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
    return jsonResponse((res.results || []).map(mapRow), 200, 120);
  }

  const ftsQuery = buildFtsQuery(q);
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

  const like = `%${q}%`;
  const params: unknown[] = [like, like, like];
  if (hasCat) params.push(category);
  params.push(limit);
  const sql = `
    SELECT s.* FROM substances s
    WHERE (s.name_en LIKE ? OR s.formula LIKE ? OR s.cas LIKE ?)
    ${tierFilterSql}${catFilterSql}
    ORDER BY ${tierOrderSql}s.rowid ASC
    LIMIT ?
  `;
  const res = await env.DB.prepare(sql).bind(...params).all<RawRow>();
  return jsonResponse((res.results || []).map(mapRow), 200, 60);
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
    return handleStats(env);
  }
  if (path === '/api/substances/search') {
    return handleSearch(url, env);
  }
  if (path.startsWith('/api/models/')) {
    return handleModelProxy(context, path.slice('/api/models/'.length));
  }
  return jsonResponse({ error: 'Not found' }, 404, 10);
}
