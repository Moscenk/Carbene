/**
 * 声明式化学工具箱注册表（高内聚低耦合）：
 * - 按 4 大化学领域组织 11 个工具（去除旧版重复的量子入口，新增「核化学与核素实验室」）；
 * - 统一声明与当前画布的联动方式、快捷键提示与图标语义，供 TopToolbar 与 CommandPalette 复用。
 */

export type ToolboxGroupId = 'reference' | 'reaction' | 'physical_nuclear' | 'micro_quantum';

export type ToolboxToolId =
  | 'periodic'
  | 'encyclopedia'
  | 'ocsr'
  | 'retro'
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
  | 'FlaskConical'
  | 'Scale'
  | 'Radiation'
  | 'TrendingUp'
  | 'Box'
  | 'GitFork'
  | 'Atom';

export interface ToolboxToolSpec {
  id: ToolboxToolId;
  label: string;
  shortDesc: string;
  icon: ToolboxIconName;
  accentClass: string;
  /** 是否支持读取当前选中画布卡片实现双向联动 */
  canvasLinked: boolean;
  /** 打开后若存在选中卡片显示的轻提示徽标 */
  linkBadge?: string;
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
      { id: 'periodic', label: '元素周期表', shortDesc: '118 元素 · 4 电负性 · 放入画布/核素', icon: 'Grid3X3', accentClass: 'text-sky-400', canvasLinked: true, linkBadge: '双向' },
      { id: 'encyclopedia', label: '百科图谱', shortDesc: '56.7 万物质百科 + 50 套弯箭头机理图谱', icon: 'BookOpen', accentClass: 'text-sky-400', canvasLinked: true, linkBadge: '联动' },
      { id: 'ocsr', label: '图片识图 (OCSR)', shortDesc: 'Smart-PNG · 免费 DECIMER · 视觉 AI', icon: 'Camera', accentClass: 'text-violet-400', canvasLinked: false },
    ],
  },
  {
    id: 'reaction',
    label: '反应与实验',
    tools: [
      { id: 'retro', label: '逆合成规划器', shortDesc: '多步断键树一键写回画布', icon: 'GitBranch', accentClass: 'text-violet-400', canvasLinked: true, linkBadge: '联动' },
      { id: 'macro_lab', label: '宏观实验模拟器', shortDesc: '7 种装置 · 动力学/产气/温升', icon: 'FlaskConical', accentClass: 'text-amber-400', canvasLinked: true, linkBadge: '联动' },
      { id: 'workbench', label: '称量与滴定', shortDesc: '配料单 · 滴定曲线写入画布', icon: 'Scale', accentClass: 'text-amber-400', canvasLinked: true, linkBadge: '双向' },
    ],
  },
  {
    id: 'physical_nuclear',
    label: '物理、材料与核化学',
    tools: [
      { id: 'nuclear', label: '核化学与核素实验室', shortDesc: '衰变链/Bateman · Q值 · 同位素标记', icon: 'Radiation', accentClass: 'text-amber-400', canvasLinked: true, linkBadge: '双向' },
      { id: 'phase', label: '热力学与相图', shortDesc: 'T–x/P–x · Pourbaix · ΔG/动力学', icon: 'TrendingUp', accentClass: 'text-amber-400', canvasLinked: true, linkBadge: '联动' },
      { id: 'crystal', label: '晶体与结构', shortDesc: '.cif 超胞 · 粉末 XRD · 写入画布', icon: 'Box', accentClass: 'text-sky-400', canvasLinked: true, linkBadge: '双向' },
    ],
  },
  {
    id: 'micro_quantum',
    label: '微观结构与量子',
    tools: [
      { id: 'isomer', label: '异构与共振', shortDesc: '立体/互变/共振枚举写回画布', icon: 'GitFork', accentClass: 'text-sky-400', canvasLinked: true, linkBadge: '双向' },
      { id: 'quantum', label: '量子计算器', shortDesc: 'MO/VSEPR/氢轨道/波谱/CFT 联动', icon: 'Atom', accentClass: 'text-amber-400', canvasLinked: true, linkBadge: '双向' },
    ],
  },
];

export const ALL_TOOLBOX_TOOLS: ToolboxToolSpec[] = TOOLBOX_GROUPS.flatMap((g) => g.tools);
