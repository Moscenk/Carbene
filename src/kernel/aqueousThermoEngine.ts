/**
 * M1: 水相热力学动态推导引擎（薄 TS 适配器）
 *
 * 离子检索键规范化、分子式/电荷解析、H₂O/H⁺/e⁻ 半反应配平与 E°/Nernst、
 * 以及 Ksp/pKsp 核心数值计算已全部下沉至纯 Rust `crates/chem-core/src/aqueous_thermo.rs`。
 * 本模块仅保留异步 JSON 知识库加载与同系物参数化兜底展示。
 */

import {
  deriveHalfReactionE0WasmSync,
  deriveSolubilityKspWasmSync,
  ensureChemCoreWasm,
  normalizeIonLookupKeyWasmSync,
  parseFormulaAndChargeWasmSync,
} from './chemCoreWasm';

export interface AqueousIonThermo {
  formula: string;
  charge: number;
  dg298Kj: number;
  dh298Kj: number | null;
  s298J: number | null;
}

export interface NeutralSpeciesThermo {
  formulaAscii: string;
  phase: 'gas' | 'condensed';
  hf298Kj: number;
  s298J: number;
  cp298J: number;
  dg298Kj: number;
}

export interface DerivedHalfReactionE0 {
  oxFormula: string;
  redFormula: string;
  electrons: number;
  hPlusCoeff: number;
  h2oCoeff: number;
  deltaG298Kj: number;
  e0Volt: number;
  eAtPhVolt: number;
  pH: number;
  tempK: number;
  equationText: string;
  source: 'OBIGT-Dynamic';
}

export interface DerivedKspResult {
  solidFormula: string;
  ions: Array<{ formula: string; coeff: number }>;
  deltaDissGKj: number;
  pKsp: number;
  ksp: number;
  tempK: number;
  solubilityClass: 'insoluble' | 'sparingly_soluble' | 'soluble';
  equationText: string;
  source: 'OBIGT-Dynamic';
}

export interface ParametricFamilyFallback {
  kind: 'polyatomic_homolog' | 'poly_substitution' | 'oligomerization' | 'redox_ensemble';
  parametricEquation: string;
  representativeRange: string;
  rationaleZh: string;
  competingMembers: Array<{ label: string; deltaGKj?: number }>;
}

let aqMapCache: Map<string, AqueousIonThermo> | null = null;
let aqLoadPromise: Promise<Map<string, AqueousIonThermo>> | null = null;
let neutralMapCache: Map<string, NeutralSpeciesThermo> | null = null;
let neutralLoadPromise: Promise<Map<string, NeutralSpeciesThermo>> | null = null;

async function readKbJsonText(filename: string): Promise<string | null> {
  try {
    const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process;
    const isNode = Boolean(proc?.versions?.node) && typeof window === 'undefined';
    if (isNode && proc?.cwd) {
      const fsSpec = 'node:' + 'fs';
      const pathSpec = 'node:' + 'path';
      const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
        readFileSync: (p: string, enc: string) => string;
        existsSync: (p: string) => boolean;
      };
      const pathMod = (await import(/* @vite-ignore */ pathSpec)) as {
        resolve: (...segs: string[]) => string;
      };
      const p = pathMod.resolve(proc.cwd(), 'public', 'data', 'kb', filename);
      if (fsMod.existsSync(p)) return fsMod.readFileSync(p, 'utf8');
      return null;
    }
    if (typeof fetch === 'function') {
      const res = await fetch(`./data/kb/${filename}`);
      if (res.ok) return await res.text();
    }
  } catch {
    // ignore
  }
  return null;
}

/** 298.15 K 单质标准参考态绝对熵 S°(J·mol⁻¹·K⁻¹)，用于将绝对熵尺度转换为标准生成自由能 ΔfG° */
const ELEMENT_STD_ENTROPY_J: Record<string, number> = {
  H: 65.34, He: 126.15, Li: 29.12, Be: 9.50, B: 5.90, C: 5.74, N: 95.81, O: 102.57, F: 101.39, Ne: 146.33,
  Na: 51.30, Mg: 32.67, Al: 28.30, Si: 18.81, P: 41.09, S: 32.05, Cl: 111.54, Ar: 154.84,
  K: 64.68, Ca: 41.59, Sc: 34.64, Ti: 30.72, V: 28.91, Cr: 23.77, Mn: 32.01, Fe: 27.28, Co: 30.04, Ni: 29.87, Cu: 33.15, Zn: 41.63,
  Ga: 40.83, Ge: 31.09, As: 35.63, Se: 42.44, Br: 76.10, Kr: 164.08,
  Rb: 76.78, Sr: 55.70, Y: 44.43, Zr: 39.00, Nb: 36.40, Mo: 28.66, Ru: 28.53, Rh: 31.51, Pd: 37.57, Ag: 42.55, Cd: 51.80,
  In: 57.82, Sn: 51.18, Sb: 45.69, Te: 49.71, I: 58.07, Xe: 169.68,
  Cs: 85.23, Ba: 62.50, La: 56.90, Ce: 72.00, Hf: 43.56, Ta: 41.51, W: 32.64, Re: 36.86, Os: 32.60, Ir: 35.48, Pt: 41.63, Au: 47.40, Hg: 75.90,
  Tl: 64.18, Pb: 64.80, Bi: 56.74, Th: 51.80, U: 50.20,
};

/** 规范化离子/物种检索键（委托纯 Rust `chem-core::aqueous_thermo`） */
export function normalizeIonLookupKey(raw: string): string {
  return normalizeIonLookupKeyWasmSync(raw || '') ?? (raw || '').trim().replace(/\s+/g, '');
}

export async function ensureAqueousIonDbLoaded(): Promise<Map<string, AqueousIonThermo>> {
  if (aqMapCache) return aqMapCache;
  if (aqLoadPromise) return aqLoadPromise;
  aqLoadPromise = (async () => {
    await ensureChemCoreWasm();
    const map = new Map<string, AqueousIonThermo>();
    const raw = await readKbJsonText('thermo_aq.json');
    if (raw) {
      const parsed = JSON.parse(raw) as {
        ions?: Array<[string, number, number, number | null, number | null]>;
      };
      for (const row of parsed.ions ?? []) {
        const entry: AqueousIonThermo = {
          formula: row[0],
          charge: row[1],
          dg298Kj: row[2],
          dh298Kj: row[3],
          s298J: row[4],
        };
        map.set(row[0], entry);
        map.set(normalizeIonLookupKey(row[0]), entry);
      }
    }
    if (!map.has('S-2')) {
      map.set('S-2', { formula: 'S-2', charge: -2, dg298Kj: 85.8, dh298Kj: 33.1, s298J: -14.6 });
    }
    aqMapCache = map;
    return map;
  })();
  return aqLoadPromise;
}

async function ensureNeutralThermoDbLoaded(): Promise<Map<string, NeutralSpeciesThermo>> {
  if (neutralMapCache) return neutralMapCache;
  if (neutralLoadPromise) return neutralLoadPromise;
  neutralLoadPromise = (async () => {
    const map = new Map<string, NeutralSpeciesThermo>();
    const raw = await readKbJsonText('thermo_gem.json');
    if (raw) {
      const parsed = JSON.parse(raw) as {
        species?: Array<[string, string, number, number, number, number, number]>;
      };
      for (const row of parsed.species ?? []) {
        const formulaAscii = row[0];
        const phase: 'gas' | 'condensed' = row[1] === 'g' ? 'gas' : 'condensed';
        const hf = row[2];
        const s298 = row[3];
        const cp = row[4];
        const dg = Math.round((hf - 298.15 * (s298 / 1000)) * 100) / 100;
        const entry: NeutralSpeciesThermo = { formulaAscii, phase, hf298Kj: hf, s298J: s298, cp298J: cp, dg298Kj: dg };
        const prev = map.get(formulaAscii);
        if (!prev || dg < prev.dg298Kj) map.set(formulaAscii, entry);
      }
    }
    neutralMapCache = map;
    return map;
  })();
  return neutralLoadPromise;
}

function toHillKey(elems: Record<string, number>): string {
  const keys: string[] = [];
  if (elems.C) {
    keys.push('C');
    if (elems.H) keys.push('H');
  }
  for (const k of Object.keys(elems).sort()) {
    if (!keys.includes(k)) keys.push(k);
  }
  return keys.map((k) => `${k}${elems[k] > 1 ? elems[k] : ''}`).join('');
}

async function lookupSpeciesDg298(
  rawFormula: string,
  preferSolid = false
): Promise<{ dg298Kj: number; charge: number; elems: Record<string, number>; canonical: string } | null> {
  await ensureChemCoreWasm();
  const parsed = parseFormulaAndChargeWasmSync(rawFormula);
  if (!parsed) return null;
  const key = normalizeIonLookupKey(rawFormula);

  const tryNeutral = async () => {
    if (parsed.charge !== 0) return null;
    const nDb = await ensureNeutralThermoDbLoaded();
    const nHit = nDb.get(toHillKey(parsed.elems)) ?? nDb.get(key);
    if (!nHit) return null;
    const isPureElement = Object.keys(parsed.elems).length === 1 && Math.abs(nHit.hf298Kj) < 1e-3;
    let dg = 0.0;
    if (!isPureElement) {
      let sumElemS = 0.0;
      let allElemKnown = true;
      for (const [el, cnt] of Object.entries(parsed.elems)) {
        const se = ELEMENT_STD_ENTROPY_J[el];
        if (se === undefined) { allElemKnown = false; break; }
        sumElemS += se * cnt;
      }
      dg = allElemKnown
        ? Math.round((nHit.hf298Kj - 298.15 * ((nHit.s298J - sumElemS) / 1000)) * 100) / 100
        : nHit.dg298Kj;
    }
    return { dg298Kj: dg, charge: 0, elems: parsed.elems, canonical: rawFormula.trim() };
  };

  if (preferSolid) {
    const solidHit = await tryNeutral();
    if (solidHit) return solidHit;
  }

  const aqDb = await ensureAqueousIonDbLoaded();
  const aqHit = aqDb.get(key) ?? aqDb.get(rawFormula.trim());
  if (aqHit) {
    return { dg298Kj: aqHit.dg298Kj, charge: aqHit.charge, elems: parsed.elems, canonical: aqHit.formula };
  }
  return tryNeutral();
}

/** 动态推导任意水相半反应的标准还原电势 E° 与 Nernst 修正电势 E(pH, T) */
export async function deriveHalfReactionE0(
  oxFormula: string,
  redFormula: string,
  opts?: { pH?: number; tempK?: number }
): Promise<DerivedHalfReactionE0 | null> {
  const ph = opts?.pH ?? 0;
  const tempK = opts?.tempK ?? 298.15;
  const [ox, red, aqDb] = await Promise.all([
    lookupSpeciesDg298(oxFormula),
    lookupSpeciesDg298(redFormula),
    ensureAqueousIonDbLoaded(),
  ]);
  const h2o = aqDb.get('H2O');
  if (!ox || !red || !h2o) return null;
  return deriveHalfReactionE0WasmSync({
    oxCanonical: ox.canonical,
    oxDg298Kj: ox.dg298Kj,
    oxCharge: ox.charge,
    oxElems: ox.elems,
    redCanonical: red.canonical,
    redDg298Kj: red.dg298Kj,
    redCharge: red.charge,
    redElems: red.elems,
    h2oDg298Kj: h2o.dg298Kj,
    ph,
    tempK,
  });
}

/** 动态推导任意难溶盐在水中的溶度积 Ksp 与 pKsp */
export async function deriveSolubilityKsp(
  solidFormula: string,
  ions: Array<{ formula: string; coeff: number }>,
  tempK = 298.15
): Promise<DerivedKspResult | null> {
  const solid = await lookupSpeciesDg298(solidFormula, true);
  if (!solid) return null;
  let ionsDg = 0;
  const resolvedIons: Array<{ formula: string; coeff: number }> = [];
  for (const ion of ions) {
    const sp = await lookupSpeciesDg298(ion.formula);
    if (!sp) return null;
    ionsDg += sp.dg298Kj * ion.coeff;
    resolvedIons.push({ formula: sp.canonical, coeff: ion.coeff });
  }
  const core = deriveSolubilityKspWasmSync(solid.dg298Kj, ionsDg, tempK);
  if (!core) return null;
  const rhs = resolvedIons
    .map((x) => `${x.coeff === 1 ? '' : `${x.coeff} `}${x.formula}(aq)`)
    .join(' + ');
  return {
    solidFormula: solid.canonical,
    ions: resolvedIons,
    deltaDissGKj: core.deltaDissGKj,
    pKsp: core.pKsp,
    ksp: core.ksp,
    tempK,
    solubilityClass: core.solubilityClass,
    equationText: `${solid.canonical}(s) ⇌ ${rhs}`,
    source: 'OBIGT-Dynamic',
  };
}

/** 粗略 / 同系物参数化计量兜底 */
export function buildHomologousFamilyFallback(opts: {
  reactantFormulas: string[];
  gemProducts?: Array<{ formula: string; moles: number; deltaGfKj?: number }>;
  solvent?: string;
  tempK?: number;
}): ParametricFamilyFallback | null {
  const normList = opts.reactantFormulas.map((f) => normalizeIonLookupKey(f));
  const hasChalcogen = normList.some((f) => /^(?:S|S8|Se|Te)$/.test(f));
  const hasSuperLewisFluoride = normList.some((f) => /^(?:AsF5|F5As|SbF5|F5Sb)$/.test(f));

  if (hasChalcogen && hasSuperLewisFluoride) {
    const ch = normList.find((f) => /^(?:S|S8|Se|Te)$/.test(f))?.replace(/\d+$/, '') || 'S';
    const pnict = normList.some((f) => /Sb/.test(f)) ? 'Sb' : 'As';
    const members =
      ch === 'S'
        ? [
            { label: `[S₁₉²⁺][${pnict}F₆⁻]₂（贫氧化剂/富硫极限）` },
            { label: `[S₈²⁺][${pnict}F₆⁻]₂（中等配比，深蓝色）` },
            { label: `[S₄²⁺][${pnict}F₆⁻]₂（过量氧化剂，亮黄色芳环）` },
          ]
        : [{ label: `[${ch}₄²⁺][${pnict}F₆⁻]₂（平面芳香 6π 阳离子盐）` }];
    return {
      kind: 'polyatomic_homolog',
      parametricEquation: `n ${ch} + 3 ${pnict}F₅ ⇌ [${ch}ₙ²⁺][${pnict}F₆⁻]₂ + ${pnict}F₃  （共存同系物平衡：${ch}ₓ²⁺ / ${ch}ᵧ²⁺ / ${ch}ₙ₋ₓ₋ᵧ）`,
      representativeRange: ch === 'S' ? 'n = 4, 8, 16–20（由投料比与反离子晶格堆积共同筛选）' : 'n = 4, 8, 10',
      rationaleZh: `在弱配位/非亲核介质中，${pnict}F₅ 将单质 ${ch} 氧化并生成弱配位 ${pnict}F₆⁻ 反离子；溶液中往往共存一系列能量接近的同系多聚阳离子 [${ch}ₓ²⁺]，具体析出 n 值受配比、温度与反离子体积热力学（VBT）晶格匹配控制。`,
      competingMembers: members,
    };
  }

  const hasHalogen = normList.some((f) => /^(?:Cl2|Br2|F2)$/.test(f));
  const hasHydrocarbon = normList.some((f) => /^C\d*H\d+$/.test(f));
  if (hasHalogen && hasHydrocarbon) {
    const hal = normList.find((f) => /^(?:Cl2|Br2|F2)$/.test(f))?.slice(0, -1) || 'X';
    const sub = normList.find((f) => /^C\d*H\d+$/.test(f)) || 'R-H';
    return {
      kind: 'poly_substitution',
      parametricEquation: `${sub} + x ${hal}₂ → 一${hal}代物 + 二${hal}代物 + … + 多${hal}代物 + x H${hal}`,
      representativeRange: '取代度 x = 1, 2, …, k（遵循统计/自由基选择性分布）',
      rationaleZh: `底物含多处等价或近似等价活性 C–H 位点，当投料比未严格限定为 1:1 或光照/高温过量时，产物呈一取代至多取代同系物分布。`,
      competingMembers: [
        { label: `一${hal}代主产物（x = 1）` },
        { label: `二${hal}代副产物（x = 2）` },
        { label: `多${hal}代高聚/过卤代分布（x ≥ 3）` },
      ],
    };
  }

  return null;
}
