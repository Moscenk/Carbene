/**
 * 纯本地确定性试剂解析与同锅互斥体检（零联网，毫秒级）
 * 用于在调用离线开源反应预测模型前，先将常见中文/英文试剂名规范为 SMILES，
 * 并拦截明显会同锅自毁或剧烈放热的试剂组合（如 NaOH + PCl3、H2O + LiAlH4 等）。
 */

export interface ReagentConflict {
  severity: 'error' | 'warning';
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
  dmf: { smiles: 'CN(C)C=O', tags: ['solvent'] },
  thf: { smiles: 'C1CCOC1', tags: ['solvent', 'ether_solvent'] },
  四氢呋喃: { smiles: 'C1CCOC1', tags: ['solvent', 'ether_solvent'] },
  乙醚: { smiles: 'CCOCC', tags: ['solvent', 'ether_solvent'] },
  et2o: { smiles: 'CCOCC', tags: ['solvent', 'ether_solvent'] },
  dcm: { smiles: 'ClCCl', tags: ['solvent'] },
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
      title: '检测到同锅互斥试剂：强碱/水相 与 酰氯化/卤化磷试剂（PCl₃ / POCl₃ / SOCl₂）',
      detail:
        'PCl₃、SOCl₂ 等遇强碱（如 NaOH）或水会立即发生剧烈放热中和水解（例如 PCl₃ + 5 NaOH → Na₂HPO₃ + 3 NaCl + 2 H₂O），试剂在作用于有机底物前即已失效。',
      suggestion: '请拆分为两步顺序预测：先用第一步试剂（如 NaOH）生成中间体节点，再对中间体执行第二步（如 PCl₃）。',
    });
  }

  if (tags.has('strong_hydride') && (tags.has('water') || tags.has('protic') || tags.has('strong_acid'))) {
    issues.push({
      severity: 'error',
      title: '检测到危险/互斥组合：强氢负离子还原剂（LiAlH₄ / NaH）与质子性试剂',
      detail: 'LiAlH₄ / NaH 遇水、醇或酸会剧烈放热析出氢气并迅速淬灭，必须在无水非质子溶剂（如 THF、乙醚）中分步使用。',
      suggestion: '请将还原步骤与后处理酸化/水解拆分为两个独立反应步骤。',
    });
  }

  if (tags.has('strong_acid') && tags.has('cyanide')) {
    issues.push({
      severity: 'error',
      title: '高危提示：强酸与氰化物盐（NaCN / KCN）混合',
      detail: '强酸与氰化物混合会释放剧毒氰化氢（HCN）气体，实验与合成路线设计中应严格避免。',
      suggestion: '改用中性/弱碱性条件或缓冲体系，并拆步处理。',
    });
  }

  if (tags.has('strong_acid') && tags.has('strong_base')) {
    issues.push({
      severity: 'warning',
      title: '检测到强酸与强碱同锅输入',
      detail: '强酸与强碱在同一体系中会直接中和，建议拆分为分步条件（例如先碱水解再酸化）。',
      suggestion: '先运行第一步，再对生成的产物节点运行第二步。',
    });
  }

  if (tags.has('oxidant') && tags.has('reducing_phosphorus')) {
    issues.push({
      severity: 'error',
      title: '高危氧化还原冲突：强氧化剂（浓 HNO₃）与 P(III) 卤化磷（PCl₃）',
      detail:
        '浓硝酸与 PCl₃ 混合会发生剧烈放热的氧化还原及水解反应（PCl₃ + 2 HNO₃ → POCl₃ + 2 NO₂↑ + H₂O，进一步水解生成 H₃PO₄ 与大量 HCl 气体），并释放有毒红棕色 NOₓ 烟雾。',
      suggestion: '切勿将浓硝酸与 PCl₃ 同锅混合；若目标为芳环硝化，请改用浓 H₂SO₄ / 浓 HNO₃ 混酸体系并移除 PCl₃。',
    });
  }

  if (tags.has('oxidant') && tags.has('strong_acid') && tags.has('ether_solvent')) {
    issues.push({
      severity: 'error',
      title: '高危溶剂冲突：强氧化性酸（浓 HNO₃）与醚类溶剂（THF / 乙醚）',
      detail:
        '浓硝酸与 THF 等醚类溶剂混合存在剧烈氧化开环、过氧化及失控放热风险，不能作为硝化或强氧化体系的反应溶剂。',
      suggestion: '请将溶剂切换为无溶剂（neat）、二氯甲烷或冰醋酸等耐氧化体系。',
    });
  }

  return issues;
}
