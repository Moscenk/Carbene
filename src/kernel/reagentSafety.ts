/**
 * 纯本地确定性试剂解析与同锅危险性分级提示（零联网，毫秒级）
 * 采用国际公认的 NFPA 704 反应不稳定性（0–4 级 + 特殊危害 W/OX）与 UN GHS 危险性说明代码（H/EUH），
 * 仅作安全分级预警，不阻止任何化学反应推演或模型预测。
 */

export interface ReagentConflict {
  severity: 'error' | 'warning';
  /** NFPA 704 反应不稳定性等级（0=稳定, 1=加热不稳定, 2=剧烈化学变化, 3=撞击/受热可爆, 4=常温可爆） */
  nfpaInstability: 0 | 1 | 2 | 3 | 4;
  /** NFPA 704 特殊危害标识：W=遇水剧烈反应, OX=强氧化剂 */
  nfpaSpecial?: 'W' | 'OX';
  /** UN GHS 信号词 */
  ghsSignal: 'Danger' | 'Warning';
  /** UN GHS / EUH 危险性说明代码 */
  ghsCodes: string[];
  /** 综合公认危险性分级标签（如 "NFPA 反应性 3 · Ⓦ · GHS 危险 (EUH014/H314)"） */
  hazardClassLabel: string;
  title: string;
  detail: string;
  suggestion: string;
}

const COMMON_REAGENTS: Record<string, { smiles: string; tags: string[] }> = {
  naoh: { smiles: '[Na+].[OH-]', tags: ['strong_base', 'protic'] },
  氢氧化钠: { smiles: '[Na+].[OH-]', tags: ['strong_base', 'protic'] },
  koh: { smiles: '[K+].[OH-]', tags: ['strong_base', 'protic'] },
  氢氧化钾: { smiles: '[K+].[OH-]', tags: ['strong_base', 'protic'] },
  h2o: { smiles: 'O', tags: ['water', 'protic'] },
  水: { smiles: 'O', tags: ['water', 'protic'] },
  pcl3: { smiles: 'ClP(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating', 'reducing_phosphorus'] },
  三氯化磷: { smiles: 'ClP(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating', 'reducing_phosphorus'] },
  pocl3: { smiles: 'O=P(Cl)(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  三氯氧磷: { smiles: 'O=P(Cl)(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  socl2: { smiles: 'O=S(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  氯化亚砜: { smiles: 'O=S(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  pcl5: { smiles: 'ClP(Cl)(Cl)(Cl)Cl', tags: ['water_sensitive_halide', 'chlorinating'] },
  lialh4: { smiles: '[Li+].[AlH4-]', tags: ['strong_hydride', 'water_sensitive'] },
  lah: { smiles: '[Li+].[AlH4-]', tags: ['strong_hydride', 'water_sensitive'] },
  nah: { smiles: '[Na+].[H-]', tags: ['strong_hydride', 'water_sensitive'] },
  nabh4: { smiles: '[Na+].[BH4-]', tags: ['mild_hydride'] },
  hcl: { smiles: 'Cl', tags: ['strong_acid', 'protic'] },
  盐酸: { smiles: 'Cl', tags: ['strong_acid', 'protic'] },
  h2so4: { smiles: 'OS(=O)(=O)O', tags: ['strong_acid', 'protic'] },
  硫酸: { smiles: 'OS(=O)(=O)O', tags: ['strong_acid', 'protic'] },
  hno3: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] },
  硝酸: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] },
  发烟硝酸: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] },
  nitricacid: { smiles: 'O=[N+]([O-])O', tags: ['strong_acid', 'oxidant', 'protic'] },
  nacn: { smiles: '[Na+].[C-]#N', tags: ['cyanide'] },
  kcn: { smiles: '[K+].[C-]#N', tags: ['cyanide'] },
  mcpba: { smiles: 'O=C(OO)c1cccc(Cl)c1', tags: ['oxidant'] },
  meoh: { smiles: 'CO', tags: ['protic'] },
  etoh: { smiles: 'CCO', tags: ['protic'] },
  et3n: { smiles: 'CCN(CC)CC', tags: ['weak_base'] },
  tea: { smiles: 'CCN(CC)CC', tags: ['weak_base'] },
  dmf: { smiles: 'CN(C)C=O', tags: ['solvent', 'dmf'] },
  'n,n-二甲基甲酰胺': { smiles: 'CN(C)C=O', tags: ['solvent', 'dmf'] },
  thf: { smiles: 'C1CCOC1', tags: ['solvent', 'ether_solvent'] },
  四氢呋喃: { smiles: 'C1CCOC1', tags: ['solvent', 'ether_solvent'] },
  乙醚: { smiles: 'CCOCC', tags: ['solvent', 'ether_solvent'] },
  et2o: { smiles: 'CCOCC', tags: ['solvent', 'ether_solvent'] },
  dcm: { smiles: 'ClCCl', tags: ['solvent', 'dcm'] },
  二氯甲烷: { smiles: 'ClCCl', tags: ['solvent', 'dcm'] },
  chcl3: { smiles: 'ClC(Cl)Cl', tags: ['solvent', 'chloroform'] },
  氯仿: { smiles: 'ClC(Cl)Cl', tags: ['solvent', 'chloroform'] },
  三氯甲烷: { smiles: 'ClC(Cl)Cl', tags: ['solvent', 'chloroform'] },
  acetone: { smiles: 'CC(=O)C', tags: ['solvent', 'acetone'] },
  丙酮: { smiles: 'CC(=O)C', tags: ['solvent', 'acetone'] },
  h2o2: { smiles: 'OO', tags: ['oxidant', 'peroxide'] },
  过氧化氢: { smiles: 'OO', tags: ['oxidant', 'peroxide'] },
  双氧水: { smiles: 'OO', tags: ['oxidant', 'peroxide'] },
  nan3: { smiles: '[Na+].[N-]=[N+]=[N-]', tags: ['azide'] },
  叠氮化钠: { smiles: '[Na+].[N-]=[N+]=[N-]', tags: ['azide'] },
  kn3: { smiles: '[K+].[N-]=[N+]=[N-]', tags: ['azide'] },
  叠氮化钾: { smiles: '[K+].[N-]=[N+]=[N-]', tags: ['azide'] },
  acoh: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  hoac: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  ch3cooh: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  乙酸: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  冰醋酸: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  醋酸: { smiles: 'CC(=O)O', tags: ['protic_acid', 'protic'] },
  tfa: { smiles: 'OC(=O)C(F)(F)F', tags: ['strong_acid', 'protic_acid', 'protic'] },
  三氟乙酸: { smiles: 'OC(=O)C(F)(F)F', tags: ['strong_acid', 'protic_acid', 'protic'] },
  甲酸: { smiles: 'O=CO', tags: ['protic_acid', 'protic'] },
  丙酸: { smiles: 'CCC(=O)O', tags: ['protic_acid', 'protic'] },
  br2: { smiles: 'BrBr', tags: ['halogen'] },
  cl2: { smiles: 'ClCl', tags: ['halogen'] },
};

export function parseReagentsInput(raw: string): {
  tokens: string[];
  smilesList: string[];
  tags: Set<string>;
} {
  const tokens = raw
    .split(/[,，;；、+\n]+|(?:\s*(?:和|与|及|以及|再加|加入)\s*)|\s+and\s+|\s+with\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const smilesList: string[] = [];
  const tags = new Set<string>();

  for (const rawTok of tokens) {
    if (/水溶液|aq\.?/i.test(rawTok)) {
      tags.add('water');
      tags.add('protic');
    }
    const tok = rawTok
      .replace(/^(?:足量|过量|少量|适量|催化量|等摩尔|等量|浓|稀|无水|excess\s+|cat\.?\s+|aq\.?\s+)/i, '')
      .replace(/(?:水溶液|溶液)$/i, '')
      .trim();
    if (!tok) continue;
    const key = tok.replace(/\s+/g, '').toLowerCase();
    const hit = COMMON_REAGENTS[key];
    if (hit) {
      smilesList.push(hit.smiles);
      hit.tags.forEach((t) => tags.add(t));
    } else {
      // 直接作为 SMILES 透传，并做基础特征识别
      smilesList.push(tok);
      if (tok === '[Na+].[OH-]' || tok === '[K+].[OH-]' || tok === '[OH-]') {
        tags.add('strong_base');
        tags.add('protic');
      }
      if (tok === 'O') {
        tags.add('water');
        tags.add('protic');
      }
      if (/P\(Cl\)|S\(Cl\)/i.test(tok)) {
        tags.add('water_sensitive_halide');
        tags.add('chlorinating');
      }
      if (/\[AlH4-\]|\[H-\]/i.test(tok)) {
        tags.add('strong_hydride');
        tags.add('water_sensitive');
      }
    }
  }

  return { tokens, smilesList, tags };
}

export function checkReagentCompatibility(rawReagents: string): ReagentConflict[] {
  const { tags } = parseReagentsInput(rawReagents);
  const issues: ReagentConflict[] = [];

  if (tags.has('water_sensitive_halide') && (tags.has('strong_base') || tags.has('water') || tags.has('protic'))) {
    issues.push({
      severity: 'error',
      nfpaInstability: 3,
      nfpaSpecial: 'W',
      ghsSignal: 'Danger',
      ghsCodes: ['EUH014', 'H314', 'H330'],
      hazardClassLabel: 'NFPA 反应性 3 · Ⓦ · GHS 危险 (EUH014/H314)',
      title: '高危反应提示：强碱/水相 与 卤化磷/酰氯化试剂（PCl₃ / POCl₃ / SOCl₂）',
      detail:
        'PCl₃、SOCl₂ 等遇强碱（如 NaOH）或水会立即发生剧烈放热中和水解（例如 PCl₃ + 5 NaOH → Na₂HPO₃ + 3 NaCl + 2 H₂O），伴随腐蚀性酸雾与喷溅风险。',
      suggestion: '实验操作应避免直接混合；若用于多步合成，建议拆分为两步顺序操作。',
    });
  }

  if (tags.has('strong_hydride') && (tags.has('water') || tags.has('protic') || tags.has('strong_acid'))) {
    issues.push({
      severity: 'error',
      nfpaInstability: 3,
      nfpaSpecial: 'W',
      ghsSignal: 'Danger',
      ghsCodes: ['H260', 'EUH014'],
      hazardClassLabel: 'NFPA 反应性 3 · Ⓦ · GHS 危险 (H260/EUH014)',
      title: '高危反应提示：强氢负离子还原剂（LiAlH₄ / NaH）与质子性试剂',
      detail: 'LiAlH₄ / NaH 遇水、醇或酸会剧烈放热并释放易燃氢气（H₂），存在起火/爆燃风险，实际操作须在无水非质子溶剂（如 THF、乙醚）中分步淬灭。',
      suggestion: '实验操作请冰浴惰气保护并分步后处理淬灭。',
    });
  }

  if ((tags.has('strong_acid') || tags.has('protic_acid')) && tags.has('azide')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 4,
      ghsSignal: 'Danger',
      ghsCodes: ['EUH032', 'H330', 'H201'],
      hazardClassLabel: 'NFPA 反应性 4 · GHS 危险 (EUH032/H330/H201 剧毒易爆气体)',
      title: '高危毒气/爆炸提示：叠氮化物盐（NaN₃ / KN₃）与质子酸混合',
      detail: '叠氮盐遇强酸或羧酸（如乙酸/TFA/HCl）会发生质子转移平衡并释放剧毒且对热、震动高度敏感的挥发性叠氮酸（HN₃↑，沸点 37 °C），存在中毒与爆炸风险。',
      suggestion: '实验操作请严格控制 pH 避免酸化，或在通风橱内采取专门的 HN₃ 低温吸收与防爆防护。',
    });
  }

  if (tags.has('strong_acid') && tags.has('cyanide')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 2,
      ghsSignal: 'Danger',
      ghsCodes: ['EUH032', 'H330'],
      hazardClassLabel: 'NFPA 反应性 2 · GHS 危险 (EUH032/H330 极毒气体)',
      title: '高危毒气提示：强酸与氰化物盐（NaCN / KCN）混合',
      detail: '强酸与氰化物混合会释放剧毒氰化氢（HCN）气体（吸入致命），实验与合成路线设计中应严格防范。',
      suggestion: '实际操作请保持碱性/缓冲体系并在通风橱内配备监测与碱液吸收装置。',
    });
  }

  if (tags.has('strong_acid') && tags.has('strong_base')) {
    issues.push({
      severity: 'warning',
      nfpaInstability: 1,
      ghsSignal: 'Warning',
      ghsCodes: ['H290', 'H314'],
      hazardClassLabel: 'NFPA 反应性 1 · GHS 警告 (H290/H314 放热中和)',
      title: '放热中和提示：强酸与强碱同锅输入',
      detail: '强酸与强碱直接混合会剧烈放热中和，实际操作需控温缓加并注意腐蚀飞溅。',
      suggestion: '如为分步合成（例如先碱水解再酸化），可分两步推演。',
    });
  }

  if (tags.has('oxidant') && tags.has('reducing_phosphorus')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 3,
      nfpaSpecial: 'OX',
      ghsSignal: 'Danger',
      ghsCodes: ['H271', 'H330', 'EUH014'],
      hazardClassLabel: 'NFPA 反应性 3 · OX · GHS 危险 (H271/H330)',
      title: '高危氧化还原提示：强氧化剂（浓 HNO₃）与 P(III) 卤化磷（PCl₃）',
      detail:
        '浓硝酸与 PCl₃ 混合会发生剧烈放热的氧化还原及水解反应（PCl₃ + 2 HNO₃ → POCl₃ + 2 NO₂↑ + H₂O，进一步水解生成 H₃PO₄ 与大量 HCl 气体），并释放有毒红棕色 NOₓ 烟雾。',
      suggestion: '实验室严禁直接混合；若目标为芳环硝化，应改用浓 H₂SO₄ / 浓 HNO₃ 混酸体系。',
    });
  }

  if (tags.has('oxidant') && tags.has('strong_acid') && tags.has('ether_solvent')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 3,
      nfpaSpecial: 'OX',
      ghsSignal: 'Danger',
      ghsCodes: ['H271', 'H242'],
      hazardClassLabel: 'NFPA 反应性 3 · OX · GHS 危险 (H271/H242 失控放热)',
      title: '高危溶剂提示：强氧化性酸（浓 HNO₃）与醚类溶剂（THF / 乙醚）',
      detail:
        '浓硝酸与 THF 等醚类溶剂混合存在剧烈氧化开环、过氧化及失控放热爆炸风险。',
      suggestion: '实际操作请切换为二氯甲烷、冰醋酸或无溶剂等耐氧化体系。',
    });
  }

  if (tags.has('strong_hydride') && tags.has('dmf')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 3,
      ghsSignal: 'Danger',
      ghsCodes: ['H242', 'H260'],
      hazardClassLabel: 'NFPA 反应性 3 · GHS 危险 (H242/H260 热失控)',
      title: '高危溶剂热失控提示：NaH / 强氢负离子与 DMF 共存',
      detail: 'NaH 与 DMF 在升温（> 50 °C）或局部过热时易发生不可控的放热分解反应，释放大量气体并存在冲料/爆炸风险。',
      suggestion: '实际操作请保持低温（0–20 °C）缓加，或改用无水 THF / 2-MeTHF 替代 DMF。',
    });
  }

  if (tags.has('acetone') && tags.has('peroxide') && tags.has('strong_acid')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 4,
      nfpaSpecial: 'OX',
      ghsSignal: 'Danger',
      ghsCodes: ['H200', 'H240'],
      hazardClassLabel: 'NFPA 反应性 4 · OX · GHS 危险 (H200 极高危起爆物)',
      title: '极高危爆炸提示：丙酮 + 过氧化氢 + 强酸',
      detail: '丙酮在酸催化下与过氧化氢反应生成极不稳定的三过氧化三丙酮（TATP）等有机过氧化物，对摩擦、撞击和静电高度敏感。',
      suggestion: '严禁在实验室将丙酮、双氧水与强酸混合。',
    });
  }

  if (tags.has('chloroform') && tags.has('acetone') && tags.has('strong_base')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 3,
      ghsSignal: 'Danger',
      ghsCodes: ['H242', 'H302'],
      hazardClassLabel: 'NFPA 反应性 3 · GHS 危险 (H242 剧烈放热)',
      title: '高危放热提示：氯仿 + 丙酮 + 强碱',
      detail: '强碱催化氯仿与丙酮发生剧烈放热缩合生成三氯叔丁醇，易导致溶剂爆沸冲料。',
      suggestion: '避免将含氯仿废液与丙酮及强碱同瓶混合。',
    });
  }

  if (tags.has('azide') && tags.has('strong_acid')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 4,
      ghsSignal: 'Danger',
      ghsCodes: ['H200', 'H330'],
      hazardClassLabel: 'NFPA 反应性 4 · GHS 危险 (H200/H330 剧毒易爆气体)',
      title: '极高危毒爆提示：叠氮化物盐（NaN₃）与强酸混合',
      detail: '叠氮盐遇强酸迅速释放易挥发、剧毒且对震动极度敏感的叠氮酸（HN₃，沸点 37 °C），极易引发爆炸与致命吸入中毒。',
      suggestion: '严禁直接酸化叠氮盐体系；需保持中性或弱碱性并在通风橱防爆盾后操作。',
    });
  }

  if (tags.has('azide') && tags.has('dcm')) {
    issues.push({
      severity: 'error',
      nfpaInstability: 4,
      ghsSignal: 'Danger',
      ghsCodes: ['H200', 'H240'],
      hazardClassLabel: 'NFPA 反应性 4 · GHS 危险 (H200 爆炸性副产物)',
      title: '极高危溶剂红线：叠氮化钠（NaN₃）与二氯甲烷（DCM）',
      detail: '叠氮负离子与二氯甲烷发生亲核取代会原位生成极易爆的二叠氮甲烷（CH₂(N₃)₂），浓缩或摩擦时极易剧烈爆炸。',
      suggestion: '叠氮化反应请严格改用 DMF、DMSO 或乙腈，严禁使用 DCM / CHCl₃。',
    });
  }

  return issues;
}
