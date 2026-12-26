/**
 * M1: 水相热力学动态推导引擎（零硬编码死查表）
 *
 * - 数据底座：CHNOSZ OBIGT 686 种水相离子 (`public/data/kb/thermo_aq.json`)
 *   + 71 元素 / 1,556 种中性固液气物种 (`public/data/kb/thermo_gem.json`)
 * - 动态推导：
 *   1) 任意氧化态/还原态物种对自动按 H2O / H+ / e- 配平半反应，由 ΔfG°(298 K) 实时计算：
 *      E° = -ΔrG° / (n F)  及 Nernst pH/温度修正电势 E(pH, T)
 *   2) 任意难溶盐由固相 ΔfG° 与水相离子 ΔfG° 实时计算：
 *      pKsp = ΔdissG° / (2.302585 · R · T)  与 Ksp = 10^(-pKsp)
 *   3) 粗略/同系物参数化计量兜底（Homologous Family / Parametric Fallback）：
 *      当精确聚合度 n 或多取代计量数 (x, y) 无法唯一确定时，输出具有化学参考价值的参数化结果
 *      （如 Sₙ(AsF₆)₂ 家族分布、多取代混合物分布），绝不简单输出“算不出来”。
 */

const FARADAY_KJ_V_MOL = 96.485332;
const R_KJ_MOL_K = 8.314462618e-3;
const LN10 = Math.LN10;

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

/** 298.15 K 单质标准参考态绝对熵 S°(per mol atom, J·mol⁻¹·K⁻¹)，用于将绝对熵尺度精确转换为生成自由能 ΔfG° */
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

/** 规范化离子/物种检索键（支持上标/下标/电荷位置差异，如 Fe3+ / Fe+3 / Fe³⁺ -> Fe+3，同时保持 MnO4- 不被误拆为 MnO-4） */
export function normalizeIonLookupKey(raw: string): string {
  const s = (raw || '').trim().replace(/\s+/g, '');
  // 1) 若存在 Unicode 上标数字紧接上标正负号（如 SO₄²⁻、Fe³⁺），明确转换为 OBIGT 的 "+3" / "-2"
  const withSup = s
    .replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080))
    .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)([⁺⁻−])/g, (_, digits: string, sign: string) => {
      const d = digits.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => '0123456789'['⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)]);
      const sg = sign === '⁺' ? '+' : '-';
      return d === '1' ? sg : `${sg}${d}`;
    })
    .replace(/⁺/g, '+')
    .replace(/[⁻−]/g, '-');

  // 2) 显式 ^ 电荷写法（如 SO4^2- -> SO4-2）
  const caret = withSup.replace(/\^(\d*)([+-])$/, (_, d: string, sg: string) =>
    !d || d === '1' ? sg : `${sg}${d}`
  );

  // 3) 仅对单原子离子（如 Fe3+ / Cu2+ / S2- / Al3+）将尾部数字+正负号翻转为 +3 / -2；
  //    多原子酸根（如 MnO4- / NO3- / ClO4- / NH4+）尾部数字是原子数，绝不能翻转成电荷！
  const mono = caret.match(/^([A-Z][a-z]?)(\d+)([+-])$/);
  if (mono) {
    const mag = mono[2] === '1' ? '' : mono[2];
    return `${mono[1]}${mono[3]}${mag}`;
  }
  return caret.replace(/([+-])1$/, '$1');
}

export async function ensureAqueousIonDbLoaded(): Promise<Map<string, AqueousIonThermo>> {
  if (aqMapCache) return aqMapCache;
  if (aqLoadPromise) return aqLoadPromise;
  aqLoadPromise = (async () => {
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
    // 补齐 NBS-82 高频水相硫离子 S²⁻（OBIGT 默认仅列 HS⁻）
    if (!map.has('S-2')) {
      const s2: AqueousIonThermo = { formula: 'S-2', charge: -2, dg298Kj: 85.8, dh298Kj: 33.1, s298J: -14.6 };
      map.set('S-2', s2);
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
        const entry: NeutralSpeciesThermo = {
          formulaAscii,
          phase,
          hf298Kj: hf,
          s298J: s298,
          cp298J: cp,
          dg298Kj: dg,
        };
        const prev = map.get(formulaAscii);
        if (!prev || dg < prev.dg298Kj) {
          map.set(formulaAscii, entry);
        }
      }
    }
    neutralMapCache = map;
    return map;
  })();
  return neutralLoadPromise;
}

/** 解析分子式（含电荷与括号）为元素计数与净电荷 */
function parseFormulaAndCharge(raw: string): { elems: Record<string, number>; charge: number } | null {
  const norm = normalizeIonLookupKey(raw);
  if (!norm) return null;
  let charge = 0;
  let body = norm;
  const mChg = norm.match(/^(.+?)([+-])(\d*)$/);
  if (mChg) {
    body = mChg[1];
    const sign = mChg[2] === '+' ? 1 : -1;
    const mag = mChg[3] ? parseInt(mChg[3], 10) : 1;
    charge = sign * mag;
  }
  const stack: Array<Record<string, number>> = [{}];
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '(') {
      stack.push({});
      i++;
    } else if (ch === ')') {
      i++;
      let numS = '';
      while (i < body.length && /\d/.test(body[i])) {
        numS += body[i++];
      }
      const mult = numS ? parseInt(numS, 10) : 1;
      if (stack.length < 2) return null;
      const top = stack.pop()!;
      const parent = stack[stack.length - 1];
      for (const [el, c] of Object.entries(top)) {
        parent[el] = (parent[el] ?? 0) + c * mult;
      }
    } else if (/[A-Z]/.test(ch)) {
      let el = ch;
      i++;
      if (i < body.length && /[a-z]/.test(body[i])) {
        el += body[i++];
      }
      let numS = '';
      while (i < body.length && /\d/.test(body[i])) {
        numS += body[i++];
      }
      const cnt = numS ? parseInt(numS, 10) : 1;
      const top = stack[stack.length - 1];
      top[el] = (top[el] ?? 0) + cnt;
    } else {
      return null;
    }
  }
  if (stack.length !== 1) return null;
  return { elems: stack[0], charge };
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
  const parsed = parseFormulaAndCharge(rawFormula);
  if (!parsed) return null;
  const key = normalizeIonLookupKey(rawFormula);

  const tryNeutral = async () => {
    if (parsed.charge !== 0) return null;
    const nDb = await ensureNeutralThermoDbLoaded();
    const hill = toHillKey(parsed.elems);
    const nHit = nDb.get(hill) ?? nDb.get(key);
    if (!nHit) return null;
    // 将绝对熵尺度转换为标准生成吉布斯自由能 ΔfG°(298.15 K)，与 OBIGT 水相离子同零点基准：
    // ΔfG° = ΔfH° - 298.15 * (S°(compound) - Σ ν_i * S°(elem_i)) / 1000
    const isPureElement = Object.keys(parsed.elems).length === 1 && Math.abs(nHit.hf298Kj) < 1e-3;
    let dg = 0.0;
    if (!isPureElement) {
      let sumElemS = 0.0;
      let allElemKnown = true;
      for (const [el, cnt] of Object.entries(parsed.elems)) {
        const se = ELEMENT_STD_ENTROPY_J[el];
        if (se === undefined) {
          allElemKnown = false;
          break;
        }
        sumElemS += se * cnt;
      }
      dg = allElemKnown
        ? Math.round((nHit.hf298Kj - 298.15 * ((nHit.s298J - sumElemS) / 1000)) * 100) / 100
        : nHit.dg298Kj;
    }
    return {
      dg298Kj: dg,
      charge: 0,
      elems: parsed.elems,
      canonical: rawFormula.trim(),
    };
  };

  if (preferSolid) {
    const solidHit = await tryNeutral();
    if (solidHit) return solidHit;
  }

  const aqDb = await ensureAqueousIonDbLoaded();
  const aqHit = aqDb.get(key) ?? aqDb.get(rawFormula.trim());
  if (aqHit) {
    return {
      dg298Kj: aqHit.dg298Kj,
      charge: aqHit.charge,
      elems: parsed.elems,
      canonical: aqHit.formula,
    };
  }
  return tryNeutral();
}

/**
 * 动态推导任意水相半反应的标准还原电势 E° 与 Nernst 修正电势 E(pH, T)
 * 自动配平主元素、O (H2O)、H (H+) 与电子数 n：
 *   a Ox + h H+ + n e- -> b Red + w H2O
 */
export async function deriveHalfReactionE0(
  oxFormula: string,
  redFormula: string,
  opts?: { pH?: number; tempK?: number }
): Promise<DerivedHalfReactionE0 | null> {
  const pH = opts?.pH ?? 0;
  const tempK = opts?.tempK ?? 298.15;
  const ox = await lookupSpeciesDg298(oxFormula);
  const red = await lookupSpeciesDg298(redFormula);
  const aqDb = await ensureAqueousIonDbLoaded();
  const h2o = aqDb.get('H2O');
  if (!ox || !red || !h2o) return null;

  // 找除 H、O 外的主元素配平系数
  const nonHO = Array.from(
    new Set([...Object.keys(ox.elems), ...Object.keys(red.elems)].filter((e) => e !== 'H' && e !== 'O'))
  );
  let a = 1;
  let b = 1;
  if (nonHO.length === 1) {
    const el = nonHO[0];
    const cOx = ox.elems[el] ?? 0;
    const cRed = red.elems[el] ?? 0;
    if (cOx <= 0 || cRed <= 0) return null;
    const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
    const g = gcd(cOx, cRed);
    a = cRed / g;
    b = cOx / g;
  } else if (nonHO.length > 1) {
    // 多元素需比例一致
    const el0 = nonHO[0];
    const cOx0 = ox.elems[el0] ?? 0;
    const cRed0 = red.elems[el0] ?? 0;
    if (cOx0 <= 0 || cRed0 <= 0) return null;
    const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
    const g = gcd(cOx0, cRed0);
    a = cRed0 / g;
    b = cOx0 / g;
    for (const el of nonHO) {
      if ((ox.elems[el] ?? 0) * a !== (red.elems[el] ?? 0) * b) return null;
    }
  }

  // 配平 O: a * O_ox = b * O_red + w  => w = a*O_ox - b*O_red
  const w = a * (ox.elems.O ?? 0) - b * (red.elems.O ?? 0);
  // 配平 H: a * H_ox + h = b * H_red + 2*w => h = b*H_red + 2*w - a*H_ox
  const h = b * (red.elems.H ?? 0) + 2 * w - a * (ox.elems.H ?? 0);
  // 配平电荷: a * q_ox + h - n = b * q_red => n = a*q_ox + h - b*q_red
  const n = a * ox.charge + h - b * red.charge;
  if (n <= 0 || !Number.isInteger(n)) return null;

  // ΔrG° = b*G(Red) + w*G(H2O) - a*G(Ox) - h*G(H+)  (G(H+) = 0)
  const deltaG = b * red.dg298Kj + w * h2o.dg298Kj - a * ox.dg298Kj;
  const e0 = -deltaG / (n * FARADAY_KJ_V_MOL);
  const eAtPh = e0 - ((R_KJ_MOL_K * tempK * LN10) / (n * FARADAY_KJ_V_MOL)) * h * pH;

  const fmt = (c: number, s: string) => (c === 1 ? s : `${c} ${s}`);
  const lhs = [fmt(a, ox.canonical), ...(h > 0 ? [fmt(h, 'H⁺')] : []), ...(w < 0 ? [fmt(-w, 'H₂O')] : []), fmt(n, 'e⁻')].join(' + ');
  const rhs = [fmt(b, red.canonical), ...(w > 0 ? [fmt(w, 'H₂O')] : []), ...(h < 0 ? [fmt(-h, 'H⁺')] : [])].join(' + ');

  return {
    oxFormula: ox.canonical,
    redFormula: red.canonical,
    electrons: n,
    hPlusCoeff: h,
    h2oCoeff: w,
    deltaG298Kj: Math.round(deltaG * 100) / 100,
    e0Volt: Math.round(e0 * 1000) / 1000,
    eAtPhVolt: Math.round(eAtPh * 1000) / 1000,
    pH,
    tempK,
    equationText: `${lhs} ⇌ ${rhs}`,
    source: 'OBIGT-Dynamic',
  };
}

/**
 * 动态推导任意难溶盐在水中的溶度积 Ksp 与 pKsp（零 Ksp 死查表）
 * M_a X_b(s) ⇌ a M^(z+)(aq) + b X^(z-)(aq)
 */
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
  const deltaDissG = ionsDg - solid.dg298Kj;
  const pKsp = deltaDissG / (LN10 * R_KJ_MOL_K * tempK);
  const ksp = Math.pow(10, -pKsp);
  const solubilityClass: DerivedKspResult['solubilityClass'] =
    pKsp >= 6 ? 'insoluble' : pKsp >= 2 ? 'sparingly_soluble' : 'soluble';

  const rhs = resolvedIons
    .map((x) => `${x.coeff === 1 ? '' : `${x.coeff} `}${x.formula}(aq)`)
    .join(' + ');

  return {
    solidFormula: solid.canonical,
    ions: resolvedIons,
    deltaDissGKj: Math.round(deltaDissG * 100) / 100,
    pKsp: Math.round(pKsp * 100) / 100,
    ksp,
    tempK,
    solubilityClass,
    equationText: `${solid.canonical}(s) ⇌ ${rhs}`,
    source: 'OBIGT-Dynamic',
  };
}

/**
 * 粗略 / 同系物参数化计量兜底（Homologous Family / Parametric Stoichiometry Fallback）
 * 当精确计量数 n 或多取代度 (x, y) 受晶格堆积、投料比或动力学竞争影响而无法唯一锁定时，
 * 输出带参数化通式与竞争家族范围的化学参考结果，而不是生硬地输出“算不出来”。
 */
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

  // 有机多取代 / 聚合兜底：含烷烃/芳烃 + 卤素单质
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
