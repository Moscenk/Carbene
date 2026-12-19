import {
  isReactionModelReady,
  type GraphEditModelStatus,
  type KbSqliteStats,
  type ReactionModelStatus,
} from './kernelBridge';
import type { EngineCapabilities } from './types';

export type RuntimeEditionId =
  | 'web-demo'
  | 'desktop-lite'
  | 'desktop-standard'
  | 'desktop-extended'
  | 'mobile-lite'
  | 'mobile-standard'
  | 'mobile-extended';

export function isMobileRuntime(platform?: string | null): boolean {
  const p = (platform ?? '').toLowerCase();
  return p === 'android' || p === 'ios';
}

export interface RuntimeEditionPackItem {
  key: 'kb52w' | 'xtb' | 'reaction_t5' | 'graphedit' | 'obabel';
  label: string;
  installed: boolean;
  detail: string;
}

export interface RuntimeEditionInfo {
  id: RuntimeEditionId;
  label:
    | 'Web Demo'
    | 'Desktop Lite'
    | 'Desktop Standard'
    | 'Desktop Extended'
    | 'Mobile Lite'
    | 'Mobile Standard'
    | 'Mobile Extended';
  shortDesc: string;
  tooltip: string;
  installedCount: number;
  totalOptionalPacks: number;
  packs: RuntimeEditionPackItem[];
}

export interface RuntimeEditionInput {
  isDesktop: boolean;
  isMobile?: boolean;
  capabilities: EngineCapabilities | null;
  kbSqliteStats: KbSqliteStats | null;
  reactionModelStatus: ReactionModelStatus | null;
  graphEditModelStatus: GraphEditModelStatus | null;
}

/**
 * 实时计算当前 Carbene 运行版本分级：
 * - 浏览器环境：恒为 `Web Demo`（chem-core WASM + 10k 精选库 + L1/规则回退）
 * - 桌面端（Tauri）：随本地补充包安装状态实时切换：
 *   - `Desktop Lite`：0 个补充包（纯内置核心）
 *   - `Desktop Standard`：已安装部分核心补充包（如 52w 大库或 GFN2-xTB 或 AI 模型之一）
 *   - `Desktop Extended`：已安装 (52w 核心库 + GFN2-xTB) 且含至少 1 个本地 AI 模型，或总扩展包数 >= 3
 */
export function computeRuntimeEdition(input: RuntimeEditionInput): RuntimeEditionInfo {
  if (!input.isDesktop) {
    return {
      id: 'web-demo',
      label: 'Web Demo',
      shortDesc: '浏览器在线试玩（WASM + 10k 精选库 + L1 热力学）',
      tooltip:
        'Web Demo · 浏览器纯前端在线试玩模式\n' +
        '• 化学内核：chem-core WASM + OpenChemLib\n' +
        '• 物质检索：10k 精选扩展库 + 在线 OPSIN / PubChem\n' +
        '• 热力学：L1 键能估算（异构体自动标未知，不伪造 0）\n' +
        '完整 56.7 万离线大库、NASA9 无机 GEM、GFN2-xTB 与本地 AI 预测请使用桌面版。',
      installedCount: 0,
      totalOptionalPacks: 5,
      packs: [],
    };
  }

  const hasKb52w = Boolean(
    input.kbSqliteStats?.exists && (input.kbSqliteStats.totalCount ?? 0) >= 50000
  );
  const hasXtb = Boolean(input.capabilities?.xtb?.available);
  const hasReactionT5 = isReactionModelReady(input.reactionModelStatus);
  const hasGraphEdit = Boolean(input.graphEditModelStatus?.onnxReady);
  const hasObabel = Boolean(input.capabilities?.obabel?.available);

  const packs: RuntimeEditionPackItem[] = [
    {
      key: 'kb52w',
      label: '52w 核心库 + NASA9',
      installed: hasKb52w,
      detail: hasKb52w
        ? `${(input.kbSqliteStats?.totalCount ?? 0).toLocaleString()} 条`
        : '未安装',
    },
    {
      key: 'xtb',
      label: 'GFN2-xTB 量子引擎',
      installed: hasXtb,
      detail: hasXtb ? '已就绪' : '未安装',
    },
    {
      key: 'reaction_t5',
      label: 'ReactionT5v2 ONNX',
      installed: hasReactionT5,
      detail: hasReactionT5 ? '已就绪' : '未安装',
    },
    {
      key: 'graphedit',
      label: 'GraphEdit ONNX',
      installed: hasGraphEdit,
      detail: hasGraphEdit ? '已就绪' : '未安装',
    },
    {
      key: 'obabel',
      label: 'Open Babel',
      installed: hasObabel,
      detail: hasObabel ? '已就绪' : '未安装',
    },
  ];

  const isMobile = Boolean(input.isMobile);
  const installedCount = packs.filter((p) => p.installed).length;
  const hasAnyAi = hasReactionT5 || hasGraphEdit;

  let id: RuntimeEditionId;
  let label: RuntimeEditionInfo['label'];
  let shortDesc: string;

  if (isMobile) {
    if (installedCount === 0) {
      id = 'mobile-lite';
      label = 'Mobile Lite';
      shortDesc = '移动端内置核心（未装本地补充包）';
    } else if ((hasKb52w && (hasXtb || hasAnyAi)) || installedCount >= 3) {
      id = 'mobile-extended';
      label = 'Mobile Extended';
      shortDesc = `移动端全功能扩展（已装 ${installedCount}/${packs.length} 补充包）`;
    } else {
      id = 'mobile-standard';
      label = 'Mobile Standard';
      shortDesc = `移动端标准版（已装 ${installedCount}/${packs.length} 补充包）`;
    }
  } else if (installedCount === 0) {
    id = 'desktop-lite';
    label = 'Desktop Lite';
    shortDesc = '纯内置核心（未装本地补充包）';
  } else if ((hasKb52w && hasXtb && hasAnyAi) || installedCount >= 3) {
    id = 'desktop-extended';
    label = 'Desktop Extended';
    shortDesc = `全功能扩展（已装 ${installedCount}/${packs.length} 补充包）`;
  } else {
    id = 'desktop-standard';
    label = 'Desktop Standard';
    shortDesc = `标准桌面版（已装 ${installedCount}/${packs.length} 补充包）`;
  }

  const lines = packs.map((p) => `${p.installed ? '✓' : '○'} ${p.label}：${p.detail}`);
  const tooltip = `${label} · ${shortDesc}\n${lines.join('\n')}\n点击管理本地引擎与补充包`;

  return {
    id,
    label,
    shortDesc,
    tooltip,
    installedCount,
    totalOptionalPacks: packs.length,
    packs,
  };
}
