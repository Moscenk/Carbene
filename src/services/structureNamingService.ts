import { getUserOverrideNameSync } from '../kernel/userOverrides';
import type { Molecule as OclMolecule } from 'openchemlib';
import {
  generateSystematicNameOffline,
  translateIupacEnToZh,
  verifyChineseTitleAgainstGraph,
  verifyIupacNameAgainstGraph,
} from '../kernel/iupacEngine';
import { searchKbSqlite } from '../kernel/kernelBridge';
import { computeSummary, isPolymerGraph } from '../kernel/localKernel';
import { analyzePolymerSruWasmSync } from '../kernel/chemCoreWasm';
import {
  ensureExtendedSubstancesLoaded,
  getAllSubstances,
} from '../data/substanceEncyclopedia';
import type { ChemGraph } from '../kernel/types';
import { LOCAL_MOLECULE_DICT } from './lookupService';

export type NamingSource = 'user-override' | 'kb-tier0' | 'kb-sqlite' | 'stout-v2' | 'pubchem' | 'iupac-rules';

export interface StoutV2NameProvider {
  translateSmilesToIupac: (smiles: string) => Promise<string | null>;
}

let registeredStoutV2Provider: StoutV2NameProvider | null = null;

/** 注册端侧 STOUT V2 ONNX 翻译器实例（供离线复杂分子异步精修调用） */
export function registerStoutV2NameProvider(provider: StoutV2NameProvider | null): void {
  registeredStoutV2Provider = provider;
}

async function tryResolveViaStoutV2Verified(
  smiles: string,
  graph: ChemGraph
): Promise<{ nameEn: string; nameZh: string } | null> {
  const provider =
    registeredStoutV2Provider ??
    (globalThis as unknown as { __CARBENE_STOUT_V2__?: StoutV2NameProvider }).__CARBENE_STOUT_V2__ ??
    null;
  if (!provider || !smiles.trim()) return null;
  try {
    const raw = await provider.translateSmilesToIupac(smiles.trim());
    if (!raw || !raw.trim()) return null;
    const candidate = raw.trim();
    // 本地规则二次核验：拦截幻觉元素或截断烃名
    const check = verifyIupacNameAgainstGraph(candidate, graph);
    if (!check.valid) return null;
    return { nameEn: candidate, nameZh: translateIupacEnToZh(candidate) };
  } catch {
    return null;
  }
}

export interface ResolvedStructureName {
  nameZh: string;
  nameEn: string;
  commonNameZh?: string;
  commonNameEn?: string;
  inchikey?: string;
  cas?: string;
  source: NamingSource;
}

const SUB_DIGITS: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
};

function normalizeFormula(f: string): string {
  return f.replace(/[₀-₉]/g, (c) => SUB_DIGITS[c] ?? c).replace(/\s+/g, '').trim();
}

function hasChineseChars(s: string): boolean {
  return /[\u4e00-\u9fa5]/.test(s);
}

/**
 * 判断节点标题是否为裸 SMILES（如 O=C1OC(=O)C=C1、OCC(O)CO）或裸分子式（如 C4H2O3、C7H10O6），
 * 以便导入时自动解析替换为 L1–L4 真实物质中英文名称。
 */
export function looksLikeRawSmilesOrFormula(rawTitle: string): boolean {
  const t = rawTitle.trim();
  if (!t || /\s/.test(t) || hasChineseChars(t)) return false;
  // Hill 分子式：至少两个元素或含数字下标（排除全大写缩写如 DMSO、THF、DMF、DCM）
  if (/^(?:[A-Z][a-z]?\d+)+[A-Za-z0-9]*$/.test(t) || /^(?:C\d+H\d+[A-Za-z0-9]*)$/.test(t)) {
    return true;
  }
  // SMILES 字符串：仅包含合法 SMILES 原子与键符号
  if (
    /^(?:Br|Cl|Si|Al|Fe|Cu|Zn|Na|Mg|Ca|Ag|Li|Hg|Pb|Sn|Pd|Pt|Rh|Ir|Ru|Ni|[BCNOPSFIHKbcnops]|[0-9@+\-[\]()\\/#=%.])+$/.test(
      t
    ) &&
    (/[=#()[\]@\\/]/.test(t) || /[a-zA-Z]\d/.test(t) || /^(?:[BCNOPSFI]|Cl|Br){2,}$/.test(t))
  ) {
    return true;
  }
  return false;
}

const smilesIdCodeCache = new Map<string, string>();
const resolvedCache = new Map<string, ResolvedStructureName>();

function getSmilesIdCode(MoleculeClass: typeof OclMolecule, smiles: string): string | null {
  const key = smiles.trim();
  if (!key) return null;
  const cached = smilesIdCodeCache.get(key);
  if (cached !== undefined) return cached || null;
  try {
    const m = MoleculeClass.fromSmiles(key);
    if (!m || m.getAllAtoms() === 0) {
      smilesIdCodeCache.set(key, '');
      return null;
    }
    const idCode = m.getIDCode();
    smilesIdCodeCache.set(key, idCode);
    return idCode;
  } catch {
    smilesIdCodeCache.set(key, '');
    return null;
  }
}

function computeGraphIdentity(
  MoleculeClass: typeof OclMolecule,
  graph: ChemGraph
): { idCode: string; noStereoIdCode: string; isomericSmiles: string } | null {
  if (graph.atoms.length === 0) return null;
  try {
    const mol = new MoleculeClass(graph.atoms.length, graph.bonds.length);
    const idToOcl = new Map<number, number>();
    for (const a of graph.atoms) {
      const idx = mol.addAtom(a.atomic_num);
      mol.setAtomX(idx, a.pos_2d[0] / 46);
      mol.setAtomY(idx, a.pos_2d[1] / 46);
      if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
      if (a.radical_electrons === 1) mol.setAtomRadical(idx, MoleculeClass.cAtomRadicalStateD);
      else if (a.radical_electrons >= 2) mol.setAtomRadical(idx, MoleculeClass.cAtomRadicalStateT);
      idToOcl.set(a.id, idx);
    }
    for (const b of graph.bonds) {
      const i1 = idToOcl.get(b.from);
      const i2 = idToOcl.get(b.to);
      if (i1 === undefined || i2 === undefined) continue;
      const bi = mol.addBond(i1, i2);
      const bt =
        b.order >= 3
          ? MoleculeClass.cBondTypeTriple
          : b.order === 2
            ? MoleculeClass.cBondTypeDouble
            : b.stereo === 'Wedge'
              ? MoleculeClass.cBondTypeUp
              : b.stereo === 'Dash'
                ? MoleculeClass.cBondTypeDown
                : MoleculeClass.cBondTypeSingle;
      mol.setBondType(bi, bt);
    }
    mol.ensureHelperArrays(MoleculeClass.cHelperNeighbours);
    // 严格同步 ChemGraph 显式零氢约束：防止 OCL 对裸金属/单质/欠配位原子（如 Al、S、未标自由基的 N+）误补隐式氢导致张冠李戴
    for (const a of graph.atoms) {
      if (a.implicit_h !== 0 || a.radical_electrons !== 0) continue;
      const idx = idToOcl.get(a.id);
      if (idx === undefined) continue;
      if (mol.getImplicitHydrogens(idx) > 0) {
        let bondSum = 0;
        for (const b of graph.bonds) {
          if (b.from === a.id || b.to === a.id) {
            bondSum += b.is_aromatic ? 1.5 : Math.max(1, b.order);
          }
        }
        mol.setAtomAbnormalValence(idx, Math.round(bondSum));
      }
    }
    mol.ensureHelperArrays(MoleculeClass.cHelperParities);
    const idCode = mol.getIDCode();
    const isomericSmiles = mol.toIsomericSmiles() || mol.toSmiles();
    const mNoStereo = mol.getCompactCopy();
    mNoStereo.stripStereoInformation();
    const noStereoIdCode = mNoStereo.getIDCode();
    return { idCode, noStereoIdCode, isomericSmiles };
  } catch {
    return null;
  }
}

/**
 * 同步快速系统命名（L4 确定性规则引擎 + CCS 2017 中文转译），毫秒级无 I/O，用于节点初创时立即可读标题。
 */
export function resolveStructureNameSync(
  graph: ChemGraph,
  opts?: {
    cipLabels?: Array<{ atomId?: number; label: string }>;
    cipBonds?: Array<{ bondId: number; label: 'E' | 'Z' }>;
  }
): ResolvedStructureName {
  if (isPolymerGraph(graph)) {
    const pm = analyzePolymerSruWasmSync(graph);
    const unitF = pm?.displayFormula ?? `(${computeSummary(graph).formula})ₙ`;
    return {
      nameZh: `聚合物 ${unitF}`,
      nameEn: `polymer ${unitF}`,
      source: 'iupac-rules',
    };
  }
  const sys = generateSystematicNameOffline(graph, opts);
  const formula = computeSummary(graph).formula;
  const l0 = getUserOverrideNameSync([sys.nameEn, formula]);
  if (l0) {
    return {
      nameZh: l0.customNameZh,
      nameEn: l0.customNameEn || sys.nameEn,
      source: 'user-override',
    };
  }
  return {
    nameZh: sys.nameZh,
    nameEn: sys.nameEn,
    source: 'iupac-rules',
  };
}

/**
 * 四级「结构 → 规范中英文名称 & InChIKey」解析链路：
 * L1 核心 10,000 条本地百科 & 高频别名库（基于 OpenChemLib 规范拓扑 idCode 精确比对）
 * → L2 本地 557,000+ SQLite 扩展库
 * → L3 联网 PubChem REST (IUPACName / Title / InChIKey)
 * → L4 离线 IUPAC 规则命名引擎 + 中国化学会 2017 规范中文转译（确保断网/全新产物也具备完整中英文命名）
 */
export function isDatabaseRegistryId(name: string | undefined | null): boolean {
  if (!name) return false;
  const s = name.trim();
  if (!s) return false;
  // 识别并拦截 PubChem 内部引用号（含多组分混拼如 "RefChem:934548 · RefChem:934548 · Iron"）
  if (/(?:^|[\s·,;+/])refchem\s*[-_:]?\s*\d+/i.test(s)) {
    return true;
  }
  if (
    /^(?:s?chembl|dtxsid|dtxcid|cid|sid|nsc|akos|zinc|mfcd|einecs|unii|mls|hms|ccg|bdbm|ncgc|molport|en300|pubchem|chebi|kegg|hmdb|drugbank|cas|refchem)\s*[-_:]?\s*\d+/i.test(
      s
    )
  ) {
    return true;
  }
  if (/^(?:brd|agn|stl|stk|ls|cs|hy|sr|pb|ac)[-_\s]?\d{3,}/i.test(s)) {
    return true;
  }
  if (/^[A-Z]{2,10}\d{4,}$/i.test(s)) {
    return true;
  }
  if (/^[A-Z]{14}-[A-Z]{10}-[A-Z]$/.test(s)) {
    return true;
  }
  // 裸 CAS 登录号（如 826-62-0）不得混入「俗称」展示
  if (/^\d{2,7}-\d{2}-\d$/.test(s)) {
    return true;
  }
  return false;
}

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  ',': '˒',
};

/** 将 Von Baeyer 多环/桥环命名中的次级桥位次（如 [5.2.1.02,6]）规范化为上标 [5.2.1.0²˒⁶] */
export function formatIupacDisplaySuperscripts(name: string): string {
  if (!name || !name.includes('[')) return name;
  return name.replace(/\[([^\]]+)\]/g, (full, inner: string) => {
    if (!/\d+\.\d+/.test(inner)) return full;
    const fixed = inner.replace(/(\d+)(\d+,\d+(?:,\d+)*)/g, (_, bridgeLen: string, locs: string) => {
      const sup = locs
        .split('')
        .map((c) => SUPERSCRIPT_CHAR_MAP[c] ?? c)
        .join('');
      return `${bridgeLen}${sup}`;
    });
    return `[${fixed}]`;
  });
}

/**
 * 规范化并去重「俗称」展示：
 * 1. 自动剥离俗称末尾与英文名或主标题重复的括号英文（如 "溴苯 (Bromobenzene)" → "溴苯"）
 * 2. 若去括号后的俗称与主标题或英文名实质相同（忽略大小写/空格），返回 undefined，彻底杜绝
 *    "溴苯 (Bromobenzene) · bromobenzene" 这类多处重复展示。
 */
export function formatDistinctCommonName(
  commonName?: string | null,
  primaryTitle?: string | null,
  subtitleEn?: string | null
): string | undefined {
  if (!commonName) return undefined;
  // 学术文献规范：将通用别名变体 "(6)Helicene" / "(5)helicene" 统一规整为方括号写法 "[6]helicene"
  const raw = commonName.trim().replace(/^\((\d+)\)\s*helicene$/i, '[$1]helicene');
  if (!raw || isDatabaseRegistryId(raw)) return undefined;

  const norm = (s?: string | null) =>
    (s ?? '')
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const titleNorm = norm(primaryTitle);
  const enNorm = norm(subtitleEn);

  // 拆分 "中文 (English)" 形态，分别校验中文主体与括号内容
  const parenMatch = raw.match(/^(.*?)\s*[（(]([^()（）]+)[）)]\s*$/);
  if (parenMatch) {
    const basePart = parenMatch[1].trim();
    const parenPart = parenMatch[2].trim();
    const baseNorm = norm(basePart);
    const parenNorm = norm(parenPart);
    const baseRedundant = !baseNorm || baseNorm === titleNorm || baseNorm === enNorm;
    const parenRedundant = !parenNorm || parenNorm === titleNorm || parenNorm === enNorm;
    if (baseRedundant && parenRedundant) return undefined;
    if (parenRedundant) return basePart;
    if (baseRedundant) return parenPart;
  }

  const rawNorm = norm(raw);
  if (!rawNorm || rawNorm === titleNorm || rawNorm === enNorm) return undefined;
  return raw;
}

export async function resolveStructureName(
  graph: ChemGraph,
  opts?: {
    allowOnline?: boolean;
    cipLabels?: Array<{ atomId?: number; label: string }>;
    cipBonds?: Array<{ bondId: number; label: 'E' | 'Z' }>;
    _skipMultiSplit?: boolean;
  }
): Promise<ResolvedStructureName> {
  const fallbackSys = generateSystematicNameOffline(graph, opts);
  if (graph.atoms.length === 0) {
    return { nameZh: '空结构', nameEn: 'Empty', source: 'iupac-rules' };
  }
  if (isPolymerGraph(graph)) {
    const pm = analyzePolymerSruWasmSync(graph);
    const unitF = pm?.displayFormula ?? `(${computeSummary(graph).formula})ₙ`;
    return {
      nameZh: `聚合物 ${unitF}`,
      nameEn: `polymer ${unitF}`,
      source: 'iupac-rules',
    };
  }

  // 多组分图检测：若包含 >=2 个不相连的独立中性组分（例如在编辑器里同时画了环庚烷 + 棱柱烷二烯），
  // 分别命名每个组分并以「 · 」拼接，缺中文俗名时回退至系统名或分子式，绝不丢弃任一组分。
  if (!opts?._skipMultiSplit && graph.atoms.length >= 2) {
    const adj = new Map<number, number[]>();
    for (const a of graph.atoms) adj.set(a.id, []);
    for (const b of graph.bonds) {
      adj.get(b.from)?.push(b.to);
      adj.get(b.to)?.push(b.from);
    }
    const visited = new Set<number>();
    const comps: Array<ChemGraph['atoms']> = [];
    for (const a of graph.atoms) {
      if (visited.has(a.id)) continue;
      const comp: ChemGraph['atoms'] = [];
      const stack = [a.id];
      visited.add(a.id);
      while (stack.length > 0) {
        const u = stack.pop()!;
        const found = graph.atoms.find((x) => x.id === u);
        if (found) comp.push(found);
        for (const v of adj.get(u) ?? []) {
          if (!visited.has(v)) {
            visited.add(v);
            stack.push(v);
          }
        }
      }
      comps.push(comp);
    }
    const charges = comps.map((c) => c.reduce((s, a) => s + (a.formal_charge || 0), 0));
    const isSaltPair = charges.some((q) => q > 0) && charges.some((q) => q < 0);
    if (comps.length >= 2 && !isSaltPair) {
      const partZh: string[] = [];
      const partEn: string[] = [];
      for (const comp of comps) {
        const idSet = new Set(comp.map((a) => a.id));
        const subGraph: ChemGraph = {
          ...graph,
          atoms: comp,
          bonds: graph.bonds.filter((b) => idSet.has(b.from) && idSet.has(b.to)),
        };
        const subRes = await resolveStructureName(subGraph, {
          allowOnline: opts?.allowOnline ?? false,
          _skipMultiSplit: true,
        });
        const subFormula = computeSummary(subGraph).formula || '未知组分';
        const zh =
          subRes.nameZh && subRes.nameZh !== '空结构' && subRes.nameZh !== '无机物种'
            ? subRes.nameZh
            : subRes.nameEn && subRes.nameEn !== 'Empty' && subRes.nameEn !== 'inorganic species'
              ? subRes.nameEn
              : subFormula;
        const en =
          subRes.nameEn && subRes.nameEn !== 'Empty' && subRes.nameEn !== 'inorganic species'
            ? subRes.nameEn
            : subFormula;
        partZh.push(zh);
        partEn.push(en);
      }
      return {
        nameZh: partZh.join(' · '),
        nameEn: partEn.join(' · '),
        source: 'iupac-rules',
      };
    }
  }

  const { Molecule } = await import('openchemlib');
  const ident = computeGraphIdentity(Molecule, graph);
  if (!ident) {
    return {
      nameZh: fallbackSys.nameZh,
      nameEn: fallbackSys.nameEn,
      source: 'iupac-rules',
    };
  }

  // DMSO·AsF5 1:1 路易斯酸碱配位加合物（As⁻/O⁺ 两性离子 O→As 键）
  const adductFormula = computeSummary(graph).formula;
  const hasAsDativeO =
    graph.atoms.some((a) => a.atomic_num === 33) &&
    graph.atoms.some((a) => a.atomic_num === 8) &&
    graph.bonds.some((b) => {
      const a1 = graph.atoms.find((a) => a.id === b.from);
      const a2 = graph.atoms.find((a) => a.id === b.to);
      return (
        (a1?.atomic_num === 33 && a2?.atomic_num === 8) ||
        (a1?.atomic_num === 8 && a2?.atomic_num === 33)
      );
    });
  if (adductFormula === 'C2H6AsF5OS' && hasAsDativeO) {
    const res: ResolvedStructureName = {
      nameZh: '二甲基亚砜·五氟化砷加合物',
      nameEn: 'DMSO·AsF5 adduct',
      commonNameZh: 'DMSO·AsF5',
      source: 'kb-tier0',
    };
    resolvedCache.set(ident.idCode, res);
    return res;
  }

  // 多聚硫属阳离子六氟砷酸盐：真实结构为 [S_n]2+·2[AsF6]-，不能退化成 As2F12Sn 平铺经验式
  const knownIonicRaySalts: Array<{ smiles: string; nameZh: string; nameEn: string; commonNameZh: string }> = [
    {
      smiles: 'S1=[S+]-S=[S+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
      nameZh: '六氟砷酸四硫(2+)',
      nameEn: 'tetrasulfur(2+) bis(hexafluoroarsenate)',
      commonNameZh: 'S4(AsF6)2',
    },
    {
      smiles: 'S1SS[S+]2SSS[S+]1SS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
      nameZh: '六氟砷酸环八硫(2+)',
      nameEn: 'cyclooctasulfur(2+) bis(hexafluoroarsenate)',
      commonNameZh: 'S8(AsF6)2',
    },
    {
      smiles: 'S1SSSSSS[S+]1SSSSS[S+]2SSSSSS2.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
      nameZh: '六氟砷酸十九硫(2+)',
      nameEn: 'nonadecasulfur(2+) bis(hexafluoroarsenate)',
      commonNameZh: 'S19(AsF6)2',
    },
    {
      smiles: '[Se]1=[Se+]-[Se]=[Se+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
      nameZh: '六氟砷酸四硒(2+)',
      nameEn: 'tetraselenium(2+) bis(hexafluoroarsenate)',
      commonNameZh: 'Se4(AsF6)2',
    },
    {
      smiles: '[Te]1=[Te+]-[Te]=[Te+]1.F[As-](F)(F)(F)(F)F.F[As-](F)(F)(F)(F)F',
      nameZh: '六氟砷酸四碲(2+)',
      nameEn: 'tetratellurium(2+) bis(hexafluoroarsenate)',
      commonNameZh: 'Te4(AsF6)2',
    },
  ];
  for (const salt of knownIonicRaySalts) {
    const code = getSmilesIdCode(Molecule, salt.smiles);
    if (code && code === ident.idCode) {
      const res: ResolvedStructureName = {
        nameZh: salt.nameZh,
        nameEn: salt.nameEn,
        commonNameZh: salt.commonNameZh,
        source: 'kb-tier0',
      };
      resolvedCache.set(ident.idCode, res);
      return res;
    }
  }

  const normFormulaEarly = normalizeFormula(computeSummary(graph).formula);
  const l0Override = getUserOverrideNameSync([ident.isomericSmiles, ident.idCode, fallbackSys.nameEn, normFormulaEarly]);
  if (l0Override) {
    return {
      nameZh: l0Override.customNameZh,
      nameEn: l0Override.customNameEn || fallbackSys.nameEn,
      source: 'user-override',
    };
  }
  const allowOnline = opts?.allowOnline ?? true;
  const cached = resolvedCache.get(ident.idCode);
  if (cached && (cached.source !== 'iupac-rules' || !allowOnline)) {
    return cached;
  }

  const normFormula = normalizeFormula(computeSummary(graph).formula);

  // L1：高频内置字典 + Tier 0 10,000 条核心物质库（先按分子式剪枝，再严格用 OCL idCode 比对同分异构体）
  for (const d of LOCAL_MOLECULE_DICT) {
    const code = getSmilesIdCode(Molecule, d.smiles);
    if (code && code === ident.idCode) {
      const baseZh = d.name.replace(/\s*[（(][^()（）]+[）)]\s*$/, '').trim() || d.name;
      const parenEn = d.name.match(/[（(]([A-Za-z0-9\s,\-']+)[）)]\s*$/)?.[1]?.trim();
      const enAlias =
        parenEn ||
        d.aliases.find((a) => /^[A-Za-z0-9\s,\-()]+$/.test(a)) ||
        fallbackSys.nameEn;
      // 仅当别名中存在与主中文名实质不同的中文俗称时才填入 commonNameZh，避免 "溴苯 (Bromobenzene)" 自重复
      const distinctZhAlias = d.aliases.find(
        (a) =>
          hasChineseChars(a) &&
          a.trim().toLowerCase() !== baseZh.toLowerCase() &&
          !/^[A-Za-z0-9\s,\-()]+$/.test(a)
      );
      const res: ResolvedStructureName = {
        nameZh: baseZh,
        nameEn: enAlias,
        commonNameZh: formatDistinctCommonName(distinctZhAlias, baseZh, enAlias),
        source: 'kb-tier0',
      };
      resolvedCache.set(ident.idCode, res);
      return res;
    }
  }

  const hasStereoInfo = ident.idCode !== ident.noStereoIdCode;
  await ensureExtendedSubstancesLoaded();
  const l1All = getAllSubstances();
  const l1Candidates = l1All.filter(
    (s) => s.smiles && normalizeFormula(s.formula) === normFormula
  );
  let l1StereoRelaxedMatch: ResolvedStructureName | null = null;
  const extractEntryAliases = (
    s: { aliases?: string[]; nameZh?: string; nameEn?: string; formula?: string },
    baseZh: string,
    baseEn: string
  ): { commonNameZh?: string; commonNameEn?: string } => {
    const rawAliases = Array.isArray(s.aliases) ? s.aliases : [];
    const formulaNorm = normalizeFormula(s.formula || '').toLowerCase();
    const valid = rawAliases
      .map((a) => (a || '').trim())
      .filter(
        (a) =>
          a.length > 0 &&
          !isDatabaseRegistryId(a) &&
          !/^cid\s*\d+$/i.test(a) &&
          normalizeFormula(a).toLowerCase() !== formulaNorm
      );
    const zhAlias = valid.find(
      (a) => hasChineseChars(a) && a.toLowerCase() !== baseZh.toLowerCase()
    );
    const enAlias = valid.find(
      (a) =>
        !hasChineseChars(a) &&
        /[a-zA-Z]{2,}/.test(a) &&
        a.toLowerCase() !== baseEn.toLowerCase() &&
        a.toLowerCase() !== baseZh.toLowerCase()
    );
    return {
      commonNameZh: formatDistinctCommonName(zhAlias, baseZh, baseEn),
      commonNameEn: formatDistinctCommonName(enAlias, baseZh, baseEn),
    };
  };
  for (const s of l1Candidates) {
    const code = getSmilesIdCode(Molecule, s.smiles);
    if (!code) continue;
    const resolvedZh = hasChineseChars(s.nameZh)
      ? s.nameZh
      : fallbackSys.nameZh && hasChineseChars(fallbackSys.nameZh) && fallbackSys.nameZh !== '无机物种'
        ? fallbackSys.nameZh
        : translateIupacEnToZh(s.nameEn || s.nameZh);
    const resolvedEn = s.nameEn || fallbackSys.nameEn;
    const aliasInfo = extractEntryAliases(s, resolvedZh, resolvedEn);
    if (code === ident.idCode) {
      const res: ResolvedStructureName = {
        nameZh: resolvedZh,
        nameEn: resolvedEn,
        commonNameZh: aliasInfo.commonNameZh,
        commonNameEn: aliasInfo.commonNameEn,
        cas: s.cas || undefined,
        source: 'kb-tier0',
      };
      resolvedCache.set(ident.idCode, res);
      return res;
    }
    if (!l1StereoRelaxedMatch && code === ident.noStereoIdCode) {
      l1StereoRelaxedMatch = {
        nameZh: resolvedZh,
        nameEn: resolvedEn,
        commonNameZh: aliasInfo.commonNameZh,
        commonNameEn: aliasInfo.commonNameEn,
        cas: s.cas || undefined,
        source: 'kb-tier0',
      };
    }
  }
  if (l1StereoRelaxedMatch && !hasStereoInfo) {
    resolvedCache.set(ident.idCode, l1StereoRelaxedMatch);
    return l1StereoRelaxedMatch;
  }

  // L2：桌面端 SQLite 557,000+ 扩展库按分子式候选检索 + OCL idCode 精确比对（精确立体优先，再退化无立体）
  let l2StereoRelaxedMatch: ResolvedStructureName | null = null;
  try {
    const rows = await searchKbSqlite(normFormula, undefined, 60, 'tier0_first');
    for (const r of rows) {
      if (!r.smiles || normalizeFormula(r.formula) !== normFormula) continue;
      const code = getSmilesIdCode(Molecule, r.smiles);
      if (!code) continue;
      if (code === ident.idCode) {
        const nameEn = r.nameEn || fallbackSys.nameEn;
        const nameZh = hasChineseChars(r.nameZh) ? r.nameZh : translateIupacEnToZh(nameEn);
        const res: ResolvedStructureName = {
          nameZh,
          nameEn,
          cas: r.cas || undefined,
          source: 'kb-sqlite',
        };
        resolvedCache.set(ident.idCode, res);
        return res;
      }
      if (!l2StereoRelaxedMatch && code === ident.noStereoIdCode) {
        const nameEn = r.nameEn || fallbackSys.nameEn;
        const nameZh = hasChineseChars(r.nameZh) ? r.nameZh : translateIupacEnToZh(nameEn);
        l2StereoRelaxedMatch = {
          nameZh,
          nameEn,
          cas: r.cas || undefined,
          source: 'kb-sqlite',
        };
      }
    }
  } catch {
    // 非桌面端或未挂载 SQLite 时平滑继续
  }
  if (l2StereoRelaxedMatch && !hasStereoInfo) {
    resolvedCache.set(ident.idCode, l2StereoRelaxedMatch);
    return l2StereoRelaxedMatch;
  }

  // L3a：离线 STOUT V2 端侧模型精修 + 本地规则二次核验（命中且校验自洽后直接采纳）
  if (ident.isomericSmiles) {
    const stoutHit = await tryResolveViaStoutV2Verified(ident.isomericSmiles, graph);
    if (stoutHit) {
      const res: ResolvedStructureName = {
        nameZh: stoutHit.nameZh,
        nameEn: stoutHit.nameEn,
        source: 'stout-v2',
      };
      resolvedCache.set(ident.idCode, res);
      return res;
    }
  }

  // L3b：联网 PubChem REST (IUPACName + Title + InChIKey) + 本地规则二次核验
  if (allowOnline && ident.isomericSmiles && typeof fetch === 'function') {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
    try {
      const resp = await fetch(
        `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encodeURIComponent(
          ident.isomericSmiles
        )}/property/IUPACName,Title,InChIKey,MolecularFormula/JSON`,
        ctrl ? { signal: ctrl.signal } : undefined
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          PropertyTable?: {
            Properties?: Array<{
              IUPACName?: string;
              Title?: string;
              InChIKey?: string;
              MolecularFormula?: string;
            }>;
          };
        };
        const prop = data.PropertyTable?.Properties?.[0];
        const pubFormula = prop?.MolecularFormula ? normalizeFormula(prop.MolecularFormula) : '';
        const formulaMatches = !pubFormula || pubFormula === normFormula;
        if (prop && formulaMatches && (prop.IUPACName || prop.Title)) {
          const rawCleanTitle =
            prop.Title && !isDatabaseRegistryId(prop.Title) ? prop.Title.trim() : undefined;
          const rawCleanIupac =
            prop.IUPACName && !isDatabaseRegistryId(prop.IUPACName)
              ? prop.IUPACName.trim()
              : undefined;
          const cleanTitle =
            rawCleanTitle && verifyIupacNameAgainstGraph(rawCleanTitle, graph).valid
              ? rawCleanTitle
              : undefined;
          const cleanIupac =
            rawCleanIupac && verifyIupacNameAgainstGraph(rawCleanIupac, graph).valid
              ? rawCleanIupac
              : undefined;
          // 标题优先采用常用名（PubChem Title），无常用名时采用系统 IUPAC 命名，副标题保留系统 IUPAC 名
          const nameEn = cleanIupac || cleanTitle || fallbackSys.nameEn;
          const preferredTitleEn = cleanTitle || cleanIupac || fallbackSys.nameEn;
          const translatedPref = translateIupacEnToZh(preferredTitleEn);
          const translatedIupac = cleanIupac ? translateIupacEnToZh(cleanIupac) : '';
          const candidateZh = hasChineseChars(translatedPref)
            ? translatedPref
            : hasChineseChars(translatedIupac)
              ? translatedIupac
              : hasChineseChars(fallbackSys.nameZh)
                ? fallbackSys.nameZh
                : translatedPref;
          const nameZh = verifyChineseTitleAgainstGraph(candidateZh, graph).valid
            ? candidateZh
            : verifyChineseTitleAgainstGraph(translatedIupac, graph).valid && hasChineseChars(translatedIupac)
              ? translatedIupac
              : fallbackSys.nameZh;
          const commonNameEn =
            cleanTitle && cleanTitle.toLowerCase() !== nameEn.toLowerCase()
              ? cleanTitle
              : undefined;
          const res: ResolvedStructureName = {
            nameZh,
            nameEn,
            commonNameEn,
            inchikey: prop.InChIKey,
            source: 'pubchem',
          };
          resolvedCache.set(ident.idCode, res);
          return res;
        }
      }
    } catch {
      // 断网或超时平滑降级到 L4
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // L3.5：若含立体构型但在 L1/L2/L3 均未命中精确立体条目，仍优先于 L4 回退到 L1/L2 放宽匹配
  const relaxedFallback = l1StereoRelaxedMatch ?? l2StereoRelaxedMatch;
  if (relaxedFallback) {
    resolvedCache.set(ident.idCode, relaxedFallback);
    return relaxedFallback;
  }

  // L4：纯离线确定性 IUPAC + CCS 2017 中文规则兜底
  const l4Res: ResolvedStructureName = {
    nameZh: fallbackSys.nameZh,
    nameEn: fallbackSys.nameEn,
    source: 'iupac-rules',
  };
  resolvedCache.set(ident.idCode, l4Res);
  return l4Res;
}
