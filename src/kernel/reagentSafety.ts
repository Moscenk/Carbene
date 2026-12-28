/**
 * 纯本地确定性试剂解析与同锅危险性分级提示（零联网，毫秒级）
 * 采用 NFPA 704 反应不稳定性（0–4 级 + 特殊危害 W/OX）与 UN GHS 危险性说明代码（H/EUH），
 * 优先委托纯 Rust `chem-core::reference_db::evaluate_ghs_hazards`（WASM 单一事实来源）。
 */
import { Molecule } from 'openchemlib';
import { evaluateGhsHazardsWasmSync } from './chemCoreWasm';
import type { ChemGraph } from './types';

export interface ReagentConflict {
  severity: 'error' | 'warning';
  nfpaInstability: 0 | 1 | 2 | 3 | 4;
  nfpaSpecial?: 'W' | 'OX';
  ghsSignal: 'Danger' | 'Warning';
  ghsCodes: string[];
  hazardClassLabel: string;
  title: string;
  detail: string;
  suggestion: string;
}

const COMMON_REAGENTS: Record<string, { smiles: string; tags: string[] }> = {
  naoh: { smiles: '[Na+].[OH-]', tags: ['strong_base', 'protic'] }, 氢氧化钠: { smiles: '[Na+].[OH-]', tags: ['strong_base', 'protic'] },
  koh: { smiles: '[K+].[OH-]', tags: ['strong_base', 'protic'] }, 氢氧化钾: { smiles: '[K+].[OH-]', tags: ['strong_base', 'protic'] },
  h2o: { smiles: 'O', tags: ['water', 'protic'] }, 水: { smiles: 'O', tags: ['water', 'protic'] },
  pcl3: { smiles: 'ClP(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating', 'reducing_phosphorus'] }, 三氯化磷: { smiles: 'ClP(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating', 'reducing_phosphorus'] },
  pocl3: { smiles: 'O=P(Cl)(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] }, 三氯氧磷: { smiles: 'O=P(Cl)(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  socl2: { smiles: 'O=S(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] }, 氯化亚砜: { smiles: 'O=S(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  pcl5: { smiles: 'ClP(Cl)(Cl)(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  lialh4: { smiles: '[Li+].[AlH4-]', tags: ['strong_hydride', 'water_sensitive'] }, lah: { smiles: '[Li+].[AlH4-]', tags: ['strong_hydride', 'water_sensitive'] },
  nah: { smiles: '[Na+].[H-]', tags: ['strong_hydride', 'water_sensitive'] }, nabh4: { smiles: '[Na+].[BH4-]', tags: ['mild_hydride'] },
  hcl: { smiles: 'Cl', tags: ['strong_acid', 'protic'] }, 盐酸: { smiles: 'Cl', tags: ['strong_acid', 'protic'] },
  h2so4: { smiles: 'OS(=O)(=O)O', tags: ['strong_acid', 'protic'] }, 硫酸: { smiles: 'OS(=O)(=O)O', tags: ['strong_acid', 'protic'] },
  hno3: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] }, 硝酸: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] },
  发烟硝酸: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] }, nitricacid: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] },
  nacn: { smiles: '[Na+].[C-]#N', tags: ['cyanide'] }, kcn: { smiles: '[K+].[C-]#N', tags: ['cyanide'] },
  mcpba: { smiles: 'O=C(OO)c1cccc(Cl)c1', tags: ['oxidant'] },
  meoh: { smiles: 'CO', tags: ['protic'] }, etoh: { smiles: 'CCO', tags: ['protic'] },
  et3n: { smiles: 'CCN(CC)CC', tags: ['weak_base'] }, tea: { smiles: 'CCN(CC)CC', tags: ['weak_base'] },
  dmf: { smiles: 'CN(C)C=O', tags: ['solvent', 'dmf'] }, 'n,n-二甲基甲酰胺': { smiles: 'CN(C)C=O', tags: ['solvent', 'dmf'] },
  thf: { smiles: 'C1CCOC1', tags: ['solvent', 'ether_solvent'] }, 四氢呋喃: { smiles: 'C1CCOC1', tags: ['solvent', 'ether_solvent'] },
  乙醚: { smiles: 'CCOCC', tags: ['solvent', 'ether_solvent'] }, et2o: { smiles: 'CCOCC', tags: ['solvent', 'ether_solvent'] },
  dcm: { smiles: 'ClCCl', tags: ['solvent', 'dcm'] }, 二氯甲烷: { smiles: 'ClCCl', tags: ['solvent', 'dcm'] },
  chcl3: { smiles: 'ClC(Cl)Cl', tags: ['solvent', 'chloroform'] }, 氯仿: { smiles: 'ClC(Cl)Cl', tags: ['solvent', 'chloroform'] }, 三氯甲烷: { smiles: 'ClC(Cl)Cl', tags: ['solvent', 'chloroform'] },
  acetone: { smiles: 'CC(=O)C', tags: ['solvent', 'acetone'] }, 丙酮: { smiles: 'CC(=O)C', tags: ['solvent', 'acetone'] },
  h2o2: { smiles: 'OO', tags: ['oxidant', 'peroxide'] }, 过氧化氢: { smiles: 'OO', tags: ['oxidant', 'peroxide'] }, 双氧水: { smiles: 'OO', tags: ['oxidant', 'peroxide'] },
  nan3: { smiles: '[Na+].[N-]=[N+]=[N-]', tags: ['azide'] }, 叠氮化钠: { smiles: '[Na+].[N-]=[N+]=[N-]', tags: ['azide'] },
  kn3: { smiles: '[K+].[N-]=[N+]=[N-]', tags: ['azide'] }, 叠氮化钾: { smiles: '[K+].[N-]=[N+]=[N-]', tags: ['azide'] },
  acoh: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] }, hoac: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  ch3cooh: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] }, 乙酸: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  冰醋酸: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] }, 醋酸: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  tfa: { smiles: 'OC(=O)C(F)(F)F', tags: ['strong_acid', 'protic_acid', 'protic'] }, 三氟乙酸: { smiles: 'OC(=O)C(F)(F)F', tags: ['strong_acid', 'protic_acid', 'protic'] },
  甲酸: { smiles: 'O=CO', tags: ['protic_acid', 'protic'] }, 丙酸: { smiles: 'CCC(=O)O', tags: ['protic_acid', 'protic'] },
  br2: { smiles: 'BrBr', tags: ['halogen'] }, cl2: { smiles: 'ClCl', tags: ['halogen'] },
};

function smilesListToMinimalGraphs(smilesList: string[]): ChemGraph[] {
  const out: ChemGraph[] = [];
  smilesList.forEach((smi, idx) => {
    try {
      const m = Molecule.fromSmiles(smi);
      m.ensureHelperArrays(Molecule.cHelperRings);
      if (m.getAllAtoms() === 0) return;
      out.push({
        id: `rs-${idx}`,
        revision: 1,
        atoms: Array.from({ length: m.getAllAtoms() }, (_, i) => ({
          id: i + 1, atomic_num: m.getAtomicNo(i), formal_charge: m.getAtomCharge(i),
          lone_pairs: 0, radical_electrons: 0, implicit_h: m.getImplicitHydrogens(i),
          isotope: null, pos_2d: [0, 0] as [number, number], pos_3d: null,
        })),
        bonds: Array.from({ length: m.getAllBonds() }, (_, i) => ({
          id: i + 1, from: m.getBondAtom(0, i) + 1, to: m.getBondAtom(1, i) + 1,
          order: (m.getBondOrder(i) === 3 ? 3 : m.getBondOrder(i) === 2 ? 2 : 1) as 1 | 2 | 3, stereo: 'None' as const,
        })),
        overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
      });
    } catch { /* ignore */ }
  });
  return out;
}

export function parseReagentsInput(raw: string): { tokens: string[]; smilesList: string[]; tags: Set<string> } {
  const tokens = raw.split(/[,，;；、+\n]+|(?:\s*(?:和|与|及|以及|再加|加入)\s*)|\s+and\s+|\s+with\s+/i).map((s) => s.trim()).filter(Boolean);
  const smilesList: string[] = [];
  const tags = new Set<string>();
  for (const rawTok of tokens) {
    if (/水溶液|aq\.?/i.test(rawTok)) { tags.add('water'); tags.add('protic'); }
    const tok = rawTok.replace(/^(?:足量|过量|少量|适量|催化量|等摩尔|等量|浓|稀|无水|excess\s+|cat\.?\s+|aq\.?\s+)/i, '').replace(/(?:水溶液|溶液)$/i, '').trim();
    if (!tok) continue;
    const hit = COMMON_REAGENTS[tok.replace(/\s+/g, '').toLowerCase()];
    if (hit) { smilesList.push(hit.smiles); hit.tags.forEach((t) => tags.add(t)); }
    else {
      smilesList.push(tok);
      if (tok === '[Na+].[OH-]' || tok === '[K+].[OH-]' || tok === '[OH-]') { tags.add('strong_base'); tags.add('protic'); }
      if (tok === 'O') { tags.add('water'); tags.add('protic'); }
      if (/P\(Cl\)|S\(Cl\)/i.test(tok)) { tags.add('water_sensitive_halide'); tags.add('chlorinating'); }
      if (/\[AlH4-\]|\[H-\]/i.test(tok)) { tags.add('strong_hydride'); tags.add('water_sensitive'); }
    }
  }
  return { tokens, smilesList, tags };
}

export function checkReagentCompatibility(rawReagents: string): ReagentConflict[] {
  const { smilesList, tags } = parseReagentsInput(rawReagents);
  const issues: ReagentConflict[] = [];
  const push = (
    severity: 'error' | 'warning', ni: 0 | 1 | 2 | 3 | 4, ghsSignal: 'Danger' | 'Warning',
    ghsCodes: string[], title: string, detail: string, suggestion: string, nfpaSpecial?: 'W' | 'OX'
  ) => {
    const specTxt = nfpaSpecial === 'W' ? ' · Ⓦ' : nfpaSpecial === 'OX' ? ' · OX' : '';
    issues.push({
      severity, nfpaInstability: ni, nfpaSpecial, ghsSignal, ghsCodes,
      hazardClassLabel: `NFPA 反应性 ${ni}${specTxt} · GHS ${ghsSignal === 'Danger' ? '危险' : '警告'} (${ghsCodes.join('/')})`,
      title, detail, suggestion,
    });
  };

  // Pure-Rust GHS incompatible-pair evaluator (single source of truth when WASM is ready)
  const rustHits = evaluateGhsHazardsWasmSync(smilesListToMinimalGraphs(smilesList), 'neat');
  if (rustHits && rustHits.length > 0) {
    for (const h of rustHits) {
      push(
        h.severity === 'caution' ? 'warning' : 'error',
        (Math.min(4, Math.max(0, h.nfpaInstability)) as 0 | 1 | 2 | 3 | 4),
        h.signalWord === 'Warning' ? 'Warning' : 'Danger',
        h.ghsCodes,
        h.messageZh.split('：')[0] || '高危试剂冲突',
        h.messageZh,
        '建议分步操作并做好通风/防爆/低温控温防护。',
        h.nfpaSpecial === 'W' || h.nfpaSpecial === 'OX' ? h.nfpaSpecial : undefined
      );
    }
    return issues;
  }

  // Fallback rules when WASM is not initialized yet or multi-solvent combos not in minimal graph
  if (tags.has('water_sensitive_halide') && (tags.has('strong_base') || tags.has('water') || tags.has('protic'))) {
    push('error', 3, 'Danger', ['EUH014', 'H314', 'H330'], '高危反应提示：强碱/水相 与 卤化磷/酰氯化试剂（PCl₃ / POCl₃ / SOCl₂）', 'PCl₃、SOCl₂ 等遇强碱或水会立即发生剧烈放热中和水解，伴随腐蚀性酸雾与喷溅风险。', '实验操作应避免直接混合；若用于多步合成，建议拆分为两步顺序操作。', 'W');
  }
  if (tags.has('strong_hydride') && (tags.has('water') || tags.has('protic') || tags.has('strong_acid'))) {
    push('error', 3, 'Danger', ['H260', 'EUH014'], '高危反应提示：强氢负离子还原剂（LiAlH₄ / NaH）与质子性试剂', 'LiAlH₄ / NaH 遇水、醇或酸会剧烈放热并释放易燃氢气（H₂），存在起火/爆燃风险。', '实验操作请冰浴惰气保护并分步后处理淬灭。', 'W');
  }
  if ((tags.has('strong_acid') || tags.has('protic_acid')) && tags.has('azide')) {
    push('error', 4, 'Danger', ['EUH032', 'H330', 'H201'], '高危毒气/爆炸提示：叠氮化物盐（NaN₃ / KN₃）与质子酸混合', '叠氮盐遇酸释放剧毒且对热、震动敏感的挥发性叠氮酸（HN₃↑）。', '实验操作请严格控制 pH 避免酸化，采取专门防护。');
  }
  if (tags.has('strong_acid') && tags.has('cyanide')) {
    push('error', 2, 'Danger', ['EUH032', 'H330'], '高危毒气提示：强酸与氰化物盐（NaCN / KCN）混合', '强酸与氰化物混合会释放剧毒氰化氢（HCN）气体（吸入致命）。', '实际操作请保持碱性/缓冲体系并配备碱液吸收装置。');
  }
  if (tags.has('strong_acid') && tags.has('strong_base')) {
    push('warning', 1, 'Warning', ['H290', 'H314'], '放热中和提示：强酸与强碱同锅输入', '强酸与强碱直接混合会剧烈放热中和，需控温缓加。', '如为分步合成，可分两步推演。');
  }
  if (tags.has('oxidant') && tags.has('reducing_phosphorus')) {
    push('error', 3, 'Danger', ['H271', 'H330', 'EUH014'], '高危氧化还原提示：强氧化剂（浓 HNO₃）与 P(III) 卤化磷（PCl₃）', '浓硝酸与 PCl₃ 混合会剧烈放热氧化水解并释放有毒 NOₓ 烟雾。', '实验室严禁直接混合。', 'OX');
  }
  if (tags.has('oxidant') && tags.has('strong_acid') && tags.has('ether_solvent')) {
    push('error', 3, 'Danger', ['H271', 'H242'], '高危溶剂提示：强氧化性酸（浓 HNO₃）与醚类溶剂（THF / 乙醚）', '存在剧烈氧化开环、过氧化及失控放热爆炸风险。', '请切换为二氯甲烷、冰醋酸或无溶剂等耐氧化体系。', 'OX');
  }
  if (tags.has('strong_hydride') && tags.has('dmf')) {
    push('error', 3, 'Danger', ['H242', 'H260'], '高危溶剂热失控提示：NaH / 强氢负离子与 DMF 共存', '升温（> 50 °C）时易发生不可控放热分解爆炸。', '请保持低温缓加，或改用无水 THF。');
  }
  if (tags.has('acetone') && tags.has('peroxide') && tags.has('strong_acid')) {
    push('error', 4, 'Danger', ['H200', 'H240'], '极高危爆炸提示：丙酮 + 过氧化氢 + 强酸', '酸催化生成极不稳定起爆物 TATP。', '严禁在实验室混合。', 'OX');
  }
  if (tags.has('chloroform') && tags.has('acetone') && tags.has('strong_base')) {
    push('error', 3, 'Danger', ['H242', 'H302'], '高危放热提示：氯仿 + 丙酮 + 强碱', '强碱催化剧烈放热缩合生成三氯叔丁醇。', '避免混合。');
  }
  if (tags.has('azide') && tags.has('dcm')) {
    push('error', 4, 'Danger', ['H200', 'H240'], '极高危溶剂红线：叠氮化钠（NaN₃）与二氯甲烷（DCM）', '原位生成极易爆二叠氮甲烷（CH₂(N₃)₂）。', '请改用 DMF、DMSO 或乙腈。');
  }
  return issues;
}
