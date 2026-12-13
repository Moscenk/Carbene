import { buildNucleicFromSequence, buildPeptideFromSequence } from '../kernel/biopolymerEngine';
import { parseSimpleIupacOffline } from '../kernel/iupacEngine';

/**
 * 确定性名称转结构查库链（严格按优先级执行，零幻觉）：
 * 1. 生物大分子序列快捷指令（pep:AGFV / dna:ATGC / rna:AUGC）
 * 2. 本地内置高频分子字典 + 离线系统 IUPAC 解析（0 ms）
 * 3. 纯本地标准 SMILES 识别
 * 4. OPSIN 系统 IUPAC 命名解析 API（联网时）
 * 5. PubChem REST API（联网时）
 */

export interface LookupResult {
  name: string;
  smiles: string;
  source: 'local-dict' | 'opsin' | 'pubchem';
  verified: boolean;
}

export const LOCAL_MOLECULE_DICT: Array<{ aliases: string[]; name: string; smiles: string }> = [
  { aliases: ['caffeine', '咖啡因'], name: '咖啡因 (Caffeine)', smiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C' },
  { aliases: ['aspirin', '阿司匹林', '乙酰水杨酸'], name: '阿司匹林 (Aspirin)', smiles: 'CC(=O)Oc1ccccc1C(=O)O' },
  { aliases: ['ibuprofen', '布洛芬'], name: '(S)-布洛芬', smiles: 'CC(C)Cc1ccc([C@H](C)C(=O)O)cc1' },
  { aliases: ['benzene', '苯', '苯环'], name: '苯 (Benzene)', smiles: 'c1ccccc1' },
  { aliases: ['cyclohexane', '环己烷'], name: '环己烷 (Cyclohexane)', smiles: 'C1CCCCC1' },
  { aliases: ['glucose', '葡萄糖', 'd-glucose'], name: 'D-葡萄糖', smiles: 'OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O' },
  { aliases: ['ethanol', '乙醇', '酒精'], name: '乙醇 (Ethanol)', smiles: 'CCO' },
  { aliases: ['acetic acid', '乙酸', '醋酸'], name: '乙酸 (Acetic acid)', smiles: 'CC(=O)O' },
  { aliases: ['malonic acid', '丙二酸'], name: '丙二酸 (Malonic acid)', smiles: 'O=C(O)CC(=O)O' },
  { aliases: ['salicylic acid', '水杨酸'], name: '水杨酸 (Salicylic acid)', smiles: 'O=C(O)c1ccccc1O' },
  { aliases: ['penicillin g', '青霉素', '青霉素g'], name: '青霉素 G', smiles: 'CC1(C)S[C@@H]2[C@H](NC(=O)Cc3ccccc3)C(=O)N2[C@H]1C(=O)O' },
  { aliases: ['paracetamol', 'acetaminophen', '对乙酰氨基酚', '扑热息痛'], name: '对乙酰氨基酚', smiles: 'CC(=O)Nc1ccc(O)cc1' },
  { aliases: ['aniline', '苯胺'], name: '苯胺 (Aniline)', smiles: 'Nc1ccccc1' },
  { aliases: ['phenol', '苯酚'], name: '苯酚 (Phenol)', smiles: 'Oc1ccccc1' },
  { aliases: ['toluene', '甲苯'], name: '甲苯 (Toluene)', smiles: 'Cc1ccccc1' },
  { aliases: ['acetone', '丙酮'], name: '丙酮 (Acetone)', smiles: 'CC(=O)C' },
  { aliases: ['pyridine', '吡啶'], name: '吡啶 (Pyridine)', smiles: 'c1ccncc1' },
  { aliases: ['dmso', '二甲基亚砜'], name: 'DMSO', smiles: 'CS(=O)C' },
  { aliases: ['thf', '四氢呋喃'], name: '四氢呋喃 (THF)', smiles: 'C1CCOC1' },
  { aliases: ['ethyl acetate', '乙酸乙酯'], name: '乙酸乙酯', smiles: 'CCOC(=O)C' },
];

export async function lookupStructureByName(query: string): Promise<LookupResult> {
  const q = query.trim();
  if (!q) throw new Error('请输入化合物名称、SMILES 或序列（如 pep:AGFV / dna:ATGC）');

  // 0. 生物大分子序列构建快捷指令（pep: / dna: / rna:）
  if (/^pep:/i.test(q)) {
    const pep = buildPeptideFromSequence(q);
    return {
      name: `肽链 ${pep.sequence1} (pI ${pep.isoelectricPoint})`,
      smiles: pep.smiles,
      source: 'local-dict',
      verified: true,
    };
  }
  if (/^dna:/i.test(q)) {
    const nuc = buildNucleicFromSequence(q, 'DNA');
    return {
      name: `DNA 5'-${nuc.sequence}-3' (Tm ${nuc.tmCelsius}°C)`,
      smiles: nuc.smiles,
      source: 'local-dict',
      verified: true,
    };
  }
  if (/^rna:/i.test(q)) {
    const nuc = buildNucleicFromSequence(q, 'RNA');
    return {
      name: `RNA 5'-${nuc.sequence}-3' (Tm ${nuc.tmCelsius}°C)`,
      smiles: nuc.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1. 本地离线字典优先
  const lower = q.toLowerCase();
  const localHit = LOCAL_MOLECULE_DICT.find((item) =>
    item.aliases.some((a) => a.toLowerCase() === lower)
  );
  if (localHit) {
    return {
      name: localHit.name,
      smiles: localHit.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.2 离线中英文系统 IUPAC 命名快速解析（如 2-bromopropane、2-溴丙烷、对氯苯甲酸、1-丁醇）
  const offlineIupac = parseSimpleIupacOffline(q);
  if (offlineIupac) {
    return {
      name: offlineIupac.name,
      smiles: offlineIupac.smiles,
      source: 'local-dict',
      verified: true,
    };
  }

  // 1.5 纯本地 SMILES 快速识别（避免将 c1ccccc1、CNC(=O)C 等直接发往外网触发 CORS/404）
  const looksLikeSmiles =
    !/\s/.test(q) &&
    /^[A-Za-z0-9@+\-[\]()\\/#=%.]+$/.test(q) &&
    (/[=#()[\]@\\/]/.test(q) ||
      /[a-zA-Z]\d/.test(q) ||
      /^(?:[BCNOPSFI]|Cl|Br)+$/.test(q));
  if (looksLikeSmiles) {
    return {
      name: q,
      smiles: q,
      source: 'local-dict',
      verified: true,
    };
  }

  // 2. OPSIN 系统 IUPAC 命名解析
  try {
    const opsinResp = await fetch(
      `https://opsin.ch.cam.ac.uk/opsin/${encodeURIComponent(q)}.json`
    );
    if (opsinResp.ok) {
      const data = (await opsinResp.json()) as { status?: string; smiles?: string };
      if (data.status === 'SUCCESS' && data.smiles) {
        return {
          name: q,
          smiles: data.smiles,
          source: 'opsin',
          verified: true,
        };
      }
    }
  } catch {
    // 离线或超时时平滑降级到 PubChem
  }

  // 3. PubChem REST API
  try {
    const pubResp = await fetch(
      `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(
        q
      )}/property/CanonicalSMILES/JSON`
    );
    if (pubResp.ok) {
      const data = (await pubResp.json()) as {
        PropertyTable?: { Properties?: Array<{ CanonicalSMILES?: string; ConnectivitySMILES?: string }> };
      };
      const smiles =
        data.PropertyTable?.Properties?.[0]?.CanonicalSMILES ||
        data.PropertyTable?.Properties?.[0]?.ConnectivitySMILES;
      if (smiles) {
        return {
          name: q,
          smiles,
          source: 'pubchem',
          verified: true,
        };
      }
    }
  } catch {
    // 离线环境无法访问外网
  }

  throw new Error(`未在本地字典 / OPSIN / PubChem 中匹配到「${q}」（离线时可直接输入标准 SMILES）`);
}
