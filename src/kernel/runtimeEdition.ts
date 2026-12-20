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
      shortDesc: '浏览器在线版（WASM + 10k 精选库 + Lite 16 模型体系）',
      tooltip:
        'Web Demo · 浏览器纯前端在线模式\n' +
        '• 化学内核：chem-core WASM + OpenChemLib\n' +
        '• 本地 ONNX 模型：GraphEdit-BE ONNX 首屏内置，对齐 Desktop Lite 16 模型体系\n' +
        '• 物质检索：10k 精选扩展库 + 在线 OPSIN / PubChem\n' +
        '完整 56.7 万离线大库、24/32 模型矩阵与 GFN2-xTB 请使用桌面 Standard / Extended 版。',
      installedCount: 1,
      totalOptionalPacks: 32,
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
  const suiteMap = new Map((input.onnxSuiteStatus?.models ?? []).map((m) => [m.key, m.installed]));
  const hasRetroEdit = Boolean(suiteMap.get('retroedit'));
  const hasPhyschem = Boolean(suiteMap.get('physchem'));
  const hasSpectra = Boolean(suiteMap.get('spectra'));
  const hasReactivity = Boolean(suiteMap.get('reactivity'));
  const hasBarrier = Boolean(suiteMap.get('barrier'));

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
      key: 'graphedit',
      label: 'GraphEdit-BE (Lite)',
      installed: hasGraphEdit,
      detail: hasGraphEdit ? '已就绪' : '未安装',
    },
    ...(input.onnxSuiteStatus
      ? [
          {
            key: 'retroedit' as const,
            label: 'RetroEdit-BE (Std)',
            installed: hasRetroEdit,
            detail: hasRetroEdit ? '已就绪' : '未安装',
          },
          {
            key: 'physchem' as const,
            label: 'Physchem-GNN (Std)',
            installed: hasPhyschem,
            detail: hasPhyschem ? '已就绪' : '未安装',
          },
          {
            key: 'spectra' as const,
            label: 'Spectra-GNN (Ext)',
            installed: hasSpectra,
            detail: hasSpectra ? '已就绪' : '未安装',
          },
          {
            key: 'reactivity' as const,
            label: 'Reactivity-GNN (Ext)',
            installed: hasReactivity,
            detail: hasReactivity ? '已就绪' : '未安装',
          },
          {
            key: 'barrier' as const,
            label: 'Barrier-GNN (Ext)',
            installed: hasBarrier,
            detail: hasBarrier ? '已就绪' : '未安装',
          },
        ]
      : []),
    {
      key: 'reaction_t5',
      label: 'ReactionT5v2 INT8 (Ext)',
      installed: hasReactionT5,
      detail: hasReactionT5 ? '已就绪' : '未安装',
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
  const hasAnyAi = aiModelCount > 0;

  let id: RuntimeEditionId;
  let label: RuntimeEditionInfo['label'];
  let shortDesc: string;

  if (isMobile) {
    if (installedCount === 0 || (!hasKb52w && !hasXtb && aiModelCount <= 16)) {
      id = 'mobile-lite';
      label = 'Mobile Lite';
      shortDesc = aiModelCount > 0 ? `移动端轻量版（已装 ${aiModelCount} 个本地模型）` : '移动端内置核心（未装本地补充包）';
    } else if (
      (hasKb52w && (hasXtb || aiModelCount >= 25 || (!input.onnxSuiteStatus && hasAnyAi))) ||
      (!input.onnxSuiteStatus && installedCount >= 3) ||
      aiModelCount >= 25
    ) {
      id = 'mobile-extended';
      label = 'Mobile Extended';
      shortDesc = `移动端全功能扩展（已装 ${aiModelCount}/32 模型）`;
    } else {
      id = 'mobile-standard';
      label = 'Mobile Standard';
      shortDesc = `移动端标准版（已装 ${aiModelCount}/32 模型）`;
    }
  } else if (installedCount === 0 || (!hasKb52w && !hasXtb && aiModelCount <= 16)) {
    id = 'desktop-lite';
    label = 'Desktop Lite';
    shortDesc = aiModelCount > 0 ? `轻量核心版（已就绪 ${aiModelCount}/16 个 Lite 模型）` : '纯内置核心（未装本地补充包）';
  } else if (
    (hasKb52w && hasXtb && hasAnyAi) ||
    aiModelCount >= 25 ||
    (!input.onnxSuiteStatus && installedCount >= 3)
  ) {
    id = 'desktop-extended';
    label = 'Desktop Extended';
    shortDesc = `全功能扩展（已就绪 ${aiModelCount}/32 模型 · ${installedCount}/${packs.length} 核心包）`;
  } else {
    id = 'desktop-standard';
    label = 'Desktop Standard';
    shortDesc = `标准桌面版（已就绪 ${aiModelCount}/24 模型 · ${installedCount}/${packs.length} 核心包）`;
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
