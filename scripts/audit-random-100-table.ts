/**
 * Stratified randomized multi-reactant (k = 2..10) 100-reaction audit generator.
 * Outputs a 12-column Markdown table + CSV for manual chemistry verification.
 *
 * Usage:
 *   pnpm run audit:random100 -- --seed 20261230 --out docs/audits/random100_20261230
 */

import fs from 'node:fs';
import path from 'node:path';
import { Molecule } from 'openchemlib';
import {
  auditReactionConservationWasmSync,
  ensureChemCoreWasm,
  getChemCoreWasmVersion,
  runReactionEngineV2WasmSync,
} from '../src/kernel/chemCoreWasm';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import {
  deduceUniverseSandboxReaction,
  type SandboxSolvent,
} from '../src/kernel/universalReactionSandbox';
import type { CanvasNode, ChemGraph } from '../src/kernel/types';

interface PoolEntry {
  name: string;
  formula: string;
  smiles: string;
  group: 'organic' | 'inorganic' | 'redox' | 'acid_base' | 'element' | 'gas' | 'metal_salt';
}

const CURATED_POOL: PoolEntry[] = [
  // Organic
  { name: 'Ethylene', formula: 'C2H4', smiles: 'C=C', group: 'organic' },
  { name: 'Acetylene', formula: 'C2H2', smiles: 'C#C', group: 'organic' },
  { name: 'Methane', formula: 'CH4', smiles: 'C', group: 'organic' },
  { name: 'Ethane', formula: 'C2H6', smiles: 'CC', group: 'organic' },
  { name: 'Propene', formula: 'C3H6', smiles: 'CC=C', group: 'organic' },
  { name: '1,3-Butadiene', formula: 'C4H6', smiles: 'C=CC=C', group: 'organic' },
  { name: 'Benzene', formula: 'C6H6', smiles: 'c1ccccc1', group: 'organic' },
  { name: 'Toluene', formula: 'C7H8', smiles: 'Cc1ccccc1', group: 'organic' },
  { name: 'Phenol', formula: 'C6H6O', smiles: 'Oc1ccccc1', group: 'organic' },
  { name: 'Aniline', formula: 'C6H7N', smiles: 'Nc1ccccc1', group: 'organic' },
  { name: 'Ethanol', formula: 'C2H6O', smiles: 'CCO', group: 'organic' },
  { name: 'Methanol', formula: 'CH4O', smiles: 'CO', group: 'organic' },
  { name: 'Acetic acid', formula: 'C2H4O2', smiles: 'CC(=O)O', group: 'acid_base' },
  { name: 'Formic acid', formula: 'CH2O2', smiles: 'O=CO', group: 'acid_base' },
  { name: 'Acetone', formula: 'C3H6O', smiles: 'CC(=O)C', group: 'organic' },
  { name: 'Acetaldehyde', formula: 'C2H4O', smiles: 'CC=O', group: 'organic' },
  { name: 'Formaldehyde', formula: 'CH2O', smiles: 'C=O', group: 'organic' },
  { name: 'Benzaldehyde', formula: 'C7H6O', smiles: 'O=Cc1ccccc1', group: 'organic' },
  { name: 'Acrolein', formula: 'C3H4O', smiles: 'C=CC=O', group: 'organic' },
  { name: 'Acetyl chloride', formula: 'C2H3ClO', smiles: 'CC(=O)Cl', group: 'organic' },
  { name: 'Bromoethane', formula: 'C2H5Br', smiles: 'CCBr', group: 'organic' },
  { name: 'Chloromethane', formula: 'CH3Cl', smiles: 'CCl', group: 'organic' },
  { name: 'Ethyl acetate', formula: 'C4H8O2', smiles: 'CCOC(=O)C', group: 'organic' },
  { name: 'Diethyl ether', formula: 'C4H10O', smiles: 'CCOCC', group: 'organic' },
  { name: 'Glycerol', formula: 'C3H8O3', smiles: 'OCC(O)CO', group: 'organic' },
  { name: 'Maleic anhydride', formula: 'C4H2O3', smiles: 'O=C1C=CC(=O)O1', group: 'organic' },
  { name: 'Triethylamine', formula: 'C6H15N', smiles: 'CCN(CC)CC', group: 'acid_base' },
  { name: 'Pyridine', formula: 'C5H5N', smiles: 'c1ccncc1', group: 'acid_base' },
  { name: 'Azulene', formula: 'C10H8', smiles: 'c1ccc2cccc2cc1', group: 'organic' },
  { name: 'Urea', formula: 'CH4N2O', smiles: 'NC(=O)N', group: 'organic' },
  { name: 'Acetamide', formula: 'C2H5NO', smiles: 'CC(=O)N', group: 'organic' },
  { name: 'Acetonitrile', formula: 'C2H3N', smiles: 'CC#N', group: 'organic' },
  { name: 'Glycine', formula: 'C2H5NO2', smiles: 'NCC(=O)O', group: 'organic' },
  // Acids / Bases
  { name: 'HCl', formula: 'HCl', smiles: 'Cl', group: 'acid_base' },
  { name: 'HBr', formula: 'HBr', smiles: 'Br', group: 'acid_base' },
  { name: 'H2SO4', formula: 'H2SO4', smiles: 'OS(=O)(=O)O', group: 'acid_base' },
  { name: 'HNO3', formula: 'HNO3', smiles: 'O=[N+]([O-])O', group: 'acid_base' },
  { name: 'H3PO4', formula: 'H3PO4', smiles: 'O=P(O)(O)O', group: 'acid_base' },
  { name: 'NaOH', formula: 'NaOH', smiles: '[Na+].[OH-]', group: 'acid_base' },
  { name: 'KOH', formula: 'KOH', smiles: '[K+].[OH-]', group: 'acid_base' },
  { name: 'NH3', formula: 'NH3', smiles: 'N', group: 'acid_base' },
  { name: 'Ca(OH)2', formula: 'CaH2O2', smiles: '[Ca+2].[OH-].[OH-]', group: 'acid_base' },
  { name: 'BF3', formula: 'BF3', smiles: 'FB(F)F', group: 'acid_base' },
  { name: 'AlCl3', formula: 'AlCl3', smiles: 'Cl[Al](Cl)Cl', group: 'acid_base' },
  // Redox / Oxidants / Reductants
  { name: 'H2O2', formula: 'H2O2', smiles: 'OO', group: 'redox' },
  { name: 'KMnO4', formula: 'KMnO4', smiles: '[K+].[O-][Mn](=O)(=O)=O', group: 'redox' },
  { name: 'NaBH4', formula: 'NaBH4', smiles: '[Na+].[BH4-]', group: 'redox' },
  { name: 'SO2', formula: 'SO2', smiles: 'O=S=O', group: 'redox' },
  { name: 'H2S', formula: 'H2S', smiles: 'S', group: 'redox' },
  { name: 'CO', formula: 'CO', smiles: '[C-]#[O+]', group: 'gas' },
  { name: 'CO2', formula: 'CO2', smiles: 'O=C=O', group: 'gas' },
  { name: 'NO2', formula: 'NO2', smiles: 'O=[N+]([O-])', group: 'gas' },
  { name: 'H2O', formula: 'H2O', smiles: 'O', group: 'inorganic' },
  // Elements & Gases
  { name: 'O2', formula: 'O2', smiles: 'O=O', group: 'gas' },
  { name: 'H2', formula: 'H2', smiles: '[H][H]', group: 'gas' },
  { name: 'N2', formula: 'N2', smiles: 'N#N', group: 'gas' },
  { name: 'Cl2', formula: 'Cl2', smiles: 'ClCl', group: 'element' },
  { name: 'Br2', formula: 'Br2', smiles: 'BrBr', group: 'element' },
  { name: 'I2', formula: 'I2', smiles: 'II', group: 'element' },
  { name: 'S', formula: 'S', smiles: '[S]', group: 'element' },
  { name: 'Na', formula: 'Na', smiles: '[Na]', group: 'element' },
  { name: 'Fe', formula: 'Fe', smiles: '[Fe]', group: 'element' },
  { name: 'Cu', formula: 'Cu', smiles: '[Cu]', group: 'element' },
  { name: 'Zn', formula: 'Zn', smiles: '[Zn]', group: 'element' },
  { name: 'Mg', formula: 'Mg', smiles: '[Mg]', group: 'element' },
  { name: 'Ag', formula: 'Ag', smiles: '[Ag]', group: 'element' },
  { name: 'C', formula: 'C', smiles: '[C]', group: 'element' },
  // Inorganic salts
  { name: 'NaCl', formula: 'NaCl', smiles: '[Na+].[Cl-]', group: 'metal_salt' },
  { name: 'Na2CO3', formula: 'Na2CO3', smiles: '[Na+].[Na+].[O-]C(=O)[O-]', group: 'metal_salt' },
  { name: 'NaHCO3', formula: 'NaHCO3', smiles: '[Na+].OC(=O)[O-]', group: 'metal_salt' },
  { name: 'CaCO3', formula: 'CaCO3', smiles: '[Ca+2].[O-]C(=O)[O-]', group: 'metal_salt' },
  { name: 'AgNO3', formula: 'AgNO3', smiles: '[Ag+].[O-][N+](=O)[O-]', group: 'metal_salt' },
  { name: 'CuSO4', formula: 'CuSO4', smiles: '[Cu+2].[O-]S(=O)(=O)[O-]', group: 'metal_salt' },
  { name: 'FeCl3', formula: 'FeCl3', smiles: 'Cl[Fe](Cl)Cl', group: 'metal_salt' },
  { name: 'FeSO4', formula: 'FeSO4', smiles: '[Fe+2].[O-]S(=O)(=O)[O-]', group: 'metal_salt' },
  { name: 'BaCl2', formula: 'BaCl2', smiles: '[Ba+2].[Cl-].[Cl-]', group: 'metal_salt' },
  { name: 'Na2SO4', formula: 'Na2SO4', smiles: '[Na+].[Na+].[O-]S(=O)(=O)[O-]', group: 'metal_salt' },
  { name: 'NH4Cl', formula: 'NH4Cl', smiles: '[NH4+].[Cl-]', group: 'metal_salt' },
  { name: 'NaN3', formula: 'NaN3', smiles: '[Na+].[N-]=[N+]=[N-]', group: 'metal_salt' },
  { name: 'KBr', formula: 'KBr', smiles: '[K+].[Br-]', group: 'metal_salt' },
  { name: 'KI', formula: 'KI', smiles: '[K+].[I-]', group: 'metal_salt' },
  { name: 'Na2SiO3', formula: 'Na2SiO3', smiles: '[Na+].[Na+].[O-][Si](=O)[O-]', group: 'metal_salt' },
];

const SOLVENTS = ['neat', 'water', 'toluene', 'dcm', 'acetonitrile', 'dmso', 'anhydrous_thf', 'protic_alcohol'];
const TEMPS_K = [273.15, 298.15, 323.15, 353.15, 373.15, 423.15, 473.15, 573.15, 723.15];
const EQS = ['0.5', '1', '2', '3', '5', 'excess'];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smilesToGraph(smi: string, id: string): ChemGraph | null {
  try {
    const m = Molecule.fromSmiles(smi);
    m.ensureHelperArrays(Molecule.cHelperRings);
    const atoms: ChemGraph['atoms'] = [];
    for (let i = 0; i < m.getAllAtoms(); i++) {
      atoms.push({
        id: i + 1,
        atomic_num: m.getAtomicNo(i),
        formal_charge: m.getAtomCharge(i),
        lone_pairs: 0,
        radical_electrons: m.getAtomRadical(i) ? 1 : 0,
        implicit_h: m.getImplicitHydrogens(i),
        isotope: null,
        pos_2d: [m.getAtomX(i) * 40, m.getAtomY(i) * 40],
        pos_3d: null,
      });
    }
    const bonds: ChemGraph['bonds'] = [];
    for (let i = 0; i < m.getAllBonds(); i++) {
      const order = m.getBondOrder(i);
      bonds.push({
        id: i + 1,
        from: m.getBondAtom(0, i) + 1,
        to: m.getBondAtom(1, i) + 1,
        order: (order === 3 ? 3 : order === 2 ? 2 : 1) as 1 | 2 | 3,
        stereo: 'None',
      });
    }
    return analyzeGraphLocal(
      {
        id,
        revision: 1,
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
      },
      true
    ).graph;
  } catch {
    return null;
  }
}

function csvEsc(s: unknown): string {
  const clean = String(s ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
  return `"${clean}"`;
}

function mdEsc(s: unknown): string {
  return String(s ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

function argVal(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
}

async function main() {
  const seed = Number(argVal('--seed', '20261230')) || 20261230;
  const outPrefix = argVal('--out', `docs/audits/random100_${seed}`);
  const ready = await ensureChemCoreWasm();
  if (!ready) throw new Error('WASM failed to initialize');
  const rng = mulberry32(seed);

  const validPool: Array<{ entry: PoolEntry; graph: ChemGraph }> = [];
  for (const entry of CURATED_POOL) {
    const g = smilesToGraph(entry.smiles, `pool_${entry.name}`);
    if (g && g.atoms.length > 0) {
      validPool.push({ entry, graph: g });
    }
  }

  // Stratified k counts: 45 x (k=2), 35 x (k=3..5), 20 x (k=6..10)
  const kPlan: number[] = [];
  for (let i = 0; i < 45; i++) kPlan.push(2);
  for (let i = 0; i < 35; i++) kPlan.push(3 + Math.floor(rng() * 3));
  for (let i = 0; i < 20; i++) kPlan.push(6 + Math.floor(rng() * 5));

  interface AuditRow {
    id: number;
    k: number;
    reactants: string;
    cond: string;
    verdict: string;
    products: string;
    deltaG: string;
    deltaGDagger: string;
    conservation: string;
    safety: string;
    confMs: string;
    status: string;
  }

  const rows: AuditRow[] = [];
  let hasCandidateCount = 0;
  let uiMatchedCount = 0;
  let conservedCount = 0;
  let hazardCount = 0;
  let safetyBlockedCount = 0;
  let crashCount = 0;
  let totalMs = 0;

  for (let i = 0; i < kPlan.length; i++) {
    const k = kPlan[i];
    const picked: Array<{ entry: PoolEntry; graph: ChemGraph; eq: string }> = [];
    const used = new Set<number>();
    while (picked.length < k) {
      const idx = Math.floor(rng() * validPool.length);
      if (used.has(idx)) continue;
      used.add(idx);
      const eq = EQS[Math.floor(rng() * EQS.length)];
      picked.push({ ...validPool[idx], eq });
    }
    const tempK = TEMPS_K[Math.floor(rng() * TEMPS_K.length)];
    const solvent = SOLVENTS[Math.floor(rng() * SOLVENTS.length)] as SandboxSolvent;
    const reactGraphs = picked.map((p) => p.graph);
    const canvasNodes: CanvasNode[] = picked.map((p, idx) => ({
      id: `audit_${i}_${idx}`,
      title: p.entry.name,
      x: idx * 220,
      y: 0,
      graph: p.graph,
      notes: '',
      kind: 'molecule',
      stoich_ratio: p.eq === 'excess' ? undefined : Number(p.eq),
      stoich_mode: p.eq === 'excess' ? 'excess' : 'ratio',
    })) as unknown as CanvasNode[];

    const t0 = Date.now();
    let verdict = 'no_reaction';
    let products = '-';
    let deltaG = '-';
    let deltaGDagger = '-';
    let conservation = 'N/A';
    let safety = 'none';
    let conf = 0;
    let status = 'pending';
    let uiLabel = '';

    try {
      const rep = runReactionEngineV2WasmSync({
        reactants: reactGraphs,
        tempK,
        solvent,
        maxCandidates: 5,
      });
      const uiRes = deduceUniverseSandboxReaction(canvasNodes, {
        tempK,
        solvent,
        equiv: 1.0,
        enableStage2Verify: false,
      });
      if (uiRes.matched) {
        uiMatchedCount++;
        const pFormulas = uiRes.newNodes
          .filter((n) => n.kind !== 'intermediate' && n.kind !== 'transition_state')
          .map((n) => {
            const sum = computeSummary(n.graph);
            return `${n.title}(${sum.formula})`;
          });
        uiLabel = `UI[${uiRes.reactionClass || 'ok'}]: ${uiRes.title}`;
        if (!rep?.candidates?.[0] && pFormulas.length > 0) {
          products = pFormulas.join(' + ');
        }
      } else {
        uiLabel = `UI[no]: ${uiRes.title || 'no_match'}`;
      }
      if (uiRes.safetyWarning) {
        safety = `UI_WARN: ${uiRes.safetyWarning}`;
        if (/已拦截/.test(uiRes.summary || '') || /已拦截/.test(uiRes.title || '')) {
          safetyBlockedCount++;
          status = 'defect:safety_blocked';
        }
      }
      if (!rep) {
        crashCount++;
        verdict = 'ENGINE_NULL';
        status = 'defect:null_report';
      } else {
        conf = rep.confidenceScore ?? 0;
        const top = rep.candidates?.[0];
        if (top) {
          hasCandidateCount++;
          const cand = top.candidate;
          verdict = `${cand.label || cand.kind || top.regime} | ${uiLabel}`;
          products =
            cand.productSmiles && cand.productSmiles.length > 0
              ? cand.productSmiles.join(' + ')
              : cand.productFormulas && cand.productFormulas.length > 0
                ? cand.productFormulas.join(' + ')
                : products;
          deltaG =
            cand.deltaGKjMol !== null && Number.isFinite(cand.deltaGKjMol)
              ? cand.deltaGKjMol.toFixed(1)
              : '-';
          deltaGDagger =
            cand.deltaGDaggerKjMol !== null && Number.isFinite(cand.deltaGDaggerKjMol)
              ? cand.deltaGDaggerKjMol.toFixed(1)
              : '-';
          if (top.hazard && top.hazard.severity !== 'none') {
            hazardCount++;
            safety = `${top.hazard.severity}: ${top.hazard.category}` + (safety !== 'none' ? ` | ${safety}` : '');
          } else if (cand.hazardWarning) {
            hazardCount++;
            safety = `warn: ${cand.hazardWarning}` + (safety !== 'none' ? ` | ${safety}` : '');
          }
          // Check conservation against active reacting pair first, then full pot
          const pGraphs = cand.productGraphs && cand.productGraphs.length > 0
            ? cand.productGraphs
            : cand.productGraph
              ? [cand.productGraph]
              : [];
          if (pGraphs.length > 0) {
            const pairIdx = Array.isArray(cand.reactantIndices) ? cand.reactantIndices : [];
            const activeReactants =
              pairIdx.length >= 2 && pairIdx.every((idx) => idx >= 0 && idx < reactGraphs.length)
                ? pairIdx.map((idx) => reactGraphs[idx])
                : reactGraphs;
            const rOnes = activeReactants.map(() => 1);
            const pOnes = pGraphs.map(() => 1);
            const rAllOnes = reactGraphs.map(() => 1);
            const auditPair = auditReactionConservationWasmSync(activeReactants, rOnes, pGraphs, pOnes);
            const auditAll = auditPair?.conserved
              ? auditPair
              : auditReactionConservationWasmSync(reactGraphs, rAllOnes, pGraphs, pOnes);
            if (auditPair?.conserved || auditAll?.conserved) {
              conservedCount++;
              conservation = auditPair?.conserved ? 'OK(pair)' : 'OK(all)';
            } else {
              conservation = `FAIL(${auditPair?.summary || 'diff'})`;
              if (status === 'pending') status = 'check:stoich_or_cons';
            }
          } else {
            conservation = 'NO_GRAPH';
          }
        } else {
          verdict = `${rep.lowConfidenceAbstain ? 'abstain_no_path' : 'inert_or_no_path'} | ${uiLabel}`;
          if (uiRes.matched) {
            const pGraphsUi = uiRes.newNodes
              .filter((n) => n.kind !== 'intermediate' && n.kind !== 'transition_state')
              .map((n) => n.graph);
            if (pGraphsUi.length > 0) {
              const auditUi = auditReactionConservationWasmSync(
                reactGraphs,
                reactGraphs.map(() => 1),
                pGraphsUi,
                pGraphsUi.map(() => 1)
              );
              if (auditUi?.conserved) {
                conservedCount++;
                conservation = 'OK(ui)';
              } else {
                conservation = `UI_DIFF(${auditUi?.summary || 'diff'})`;
              }
            }
          }
          if (rep.refinementReason && safety === 'none') {
            safety = rep.refinementReason.slice(0, 60);
          }
        }
      }
    } catch (e) {
      crashCount++;
      verdict = 'CRASH';
      products = e instanceof Error ? e.message.slice(0, 60) : String(e);
      status = 'defect:exception';
    }
    const elapsed = Date.now() - t0;
    totalMs += elapsed;

    rows.push({
      id: i + 1,
      k,
      reactants: picked.map((p) => `${p.entry.name}(${p.entry.formula},${p.eq})`).join(' + '),
      cond: `${tempK}K / ${solvent}`,
      verdict: verdict.length > 80 ? `${verdict.slice(0, 77)}...` : verdict,
      products: products.length > 60 ? `${products.slice(0, 57)}...` : products,
      deltaG,
      deltaGDagger,
      conservation,
      safety: safety.length > 55 ? `${safety.slice(0, 52)}...` : safety,
      confMs: `${conf.toFixed(2)} / ${elapsed}ms`,
      status,
    });
  }

  const outDir = path.dirname(path.resolve(outPrefix));
  fs.mkdirSync(outDir, { recursive: true });
  const mdPath = `${outPrefix}.md`;
  const csvPath = `${outPrefix}.csv`;

  const avgMs = (totalMs / rows.length).toFixed(1);
  const mdLines: string[] = [
    `# Carbene Randomized Multi-Reactant Audit (seed=${seed}, n=${rows.length})`,
    '',
    `- **Engine**: \`chem-core v${getChemCoreWasmVersion()}\` (pure-Rust WASM + \`deduceUniverseSandboxReaction\` UI pipeline)`,
    `- **Distribution**: 45 × k=2, 35 × k=3..5, 20 × k=6..10 (valid pool: ${validPool.length} species)`,
    `- **Summary**: rust_candidates=${hasCandidateCount}/${rows.length} | ui_matched=${uiMatchedCount}/${rows.length} | conserved=${conservedCount}/${Math.max(1, hasCandidateCount)} | hazard_warnings=${hazardCount} | safety_blocked=${safetyBlockedCount} | crashes=${crashCount} | avg_latency=${avgMs} ms | total=${totalMs} ms`,
    '',
    '| # | k | Reactants (formula, eq) | T / Solvent | Verdict | Top-1 Products | ΔG (kJ/mol) | ΔG‡ (kJ/mol) | Conservation | Safety / Note | Conf / ms | Audit |',
    '|---:|---:|---|---|---|---|---:|---:|---|---|---|---|',
  ];
  for (const r of rows) {
    mdLines.push(
      `| ${r.id} | ${r.k} | ${mdEsc(r.reactants)} | ${mdEsc(r.cond)} | ${mdEsc(r.verdict)} | ${mdEsc(r.products)} | ${r.deltaG} | ${r.deltaGDagger} | ${mdEsc(r.conservation)} | ${mdEsc(r.safety)} | ${r.confMs} | ${mdEsc(r.status)} |`
    );
  }
  fs.writeFileSync(mdPath, mdLines.join('\n') + '\n', 'utf8');

  const csvLines: string[] = [
    'id,k,reactants,cond,verdict,products,deltaG,deltaGDagger,conservation,safety,confMs,status',
    ...rows.map((r) =>
      [r.id, r.k, r.reactants, r.cond, r.verdict, r.products, r.deltaG, r.deltaGDagger, r.conservation, r.safety, r.confMs, r.status]
        .map((v) => csvEsc(String(v)))
        .join(',')
    ),
  ];
  fs.writeFileSync(csvPath, csvLines.join('\n') + '\n', 'utf8');

  console.log(
    `AUDIT_RANDOM100 seed=${seed} n=${rows.length} rust_cand=${hasCandidateCount} ui_matched=${uiMatchedCount} conserved=${conservedCount} hazards=${hazardCount} safety_blocked=${safetyBlockedCount} crashes=${crashCount} avgMs=${avgMs}`
  );
  console.log(`WROTE ${mdPath}`);
  console.log(`WROTE ${csvPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
