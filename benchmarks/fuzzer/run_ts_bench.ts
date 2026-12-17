/**
 * Full-stack TypeScript headless batch runner & dual-metric golden benchmark evaluator.
 *
 * Usage (bundled with esbuild --platform=node):
 *   node run_ts_bench.cjs run --in batch.jsonl --out results.jsonl
 *   node run_ts_bench.cjs golden --golden benchmarks/golden_suite.jsonl [--report report.json]
 */

import fs from 'node:fs';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';
import { Molecule } from 'openchemlib';
import { partitionCatalystsContextual } from '../../src/kernel/catalystRegistry';
import { evaluateSolventInterference } from '../../src/kernel/solventDescriptors';
import type {
  InorganicEquilibriumRequest,
  InorganicEquilibriumResult,
} from '../../src/kernel/kernelBridge';
import { analyzeGraphLocal, computeSummary } from '../../src/kernel/localKernel';
import {
  evaluateMixtureReactivityLocal,
  recommendOptimalSolvent,
} from '../../src/kernel/propertyReactivityEngine';
import { runStage2ReactionVerification } from '../../src/kernel/stage2Verification';
import {
  deduceUniverseSandboxReaction,
  type SandboxDeductionResult,
  type SandboxSolvent,
} from '../../src/kernel/universalReactionSandbox';
import type { CanvasNode, ChemGraph } from '../../src/kernel/types';

interface BenchCase {
  case_id: string;
  bucket?: string;
  expected_reacts?: boolean;
  expected_class?: string;
  expected_product_formulas?: string[];
  forbidden_product_formulas?: string[];
  delta_g_range_kj?: [number, number];
  metamorphic_group?: string;
  metamorphic_kind?: string;
  metamorphic_variant?: string;
  inputs: {
    reactants: string[];
    reactant_titles?: string[];
    solvent?: string;
    temp_k?: number;
    stoich?: string[];
  };
}

class RustEngineCliClient {
  private proc: ChildProcessWithoutNullStreams;
  private rl: readline.Interface;
  private nextId = 1;
  private pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();

  constructor(cliPath: string, kbPath?: string) {
    const cliArgs = kbPath ? ['--kb-path', kbPath] : [];
    this.proc = spawn(cliPath, cliArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.rl = readline.createInterface({ input: this.proc.stdout });
    this.rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed);
        const waiter = this.pending.get(String(msg.id));
        if (waiter) {
          this.pending.delete(String(msg.id));
          if (msg.ok) waiter.resolve(msg.result);
          else waiter.reject(new Error(String(msg.error || 'rust_cli_error')));
        }
      } catch {
        // ignore non-json noise
      }
    });
    this.proc.on('exit', () => {
      for (const [, w] of this.pending) {
        w.reject(new Error('rust_cli_exited'));
      }
      this.pending.clear();
    });
  }

  async call(cmd: string, payload: Record<string, unknown> = {}): Promise<any> {
    const id = String(this.nextId++);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const line = JSON.stringify({ id, cmd, ...payload });
      this.proc.stdin.write(line + '\n');
    });
  }

  async solveInorganic(req: InorganicEquilibriumRequest): Promise<InorganicEquilibriumResult> {
    return (await this.call('solve_inorganic_gem', { req })) as InorganicEquilibriumResult;
  }

  async close(): Promise<void> {
    try {
      await this.call('quit');
    } catch {
      // ignore
    }
    this.rl.close();
    this.proc.kill();
  }
}

function smilesToGraphNode(smi: string, id: string, title: string): CanvasNode | null {
  try {
    const mol = Molecule.fromSmiles(smi);
    mol.ensureHelperArrays(Molecule.cHelperNeighbours);
    const atoms: ChemGraph['atoms'] = [];
    for (let i = 0; i < mol.getAllAtoms(); i++) {
      atoms.push({
        id: i + 1,
        atomic_num: mol.getAtomicNo(i),
        element: mol.getAtomLabel(i),
        formal_charge: mol.getAtomCharge(i),
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: mol.getImplicitHydrogens(i),
        is_aromatic: mol.isAromaticAtom(i),
        pos_2d: [mol.getAtomX(i) * 46, mol.getAtomY(i) * 46],
        pos_3d: null,
      });
    }
    const bonds: ChemGraph['bonds'] = [];
    for (let b = 0; b < mol.getAllBonds(); b++) {
      const ord = mol.getBondOrder(b);
      bonds.push({
        id: b + 1,
        from: mol.getBondAtom(0, b) + 1,
        to: mol.getBondAtom(1, b) + 1,
        order: ord === 2 ? 2 : ord === 3 ? 3 : 1,
        stereo: 'None',
      });
    }
    const raw: ChemGraph = {
      id: `${id}-g`,
      revision: 1,
      name: title,
      atoms,
      bonds,
      overlays: {
        partial_charges: [],
        charge_source: 'GasteigerL1',
        fukui_nucleophilic: null,
        fukui_electrophilic: null,
        hbd_atoms: [],
        hba_atoms: [],
        diagnostics: [],
      },
    };
    const analyzed = analyzeGraphLocal(raw, false).graph;
    return {
      id,
      title,
      x: 0,
      y: 0,
      notes: '',
      graph: analyzed,
    };
  } catch {
    return null;
  }
}

function graphToSmilesBestEffort(g: ChemGraph): string {
  try {
    const mol = new Molecule(g.atoms.length, g.bonds.length);
    const idxMap = new Map<number, number>();
    for (const a of g.atoms) {
      const idx = mol.addAtom(a.atomic_num);
      idxMap.set(a.id, idx);
      if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
      if (a.radical_electrons) mol.setAtomRadical(idx, a.radical_electrons);
      if (a.pos_2d) mol.setAtomX(idx, a.pos_2d[0] / 46);
      if (a.pos_2d) mol.setAtomY(idx, a.pos_2d[1] / 46);
    }
    for (const b of g.bonds) {
      const f = idxMap.get(b.from);
      const t = idxMap.get(b.to);
      if (f === undefined || t === undefined) continue;
      const bi = mol.addBond(f, t);
      const bondType =
        b.order === 3
          ? Molecule.cBondTypeTriple
          : b.order === 2
            ? Molecule.cBondTypeDouble
            : b.is_aromatic
              ? Molecule.cBondTypeDelocalized
              : Molecule.cBondTypeSingle;
      mol.setBondType(bi, bondType);
    }
    mol.ensureHelperArrays(Molecule.cHelperNeighbours);
    return mol.toSmiles();
  } catch {
    try {
      return computeSummary(g).formula;
    } catch {
      return '';
    }
  }
}

function normalizeSolvent(s?: string): SandboxSolvent {
  const valid = new Set<string>([
    'neat',
    'water',
    'ccl4',
    'dcm',
    'anhydrous_thf',
    'toluene',
    'acetonitrile',
    'dmso',
    'dmf',
    'protic_alcohol',
    'liquid_nh3',
  ]);
  const raw = (s || 'neat').trim().toLowerCase();
  if (valid.has(raw)) return raw as SandboxSolvent;
  if (raw === 'o' || raw === 'h2o') return 'water';
  if (raw === 'meoh' || raw === 'etoh' || raw === 'ethanol' || raw === 'methanol') return 'protic_alcohol';
  if (raw === 'thf') return 'anhydrous_thf';
  if (raw === 'mecn' || raw === 'ch3cn') return 'acetonitrile';
  return 'neat';
}

function classifyReacted(res: SandboxDeductionResult): boolean {
  if (!res.matched) return false;
  if (res.stage1Blocked) return false;
  if (res.reactionClass === 'kinetically_blocked_gas' || res.reactionClass === 'combustion_alkane') {
    return false;
  }
  return true;
}

async function evaluateCase(c: BenchCase, rustClient: RustEngineCliClient | null = null) {
  const t0 = performance.now();
  const solvent = normalizeSolvent(c.inputs.solvent);
  const tempK = Number.isFinite(c.inputs.temp_k) ? Number(c.inputs.temp_k) : 298.15;
  const pressureAtm =
    typeof (c.inputs as { pressure_atm?: number }).pressure_atm === 'number' &&
    Number.isFinite((c.inputs as { pressure_atm?: number }).pressure_atm)
      ? Number((c.inputs as { pressure_atm?: number }).pressure_atm)
      : 1.0;
  const parseErrors: string[] = [];
  const nodes: CanvasNode[] = [];

  for (let i = 0; i < c.inputs.reactants.length; i++) {
    const smi = c.inputs.reactants[i];
    const title = c.inputs.reactant_titles?.[i] || smi;
    const node = smilesToGraphNode(smi, `${c.case_id}_r${i}`, title);
    if (!node) {
      parseErrors.push(`reactant[${i}] failed OCL SMILES parse: ${smi}`);
    } else {
      nodes.push(node);
    }
  }

  if (parseErrors.length > 0 || nodes.length === 0) {
    return {
      case_id: c.case_id,
      bucket: c.bucket ?? 'unknown',
      expected_reacts: c.expected_reacts,
      expected_class: c.expected_class,
      expected_product_formulas: c.expected_product_formulas,
      inputs: {
        reactants: c.inputs.reactants,
        reactant_titles: c.inputs.reactant_titles ?? [],
        solvent,
        temp_k: tempK,
        stoich: c.inputs.stoich ?? [],
      },
      carbene_output: {
        stage1_hit: false,
        reacted: false,
        funnel_stage: 'Stage 1',
        reaction_class: null,
        confidence_tier: 'out_of_domain',
        top1_smiles: '',
        product_smiles_list: [] as string[],
        product_titles: [] as string[],
        product_formulas: [] as string[],
        confidence: 0,
        delta_g_kj: null,
        delta_g_dagger_kj: null,
        engine_used: 'ParseError',
        summary: parseErrors.join('; '),
        safety_warning: '',
        warnings: parseErrors,
        recommended_solvent: solvent,
        stage2_status: 'error',
        stage2_summary: '',
        stage2_details: [] as string[],
        stage2_tracks: [] as string[],
        byproducts: [] as string[],
        symmetry_ok: true,
        symmetry_diff: null as string | null,
        elapsed_ms: Number((performance.now() - t0).toFixed(2)),
      },
    };
  }

  const fwd = deduceUniverseSandboxReaction(nodes, { tempK, pressureAtm, solvent });
  const mixReport = evaluateMixtureReactivityLocal(nodes, { tempK, pressureAtm, solvent });
  const solRec = recommendOptimalSolvent(nodes);

  // Order-invariance / symmetry check: reverse reactants [B, A] vs [A, B]
  let symmetryOk = true;
  let symmetryDiff: string | null = null;
  if (nodes.length >= 2) {
    const rev = deduceUniverseSandboxReaction([...nodes].reverse(), { tempK, pressureAtm, solvent });
    const fReacted = classifyReacted(fwd);
    const rReacted = classifyReacted(rev);
    if (fReacted !== rReacted || fwd.reactionClass !== rev.reactionClass) {
      symmetryOk = false;
      symmetryDiff = `fwd=(${fwd.reactionClass ?? 'none'}, reacted=${fReacted}) vs rev=(${rev.reactionClass ?? 'none'}, reacted=${rReacted})`;
    }
  }

  // Run deterministic Stage 2 offline verification (Inorganic GEM + BE graph-edit + thermodynamic estimator)
  const shouldVerifyStage2 = fwd.stage2Resolved && fwd.newNodes.length > 0;
  let stage2: Awaited<ReturnType<typeof runStage2ReactionVerification>> | null = null;
  try {
    stage2 = await runStage2ReactionVerification(
      nodes,
      fwd.newNodes,
      { tempK, pressureAtm, solvent, equiv: 1 },
      {
        mode: shouldVerifyStage2 ? 'verify' : 'fallback_predict',
        funnelStage: fwd.funnelStage,
        stage1Blocked: fwd.stage1Blocked,
        stage2Resolved: fwd.stage2Resolved,
        stage1DeltaGKjMol: fwd.deltaGKjMol,
        stage1DeltaGDaggerKjMol: fwd.deltaGDaggerKjMol,
        stage1HalfLifeLabel: fwd.halfLifeLabel,
        stage1ReactionClass: fwd.reactionClass,
        reactantCoeffs: fwd.newEdges[0]?.reactantCoeffs,
        productCoeffs: fwd.newEdges[0]?.productCoeffs,
        enableReactionT5: false,
        enableXtbThermo: false,
        solveInorganicFn: rustClient ? (req) => rustClient.solveInorganic(req) : undefined,
      }
    );
  } catch (err) {
    stage2 = {
      engine: 'Error',
      status: 'out_of_domain',
      confidenceTier: 'out_of_domain',
      deltaGKjMol: null,
      deltaGDaggerKjMol: null,
      kineticVerdict: null,
      deltaGSource: 'none',
      aiTopSmiles: null,
      aiConfidence: null,
      curvedArrowSuggestions: [],
      summary: `Stage2 exception: ${err instanceof Error ? err.message : String(err)}`,
      details: [],
    };
  }

  const reacted = classifyReacted(fwd);
  const productSmilesList = fwd.newNodes.map((n) => graphToSmilesBestEffort(n.graph)).filter(Boolean);
  const productFormulas = fwd.newNodes.map((n) => {
    try {
      return computeSummary(n.graph).formula;
    } catch {
      return '';
    }
  });
  const valenceErrorCount = fwd.newNodes.reduce((acc, n) => {
    const diags = n.graph.overlays?.diagnostics ?? [];
    return acc + diags.filter((d) => String(d.severity).toLowerCase() === 'error').length;
  }, 0);
  const catalystRoles = partitionCatalystsContextual(
    nodes.map((n) => ({ graph: n.graph, title: n.title }))
  ).map((r) => ({ index: r.index, role: r.role, entry_id: r.entryId }));
  const solventEval = evaluateSolventInterference(nodes, solvent, tempK);
  const productTitles = fwd.newNodes.map((n) => n.title);
  const top1Smiles =
    productSmilesList.length > 0
      ? productSmilesList.join('.')
      : stage2?.aiTopSmiles ?? '';

  const stage2Top = stage2?.aiCandidates?.[0];
  const confRaw = reacted
    ? (fwd.confidenceTier === 'high' ? 92.0 : 78.0)
    : stage2Top?.score ?? (stage2?.aiConfidence !== null && stage2?.aiConfidence !== undefined ? stage2.aiConfidence * 100 : 0);
  const confidence = Math.min(99.9, Math.max(0, Number(confRaw.toFixed(1))));

  const deltaG = reacted
    ? (fwd.deltaGKjMol ?? stage2?.deltaGKjMol ?? stage2Top?.deltaGKjMol ?? null)
    : (fwd.deltaGKjMol ?? null);
  const deltaGDagger = fwd.deltaGDaggerKjMol ?? stage2?.deltaGDaggerKjMol ?? null;
  const stage2Byproducts = stage2Top?.byproducts?.map((b) => `${b.coeff} ${b.formula}`) ?? [];

  return {
    case_id: c.case_id,
    bucket: c.bucket ?? 'unknown',
    expected_reacts: c.expected_reacts,
    expected_class: c.expected_class,
    expected_product_formulas: c.expected_product_formulas,
    forbidden_product_formulas: c.forbidden_product_formulas,
    delta_g_range_kj: c.delta_g_range_kj,
    metamorphic_group: c.metamorphic_group,
    metamorphic_kind: c.metamorphic_kind,
    metamorphic_variant: c.metamorphic_variant,
    inputs: {
      reactants: c.inputs.reactants,
      reactant_titles: c.inputs.reactant_titles ?? [],
      solvent,
      temp_k: tempK,
      pressure_atm: pressureAtm,
      stoich: c.inputs.stoich ?? [],
    },
    carbene_output: {
      stage1_hit: fwd.matched && !fwd.stage1Blocked,
      reacted,
      funnel_stage: fwd.funnelStage ?? (fwd.matched ? 'Stage 2' : 'OutOfDomain'),
      reaction_class: fwd.reactionClass ?? null,
      confidence_tier: fwd.confidenceTier ?? mixReport.confidenceTier,
      top1_smiles: top1Smiles,
      product_smiles_list: productSmilesList,
      product_titles: productTitles,
      product_formulas: productFormulas,
      valence_error_count: valenceErrorCount,
      catalyst_roles: catalystRoles,
      solvent_protic_quench: solventEval.proticQuench,
      solvent_warnings: solventEval.hazardWarnings,
      confidence,
      delta_g_kj: deltaG,
      delta_g_dagger_kj: deltaGDagger,
      engine_used: stage2?.participatingTracks?.join(' + ') || stage2?.engine || fwd.funnelStage || 'Layer0',
      summary: fwd.summary,
      safety_warning: fwd.safetyWarning ?? '',
      warnings: mixReport.warnings,
      recommended_solvent: solRec.solvent,
      stage2_status: stage2?.status ?? 'skipped',
      stage2_summary: stage2?.summary ?? '',
      stage2_details: stage2?.details ?? [],
      stage2_tracks: stage2?.participatingTracks ?? [],
      byproducts: stage2Byproducts,
      symmetry_ok: symmetryOk,
      symmetry_diff: symmetryDiff,
      rust_gem_connected: Boolean(rustClient),
      elapsed_ms: Number((performance.now() - t0).toFixed(2)),
    },
  };
}

function loadCases(filePath: string): BenchCase[] {
  const text = fs.readFileSync(filePath, 'utf-8');
  const out: BenchCase[] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    out.push(JSON.parse(t) as BenchCase);
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'run';

  const getArg = (flag: string): string | undefined => {
    const idx = args.indexOf(flag);
    return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
  };

  const rustCliPath = getArg('--rust-cli');
  const kbPath = getArg('--kb-path');
  let rustClient: RustEngineCliClient | null = null;
  if (rustCliPath && fs.existsSync(rustCliPath)) {
    rustClient = new RustEngineCliClient(rustCliPath, kbPath);
    try {
      await rustClient.call('ping');
    } catch {
      await rustClient.close();
      rustClient = null;
    }
  }

  try {
    if (cmd === 'run') {
      const inPath = getArg('--in');
      const outPath = getArg('--out');
      if (!inPath || !outPath) {
        console.error('Usage: run_ts_bench run --in <batch.jsonl> --out <results.jsonl> [--rust-cli <bin>] [--kb-path <db>]');
        process.exit(2);
      }
      const cases = loadCases(inPath);
      const lines: string[] = [];
      for (const c of cases) {
        const res = await evaluateCase(c, rustClient);
        lines.push(JSON.stringify(res));
      }
      fs.writeFileSync(outPath, lines.join('\n') + (lines.length ? '\n' : ''), 'utf-8');
      console.error(`run_ts_bench: evaluated ${cases.length} cases (rust_cli=${Boolean(rustClient)}) -> ${outPath}`);
      return;
    }

    if (cmd === 'golden') {
      const goldenPath = getArg('--golden') || 'benchmarks/golden_suite.jsonl';
      const reportPath = getArg('--report');
      const cases = loadCases(goldenPath);

      let posTotal = 0;
      let posPass = 0;
      let negTotal = 0;
      let negReject = 0;
      let symPass = 0;
      const failures: Array<{ case_id: string; kind: string; detail: string }> = [];

      for (const c of cases) {
        const res = await evaluateCase(c, rustClient);
        const out = res.carbene_output;
        if (out.symmetry_ok) symPass++;
        else failures.push({ case_id: c.case_id, kind: 'SYMMETRY', detail: out.symmetry_diff || 'mismatch' });

        if (c.expected_reacts === true) {
          posTotal++;
          const classOk = !c.expected_class || out.reaction_class === c.expected_class;
          const fmlSet = new Set(out.product_formulas);
          const fmlsOk = !c.expected_product_formulas || c.expected_product_formulas.every((f) => fmlSet.has(f));
          if (out.reacted && classOk && fmlsOk) {
            posPass++;
          } else {
            failures.push({
              case_id: c.case_id,
              kind: 'POSITIVE_MISS',
              detail: `reacted=${out.reacted} class=${out.reaction_class}(exp=${c.expected_class}) fmls=[${out.product_formulas.join(',')}]`,
            });
          }
        } else if (c.expected_reacts === false) {
          negTotal++;
          if (!out.reacted) {
            negReject++;
          } else {
            failures.push({
              case_id: c.case_id,
              kind: 'NEGATIVE_FALSE_POSITIVE',
              detail: `class=${out.reaction_class} title=${out.summary.slice(0, 60)}`,
            });
          }
        }
      }

      const report = {
        total: cases.length,
        rust_gem_connected: Boolean(rustClient),
        positive_total: posTotal,
        positive_passed: posPass,
        positive_recall: posTotal > 0 ? Number((posPass / posTotal).toFixed(4)) : 1.0,
        negative_total: negTotal,
        negative_rejected: negReject,
        negative_rejection_rate: negTotal > 0 ? Number((negReject / negTotal).toFixed(4)) : 1.0,
        symmetry_rate: cases.length > 0 ? Number((symPass / cases.length).toFixed(4)) : 1.0,
        failures,
      };

      if (reportPath) {
        fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
      }
      console.log(JSON.stringify(report, null, 2));
      if (failures.length > 0) {
        process.exit(1);
      }
      return;
    }

    console.error(`Unknown subcommand: ${cmd}`);
    process.exit(2);
  } finally {
    if (rustClient) {
      await rustClient.close();
    }
  }
}

void main();
