/**
 * Carbene 成熟化学专业 Skills 库（支持一键挂载到已连接 AI 模型 + 导入用户自定义 SKILL.md）
 * 每个 Skill 注入结构化化学方法论、工具调用纪律（强制查物质百科 / 机理知识库 / 安全红牌）与输出规范，
 * 让普通通用大模型或本地 9B/14B 模型在化学场景下输出接近专业科研工作流的结果。
 */

export interface ChemSkillDefinition {
  id: string;
  name: string;
  shortLabel: string;
  category: '合成与机理' | '波谱与结构' | '安全与工艺' | '药化与计算' | '自定义';
  description: string;
  recommendedTools: string[];
  instructions: string;
  isCustom?: boolean;
}

export const BUILTIN_CHEM_SKILLS: ChemSkillDefinition[] = [
  {
    id: 'retrosynthesis-planner',
    name: '逆合成与断键规划 (Retrosynthesis)',
    shortLabel: '逆合成规划',
    category: '合成与机理',
    description: '基于 Corey 合成子分析法拆解目标分子，调用 156+ 机理库与物质百科评估可行路线与试剂安全。',
    recommendedTools: ['search_reaction_mechanism_kb', 'lookup_substance_encyclopedia', 'add_reaction_route'],
    instructions: [
      '【已激活化学 Skill：逆合成与断键规划】',
      '1. 先识别目标分子的骨架、手性中心、敏感官能团与关键战略键（Strategic Bonds）。',
      '2. 务必先调用 `search_reaction_mechanism_kb` 核对每一步构筑反应的典型试剂、选择性与适用范围，并调用 `lookup_substance_encyclopedia` 核实关键试剂的熔沸点/溶剂兼容与危险性。',
      '3. 给出 1–2 条收敛性最优的合成路线（标注每步断键位点、正合成试剂条件、保护基策略与潜在副反应）。',
      '4. 如用户希望直接落图，主动调用 `add_reaction_route` 提交审批卡片。',
    ].join('\n'),
  },
  {
    id: 'mechanism-arrow-tutor',
    name: '弯箭头机理与 FMO 精讲',
    shortLabel: '机理精讲',
    category: '合成与机理',
    description: '结合本地机理知识库与 Hückel HOMO–LUMO 前线轨道数据，分步拆解电子流向、过渡态与立体选择性。',
    recommendedTools: ['search_reaction_mechanism_kb', 'run_chem_kernel_check'],
    instructions: [
      '【已激活化学 Skill：弯箭头机理与前线轨道精讲】',
      '1. 优先调用 `search_reaction_mechanism_kb` 检索对应人名反应或基本机理词条，严格引用其中的 ΔH‡/ΔS‡、选择性与分步电子流。',
      '2. 若涉及当前画布分子的竞争路径（如 SN2/E2/SN1/E1 或不同试剂条件），调用 `run_chem_kernel_check(mode="reaction_edge")` 获取 Eyring 分支比。',
      '3. 按「亲核位点/亲电位点识别 → 决速步与关键中间体 → 立体化学与区域选择性控制因素」三段式清晰讲解。',
    ].join('\n'),
  },
  {
    id: 'spectroscopy-elucidation',
    name: 'NMR / IR 波谱联合结构解析',
    shortLabel: '波谱解析',
    category: '波谱与结构',
    description: '结合 HOSE 码实验统计 ¹H/¹³C NMR 化学位移与 IR 特征吸收，逐峰归属并排查异构体。',
    recommendedTools: ['run_chem_kernel_check', 'lookup_substance_encyclopedia'],
    instructions: [
      '【已激活化学 Skill：NMR / IR 波谱联合解析】',
      '1. 严格以 Carbene 内核给出的不饱和度 (DBE)、¹H/¹³C HOSE 化学位移、裂分多重度、积分面积与 IR 特征峰为依据。',
      '2. 按「不饱和度与骨架约束 → IR 关键官能团确认 → ¹³C 碳环境归属 → ¹H 裂分与偶合常数 J 逐组归属 → 溶剂峰/活泼氢排查」顺序输出结构化归属表。',
      '3. 若存在可能混淆的区域/立体异构体，明确指出可通过何种 2D NMR（COSY/HSQC/HMBC/NOESY）鉴别。',
    ].join('\n'),
  },
  {
    id: 'lab-safety-sop',
    name: '实验安全与同锅相容性审查',
    shortLabel: '安全审查',
    category: '安全与工艺',
    description: '强制调用物质百科 GHS 与同锅试剂冲突红牌引擎，输出 SOP 防护、淬灭后处理与替代方案。',
    recommendedTools: ['lookup_substance_encyclopedia', 'run_chem_kernel_check'],
    instructions: [
      '【已激活化学 Skill：实验安全与同锅相容性审查】',
      '1. 必须先调用 `run_chem_kernel_check(mode="reagent_safety")` 检查用户提及试剂是否存在同锅红牌冲突（如 LiAlH4+水、NaH+DMF 高温、丙酮+H2O2+酸、氯仿+丙酮+碱等）。',
      '2. 对涉及的每种关键溶剂和试剂调用 `lookup_substance_encyclopedia` 核实 GHS 危害与安全要点。',
      '3. 输出清晰的「红牌禁忌排查 → 个人防护与通风要求 → 投料顺序与控温要点 → 安全淬灭 (Quench) 与废液分类处理」。',
    ].join('\n'),
  },
  {
    id: 'medchem-admet-optimizer',
    name: '药化成药性与 SAR 优化',
    shortLabel: '药化 ADMET',
    category: '药化与计算',
    description: '基于 OpenChemLib cLogP/cLogS/TPSA/可旋转键/CIP 手性，提出生物电子等排与代谢稳定性改造建议。',
    recommendedTools: ['lookup_substance_encyclopedia', 'add_molecule_node'],
    instructions: [
      '【已激活化学 Skill：药化成药性与 SAR 优化】',
      '1. 基于当前分子的实测描述符（MW、cLogP、cLogS、TPSA、HBD/HBA、可旋转键、手性中心与轴手性）对照 Lipinski 五规则与 Veber 规则逐项诊断。',
      '2. 指出潜在代谢软点（如未取代苯环对位氧化、苄位/N-甲基氧化、易水解酯键）或 PAINS/毒性警示结构。',
      '3. 给出 2–3 个具体的结构修饰方案（如氟代阻断代谢、酰胺/恶二唑生物电子等排、降低脂溶性提升溶解度），必要时可提供 SMILES 供用户一键写入对比。',
    ].join('\n'),
  },
  {
    id: 'green-chemistry-process',
    name: '绿色化学与工艺放大评估',
    shortLabel: '绿色工艺',
    category: '安全与工艺',
    description: '评估原子经济性、溶剂绿色替换（如 DCM/DMF/苯替代方案）、催化体系与后处理降本。',
    recommendedTools: ['lookup_substance_encyclopedia', 'search_reaction_mechanism_kb'],
    instructions: [
      '【已激活化学 Skill：绿色化学与工艺放大评估】',
      '1. 先调用 `lookup_substance_encyclopedia` 核对当前反应所用溶剂与氧化/还原剂的毒性与放大隐患（如苯、氯仿、DCM、DMF、Cr(VI)、LiAlH4）。',
      '2. 对照绿色化学 12 原则评估原子经济性、E-factor 与放热失控风险，推荐更安全的替代溶剂（如 EtOAc、2-MeTHF、EtOH、甲苯）或催化氧化/还原方案。',
      '3. 给出简明的「放大瓶颈 → 绿色替代方案 → 后处理提纯优化」建议。',
    ].join('\n'),
  },
];

const CUSTOM_SKILLS_KEY = 'carbene.custom_chem_skills.v1';

export function loadCustomChemSkills(): ChemSkillDefinition[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_SKILLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomChemSkills(skills: ChemSkillDefinition[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_SKILLS_KEY, JSON.stringify(skills));
  } catch {
    // ignore
  }
}

export function getAllChemSkills(): ChemSkillDefinition[] {
  return [...BUILTIN_CHEM_SKILLS, ...loadCustomChemSkills()];
}

/** 解析标准 SKILL.md（带 YAML frontmatter `--- name: ... description: ... ---`）为可挂载化学 Skill */
export function parseSkillMarkdown(mdText: string, fallbackName = '自定义化学 Skill'): ChemSkillDefinition {
  const trimmed = mdText.trim();
  let name = fallbackName;
  let description = '用户导入的自定义化学 Skill';
  let body = trimmed;

  const fmMatch = trimmed.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (fmMatch) {
    const fm = fmMatch[1];
    body = fmMatch[2].trim();
    const nameMatch = fm.match(/^name:\s*(.+)$/m);
    const descMatch = fm.match(/^description:\s*(.+)$/m);
    if (nameMatch) name = nameMatch[1].trim().replace(/^['"]|['"]$/g, '');
    if (descMatch) description = descMatch[1].trim().replace(/^['"]|['"]$/g, '');
  }

  const slug = name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '') || 'custom';
  return {
    id: `custom-skill-${slug}-${Date.now()}`,
    name,
    shortLabel: name.length > 10 ? `${name.slice(0, 10)}…` : name,
    category: '自定义',
    description,
    recommendedTools: ['lookup_substance_encyclopedia', 'search_reaction_mechanism_kb'],
    instructions: body || description,
    isCustom: true,
  };
}
