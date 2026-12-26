/**
 * 声明式化学工具箱注册表（高内聚低耦合）：
 * - 按 4 大化学领域组织 11 个工具（去除旧版重复的量子入口，新增「核化学实验室」）；
 * - 统一声明与当前画布的联动方式、快捷键提示与图标语义，供 TopToolbar 与 CommandPalette 复用。
 */

export type ToolboxGroupId = 'reference' | 'reaction' | 'physical_quantum' | 'structure';

export type ToolboxToolId =
  | 'periodic'
  | 'encyclopedia'
  | 'ocsr'
  | 'retro'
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
  shortDesc: string;
  icon: ToolboxIconName;
  accentClass: string;
  /** 是否支持读取当前选中画布卡片 */
  canvasLinked: boolean;
}

export interface ToolboxGroupSpec {
  id: ToolboxGroupId;
  label: string;
  tools: ToolboxToolSpec[];
}

export const TOOLBOX_GROUPS: ToolboxGroupSpec[] = [
  {
    id: 'reference',
    label: '参考与识图',
    tools: [
      { id: 'periodic', label: '元素周期表', shortDesc: '118 元素 · 4 电负性 · 放入画布/核素', icon: 'Grid3X3', accentClass: 'text-sky-400', canvasLinked: true },
      { id: 'encyclopedia', label: '百科图谱', shortDesc: '56.7 万物质百科 + 50 套弯箭头机理图谱', icon: 'BookOpen', accentClass: 'text-sky-400', canvasLinked: true },
      { id: 'ocsr', label: '图片识图 (OCSR)', shortDesc: 'Smart-PNG · 免费 DECIMER · 视觉 AI', icon: 'Camera', accentClass: 'text-violet-400', canvasLinked: false },
    ],
  },
  {
    id: 'reaction',
    label: '反应与实验',
    tools: [
      { id: 'retro', label: '逆合成规划器', shortDesc: '收敛式战略断键与多步树展开', icon: 'GitBranch', accentClass: 'text-violet-400', canvasLinked: true },
      { id: 'batch', label: '批量筛选表', shortDesc: '多分子 SDF 高通量筛选 · 亚结构与 Lipinski 过滤', icon: 'FileSpreadsheet', accentClass: 'text-emerald-400', canvasLinked: false },
      { id: 'macro_lab', label: '宏观实验模拟器', shortDesc: '7 种装置 · 动力学/产气/温升', icon: 'FlaskConical', accentClass: 'text-amber-400', canvasLinked: true },
      { id: 'workbench', label: '称量与滴定', shortDesc: '配料单 · 滴定曲线写入画布', icon: 'Scale', accentClass: 'text-amber-400', canvasLinked: true },
    ],
  },
  {
    id: 'physical_quantum',
    label: '物化与量子',
    tools: [
      { id: 'phase', label: '热力学与相图', shortDesc: 'T–x/P–x · Pourbaix · VBT 晶格热力学', icon: 'TrendingUp', accentClass: 'text-amber-400', canvasLinked: true },
      { id: 'quantum', label: '量子计算器', shortDesc: 'MO/VSEPR/氢轨道/波谱/CFT', icon: 'Atom', accentClass: 'text-amber-400', canvasLinked: true },
      { id: 'nuclear', label: '核化学实验室', shortDesc: '衰变链/Bateman · Q值 · 同位素标记', icon: 'Radiation', accentClass: 'text-amber-400', canvasLinked: true },
    ],
  },
  {
    id: 'structure',
    label: '结构分析',
    tools: [
      { id: 'crystal', label: '晶体学与 XRD', shortDesc: '.cif 晶胞/超胞 · 粉末 XRD 衍射', icon: 'Hexagon', accentClass: 'text-sky-400', canvasLinked: true },
      { id: 'isomer', label: '同分异构体展开', shortDesc: '立体/互变/共振/构造异构枚举写回画布', icon: 'Shuffle', accentClass: 'text-sky-400', canvasLinked: true },
    ],
  },
];

export const ALL_TOOLBOX_TOOLS: ToolboxToolSpec[] = TOOLBOX_GROUPS.flatMap((g) => g.tools);
