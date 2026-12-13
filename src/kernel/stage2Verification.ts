import { computeSummary } from './localKernel';
import { isTauriRuntime, parseMolfileV2000, predictReactionOffline, runXtbRefine } from './kernelBridge';
import type { CanvasNode, ChemGraph } from './types';
import type {
  SandboxNodeBlueprint,
  SandboxReactionConditions,
  Stage2CandidateEval,
  Stage2VerificationReport,
} from './universalReactionSandbox';
import { graphToSmilesWorker, smilesTo2DMolfileWorker } from '../services/oclWorkerClient';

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
    if ((a.atomic_num === 3 || a.atomic_num === 11 || a.atomic_num === 19) && a.formal_charge > 0) {
      positiveMetalIons += 1;
    }
    if (a.formal_charge < 0) {
      negativeAnions += 1;
    }
  }

  const ionPairs = Math.min(positiveMetalIons, negativeAnions);
  bondSum += ionPairs * 265;

  const summary = computeSummary(graph);
  const isGas =
    summary.formula === 'H2' ||
    summary.formula === 'CO2' ||
    summary.formula === 'CH4' ||
    summary.formula === 'NH3';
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

  const deltaHKjMol = Math.round((reactantStability - productStability) * 10) / 10;
  const gasEvolvedMoles = Math.max(0, gasProducts - gasReactants);
  const deltaSKjPerK = gasEvolvedMoles * 0.1307;
  const minusTDeltaSKjMol = Math.round(-tempK * deltaSKjPerK * 10) / 10;
  const deltaGKjMol = Math.round((deltaHKjMol + minusTDeltaSKjMol) * 10) / 10;

  return {
    deltaHKjMol,
    minusTDeltaSKjMol,
    deltaGKjMol,
    gasEvolvedMoles,
  };
}

const ATOM_SYMBOL_MAP: Record<number, string> = {
  1: 'H', 3: 'Li', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 11: 'Na',
  15: 'P', 16: 'S', 17: 'Cl', 19: 'K', 35: 'Br', 47: 'Ag', 53: 'I',
};

function countElements(graphs: ChemGraph[], coeffs?: number[]): Map<number, number> {
  const counts = new Map<number, number>();
  graphs.forEach((g, idx) => {
    const c = coeffs?.[idx] ?? 1;
    for (const a of g.atoms) {
      counts.set(a.atomic_num, (counts.get(a.atomic_num) ?? 0) + c);
      if (a.implicit_h > 0) {
        counts.set(1, (counts.get(1) ?? 0) + a.implicit_h * c);
      }
    }
  });
  return counts;
}

export function checkReactionAtomBalance(
  reactantGraphs: ChemGraph[],
  productGraphs: ChemGraph[],
  reactantCoeffs?: number[],
  productCoeffs?: number[]
): { balanced: boolean; diffText: string } {
  const rCounts = countElements(reactantGraphs, reactantCoeffs);
  const pCounts = countElements(productGraphs, productCoeffs);
  const allZ = new Set([...rCounts.keys(), ...pCounts.keys()]);
  const diffs: string[] = [];
  for (const z of Array.from(allZ).sort((a, b) => a - b)) {
    const r = rCounts.get(z) ?? 0;
    const p = pCounts.get(z) ?? 0;
    if (r !== p) {
      const sym = ATOM_SYMBOL_MAP[z] ?? `Z${z}`;
      diffs.push(`${sym}: 左${r}/右${p}`);
    }
  }
  return { balanced: diffs.length === 0, diffText: diffs.join(', ') };
}

function parseKspPrecipitationDeltaG(
  productBlueprints: SandboxNodeBlueprint[],
  tempK: number
): { isPrecipitation: boolean; deltaGKjMol: number | null; label: string } {
  const text = productBlueprints
    .map((bp) => `${bp.title} ${bp.spinLabel ?? ''} ${bp.notes}`)
    .join(' ');
  const isPrecipitation = text.includes('沉淀') || text.includes('Ksp');
  if (!isPrecipitation) {
    return { isPrecipitation: false, deltaGKjMol: null, label: '' };
  }
  // 解析如 "Ksp 1.8×10⁻¹⁰" 或 "Ksp = 1.8e-10"
  const supMap: Record<string, string> = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-',
  };
  const normText = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/g, (ch) => supMap[ch] ?? ch);
  const m = normText.match(/Ksp\s*=?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:[×x*]\s*10\^?(-?[0-9]+)|e(-?[0-9]+))/i);
  if (m) {
    const mantissa = parseFloat(m[1]);
    const exp = parseInt(m[2] ?? m[3], 10);
    const ksp = mantissa * Math.pow(10, exp);
    if (ksp > 0 && Number.isFinite(ksp)) {
      const dg = Math.round(((8.31446 * tempK * Math.log(ksp)) / 1000) * 10) / 10;
      return { isPrecipitation: true, deltaGKjMol: dg, label: `${mantissa}×10^${exp}` };
    }
  }
  return { isPrecipitation: true, deltaGKjMol: null, label: '' };
}

export interface Stage2VerifyOptions {
  mode?: 'verify' | 'fallback_predict';
  reactantCoeffs?: number[];
  productCoeffs?: number[];
  enableReactionT5: boolean;
  enableXtbThermo: boolean;
  reactionModelEnabled: boolean;
  reactionModelInstalled: boolean;
  reactionModelDir?: string;
  pythonCustomPath?: string;
  xtbAvailable: boolean;
  xtbCustomPath?: string;
  /** 可选注入预测与 SMILES 转换函数（用于单元测试与桌面端自定义后端） */
  predictFn?: (reactant: string, reagent: string, topK: number) => Promise<{ candidates: Array<{ smiles: string; score: number }>; elapsedMs: number }>;
  graphToSmilesFn?: (graph: ChemGraph) => Promise<string>;
  smilesToGraphFn?: (smiles: string, id: string) => Promise<ChemGraph | null>;
  runXtbFn?: (
    graph: ChemGraph,
    customPath?: string,
    xyzOverride?: string | null,
    solvent?: string | null
  ) => Promise<{ total_energy_hartree: number | null }>;
}

/**
 * 将沙盘溶剂选项映射为 GFN2-xTB `--alpb <solvent>` 隐式溶剂化模型标识。
 */
export function mapSandboxSolventToAlpb(
  solvent: SandboxReactionConditions['solvent'] | string | undefined
): string | null {
  if (!solvent) return null;
  const s = solvent.trim().toLowerCase();
  if (s === 'water' || s === 'aqueous') return 'water';
  if (s === 'anhydrous_thf' || s === 'thf') return 'thf';
  if (s === 'protic_alcohol' || s === 'ethanol' || s === 'etoh') return 'ethanol';
  if (s === 'methanol' || s === 'meoh') return 'methanol';
  if (s === 'dmso') return 'dmso';
  if (s === 'dmf') return 'dmf';
  if (s === 'acetonitrile' || s === 'mecn') return 'acetonitrile';
  if (s === 'dcm' || s === 'ch2cl2') return 'ch2cl2';
  if (s === 'toluene') return 'toluene';
  if (s === 'acetone') return 'acetone';
  if (s === 'liquid_nh3' || s === 'neat' || s === 'gas') return null;
  return null;
}

function solventToReagentSmiles(solvent: SandboxReactionConditions['solvent']): string {
  switch (solvent) {
    case 'water':
      return 'O';
    case 'protic_alcohol':
      return 'CCO';
    case 'liquid_nh3':
      return 'N';
    case 'anhydrous_thf':
      return 'C1CCOC1';
    case 'neat':
    default:
      return '';
  }
}

async function parseSmilesToGraphSafe(smiles: string, id: string): Promise<ChemGraph | null> {
  try {
    const mol2d = await smilesTo2DMolfileWorker(smiles);
    const [, graph] = await parseMolfileV2000(mol2d, id);
    if (!graph || graph.atoms.length === 0) return null;
    return graph;
  } catch {
    return null;
  }
}

/**
 * 顺序调用 GFN2-xTB 计算一组分子的电子能总和（顺序执行，避免 ComputeDispatcher 并发取消）。
 */
async function computeSequentialXtbSumHartree(
  graphs: ChemGraph[],
  xtbCustomPath?: string,
  coeffs?: number[],
  alpbSolvent?: string | null,
  runXtbFn?: Stage2VerifyOptions['runXtbFn']
): Promise<number | null> {
  let total = 0;
  const runner = runXtbFn ?? runXtbRefine;
  for (let i = 0; i < graphs.length; i++) {
    const g = graphs[i];
    const c = coeffs?.[i] ?? 1;
    const res = await runner(g, xtbCustomPath, null, alpbSolvent ?? null);
    if (typeof res.total_energy_hartree !== 'number') {
      return null;
    }
    total += res.total_energy_hartree * c;
  }
  return total;
}

/**
 * 二阶段校验 / AI 接管管线：
 * 1) 桌面端已启用并安装 ReactionT5v2-forward 时，独立预测 Top-3 候选产物并与一阶段规则结果交叉比对（或在一阶段 NR 时直接接管）；
 * 2) 桌面端 GFN2-xTB 可用时，顺序实算反应物与各候选产物的电子能，计算 ΔG_rxn (kJ/mol) 并进行热力学重排筛选；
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
  const mode = opts.mode ?? 'verify';
  const norm = (s: string) => s.replace(/\s+/g, '');

  let aiTopSmiles: string | null = null;
  let aiConfidence: number | null = null;
  let aiVerdict: 'verified' | 'diverged' | 'unavailable' = 'unavailable';
  const aiCandidates: Stage2CandidateEval[] = [];

  const alpbSolvent = mapSandboxSolventToAlpb(conditions.solvent);
  const canUseXtb = opts.enableXtbThermo && ((tauri && opts.xtbAvailable) || Boolean(opts.runXtbFn));

  // 预先计算反应物 GFN2-xTB 能量总和（若可用，后续多候选对比可直接复用，无需重复算反应物）
  let reactantXtbSum: number | null = null;
  if (canUseXtb && reactantNodes.length <= 4) {
    try {
      reactantXtbSum = await computeSequentialXtbSumHartree(
        reactantNodes.map((n) => n.graph),
        opts.xtbCustomPath,
        opts.reactantCoeffs,
        alpbSolvent,
        opts.runXtbFn
      );
    } catch (e) {
      details.push(`GFN2-xTB 反应物基准能量计算异常：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // --- Stage 2A: ReactionT5v2-forward 独立交叉验证 / NR 兜底预测 ---
  if (opts.enableReactionT5 && ((tauri && opts.reactionModelEnabled && opts.reactionModelInstalled) || opts.predictFn)) {
    try {
      const smilesList = await Promise.all(
        reactantNodes.map((n) => (opts.graphToSmilesFn ? opts.graphToSmilesFn(n.graph) : graphToSmilesWorker(n.graph)).catch(() => ''))
      );
      const validSmiles = smilesList.filter(Boolean);
      if (validSmiles.length > 0) {
        const substrateSmi = validSmiles[0];
        const condSolventSmi = solventToReagentSmiles(conditions.solvent);
        const reagentParts = validSmiles.slice(1);
        if (condSolventSmi && !reagentParts.includes(condSolventSmi)) {
          reagentParts.push(condSolventSmi);
        }
        const reagentSmi = reagentParts.join('.');

        const pred = opts.predictFn
          ? await opts.predictFn(substrateSmi, reagentSmi, 3)
          : await predictReactionOffline(
              substrateSmi,
              reagentSmi,
              3,
              opts.reactionModelDir,
              opts.pythonCustomPath
            );

        const mainProduct = productBlueprints[0];
        const ruleProductSmiles = mainProduct
          ? await (opts.graphToSmilesFn ? opts.graphToSmilesFn(mainProduct.graph) : graphToSmilesWorker(mainProduct.graph)).catch(() => '')
          : '';

        // 对 ReactionT5 返回的 Top-3 候选产物逐一进行 GFN2-xTB / L1 热力学 ΔG 评估
        for (let idx = 0; idx < pred.candidates.length; idx++) {
          const cand = pred.candidates[idx];
          const isRuleMatch =
            Boolean(ruleProductSmiles) && norm(ruleProductSmiles) === norm(cand.smiles);

          let candDeltaG: number | null = null;
          let candSource: 'GFN2-xTB' | 'L1-BDE-Est' = 'L1-BDE-Est';

          const candGraph = opts.smilesToGraphFn ? await opts.smilesToGraphFn(cand.smiles, `stage2-cand-${idx}`) : await parseSmilesToGraphSafe(cand.smiles, `stage2-cand-${idx}`);
          if (candGraph) {
            if (reactantXtbSum !== null && (opts.xtbAvailable || Boolean(opts.runXtbFn))) {
              try {
                const prodSum = await computeSequentialXtbSumHartree([candGraph], opts.xtbCustomPath, undefined, alpbSolvent, opts.runXtbFn);
                if (prodSum !== null) {
                  const dEKj = (prodSum - reactantXtbSum) * HARTREE_TO_KJ_MOL;
                  candDeltaG = Math.round(dEKj * 10) / 10;
                  candSource = 'GFN2-xTB';
                }
              } catch {
                // 回退至 L1
              }
            }
            if (candDeltaG === null) {
              const est = estimateReactionDeltaGLocal(
                reactantNodes.map((n) => ({ graph: n.graph, coeff: 1 })),
                [{ graph: candGraph, coeff: 1 }],
                conditions.tempK
              );
              candDeltaG = est.deltaGKjMol;
              candSource = 'L1-BDE-Est';
            }
          }

          aiCandidates.push({
            smiles: cand.smiles,
            score: cand.score,
            deltaGKjMol: candDeltaG,
            deltaGSource: candSource,
            isRuleMatch,
          });
        }

        const top = aiCandidates[0];
        if (top) {
          aiTopSmiles = top.smiles;
          aiConfidence = top.score;
          if (mode === 'fallback_predict') {
            aiVerdict = 'diverged';
            details.push(
              `规则引擎未命中时已由 ReactionT5v2 接管（耗时 ${pred.elapsedMs} ms）：Top-1 = ${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%，ΔG ≈ ${top.deltaGKjMol ?? '—'} kJ/mol [${top.deltaGSource}]）`
            );
          } else if (ruleProductSmiles && norm(ruleProductSmiles) === norm(top.smiles)) {
            aiVerdict = 'verified';
            details.push(
              `ReactionT5v2 交叉校验一致：Top-1 SMILES = ${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%，耗时 ${pred.elapsedMs} ms）`
            );
          } else {
            aiVerdict = 'diverged';
            details.push(
              `ReactionT5v2 给出不同候选主产物：${top.smiles}（置信分 ${(top.score * 100).toFixed(1)}%，ΔG ≈ ${top.deltaGKjMol ?? '—'} kJ/mol [${top.deltaGSource}]），建议结合条件比对竞争路径`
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
        ? 'ReactionT5v2 未开启或尚未下载本地权重（可在「AI 反应预测」中一键下载并开启）'
        : '当前为浏览器预览环境，ReactionT5v2 离线大模型仅在 Tauri 桌面端运行'
    );
  }

  // --- Stage 2B: GFN2-xTB 实算一阶段规则产物热力学 ΔG 筛选 ---
  let deltaGKjMol: number | null = null;
  let deltaGSource: 'GFN2-xTB' | 'L1-BDE-Est' = 'L1-BDE-Est';
  let usedXtb = false;

  if (productBlueprints.length > 0) {
    const balance = checkReactionAtomBalance(
      reactantNodes.map((n) => n.graph),
      productBlueprints.map((bp) => bp.graph),
      opts.reactantCoeffs,
      opts.productCoeffs
    );
    const ppt = parseKspPrecipitationDeltaG(productBlueprints, conditions.tempK);

    if (ppt.isPrecipitation) {
      if (ppt.deltaGKjMol !== null) {
        deltaGKjMol = ppt.deltaGKjMol;
        deltaGSource = 'L1-BDE-Est';
        details.push(
          `检测到固相沉淀生成（Ksp = ${ppt.label}）：单分子气相 GFN2-xTB 不含三维晶格能，已按沉淀溶解平衡 ΔG° = RT·ln(Ksp) 计算为 ${deltaGKjMol} kJ/mol`
        );
      } else {
        details.push('检测到固相沉淀生成：单分子气相 GFN2-xTB 不含晶格能，已跳过气相能量差');
      }
    } else if (!balance.balanced) {
      details.push(
        `左右两侧原子未完全配平（${balance.diffText}），已跳过整式 ΔE 相减，避免因省略伴随产物或计量比导致 ΔG 虚高`
      );
    } else if (
      canUseXtb &&
      reactantXtbSum !== null &&
      productBlueprints.length <= 4
    ) {
      try {
        const sumP = await computeSequentialXtbSumHartree(
          productBlueprints.map((bp) => bp.graph),
          opts.xtbCustomPath,
          opts.productCoeffs,
          alpbSolvent,
          opts.runXtbFn
        );
        if (sumP !== null) {
          const deltaEKj = (sumP - reactantXtbSum) * HARTREE_TO_KJ_MOL;
          const gasProducts = productBlueprints.filter((bp) => {
            const f = computeSummary(bp.graph).formula;
            return f === 'H2' || f === 'CO2' || f === 'CH4' || f === 'NH3';
          }).length;
          const entropyCorrection = -conditions.tempK * gasProducts * 0.1307;
          deltaGKjMol = Math.round((deltaEKj + entropyCorrection) * 10) / 10;
          deltaGSource = 'GFN2-xTB';
          usedXtb = true;
          details.push(
            `GFN2-xTB${alpbSolvent ? ` (--alpb ${alpbSolvent})` : ''} 热力学筛选完成（${conditions.tempK} K）：ΔE = ${deltaEKj.toFixed(1)} kJ/mol，估算 ΔG ≈ ${deltaGKjMol > 0 ? '+' : ''}${deltaGKjMol.toFixed(1)} kJ/mol`
          );
        }
      } catch (e) {
        details.push(
          `GFN2-xTB 热力学计算未完成，回退至 L1 估算：${e instanceof Error ? e.message : String(e)}`
        );
      }
    } else if (opts.enableXtbThermo) {
      details.push(
        tauri
          ? '未检测到本地 xtb 可执行文件，已回退至 L1 键能 + 熵变估算（可在「引擎与导出」中一键安装 GFN2-xTB）'
          : '浏览器环境使用 L1 键能 + 气体熵变快速估算 ΔG（桌面端安装 xTB 后自动切换为 GFN2-xTB 实算）'
      );
    }

    if (!usedXtb && !ppt.isPrecipitation && balance.balanced) {
      const est = estimateReactionDeltaGLocal(
        reactantNodes.map((n, i) => ({ graph: n.graph, coeff: opts.reactantCoeffs?.[i] ?? 1 })),
        productBlueprints.map((bp, i) => ({ graph: bp.graph, coeff: opts.productCoeffs?.[i] ?? 1 })),
        conditions.tempK
      );
      deltaGKjMol = est.deltaGKjMol;
      deltaGSource = 'L1-BDE-Est';
      details.push(
        `L1 热力学估算（${conditions.tempK} K）：ΔH ≈ ${est.deltaHKjMol > 0 ? '+' : ''}${est.deltaHKjMol} kJ/mol，-TΔS ≈ ${est.minusTDeltaSKjMol} kJ/mol，ΔG ≈ ${est.deltaGKjMol > 0 ? '+' : ''}${est.deltaGKjMol} kJ/mol`
      );
    }
  } else if (aiCandidates.length > 0 && aiCandidates[0].deltaGKjMol !== null) {
    deltaGKjMol = aiCandidates[0].deltaGKjMol;
    deltaGSource = aiCandidates[0].deltaGSource;
    usedXtb = deltaGSource === 'GFN2-xTB';
  }

  const thermoVerdictText =
    deltaGKjMol === null
      ? '已跳过未配平/固相整式相减（见下方原子守恒说明）'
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
    mode === 'fallback_predict'
      ? aiTopSmiles
        ? 'verified'
        : 'unavailable'
      : aiVerdict === 'diverged' || (deltaGKjMol !== null && deltaGKjMol > 15)
        ? 'diverged'
        : 'verified';

  const summary =
    mode === 'fallback_predict'
      ? aiTopSmiles
        ? `ReactionT5 + ${deltaGSource} 接管预测：Top-1 ${aiTopSmiles}（${thermoVerdictText}）`
        : '一阶段规则未命中，当前环境尚未启用本地 ReactionT5v2 权重'
      : aiVerdict === 'diverged'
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
    aiCandidates: aiCandidates.length > 0 ? aiCandidates : undefined,
    summary,
    details,
  };
}
