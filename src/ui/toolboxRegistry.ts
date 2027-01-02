/**
 * 声明式化学工具箱注册表（高内聚低耦合）：
 * - 按 4 大化学领域组织 11 个工具（去除旧版重复的量子入口，新增「核化学实验室」）；
 * - 统一声明与当前画布的联动方式、快捷键提示与图标语义，供 TopToolbar 与 CommandPalette 复用。
 */

export type ToolboxGroupId = 'reference' | 'reaction' | 'physical_quantum' | 'structure';

export type ToolboxToolId =
  | 'periodic'
  | 'encyclopedia'
  | 'reaction_types'
  | 'ocsr'
  | 'retro'
  | 'adcr'
  | 'batch'
  | 'macro_lab'
  | 'workbench'
  | 'nuclear'
  | 'phase'
  | 'crystal'
  | 'isomer'
  | 'quantum';

export type ToolboxIconName =
  | 'Grid3X3'
  | 'BookOpen'
  | 'Camera'
  | 'GitBranch'
  | 'Compass'
  | 'FileSpreadsheet'
  | 'FlaskConical'
  | 'Scale'
  | 'Radiation'
  | 'TrendingUp'
  | 'Hexagon'
  | 'Shuffle'
  | 'Atom';

export interface ToolboxToolSpec {
  id: ToolboxToolId;
  label: string;
  labelEn: string;
  shortDesc: string;
  shortDescEn: string;
  icon: ToolboxIconName;
  accentClass: string;
  /** 是否支持读取当前选中画布卡片 */
  canvasLinked: boolean;
}

export interface ToolboxGroupSpec {
  id: ToolboxGroupId;
  label: string;
  labelEn: string;
  tools: ToolboxToolSpec[];
}

export const TOOLBOX_GROUPS: ToolboxGroupSpec[] = [
  {
    id: 'reference',
    label: '参考与识图',
    labelEn: 'Reference & OCSR',
    tools: [
      { id: 'periodic', label: '元素周期表', labelEn: 'Periodic Table', shortDesc: '118 元素 · 4 电负性 · 放入画布/核素', shortDescEn: '118 elements · 4 electronegativity scales · nuclides', icon: 'Grid3X3', accentClass: 'text-sky-400', canvasLinked: true },
      { id: 'encyclopedia', label: '百科图谱', labelEn: 'Encyclopedia & Atlas', shortDesc: '56.7 万物质百科 + 50 套弯箭头机理图谱', shortDescEn: '567k offline compounds + 50 mechanism atlases', icon: 'BookOpen', accentClass: 'text-sky-400', canvasLinked: true },
      { id: 'reaction_types', label: '反应类型表', labelEn: 'Reaction Types KB', shortDesc: 'Rxn-INSIGHT 10+1 · SMIRKS · RXNO · 量子验算', shortDescEn: 'Rxn-INSIGHT 10+1 · SMIRKS · RXNO · quantum checks', icon: 'GitBranch', accentClass: 'text-sky-400', canvasLinked: false },
      { id: 'ocsr', label: '图片识图 (OCSR)', labelEn: 'Image OCSR', shortDesc: 'Smart-PNG · 免费 DECIMER · 视觉 AI', shortDescEn: 'Smart-PNG · DECIMER · Vision AI recognition', icon: 'Camera', accentClass: 'text-violet-400', canvasLinked: false },
    ],
  },
  {
    id: 'reaction',
    label: '反应与实验',
    labelEn: 'Reactions & Lab',
    tools: [
      { id: 'retro', label: '逆合成规划器', labelEn: 'Retrosynthesis', shortDesc: '收敛式战略断键与多步树展开', shortDescEn: 'Convergent disconnections & multi-step tree expansion', icon: 'GitBranch', accentClass: 'text-violet-400', canvasLinked: true },
      { id: 'adcr', label: 'ADCR 反应自动设计', labelEn: 'ADCR Reaction Design', shortDesc: 'MD/CD 坐标驱动 · 自动探索反应网络与势垒剖面', shortDescEn: 'MD/CD coordinate driving · auto reaction network & barrier profile', icon: 'Compass', accentClass: 'text-violet-400', canvasLinked: true },
      { id: 'batch', label: '批量筛选表', labelEn: 'Batch SDF Screening', shortDesc: '多分子 SDF 高通量筛选 · 亚结构与 Lipinski 过滤', shortDescEn: 'High-throughput SDF screening & Lipinski filters', icon: 'FileSpreadsheet', accentClass: 'text-emerald-400', canvasLinked: false },
      { id: 'macro_lab', label: '宏观实验模拟器', labelEn: 'Macro Lab Simulator', shortDesc: '7 种装置 · 动力学/产气/温升', shortDescEn: '7 apparatuses · kinetics, gas evolution & exotherm', icon: 'FlaskConical', accentClass: 'text-amber-400', canvasLinked: true },
      { id: 'workbench', label: '称量与滴定', labelEn: 'Stoichiometry & Titration', shortDesc: '配料单 · 滴定曲线写入画布', shortDescEn: 'Weighing sheet & titration curves to canvas', icon: 'Scale', accentClass: 'text-amber-400', canvasLinked: true },
    ],
  },
  {
    id: 'physical_quantum',
    label: '物化与量子',
    labelEn: 'Physical & Quantum',
    tools: [
      { id: 'phase', label: '热力学与相图', labelEn: 'Thermo & Phase Diagrams', shortDesc: 'T–x/P–x · Pourbaix · VBT 晶格热力学', shortDescEn: 'T–x/P–x · Pourbaix · VBT lattice thermodynamics', icon: 'TrendingUp', accentClass: 'text-amber-400', canvasLinked: true },
      { id: 'quantum', label: '量子计算器', labelEn: 'Quantum Calculator', shortDesc: 'MO/VSEPR/氢轨道/波谱/CFT', shortDescEn: 'MO / VSEPR / Hydrogen orbitals / Spectra / CFT', icon: 'Atom', accentClass: 'text-amber-400', canvasLinked: true },
      { id: 'nuclear', label: '核化学实验室', labelEn: 'Nuclear Chemistry Lab', shortDesc: '衰变链/Bateman · Q值 · 同位素标记', shortDescEn: 'Decay chains / Bateman · Q-value · isotope labeling', icon: 'Radiation', accentClass: 'text-amber-400', canvasLinked: true },
    ],
  },
  {
    id: 'structure',
    label: '结构分析',
    labelEn: 'Structure Analysis',
    tools: [
      { id: 'crystal', label: '晶体学与 XRD', labelEn: 'Crystallography & XRD', shortDesc: '.cif 晶胞/超胞 · 粉末 XRD 衍射', shortDescEn: '.cif unit/supercell · powder XRD simulation', icon: 'Hexagon', accentClass: 'text-sky-400', canvasLinked: true },
      { id: 'isomer', label: '同分异构体展开', labelEn: 'Isomer Explorer', shortDesc: '立体/互变/共振/构造异构枚举写回画布', shortDescEn: 'Stereo / tautomer / resonance / constitutional isomers', icon: 'Shuffle', accentClass: 'text-sky-400', canvasLinked: true },
    ],
  },
];

export function getToolboxGroupLabel(grp: ToolboxGroupSpec, locale?: string | null): string {
  return locale === 'en' ? grp.labelEn : grp.label;
}

export function getToolboxToolLabel(tool: ToolboxToolSpec, locale?: string | null): string {
  return locale === 'en' ? tool.labelEn : tool.label;
}

export function getToolboxToolDesc(tool: ToolboxToolSpec, locale?: string | null): string {
  return locale === 'en' ? tool.shortDescEn : tool.shortDesc;
}

export const ALL_TOOLBOX_TOOLS: ToolboxToolSpec[] = TOOLBOX_GROUPS.flatMap((g) => g.tools);
