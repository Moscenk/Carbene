import { computeSummary } from './localKernel';
import { isTauriRuntime, predictReactionOffline, runXtbRefine } from './kernelBridge';
import type { CanvasNode, ChemGraph } from './types';
import type {
  SandboxNodeBlueprint,
  SandboxReactionConditions,
  Stage2VerificationReport,
} from './universalReactionSandbox';
import { graphToSmilesWorker } from '../services/oclWorkerClient';

const HARTREE_TO_KJ_MOL = 2625.499639;

/**
 * 常用共价键平均键解离能 BDE (kJ/mol)，用于无 GFN2-xTB 时的 L1 热力学估算回退。
 * 键能越负表示成键越稳，ΔH ≈ Σ BDE(断键) - Σ BDE(成键)。
 */
function lookupBondEnergyKj(z1: number, z2: number, order: number): number {
  const a = Math.min(z1, z2);
  const b = Math.max(z1, z2);
  const key = `${a}-${b}-${Math.round(order)}`;
  const table: Record<string, number> = {
    '1-1-1': 436, // H-H
    '1-6-1': 413, // C-H
    '1-7-1': 391, // N-H
    '1-8-1': 463, // O-H
    '1-17-1': 431, // H-Cl
    '1-35-1': 366, // H-Br
    '6-6-1': 348, // C-C
    '6-6-2': 614, // C=C
    '6-6-3': 839, // C#C
    '6-7-1': 305, // C-N
    '6-7-2': 615, // C=N
    '6-7-3': 891, // C#N
    '6-8-1': 358, // C-O
    '6-8-2': 799, // C=O
    '6-9-1': 485, // C-F
    '6-17-1': 328, // C-Cl
    '6-35-1': 276, // C-Br
    '6-53-1': 240, // C-I
    '7-8-1': 201, // N-O
    '7-8-2': 607, // N=O
    '8-8-1': 146, // O-O
    '8-8-2': 498, // O=O
  };
  if (table[key] !== undefined) return table[key];
  if (order >= 2) return 560;
  return 310;
}

/**
 * 估算单个分子图的内部键能总和 + 离子对稳定化修正（kJ/mol，越大越稳定）。
 */
function estimateGraphStabilizationKj(graph: ChemGraph): { bondSumKj: number; isGas: boolean } {
  const amap = new Map(graph.atoms.map((a) => [a.id, a]));
  let bondSum = 0;

  for (const b of graph.bonds) {
    const a1 = amap.get(b.from);
    const a2 = amap.get(b.to);
    if (!a1 || !a2) continue;
    bondSum += lookupBondEnergyKj(a1.atomic_num, a2.atomic_num, b.order);
  }

  let positiveMetalIons = 0;
  let negativeAnions = 0;
  for (const a of graph.atoms) {
    const ih = a.implicit_h || 0;
    if (ih > 0) {
      bondSum += ih * lookupBondEnergyKj(1, a.atomic_num, 1);
    }
    // 碱金属/碱土金属单质升华内聚能较低，而形成 M+ 离子对（溶剂化 + 晶格能）带来显著稳定化
    if ((a.atomic_num === 3 || a.atomic_num === 11 || a.atomic_num === 19) && a.formal_charge > 0) {
      positiveMetalIons += 1;
    }
    if (a.formal_charge < 0) {
      negativeAnions += 1;
    }
  }

  // 每形成一对 M+···X- 离子对（羧酸盐/酚盐/卤化钠）在溶剂化或晶格中的净热力学稳定化估算
  const ionPairs = Math.min(positiveMetalIons, negativeAnions);
  bondSum += ionPairs * 265;

  const summary = computeSummary(graph);
  const isGas = summary.formula === 'H2' || summary.formula === 'CO2' || summary.formula === 'CH4' || summary.formula === 'NH3';
  return { bondSumKj: bondSum, isGas };
}

/**
 * L1 确定性热力学估算器（基于平均键解离能 BDE + 气体放出熵变 -TΔS）。
 * 在 Web Demo 或桌面端未安装 xTB 时作为透明回退。
 */
export function estimateReactionDeltaGLocal(
  reactantGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  productGraphs: Array<{ graph: ChemGraph; coeff?: number }>,
  tempK = 298
): {
  deltaHKjMol: number;
  minusTDeltaSKjMol: number;
  deltaGKjMol: number;
  gasEvolvedMoles: number;
} {
  let reactantStability = 0;
  let productStability = 0;
  let gasReactants = 0;
  let gasProducts = 0;

  for (const r of reactantGraphs) {
    const c = r.coeff ?? 1;
    const st = estimateGraphStabilizationKj(r.graph);
    reactantStability += st.bondSumKj * c;
    if (st.isGas) gasReactants += c;
  }

  for (const p of productGraphs) {
    const c = p.coeff ?? 1;
    const st = estimateGraphStabilizationKj(p.graph);
    productStability += st.bondSumKj * c;
    if (st.isGas) gasProducts += c;
  }

  // ΔH = Σ BDE(断键/反应物) - Σ BDE(成键/产物)
  const deltaHKjMol = Math.round((reactantStability - productStability) * 10) / 10;
  const gasEvolvedMoles = Math.max(0, gasProducts - gasReactants);
  // 每放出 1 mol 气体（如 H2↑ / CO2↑）带来约 +130.7 J/(mol·K) 的平动熵增
  const deltaSKjPerK = gasEvolvedMoles * 0.1307;
  const minusTDeltaSKjMol = Math.round((-tempK * deltaSKjPerK) * 10) / 10;
  const deltaGKjMol = Math.round((deltaHKjMol + minusTDeltaSKjMol) * 10) / 10;

  return {
    deltaHKjMol,
    minusTDeltaSKjMol,
    deltaGKjMol,
    gasEvolvedMoles,
  };
}

export interface Stage2VerifyOptions {
  enableReactionT5: boolean;
  enableXtbThermo: boolean;
  reactionModelEnabled: boolean;
  reactionModelInstalled: boolean;
  reactionModelDir?: string;
  pythonCustomPath?: string;
  xtbAvailable: boolean;
  xtbCustomPath?: string;
}

/**
 * 二阶段校验管线：
 * 1) 桌面端已启用并安装 ReactionT5v2-forward 时，独立预测候选产物并与一阶段规则结果交叉比对；
 * 2) 桌面端 GFN2-xTB 可用时，实算反应物与产物的单点/优化电子能，计算 ΔG_rxn (kJ/mol) 热力学可行性；
 * 3) 若均不可用（如浏览器 Web Demo），自动透明回退到 L1 BDE + 熵变热力学估算并标明来源。
 */
export async function runStage2ReactionVerification(
  reactantNodes: CanvasNode[],
  productBlueprints: SandboxNodeBlueprint[],
  conditions: SandboxReactionConditions,
  opts: Stage2VerifyOptions
): Promise<Stage2VerificationReport> {
  const details: string[] = [];
  const tauri = isTauriRuntime();

  let aiTopSmiles: string | null = null;
  let aiConfidence: number | null = null;
  let aiVerdict: 'verified' | 'diverged' | 'unavailable' = 'unavailable';

  // --- Stage 2A: ReactionT5v2-forward 独立交叉验证 ---
  if (opts.enableReactionT5 && tauri && opts.reactionModelEnabled && opts.reactionModelInstalled) {
    try {
      const smilesList = await Promise.all(
        reactantNodes.map((n) => graphToSmilesWorker(n.graph).catch(() => ''))
      );
      const validSmiles = smilesList.filter(Boolean);
      if (validSmiles.length > 0) {
        const substrateSmi = validSmiles[0];
        const reagentSmi = validSmiles.slice(1).join('.');
        const pred = await predictReactionOffline(
          substrateSmi,
          reagentSmi,
          3,
          opts.reactionModelDir,
          opts.pythonCustomPath
        );
        const top = pred.candidates[0];
        if (top) {
          aiTopSmiles = top.smiles;
          aiConfidence = top.score;
          const mainProduct = productBlueprints[0];
          const ruleProductSmiles = mainProduct
            ? await graphToSmilesWorker(mainProduct.graph).catch(() => '')
            : '';
          const norm = (s: string) => s.replace(/\s+/g, '');
          if (ruleProductSmiles && norm(ruleProductSmiles) === norm(top.smiles)) {
            aiVerdict = 'verified';
            details.push(
              `ReactionT5v2 交叉校验一致：Top-1 SMILES = ${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%，耗时 ${pred.elapsedMs} ms）`
            );
          } else {
            aiVerdict = 'diverged';
            details.push(
              `ReactionT5v2 给出不同候选主产物：${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%），建议结合条件比对副反应/竞争路径`
            );
          }
        }
      }
    } catch (e) {
      details.push(`ReactionT5v2 校验跳过：${e instanceof Error ? e.message : String(e)}`);
    }
  } else if (opts.enableReactionT5) {
    details.push(
      tauri
        ? 'ReactionT5v2 未开启或尚未下载本地权重（可在「AI 反应预测」中按需开启以启用二阶段 AI 交叉校验）'
        : '当前为浏览器预览环境，ReactionT5v2 离线大模型仅在 Tauri 桌面端运行'
    );
  }

  // --- Stage 2B: GFN2-xTB 实算热力学 ΔG 筛选 ---
  let deltaGKjMol: number | null = null;
  let deltaGSource: 'GFN2-xTB' | 'L1-BDE-Est' = 'L1-BDE-Est';
  let usedXtb = false;

  if (opts.enableXtbThermo && tauri && opts.xtbAvailable && reactantNodes.length <= 4 && productBlueprints.length <= 4) {
    try {
      const rResults = await Promise.all(
        reactantNodes.map((n) => runXtbRefine(n.graph, opts.xtbCustomPath))
      );
      const pResults = await Promise.all(
        productBlueprints.map((bp) => runXtbRefine(bp.graph, opts.xtbCustomPath))
      );
      const rAllOk = rResults.every((r) => typeof r.total_energy_hartree === 'number');
      const pAllOk = pResults.every((p) => typeof p.total_energy_hartree === 'number');
      if (rAllOk && pAllOk) {
        const sumR = rResults.reduce((acc, r) => acc + (r.total_energy_hartree ?? 0), 0);
        const sumP = pResults.reduce((acc, p) => acc + (p.total_energy_hartree ?? 0), 0);
        const deltaEKj = (sumP - sumR) * HARTREE_TO_KJ_MOL;
        const gasProducts = productBlueprints.filter((bp) => {
          const f = computeSummary(bp.graph).formula;
          return f === 'H2' || f === 'CO2' || f === 'CH4' || f === 'NH3';
        }).length;
        const entropyCorrection = -conditions.tempK * gasProducts * 0.1307;
        deltaGKjMol = Math.round((deltaEKj + entropyCorrection) * 10) / 10;
        deltaGSource = 'GFN2-xTB';
        usedXtb = true;
        details.push(
          `GFN2-xTB 热力学筛选完成（${conditions.tempK} K）：ΔE = ${deltaEKj.toFixed(1)} kJ/mol，估算 ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol.toFixed(1)} kJ/mol`
        );
      }
    } catch (e) {
      details.push(`GFN2-xTB 热力学计算未完成，回退至 L1 估算：${e instanceof Error ? e.message : String(e)}`);
    }
  } else if (opts.enableXtbThermo) {
    details.push(
      tauri
        ? '未检测到本地 xtb 可执行文件，已回退至 L1 键能 + 熵变热力学估算'
        : '浏览器环境使用 L1 键能 + 气体熵变快速估算 ΔG（桌面端安装 xtb 后自动切换为 GFN2-xTB 实算）'
    );
  }

  // --- 回退：L1 BDE + 气体熵变热力学估算 ---
  if (!usedXtb) {
    const est = estimateReactionDeltaGLocal(
      reactantNodes.map((n) => ({ graph: n.graph, coeff: 1 })),
      productBlueprints.map((bp) => ({ graph: bp.graph, coeff: 1 })),
      conditions.tempK
    );
    deltaGKjMol = est.deltaGKjMol;
    deltaGSource = 'L1-BDE-Est';
    details.push(
      `L1 热力学估算（${conditions.tempK} K）：ΔH ≈ ${est.deltaHKjMol > 0 ? '+' : ''}${est.deltaHKjMol} kJ/mol，-TΔS ≈ ${est.minusTDeltaSKjMol} kJ/mol，ΔG ≈ ${est.deltaGKjMol > 0 ? '+' : ''}${est.deltaGKjMol} kJ/mol`
    );
  }

  const thermoVerdictText =
    deltaGKjMol === null
      ? '热力学未评估'
      : deltaGKjMol < -10
        ? `热力学自发有利（ΔG ≈ ${deltaGKjMol} kJ/mol，${deltaGSource}）`
        : deltaGKjMol <= 15
          ? `近热力学平衡区间（ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol} kJ/mol，${deltaGSource}），受当量与平衡移动控制`
          : `热力学不利（ΔG ≈ +${deltaGKjMol} kJ/mol，${deltaGSource}），需外加驱动力或存在更有利副路径`;

  const engine: Stage2VerificationReport['engine'] =
    aiVerdict !== 'unavailable' && usedXtb
      ? 'hybrid'
      : aiVerdict !== 'unavailable'
        ? 'reactiont5'
        : usedXtb
          ? 'xtb_delta_g'
          : 'local_thermo_est';

  const status: Stage2VerificationReport['status'] =
    aiVerdict === 'diverged' || (deltaGKjMol !== null && deltaGKjMol > 15)
      ? 'diverged'
      : 'verified';

  const summary =
    aiVerdict === 'diverged'
      ? `二阶段交叉校验发现分歧：ReactionT5 建议 ${aiTopSmiles}；${thermoVerdictText}`
      : aiVerdict === 'verified'
        ? `二阶段校验通过（ReactionT5 一致 + ${thermoVerdictText}）`
        : `二阶段热力学校验：${thermoVerdictText}`;

  return {
    engine,
    status,
    deltaGKjMol,
    deltaGSource,
    aiTopSmiles,
    aiConfidence,
    summary,
    details,
  };
}
