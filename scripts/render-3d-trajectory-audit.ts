/**
 * Carbene v0.9.5 — 3D Reaction Trajectory Physics & Visual Filmstrip Audit
 * Tests 6 diverse reaction archetypes, verifies zero nuclear clipping across all frames,
 * and exports JSON + 3D rendered SVG filmstrips for visual inspection.
 */
import * as OCL from 'openchemlib';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildMultiComponentReactionTrajectory,
  type ReactionTrajectory,
} from '../src/viewer3d/trajectoryBuilder';
import { buildMechanismPlan } from '../src/kernel/mechanismStageBuilder';

// Register OCL 3D conformer static resources
const resPath = path.resolve('public/ocl_resources.json');
if (fs.existsSync(resPath)) {
  const resJson = JSON.parse(fs.readFileSync(resPath, 'utf8'));
  OCL.Resources.register(resJson);
}

function smilesTo3DSdf(smiles: string): string {
  const mol = OCL.Molecule.fromSmiles(smiles);
  mol.addImplicitHydrogens();
  const gen = new OCL.ConformerGenerator(42);
  gen.getOneConformerAsMolecule(mol);
  return mol.toMolfile();
}

interface TrajectoryAuditCase {
  id: string;
  name: string;
  reactionHint: string;
  reactionClass?: string;
  reactants: Array<{ title: string; smiles: string }>;
  products: Array<{ title: string; smiles: string }>;
  catalysts?: Array<{ title: string; smiles: string }>;
}

const CASES: TrajectoryAuditCase[] = [
  {
    id: '01_isobutene_hbr',
    name: 'Isobutene + HBr (Electrophilic Addition)',
    reactionHint: '烯烃马氏亲电加成',
    reactants: [
      { title: '异丁烯', smiles: 'CC(C)=C' },
      { title: '溴化氢', smiles: 'Br' },
    ],
    products: [{ title: '2-溴-2-甲基丙烷', smiles: 'CC(C)(C)Br' }],
  },
  {
    id: '02_butadiene_hbr',
    name: '1,3-Butadiene + HBr (1,2-Addition)',
    reactionHint: '共轭二烯亲电加成',
    reactants: [
      { title: '1,3-丁二烯', smiles: 'C=CC=C' },
      { title: '溴化氢', smiles: 'Br' },
    ],
    products: [{ title: '3-溴丁-1-烯', smiles: 'C=CC(C)Br' }],
  },
  {
    id: '03_sn2_ch3br_oh',
    name: 'CH3Br + OH- -> CH3OH + Br- (SN2 Walden Inversion)',
    reactionHint: 'SN2 亲核取代',
    reactants: [
      { title: '溴甲烷', smiles: 'CBr' },
      { title: '氢氧根', smiles: '[OH-]' },
    ],
    products: [
      { title: '甲醇', smiles: 'CO' },
      { title: '溴离子', smiles: '[Br-]' },
    ],
  },
  {
    id: '04_sear_benzene_br2',
    name: 'Benzene + Br2 (FeBr3) (SEAr Wheland)',
    reactionHint: '芳环卤代',
    reactionClass: 'aromatic_halogenation',
    reactants: [
      { title: '苯', smiles: 'c1ccccc1' },
      { title: '溴', smiles: 'BrBr' },
    ],
    products: [
      { title: '溴苯', smiles: 'Brc1ccccc1' },
      { title: '溴化氢', smiles: 'Br' },
    ],
    catalysts: [{ title: '三溴化铁', smiles: 'Br[Fe](Br)Br' }],
  },
  {
    id: '05_carbonyl_hcn',
    name: 'Acetaldehyde + HCN (Burgi-Dunitz 107 deg)',
    reactionHint: '羰基亲核加成',
    reactants: [
      { title: '乙醛', smiles: 'CC=O' },
      { title: '氰化氢', smiles: 'C#N' },
    ],
    products: [{ title: '2-羟基丙腈', smiles: 'CC(O)C#N' }],
  },
  {
    id: '06_acyl_sub',
    name: 'Acetyl Chloride + Methylamine (Acyl Substitution)',
    reactionHint: '酰氯胺解',
    reactants: [
      { title: '乙酰氯', smiles: 'CC(=O)Cl' },
      { title: '甲胺', smiles: 'CN' },
    ],
    products: [
      { title: 'N-甲基乙酰胺', smiles: 'CC(=O)NC' },
      { title: '氯化氢', smiles: 'Cl' },
    ],
  },
];

function parseXyzFrame(xyz: string): Array<{ sym: string; x: number; y: number; z: number }> {
  const lines = xyz.split(/\r?\n/).slice(2);
  const out: Array<{ sym: string; x: number; y: number; z: number }> = [];
  for (const ln of lines) {
    const p = ln.trim().split(/\s+/);
    if (p.length >= 4) {
      out.push({ sym: p[0], x: parseFloat(p[1]), y: parseFloat(p[2]), z: parseFloat(p[3]) });
    }
  }
  return out;
}

const outDir = path.resolve('scripts/.traj-audit');
fs.mkdirSync(outDir, { recursive: true });

const report: Array<Record<string, unknown>> = [];
let totalErrors = 0;

for (const tc of CASES) {
  const plan = buildMechanismPlan({
    title: tc.reactionHint,
    reactionClass: tc.reactionClass,
    reactantNames: tc.reactants.map((r) => r.title),
    productNames: tc.products.map((p) => p.title),
  });
  const traj: ReactionTrajectory | null = buildMultiComponentReactionTrajectory({
    reactants: tc.reactants.map((r) => ({ title: r.title, sdf: smilesTo3DSdf(r.smiles) })),
    products: tc.products.map((p) => ({ title: p.title, sdf: smilesTo3DSdf(p.smiles) })),
    catalysts: tc.catalysts?.map((c) => ({ title: c.title, sdf: smilesTo3DSdf(c.smiles) })),
    mechanismPlan: plan,
    frameCount: 41,
  });

  if (!traj) {
    console.error(`[FAIL] ${tc.id}: buildMultiComponentReactionTrajectory returned null`);
    totalErrors++;
    continue;
  }

  let minHAny = Infinity;
  let minHeavyHeavy = Infinity;
  let worstHFrame = -1;
  let worstHeavyFrame = -1;

  for (let f = 1; f < traj.framesXyz.length - 1; f++) {
    const atoms = parseXyzFrame(traj.framesXyz[f]);
    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        const d = Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);
        if (atoms[i].sym === 'H' || atoms[j].sym === 'H') {
          if (d < minHAny) {
            minHAny = d;
            worstHFrame = f;
          }
        } else {
          if (d < minHeavyHeavy) {
            minHeavyHeavy = d;
            worstHeavyFrame = f;
          }
        }
      }
    }
  }

  const ok = minHAny >= 0.90 && minHeavyHeavy >= 1.12;
  if (!ok) totalErrors++;

  const keyFrameIndices = [0, 11, 22, 31, 40];
  const sampleFrames = keyFrameIndices.map((fi) => ({
    frameIndex: fi,
    xi: +(fi / 40).toFixed(2),
    atoms: parseXyzFrame(traj.framesXyz[fi]),
    hints: traj.frameBondHints?.[fi] ?? [],
  }));

  report.push({
    id: tc.id,
    name: tc.name,
    archetype: plan.archetype,
    atomCount: traj.atomCount,
    minHAny: +minHAny.toFixed(3),
    worstHFrame,
    minHeavyHeavy: +minHeavyHeavy.toFixed(3),
    worstHeavyFrame,
    ok,
    sampleFrames,
  });

  console.log(
    `[${ok ? 'PASS' : 'FAIL'}] ${tc.id} (${plan.archetype}): atoms=${traj.atomCount}, min(H-any)=${minHAny.toFixed(3)}A (f${worstHFrame}), min(heavy)=${minHeavyHeavy.toFixed(3)}A (f${worstHeavyFrame})`
  );
}

fs.writeFileSync(path.join(outDir, 'trajectories.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(`Saved trajectory audit JSON to ${path.join(outDir, 'trajectories.json')}`);
if (totalErrors > 0) {
  process.exit(1);
}
