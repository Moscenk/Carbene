/**
 * Carbene v0.7 统一反应执行管线与计算引擎运行时抽象（Reaction Pipeline & Engine Runtime）
 *
 * 将一阶段规则/热力学漏斗、二阶段异步 AI/量子校验（支持 AbortSignal 与耗时遥测）
 * 以及宏观实验过程快照收口至单一强类型契约，为多端（Web / Desktop / Android）提供一致调用入口。
 */

import {
  simulateMacroProcess,
  type MacroAdditionOrder,
  type MacroApparatusId,
  type MacroProcessSnapshot,
} from './macroLabEngine';
import { getChemRuntime } from './runtime/chemRuntime';
import { runStage2ReactionVerification } from './stage2Verification';
import type { CanvasNode, EngineCapabilities } from './types';
import {
  deduceUniverseSandboxReaction,
  normalizeSandboxConditions,
  type SandboxDeductionResult,
  type SandboxReactionConditions,
  type Stage2VerificationReport,
} from './universalReactionSandbox';

export interface EngineRuntimeSlot {
  id: 'chem_core' | 'reaction_t5' | 'graphedit_be' | 'gfn2_xtb' | 'openbabel' | 'macro_lab' | 'pub_export';
  name: string;
  tier: 'core' | 'standard' | 'extended' | 'optional';
  available: boolean;
  summary: string;
}

export function buildEngineRuntimeRegistry(
  capabilities: EngineCapabilities | null,
  reactionT5Ready: boolean,
  graphEditOnnxReady: boolean
): EngineRuntimeSlot[] {
  return [
    {
      id: 'chem_core',
      name: 'chem-core BE 矩阵 & 热力学内核',
      tier: 'core',
      available: true,
      summary: '内置纯 Rust/WASM 原子与电荷守恒内核',
    },
    {
      id: 'macro_lab',
      name: 'Macro Lab 宏观过程与后处理引擎',
      tier: 'core',
      available: true,
      summary: 'Eyring 动力学演化、两相分层、酸碱萃取与 ELN 规程生成',
    },
    {
      id: 'pub_export',
      name: '期刊出版级排版导出引擎',
      tier: 'core',
      available: true,
      summary: '支持 ACS 1996 / RSC / Angewandte / Nature 矢量排版',
    },
    {
      id: 'reaction_t5',
      name: 'ReactionT5v2 INT8 ONNX',
      tier: 'extended',
      available: reactionT5Ready,
      summary: reactionT5Ready ? '本地原生 Rust ONNX 推理就绪' : '未安装（可在引擎中心一键下载）',
    },
    {
      id: 'graphedit_be',
      name: 'GraphEdit-BE ONNX 图编辑扩展',
      tier: 'extended',
      available: graphEditOnnxReady,
      summary: graphEditOnnxReady ? '多轨 RRF 共识图编辑已启用' : '使用内置确定性 BE 矩阵核',
    },
    {
      id: 'gfn2_xtb',
      name: 'GFN2-xTB 量子化学校验',
      tier: 'extended',
      available: Boolean(capabilities?.xtb?.available),
      summary: capabilities?.xtb?.available ? '支持 --alpb 隐式溶剂 ΔG 仲裁与构象优化' : '未安装（自动回退 L1/NASA9）',
    },
    {
      id: 'openbabel',
      name: 'Open Babel 格式与 3D 辅助',
      tier: 'optional',
      available: Boolean(capabilities?.obabel?.available),
      summary: capabilities?.obabel?.available ? '已连接本地 obabel 可执行文件' : '未配置（使用内置 OpenChemLib）',
    },
  ];
}

export interface UnifiedPipelineOptions {
  enableStage2?: boolean;
  signal?: AbortSignal;
  apparatus?: MacroApparatusId;
  additionOrder?: MacroAdditionOrder;
  elapsedMinutes?: number;
  scaleMmol?: number;
  onStage1Complete?: (stage1: SandboxDeductionResult) => void;
}

export interface UnifiedPipelineTelemetry {
  stage1Ms: number;
  stage2Ms: number;
  totalMs: number;
  aborted: boolean;
  funnelStage: string;
}

export interface UnifiedReactionExecution {
  conditions: SandboxReactionConditions;
  deduction: SandboxDeductionResult;
  stage2Report: Stage2VerificationReport | null;
  effectiveDeltaGKjMol: number | null;
  effectiveDeltaGDaggerKjMol: number | null;
  macroSnapshot: MacroProcessSnapshot;
  telemetry: UnifiedPipelineTelemetry;
}

export async function executeUnifiedReactionPipeline(
  reactants: CanvasNode[],
  rawConditions?: Partial<SandboxReactionConditions>,
  options?: UnifiedPipelineOptions
): Promise<UnifiedReactionExecution> {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const conditions = normalizeSandboxConditions(rawConditions);

  const chemRt = getChemRuntime();
  await chemRt.warmUp();
  if (reactants.length >= 2) {
    await chemRt
      .generateGraphReactionsAsync({
        reactants: reactants.map((n) => n.graph),
        tempK: conditions.tempK,
        solvent: conditions.solvent,
        maxCandidates: 8,
      })
      .catch(() => undefined);
  }
  const stage1 = deduceUniverseSandboxReaction(reactants, conditions);
  const tStage1End = typeof performance !== 'undefined' ? performance.now() : Date.now();
  options?.onStage1Complete?.(stage1);

  let stage2Report: Stage2VerificationReport | null = stage1.stage2Report ?? null;
  let aborted = false;

  const shouldRunStage2 =
    (options?.enableStage2 ?? conditions.enableStage2Verify ?? true) && !options?.signal?.aborted;

  if (shouldRunStage2 && reactants.length >= 2) {
    try {
      const report = await runStage2ReactionVerification(
        reactants,
        stage1.newNodes,
        conditions,
        {
          mode: stage1.matched ? 'verify' : 'fallback_predict',
          enableReactionT5: Boolean(conditions.enableStage2Verify),
          enableXtbThermo: Boolean(conditions.enableStage2Verify),
          reactionModelEnabled: false,
          reactionModelInstalled: false,
          xtbAvailable: false,
        }
      );
      if (options?.signal?.aborted) {
        aborted = true;
      } else if (report) {
        stage2Report = report;
      }
    } catch {
      // Stage 2 异常时优雅保留 Stage 1 确定性结果
    }
  } else if (options?.signal?.aborted) {
    aborted = true;
  }

  const tEnd = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const mergedDeduction: SandboxDeductionResult = stage2Report
    ? { ...stage1, stage2Report }
    : stage1;

  const reacted = Boolean(mergedDeduction.matched && !mergedDeduction.stage1Blocked);
  const effectiveDeltaGKjMol = !reacted
    ? null
    : typeof stage2Report?.deltaGKjMol === 'number' && Number.isFinite(stage2Report.deltaGKjMol)
      ? stage2Report.deltaGKjMol
      : typeof mergedDeduction.deltaGKjMol === 'number' && Number.isFinite(mergedDeduction.deltaGKjMol)
        ? mergedDeduction.deltaGKjMol
        : null;

  const effectiveDeltaGDaggerKjMol = !reacted
    ? null
    : typeof mergedDeduction.deltaGDaggerKjMol === 'number' &&
        Number.isFinite(mergedDeduction.deltaGDaggerKjMol)
      ? mergedDeduction.deltaGDaggerKjMol
      : typeof stage2Report?.deltaGDaggerKjMol === 'number' &&
          Number.isFinite(stage2Report.deltaGDaggerKjMol)
        ? stage2Report.deltaGDaggerKjMol
        : null;

  const macroSnapshot = simulateMacroProcess({
    reactants,
    conditions,
    deduction: mergedDeduction,
    apparatusOverride: options?.apparatus ?? null,
    additionOrder: options?.additionOrder ?? 'simultaneous',
    scaleMmol: options?.scaleMmol ?? 10,
  });

  return {
    conditions,
    deduction: mergedDeduction,
    stage2Report,
    effectiveDeltaGKjMol,
    effectiveDeltaGDaggerKjMol,
    macroSnapshot,
    telemetry: {
      stage1Ms: Math.round((tStage1End - tStart) * 10) / 10,
      stage2Ms: Math.round((tEnd - tStage1End) * 10) / 10,
      totalMs: Math.round((tEnd - tStart) * 10) / 10,
      aborted,
      funnelStage: mergedDeduction.funnelStage ?? (reacted ? 'Stage 2C' : 'OutOfDomain'),
    },
  };
}
