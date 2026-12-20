import {
  isReactionModelReady,
  type GraphEditModelStatus,
  type KbSqliteStats,
  type OnnxSuiteStatus,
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
  key: 'kb52w' | 'xtb' | 'reaction_t5' | 'graphedit' | 'retroedit' | 'physchem' | 'spectra' | 'reactivity' | 'barrier' | 'obabel';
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
  onnxSuiteStatus?: OnnxSuiteStatus | null;
}

/**
 * 实时计算当前 Carbene 运行版本分级：
 * - 浏览器环境：恒为 `Web Demo`（chem-core WASM + 10k 精选库 + Lite 16 模型体系）
 * - 桌面端 / 移动端（Tauri）：基于「56 万条核心库容量（实测 ≥ 50 万条）」与「本地 32 模型套件」两项指标实时分级：
 *   - `Extended`：已安装 56 万条完整库 且 32/32 本地模型全满
 *   - `Standard`：已安装 56 万条完整库 且 已安装 ≥ 16/32 本地模型
 *   - `Lite`：未安装 56 万条完整库 或 本地模型 < 16/32
 */
export function computeRuntimeEdition(input: RuntimeEditionInput): RuntimeEditionInfo {
  if (!input.isDesktop) {
    return {
      id: 'web-demo',
      label: 'Web Demo',
      shortDesc: '浏览器在线版（WASM + 10k 精选库 + Lite 16 模型体系）',
      tooltip:
        'Web Demo · 浏览器纯前端在线模式\n' +
        '• 库容量：10k 精选扩展库 + 在线 OPSIN / PubChem\n' +
        '• 本地模型：GraphEdit-BE ONNX 首屏内置，对齐 Lite 16 模型体系\n' +
        '完整 56 万离线大库与 16/32 模型矩阵请使用桌面 Standard / Extended 版。',
      installedCount: 1,
      totalOptionalPacks: 32,
      packs: [],
    };
  }

  const kbCount = input.kbSqliteStats?.exists ? (input.kbSqliteStats.totalCount ?? 0) : 0;
  const hasKb56w = kbCount >= 500_000;
  const hasXtb = Boolean(input.capabilities?.xtb?.available);
  const hasReactionT5 = isReactionModelReady(input.reactionModelStatus);
  const hasGraphEdit = Boolean(input.graphEditModelStatus?.onnxReady);
  const hasObabel = Boolean(input.capabilities?.obabel?.available);
  const suiteMap = new Map((input.onnxSuiteStatus?.models ?? []).map((m) => [m.key, m.installed]));
  const hasRetroEdit = Boolean(suiteMap.get('retroedit'));
  const hasPhyschem = Boolean(suiteMap.get('physchem'));
  const hasSpectra = Boolean(suiteMap.get('spectra'));
  const hasReactivity = Boolean(suiteMap.get('reactivity'));
  const hasBarrier = Boolean(suiteMap.get('barrier'));

  const packs: RuntimeEditionPackItem[] = [
    {
      key: 'kb52w',
      label: '56 万核心离线库 + NASA9',
      installed: hasKb56w,
      detail: kbCount > 0 ? `${kbCount.toLocaleString()} 条` : '未安装',
    },
    {
      key: 'xtb',
      label: 'GFN2-xTB 量子引擎',
      installed: hasXtb,
      detail: hasXtb ? '已安装' : '未安装',
    },
    {
      key: 'graphedit',
      label: 'GraphEdit-BE',
      installed: hasGraphEdit,
      detail: hasGraphEdit ? '已安装' : '未安装',
    },
    ...(input.onnxSuiteStatus
      ? [
          {
            key: 'retroedit' as const,
            label: 'RetroEdit-BE',
            installed: hasRetroEdit,
            detail: hasRetroEdit ? '已安装' : '未安装',
          },
          {
            key: 'physchem' as const,
            label: 'Physchem-GNN',
            installed: hasPhyschem,
            detail: hasPhyschem ? '已安装' : '未安装',
          },
          {
            key: 'spectra' as const,
            label: 'Spectra-GNN',
            installed: hasSpectra,
            detail: hasSpectra ? '已安装' : '未安装',
          },
          {
            key: 'reactivity' as const,
            label: 'Reactivity-GNN',
            installed: hasReactivity,
            detail: hasReactivity ? '已安装' : '未安装',
          },
          {
            key: 'barrier' as const,
            label: 'Barrier-GNN',
            installed: hasBarrier,
            detail: hasBarrier ? '已安装' : '未安装',
          },
        ]
      : []),
    {
      key: 'reaction_t5',
      label: 'ReactionT5v2 INT8',
      installed: hasReactionT5,
      detail: hasReactionT5 ? '已安装' : '未安装',
    },
    {
      key: 'obabel',
      label: 'Open Babel',
      installed: hasObabel,
      detail: hasObabel ? '已安装' : '未安装',
    },
  ];

  const isMobile = Boolean(input.isMobile);
  const installedCount = packs.filter((p) => p.installed).length;
  const suiteInstalledCount = input.onnxSuiteStatus?.installedCount ?? 0;
  const aiModelCount =
    suiteInstalledCount > 0
      ? suiteInstalledCount
      : (hasGraphEdit ? 1 : 0) +
        (hasRetroEdit ? 1 : 0) +
        (hasPhyschem ? 1 : 0) +
        (hasReactionT5 ? 1 : 0) +
        (hasSpectra ? 1 : 0) +
        (hasReactivity ? 1 : 0) +
        (hasBarrier ? 1 : 0);

  let id: RuntimeEditionId;
  let label: RuntimeEditionInfo['label'];
  let shortDesc: string;

  if (isMobile) {
    if (hasKb56w && aiModelCount >= 32) {
      id = 'mobile-extended';
      label = 'Mobile Extended';
      shortDesc = `移动端全功能扩展（已装 ${aiModelCount}/32 模型）`;
    } else if (hasKb56w && aiModelCount >= 16) {
      id = 'mobile-standard';
      label = 'Mobile Standard';
      shortDesc = `移动端标准版（已装 ${aiModelCount}/32 模型）`;
    } else {
      id = 'mobile-lite';
      label = 'Mobile Lite';
      shortDesc = aiModelCount > 0 ? `移动端轻量版（已装 ${aiModelCount}/32 模型）` : '移动端内置核心';
    }
  } else if (hasKb56w && aiModelCount >= 32) {
    id = 'desktop-extended';
    label = 'Desktop Extended';
    shortDesc = `全功能扩展（已装 ${aiModelCount}/32 模型）`;
  } else if (hasKb56w && aiModelCount >= 16) {
    id = 'desktop-standard';
    label = 'Desktop Standard';
    shortDesc = `标准桌面版（已装 ${aiModelCount}/32 模型）`;
  } else {
    id = 'desktop-lite';
    label = 'Desktop Lite';
    shortDesc = aiModelCount > 0 ? `轻量核心版（已装 ${aiModelCount}/32 模型）` : '轻量内置核心';
  }

  const kbLabel =
    kbCount > 0
      ? `${(kbCount / 10000).toFixed(1)} 万条${hasKb56w ? '' : '（完整库需 ≥50 万条）'}`
      : '未安装（内置基础库）';
  const modelSymbol = aiModelCount >= 32 ? '✓' : aiModelCount >= 16 ? '≈' : '✗';
  const tooltip =
    `${label} · ${shortDesc}\n` +
    `${hasKb56w ? '✓' : '✗'} 库容量：${kbLabel}\n` +
    `${modelSymbol} 本地模型：${aiModelCount}/32\n` +
    '点击管理本地引擎与补充包';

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
