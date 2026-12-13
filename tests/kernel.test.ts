import fs from 'node:fs';
import path from 'node:path';
import { Molecule } from 'openchemlib';
import {
  analyzeGraphLocal,
  applyCurvedArrowsLocal,
  elementByNum,
  ELEMENTS,
} from '../src/kernel/localKernel';
import {
  sanitizeChemGraphStereoLocal,
  sanitizeGraphWithOclMolecule,
} from '../src/kernel/chemSanitizer';
import { auditMoleculeBadgeCollisions } from '../src/editor2d/labelCollisionResolver';
import { computeCageLayoutCoords } from '../src/editor2d/cageLayoutTemplates';
import {
  CANVAS_CARD_H,
  CANVAS_CARD_W,
  computeReactionCanvasLayout,
} from '../src/canvas/canvasAutoLayout';
import { MECHANISM_VISUAL_ATLAS } from '../src/kernel/mechanismVisualAtlas';
import {
  buildPresetGraph,
  deduceUniverseSandboxReaction,
  QUICK_SUBSTANCE_PRESETS,
} from '../src/kernel/universalReactionSandbox';
import { patchSdfWithCoords3D, sdfToAllAtomXyz } from '../src/viewer3d/trajectoryBuilder';
import { splitThinkTags } from '../src/kernel/thinkTags';
import {
  exportAcsSvgLocal,
  extractSmartSvgMetadata,
  exportLatexChemfigLocal,
  embedSmartPngLocal,
  extractSmartPngLocal,
  recomputeStoichDagLocal,
} from '../src/kernel/dagAndExport';
import {
  clipBondEndpoints,
  computeAtomLabelLayout,
  fukuiToHeatmapColor,
} from '../src/editor2d/geometry';
import { MECHANISM_PRESETS } from '../src/kernel/mechanismPresets';
import { solveHuckelMO } from '../src/kernel/quantumEngine';
import {
  computeCftAnalysis,
  METAL_IONS,
  SPECTROCHEMICAL_LIGANDS,
} from '../src/kernel/inorganicCftEngine';
import { predictSpectroscopy } from '../src/kernel/spectroscopyEngine';
import { simulateReactionSandbox } from '../src/kernel/reactionSandbox';
import {
  analyzeReactionEdge,
  applyReactionTransformOnGraph,
  REACTION_KNOWLEDGE_BASE,
} from '../src/kernel/reactionKnowledgeBase';
import {
  BUILTIN_SUBSTANCES,
  getAllSubstances,
  registerSubstancePack,
} from '../src/kernel/substanceEncyclopedia';
import {
  getAllStructureTemplates,
  registerTemplatePack,
  STRUCTURE_TEMPLATES,
} from '../src/kernel/templateLibrary';
import {
  getAllReactionKbEntries,
  registerReactionKbPack,
} from '../src/kernel/reactionKnowledgeBase';
import {
  buildNucleicFromSequence,
  buildPeptideFromSequence,
} from '../src/kernel/biopolymerEngine';
import {
  generateOfflineIupacName,
  parseSimpleIupacOffline,
} from '../src/kernel/iupacEngine';
import {
  buildHuckelMoCube,
  exportGaussianInput,
  exportOrcaInput,
} from '../src/viewer3d/orbitalVolumetric';
import type { CanvasDocument, ChemGraph } from '../src/kernel/types';

const results: Array<{ name: string; ok: boolean; detail: string }> = [];
function check(name: string, fn: () => string) {
  try {
    results.push({ name, ok: true, detail: fn() });
  } catch (e) {
    results.push({ name, ok: false, detail: (e as Error).message });
  }
}

const emptyOverlays = () => ({
  partial_charges: [],
  charge_source: 'GasteigerL1' as const,
  fukui_nucleophilic: null,
  fukui_electrophilic: null,
  hbd_atoms: [],
  hba_atoms: [],
  diagnostics: [],
});

const mkGraph = (
  id: string,
  atoms: Array<[number, number, number?, number?]>,
  bonds: Array<[number, number, number]>
): ChemGraph => {
  const g: ChemGraph = {
    id,
    revision: 1,
    atoms: atoms.map(([aid, an, x, y], i) => ({
      id: aid,
      atomic_num: an,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: [
        x ?? 300 + (i % 5) * 64,
        y ?? 240 + Math.floor(i / 5) * 64,
      ] as [number, number],
      pos_3d: null,
    })),
    bonds: bonds.map(([f, t, o], i) => ({
      id: i + 1,
      from: f,
      to: t,
      order: o,
      stereo: 'None' as const,
    })),
    overlays: emptyOverlays(),
  };
  return analyzeGraphLocal(g, true).graph;
};

// ===== 1. Mechanism presets & BE-matrix electron conservation =====
for (const p of MECHANISM_PRESETS) {
  check(`机理预设 ${p.id}`, () => {
    if (!p.suggestedArrows.length) {
      return `formula=${analyzeGraphLocal(p.graph, true).summary.formula}`;
    }
    const r = applyCurvedArrowsLocal(p.graph, p.suggestedArrows);
    return `broken=${r.bonds_broken} formed=${r.bonds_formed} e=${r.total_electrons_moved} prod=${r.summary.formula}`;
  });
}

check('非法弯箭头（超量电子/奇数鱼钩残留）严格拒绝', () => {
  const cl2 = MECHANISM_PRESETS.find((p) => p.id === 'cl2-homolysis')!.graph;
  let rejected = 0;
  try {
    applyCurvedArrowsLocal(cl2, [{ electrons: 1, source: { Bond: 1 }, target: { Atom: 1 } }]);
  } catch {
    rejected += 1;
  }
  try {
    applyCurvedArrowsLocal(cl2, []);
  } catch {
    rejected += 1;
  }
  if (rejected !== 2) throw new Error(`Expected 2 rejections, got ${rejected}`);
  return '2/2 invalid curved-arrow specs rejected';
});

// ===== 2. All 118 IUPAC elements coverage =====
check('完整 118 号元素周期表在 TS 内核中零碳回退', () => {
  if (ELEMENTS.length !== 118) throw new Error(`Expected 118 elements, got ${ELEMENTS.length}`);
  for (let z = 1; z <= 118; z++) {
    const e = elementByNum(z);
    if (e.atomic_num !== z) throw new Error(`Element Z=${z} fell back to ${e.symbol}`);
  }
  return `118/118 elements verified (H..Og)`;
});

// ===== 3. Textbook 2D Heteroatom Rendering & Bond Clipping =====
check('2D 教材规范：碳链内仲胺 CH3-NH-CH3 峰顶 N 的 H 垂直堆叠于上方', () => {
  // Peak V-shape: C(100,140) - N(155,108) - C(210,140) -> bonds go downward -> H stacks TOP
  const dma = mkGraph(
    'dma-peak',
    [
      [1, 6, 100, 140],
      [2, 7, 155, 108],
      [3, 6, 210, 140],
    ],
    [
      [1, 2, 1],
      [2, 3, 1],
    ]
  );
  const nAtom = dma.atoms.find((a) => a.id === 2)!;
  const layout = computeAtomLabelLayout(
    nAtom,
    [
      [100, 140],
      [210, 140],
    ],
    [1, 1]
  );
  if (!layout.visible || layout.symbol !== 'N' || layout.hPlacement !== 'top') {
    throw new Error(`Expected N with hPlacement=top, got ${JSON.stringify(layout)}`);
  }
  const svg = exportAcsSvgLocal(dma);
  if (svg.includes('>NH</text>') || !svg.includes('>N</text>') || !svg.includes('>H</text>')) {
    throw new Error('ACS SVG must stack H separately instead of horizontal NH');
  }
  return `symbol=${layout.symbol}, hPlacement=${layout.hPlacement} (peak -> top)`;
});

check('2D 教材规范：碳链内仲胺谷底 N 的 H 垂直堆叠于下方', () => {
  // Trough V-shape: C(100,108) - N(155,140) - C(210,108) -> bonds go upward -> H stacks BOTTOM
  const dma = mkGraph(
    'dma-trough',
    [
      [1, 6, 100, 108],
      [2, 7, 155, 140],
      [3, 6, 210, 108],
    ],
    [
      [1, 2, 1],
      [2, 3, 1],
    ]
  );
  const nAtom = dma.atoms.find((a) => a.id === 2)!;
  const layout = computeAtomLabelLayout(
    nAtom,
    [
      [100, 108],
      [210, 108],
    ],
    [1, 1]
  );
  if (layout.hPlacement !== 'bottom') {
    throw new Error(`Expected hPlacement=bottom, got ${layout.hPlacement}`);
  }
  return `symbol=${layout.symbol}, hPlacement=${layout.hPlacement} (trough -> bottom)`;
});

check('2D 教材规范：端基 HO– 与 –NH2 左右翻转 + 精确键裁剪', () => {
  const g = mkGraph(
    'aminoethanol',
    [
      [1, 8, 100, 100],
      [2, 6, 164, 100],
      [3, 6, 228, 100],
      [4, 7, 292, 100],
    ],
    [
      [1, 2, 1],
      [2, 3, 1],
      [3, 4, 1],
    ]
  );
  const oLayout = computeAtomLabelLayout(g.atoms[0], [[164, 100]], [1]);
  const cLayout = computeAtomLabelLayout(g.atoms[1], [[100, 100], [228, 100]], [1, 1]);
  const nLayout = computeAtomLabelLayout(g.atoms[3], [[228, 100]], [1]);
  if (oLayout.hPlacement !== 'left' || nLayout.hPlacement !== 'right' || cLayout.visible) {
    throw new Error(`Unexpected terminal layouts: O=${oLayout.hPlacement}, N=${nLayout.hPlacement}, C=${cLayout.visible}`);
  }
  const clipped = clipBondEndpoints(100, 100, 164, 100, oLayout, cLayout);
  if (clipped.x1 <= 105 || clipped.x2 !== 164) {
    throw new Error(`Bond clipping mismatch: x1=${clipped.x1}, x2=${clipped.x2}`);
  }
  return `HO-(left), -NH2(right), O-C clipped at x1=${clipped.x1.toFixed(1)} -> x2=${clipped.x2}`;
});

check('2D 教材规范：累积二烯 (=C=) 中心碳显式标出 C', () => {
  const allene = mkGraph(
    'allene',
    [
      [1, 6, 100, 100],
      [2, 6, 164, 100],
      [3, 6, 228, 100],
    ],
    [
      [1, 2, 2],
      [2, 3, 2],
    ]
  );
  const centerLayout = computeAtomLabelLayout(allene.atoms[1], [[100, 100], [228, 100]], [2, 2]);
  if (!centerLayout.visible || centerLayout.symbol !== 'C') {
    throw new Error(`Expected visible allene center C, got ${JSON.stringify(centerLayout)}`);
  }
  return 'Allene =C= central carbon explicitly rendered';
});

// ===== 4. Hückel MO =====
check('Hückel 苯离域能 = 2.00 β & 孤立丙酮 C=O 离域能 = 0.00 β', () => {
  const bz = mkGraph('bz', [[1,6],[2,6],[3,6],[4,6],[5,6],[6,6]], [[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,6,2],[6,1,1]]);
  const ace = mkGraph('ace', [[1,6],[2,6],[3,6],[4,8]], [[1,2,1],[2,3,1],[2,4,2]]);
  const rBz = solveHuckelMO(bz)!;
  const rAce = solveHuckelMO(ace)!;
  if (Math.abs(rBz.delocalizationEnergyBeta - 2.0) > 0.02 || Math.abs(rAce.delocalizationEnergyBeta) > 0.01) {
    throw new Error(`bz=${rBz.delocalizationEnergyBeta}, ace=${rAce.delocalizationEnergyBeta}`);
  }
  return `benzene=${rBz.delocalizationEnergyBeta.toFixed(3)}β, acetone=${rAce.delocalizationEnergyBeta.toFixed(4)}β`;
});

// ===== 5. Spectroscopy (WL symmetry merging + NMR curve) =====
check('波谱对称归并：苯 ¹H NMR 归并为 6H 单峰 s，¹³C 归并为 1 组 6×C', () => {
  const bz = mkGraph('bz', [[1,6],[2,6],[3,6],[4,6],[5,6],[6,6]], [[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,6,2],[6,1,1]]);
  const s = predictSpectroscopy(bz);
  if (s.hnmr.length !== 1 || s.hnmr[0].protons !== 6 || s.hnmr[0].multiplicity !== 's') {
    throw new Error(`Expected 1 signal (6H, s), got ${JSON.stringify(s.hnmr)}`);
  }
  if (s.cnmr.length !== 1 || s.cnmr[0].equivalentCount !== 6) {
    throw new Error(`Expected 1 13C signal (6xC), got ${JSON.stringify(s.cnmr)}`);
  }
  if (s.hnmrCurve.length < 200) throw new Error('hnmrCurve too coarse');
  return `1H: ${s.hnmr[0].shiftPpm} ppm (6H, s) | 13C: ${s.cnmr[0].shiftPpm} ppm (6×C)`;
});

check('波谱对称归并：丙酮 CH3COCH3 归并为 6H 单峰，乙醇保持 t(3H)+q(2H)+s(1H)', () => {
  const ace = mkGraph('ace', [[1,6],[2,6],[3,6],[4,8]], [[1,2,1],[2,3,1],[2,4,2]]);
  const sAce = predictSpectroscopy(ace);
  if (sAce.hnmr.length !== 1 || sAce.hnmr[0].protons !== 6 || sAce.hnmr[0].multiplicity !== 's') {
    throw new Error(`Acetone failed: ${JSON.stringify(sAce.hnmr)}`);
  }
  const etoh = mkGraph('etoh', [[1,6],[2,6],[3,8]], [[1,2,1],[2,3,1]]);
  const sEt = predictSpectroscopy(etoh);
  if (sEt.hnmr.length !== 3 || !sEt.hnmr.some((x) => x.multiplicity === 'q' && x.protons === 2) || !sEt.hnmr.some((x) => x.multiplicity === 't' && x.protons === 3)) {
    throw new Error(`Ethanol failed: ${JSON.stringify(sEt.hnmr)}`);
  }
  return `Acetone 6H(s) & Ethanol q(2H)/s(1H)/t(3H) OK`;
});

check('波谱边界：苯乙炔端炔 3300 cm⁻¹ + 显式氢丙二酸 COOH 检出', () => {
  const pha = mkGraph(
    'pha',
    [[1,6],[2,6],[3,6],[4,6],[5,6],[6,6],[7,6],[8,6]],
    [[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,6,2],[6,1,1],[1,7,1],[7,8,3]]
  );
  const sPha = predictSpectroscopy(pha);
  if (!sPha.ir.peaks.some((p) => p.wavenumber === 3300)) throw new Error('Missing 3300 alkyne C-H');
  const sMal = predictSpectroscopy(MECHANISM_PRESETS[0].graph);
  if (!sMal.ir.peaks.some((p) => p.wavenumber === 3000) || !sMal.hnmr.some((h) => h.shiftPpm >= 11.0)) {
    throw new Error('Missing explicit-H carboxylic OH');
  }
  return 'Alkyne 3300 cm⁻¹ & explicit-H COOH verified';
});

// ===== 6. Inorganic CFT (Gaussian RGB, +mP pairing energy, spin-forbidden, orbital levels) =====
check('CFT [Cu(H2O)6]2+ 高斯红尾吸收呈天蓝色 + 强 Jahn-Teller 畸变', () => {
  const cu2 = METAL_IONS.find((m) => m.id === 'cu2')!;
  const h2o = SPECTROCHEMICAL_LIGANDS.find((l) => l.id === 'h2o')!;
  const r = computeCftAnalysis(cu2, h2o, 'octahedral');
  if (r.jahnTeller !== '强畸变' || !r.observedColorName.includes('蓝')) {
    throw new Error(`Expected sky-blue + strong JT for [Cu(H2O)6]2+, got ${r.observedColorName} (${r.observedColorHex})`);
  }
  return `${r.observedColorName} (${r.observedColorHex}) | JT=${r.jahnTeller}`;
});

check('CFT [Mn(H2O)6]2+ 识别 d5 高自旋禁阻极浅色', () => {
  const mn2 = METAL_IONS.find((m) => m.id === 'mn2')!;
  const h2o = SPECTROCHEMICAL_LIGANDS.find((l) => l.id === 'h2o')!;
  const r = computeCftAnalysis(mn2, h2o, 'octahedral');
  if (!r.spinForbidden || r.unpairedElectrons !== 5) {
    throw new Error(`Expected spin-forbidden d5 HS, got ${JSON.stringify(r)}`);
  }
  return `spinForbidden=true | ${r.observedColorName}`;
});

check('CFT [Fe(CN)6]4- 低自旋含 +2P 成对能公式 & 平面四方 Ni2+(d8) 无 1.3x 双重放大', () => {
  const fe2 = METAL_IONS.find((m) => m.id === 'fe2')!;
  const ni2 = METAL_IONS.find((m) => m.id === 'ni2')!;
  const cn = SPECTROCHEMICAL_LIGANDS.find((l) => l.id === 'cn')!;
  const rFe = computeCftAnalysis(fe2, cn, 'octahedral');
  if (rFe.pairingPenaltyCount !== 2 || !rFe.cfseFormulaText.includes('+ 2P') || rFe.levels.length !== 2) {
    throw new Error(`Unexpected [Fe(CN)6]4-: ${rFe.cfseFormulaText}`);
  }
  const rNi = computeCftAnalysis(ni2, cn, 'square_planar');
  const expectedKj = -2.456 * (ni2.baseDeltaOCm1 * cn.fieldFactor) * 0.0119627;
  if (Math.abs(rNi.cfseKjMol - expectedKj) > 1.0 || rNi.levels.length !== 4) {
    throw new Error(`Unexpected Ni(CN)4 2-: ${rNi.cfseKjMol} vs ${expectedKj.toFixed(1)}`);
  }
  return `[Fe(CN)6]4-: ${rFe.cfseFormulaText} | Ni(D4h): ${rNi.cfseKjMol} kJ/mol`;
});

// ===== 7. Sandbox challenges & Export/DAG roundtrips =====
check('反应沙盒 3 大闯关（E2 温控 / 光化学 [2+2] / 互斥试剂拦截）全可通关', () => {
  const bromo = mkGraph('2br', [[1,6],[2,6],[3,6],[4,35]], [[1,2,1],[2,3,1],[2,4,1]]);
  const s1 = simulateReactionSandbox(bromo, 'NaOH', { tempK: 420, solvent: 'polar_aprotic', energyMode: 'thermal', ph: 13 }, '2-溴丙烷');
  const e2 = s1.pathways.find((p) => p.mechanism.id === 'e2');
  if (!e2 || e2.branchingPercent < 85) throw new Error(`Challenge 1 failed: E2=${e2?.branchingPercent}`);

  const diene = mkGraph('diene', [[1,6],[2,6],[3,6],[4,6]], [[1,2,2],[2,3,1],[3,4,2]]);
  const s2 = simulateReactionSandbox(diene, '乙烯', { tempK: 298, solvent: 'nonpolar', energyMode: 'photochemical', ph: 7 }, '1,3-丁二烯');
  if (s2.pathways[0]?.mechanism.id !== 'photo_2_2') throw new Error('Challenge 2 failed');

  const s3 = simulateReactionSandbox(diene, '足量氢氧化钠和PCl3', { tempK: 298, solvent: 'polar_aprotic', energyMode: 'thermal', ph: 13 }, '乙醇');
  if (!s3.reagentConflicts.some((c) => c.severity === 'error')) throw new Error('Challenge 3 failed');

  return `C1 E2=${e2.branchingPercent}% | C2 photo_2_2 | C3 error intercepted`;
});

check('Smart-SVG / Smart-PNG / chemfig / DAG 收率级联往返正常', () => {
  const g = MECHANISM_PRESETS[0].graph;
  const svg = exportAcsSvgLocal(g);
  const backSvg = extractSmartSvgMetadata(svg);
  if (!backSvg || backSvg.atoms.length !== g.atoms.length) throw new Error('Smart-SVG roundtrip failed');
  const tex = exportLatexChemfigLocal(g);
  if (!tex.includes('\\chemfig{')) throw new Error(`chemfig export failed: ${tex.slice(0, 60)}`);

  const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
  const smartPng = embedSmartPngLocal(fakePng, JSON.stringify(g));
  const backPng = extractSmartPngLocal(smartPng);
  if (!backPng || backPng.atoms.length !== g.atoms.length) throw new Error('Smart-PNG roundtrip failed');

  const doc: CanvasDocument = {
    id: 'dag-test',
    title: 'Test',
    nodes: [
      { id: 'n1', title: 'R', pos: [0, 0], graph: g },
      { id: 'n2', title: 'P', pos: [300, 0], graph: g },
    ],
    edges: [
      {
        id: 'e1',
        reagents_text: 'heat',
        yield_percent: 50,
        mechanism_arrows: [],
        reactants: [{ node_id: 'n1', coeff: 1, equiv: 1, mass_g: 10.406, moles_mmol: 100, is_limiting: true }],
        products: [{ node_id: 'n2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false }],
      },
    ],
  };
  const recomputed = recomputeStoichDagLocal(doc);
  const prodMmol = recomputed.edges[0].products[0].moles_mmol;
  if (Math.abs(prodMmol - 50) > 0.2) throw new Error(`DAG yield mismatch: ${prodMmol}`);
  return `SVG + PNG + chemfig + DAG (${prodMmol} mmol) OK`;
});

// ===== 8. v0.3.0 Reaction Knowledge Base & Real Skeleton Graph Transforms =====
check('反应机理知识库 (24 条) + 底物真实拓扑图变换 (SN2 瓦尔登翻转 / E2 Zaitsev & Hofmann / NaBH4)', () => {
  if (REACTION_KNOWLEDGE_BASE.length < 20) {
    throw new Error(`Expected >=20 reaction KB entries, got ${REACTION_KNOWLEDGE_BASE.length}`);
  }
  // 2-bromobutane with Wedge C-Br
  const bromo2 = mkGraph(
    '2-br-butane',
    [[1,6],[2,6],[3,6],[4,6],[5,35]],
    [[1,2,1],[2,3,1],[3,4,1],[2,5,1]]
  );
  bromo2.bonds[3].stereo = 'Wedge';
  const sn2Prod = applyReactionTransformOnGraph(bromo2, 'sn2', 'NaOH / DMSO');
  if (!sn2Prod || sn2Prod.atoms.find((a) => a.id === 5)?.atomic_num !== 8 || sn2Prod.bonds[3].stereo !== 'Dash') {
    throw new Error('SN2 Walden inversion or OH replacement failed');
  }
  const e2Zaitsev = applyReactionTransformOnGraph(bromo2, 'e2', 'NaOH / EtOH, Δ');
  if (!e2Zaitsev || !e2Zaitsev.bonds.some((b) => b.order === 2 && ((b.from === 2 && b.to === 3) || (b.from === 3 && b.to === 2)))) {
    throw new Error('E2 Zaitsev should form C2=C3 double bond');
  }
  const e2Hofmann = applyReactionTransformOnGraph(bromo2, 'e2', 't-BuOK');
  if (!e2Hofmann || !e2Hofmann.bonds.some((b) => b.order === 2 && ((b.from === 1 && b.to === 2) || (b.from === 2 && b.to === 1)))) {
    throw new Error('E2 Hofmann should form terminal C1=C2 double bond');
  }
  const edgeRes = analyzeReactionEdge(bromo2, 'NaOH / EtOH, Δ', {
    tempK: 390,
    solvent: 'polar_aprotic',
    energyMode: 'thermal',
  });
  if (edgeRes.matches.length === 0) throw new Error('analyzeReactionEdge returned no matches');
  return `${REACTION_KNOWLEDGE_BASE.length} KB entries | SN2 Wedge->Dash | E2 Zaitsev & Hofmann OK`;
});

// ===== 9. v0.3.0 48 Templates, Biopolymers, Offline IUPAC, Volumetric .cube & Spectroscopy Solvent =====
check('48 结构模板库 + 多肽/DNA/RNA 构建器 + 离线 IUPAC 双向解析', () => {
  if (STRUCTURE_TEMPLATES.length < 48) {
    throw new Error(`Expected >=48 templates, got ${STRUCTURE_TEMPLATES.length}`);
  }
  const pep1 = buildPeptideFromSequence('AGFV');
  const pep2 = buildPeptideFromSequence('Ala-Gly-Phe-Val', { nTermCap: 'Ac', cTermCap: 'NH2' });
  if (pep1.length !== 4 || pep1.smiles !== buildPeptideFromSequence('Ala-Gly-Phe-Val').smiles) {
    throw new Error('Peptide 1-letter vs 3-letter mismatch');
  }
  if (pep2.nTermCap !== 'Ac' || pep2.cTermCap !== 'NH2') throw new Error('Peptide caps failed');

  const dna = buildNucleicFromSequence('ATGC', 'DNA');
  const rna = buildNucleicFromSequence('AUGC', 'RNA');
  if (dna.gcPercent !== 50 || rna.gcPercent !== 50 || dna.length !== 4) {
    throw new Error(`Nucleic stats mismatch: DNA GC=${dna.gcPercent}, RNA GC=${rna.gcPercent}`);
  }

  const p1 = parseSimpleIupacOffline('2-bromopropane');
  const p2 = parseSimpleIupacOffline('2-溴丙烷');
  if (!p1 || !p2 || !p1.smiles.includes('Br') || !p2.smiles.includes('Br')) {
    throw new Error(`Offline IUPAC parse failed: ${JSON.stringify([p1, p2])}`);
  }
  const bz = mkGraph('bz', [[1,6],[2,6],[3,6],[4,6],[5,6],[6,6]], [[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,6,2],[6,1,1]]);
  if (generateOfflineIupacName(bz) !== 'benzene') throw new Error('Offline IUPAC benzene naming failed');

  return `${STRUCTURE_TEMPLATES.length} templates | AGFV pI=${pep1.isoelectricPoint} | ATGC Tm=${dna.tmCelsius}°C | IUPAC OK`;
});

check('3D 体积波函数 .cube 生成 + ORCA/Gaussian 导出 + HOSE/溶剂波谱升级', () => {
  const bz = mkGraph('bz', [[1,6],[2,6],[3,6],[4,6],[5,6],[6,6]], [[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,6,2],[6,1,1]]);
  const fakeBzSdf = [
    'benzene',
    '  Carbene',
    '',
    '  6  6  0  0  0  0  0  0  0  0999 V2000',
    '    1.3900    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    0.6950    1.2038    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '   -0.6950    1.2038    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '   -1.3900    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '   -0.6950   -1.2038    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    0.6950   -1.2038    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '  1  2  2  0  0  0  0',
    '  2  3  1  0  0  0  0',
    '  3  4  2  0  0  0  0',
    '  4  5  1  0  0  0  0',
    '  5  6  2  0  0  0  0',
    '  6  1  1  0  0  0  0',
    'M  END',
    '$$$$',
  ].join('\n');
  const cube = buildHuckelMoCube(bz, fakeBzSdf, 'homo');
  if (!cube || !cube.includes('HOMO') || cube.split('\n').length < 50) {
    throw new Error('Huckel .cube generation failed');
  }
  const orca = exportOrcaInput(bz, fakeBzSdf);
  const gjf = exportGaussianInput(bz, fakeBzSdf);
  if (!orca.includes('* xyz 0 1') || !gjf.includes('%chk=')) {
    throw new Error('ORCA or Gaussian export failed');
  }

  // Spectroscopy with solvent + D2O exchangeable-H quenching + HOSE propagation
  const etoh = mkGraph('etoh', [[1,6],[2,6],[3,8]], [[1,2,1],[2,3,1]]);
  const specCdcl3 = predictSpectroscopy(etoh, {
    solvent: 'CDCl3',
    hoseCodes: { 1: ['C(C)', 'C(C(O))'], 2: ['C(CO)', 'C(CO)'] },
  });
  const specD2o = predictSpectroscopy(etoh, { solvent: 'D2O' });
  if (!specCdcl3.hnmr.some((s) => s.isSolvent && s.shiftPpm === 7.26)) {
    throw new Error('Missing CDCl3 residual solvent peak');
  }
  if (!specCdcl3.hnmr.some((s) => s.hoseCode === 'C(C(O))')) {
    throw new Error('Missing HOSE code propagation');
  }
  if (specD2o.hnmr.some((s) => !s.isSolvent && s.environment.includes('醇羟基'))) {
    throw new Error('D2O should quench exchangeable -OH proton');
  }
  return `HOMO .cube (${cube.length} chars) + ORCA/Gaussian + CDCl3/D2O/HOSE OK`;
});

check('立体化学不变量 & OpenChemLib Sanitizer 门禁（外消旋体禁标单一 R/S + 最小位次 IUPAC）', () => {
  // 1. 1-溴丁烷离线 IUPAC 命名必须是 1-bromobutane
  //    （IUPAC 规范：取代基前缀与母体之间不加多余连字符；且必须是最小位次 1- 而非 4-）
  const bromobutane = mkGraph(
    'c4br',
    [[1, 6], [2, 6], [3, 6], [4, 6], [5, 35]],
    [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1]]
  );
  const nameBr = generateOfflineIupacName(bromobutane);
  if (nameBr !== '1-bromobutane') {
    throw new Error(`Expected 1-bromobutane, got ${nameBr}`);
  }

  // 2. 1-丁烯经 mCPBA 环氧化与 Br2 加成不得产生非法楔形键或单一绝对 (R)/(S) 假手性
  const butene = mkGraph(
    'butene',
    [[1, 6], [2, 6], [3, 6], [4, 6]],
    [[1, 2, 1], [2, 3, 1], [3, 4, 2]]
  );
  const epox = applyReactionTransformOnGraph(butene, 'alkene_epoxidation', 'mCPBA / CH2Cl2');
  const dibrom = applyReactionTransformOnGraph(butene, 'alkene_bromination', 'Br2 / CCl4');
  if (!epox || !dibrom) throw new Error('Epoxidation or bromination transform returned null');

  const epoxCheck = sanitizeGraphWithOclMolecule(epox, Molecule);
  const dibromCheck = sanitizeGraphWithOclMolecule(dibrom, Molecule);
  if (epoxCheck.invalidStereoBondsAfter !== 0 || epoxCheck.cipCentersAfter.length !== 0) {
    throw new Error(`Achiral epoxidation produced invalid stereo/CIP: ${JSON.stringify(epoxCheck)}`);
  }
  if (dibromCheck.invalidStereoBondsAfter !== 0 || dibromCheck.cipCentersAfter.length !== 0) {
    throw new Error(`Achiral bromination produced invalid stereo/CIP: ${JSON.stringify(dibromCheck)}`);
  }
  if (epox.bonds.some((b) => b.stereo !== 'None') || dibrom.bonds.some((b) => b.stereo !== 'None')) {
    throw new Error('Achiral alkene addition should produce planar racemic bonds');
  }

  // 3. 蓄意构造历史 Bug：两条 Wedge 键同时指向三元环环氧 O，验证 Sanitizer 自动清除并归零假 (R)
  const sabotaged = mkGraph(
    'bad-epox',
    [[1, 6], [2, 6], [3, 6], [4, 6], [5, 8]],
    [[1, 2, 1], [2, 3, 1], [3, 4, 1], [3, 5, 1, 'Wedge'], [4, 5, 1, 'Wedge']]
  );
  // 给倒置三元环显式几何坐标
  sabotaged.atoms[0].pos_2d = [360, 180];
  sabotaged.atoms[1].pos_2d = [298, 144];
  sabotaged.atoms[2].pos_2d = [236, 180];
  sabotaged.atoms[3].pos_2d = [164, 180];
  sabotaged.atoms[4].pos_2d = [200, 242];
  const fixedLocal = sanitizeChemGraphStereoLocal(sabotaged);
  const fixedOcl = sanitizeGraphWithOclMolecule(sabotaged, Molecule);
  if (fixedLocal.bonds.some((b) => b.stereo !== 'None')) {
    throw new Error('Local sanitizer failed to clear double-wedge epoxide');
  }
  if (fixedOcl.invalidStereoBondsAfter !== 0 || fixedOcl.cipCentersAfter.length !== 0) {
    throw new Error(`OCL sanitizer failed to clear sabotaged epoxide: ${JSON.stringify(fixedOcl)}`);
  }

  return `IUPAC=${nameBr} | epox/Br2 0 stereo problems | sabotaged double-wedge auto-sanitized`;
});

check('2D 标签零碰撞不变量（倒置三元环 HBA + 全部 48 个内置结构模板 0 撞键 / 0 重叠）', () => {
  // 1. 复现用户截图中的倒置三元环（O 朝下，两条 C-O 键朝左上/右上）并强制开启 HBA + 孤对 + CIP 角标
  const epoxDown = mkGraph(
    'epox-down',
    [[1, 6], [2, 6], [3, 6], [4, 6], [5, 8]],
    [[1, 2, 1], [2, 3, 1], [3, 4, 1], [3, 5, 1], [4, 5, 1]]
  );
  epoxDown.atoms[0].pos_2d = [360, 180];
  epoxDown.atoms[1].pos_2d = [298, 144];
  epoxDown.atoms[2].pos_2d = [236, 180];
  epoxDown.atoms[3].pos_2d = [164, 180];
  epoxDown.atoms[4].pos_2d = [200, 242];
  const epoxAudit = auditMoleculeBadgeCollisions(epoxDown, {
    showLonePairs: true,
    showHbdHba: true,
    cipAtoms: [{ atomId: 3, label: 'R' }],
  });
  if (epoxAudit.bondCollisions > 0 || epoxAudit.badgeOverlaps > 0) {
    throw new Error(`Downward epoxide badge collision detected: ${JSON.stringify(epoxAudit)}`);
  }

  // 2. 用 OpenChemLib 为全部 48 个模板生成标准 72px 2D 坐标并校验零碰撞
  let totalBadgesChecked = epoxAudit.totalBadges;
  let totalBondHits = 0;
  let totalOverlaps = 0;
  for (const tpl of STRUCTURE_TEMPLATES) {
    const mol = Molecule.fromSmiles(tpl.smiles);
    mol.inventCoordinates();
    const nAtoms = mol.getAllAtoms();
    const nBonds = mol.getAllBonds();
    const rawCoords: Array<[number, number]> = [];
    for (let i = 0; i < nAtoms; i++) rawCoords.push([mol.getAtomX(i), mol.getAtomY(i)]);
    let sumLen = 0;
    let cnt = 0;
    for (let bi = 0; bi < nBonds; bi++) {
      const a1 = mol.getBondAtom(0, bi);
      const a2 = mol.getBondAtom(1, bi);
      const d = Math.hypot(rawCoords[a1][0] - rawCoords[a2][0], rawCoords[a1][1] - rawCoords[a2][1]);
      if (d > 1e-4) {
        sumLen += d;
        cnt++;
      }
    }
    const scale = cnt > 0 ? 72 / (sumLen / cnt) : 72;
    const g = analyzeGraphLocal(
      {
        id: tpl.id,
        revision: 1,
        atoms: Array.from({ length: nAtoms }, (_, i) => ({
          id: i + 1,
          atomic_num: mol.getAtomicNo(i),
          formal_charge: mol.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: 0,
          pos_2d: [rawCoords[i][0] * scale, rawCoords[i][1] * scale],
          pos_3d: null,
        })),
        bonds: Array.from({ length: nBonds }, (_, bi) => {
          const order = mol.getBondOrder(bi);
          return {
            id: bi + 1,
            from: mol.getBondAtom(0, bi) + 1,
            to: mol.getBondAtom(1, bi) + 1,
            order: order >= 3 ? 3 : order === 2 ? 2 : 1,
            stereo: 'None' as const,
          };
        }),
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
    const audit = auditMoleculeBadgeCollisions(g, { showLonePairs: true, showHbdHba: true });
    totalBadgesChecked += audit.totalBadges;
    totalBondHits += audit.bondCollisions;
    totalOverlaps += audit.badgeOverlaps;
  }

  if (totalBondHits > 0 || totalOverlaps > 0) {
    throw new Error(
      `2D badge collision guard failed across 48 templates: bondHits=${totalBondHits}, overlaps=${totalOverlaps}`
    );
  }
  return `48 templates + epoxide verified | ${totalBadgesChecked} badges | 0 bond hits, 0 overlaps`;
});

check('内置模型思考过程解析：reasoning_content 与 think 标签双通道均正确拆分', () => {
    // A. 标准 reasoning_content 字段（DeepSeek-R1 / Qwen3 官方 API / vLLM 原生）
    const nativeField = '先核对底物：1-溴丁烷是伯卤代烃。';
    const a = splitThinkTags(nativeField);
    if (a.reasoning !== '' || a.content !== nativeField) {
      throw new Error('无 think 标签的正文被误判: ' + JSON.stringify(a));
    }

    // B. 网关把思考写在 content 里用  thinking 包裹（常见于 AMD GPU Cloud 等聚合端点）
    const tagged = '<think>先核对底物，t-BuOK 走 E2。再用 mCPBA 环氧化。</think>【结论】三步路线成立。';
    const b = splitThinkTags(tagged);
    if (!b.reasoning.includes('t-BuOK') || b.content !== '【结论】三步路线成立。') {
      throw new Error('think 标签拆分错误: ' + JSON.stringify(b));
    }
    if (b.thinking) throw new Error('已闭合的 think 标签不应标记为思考中');

    // C. 流式进行中：开标签尚未闭合，此时思考文本必须全部归入 reasoning，正文保持为空
    const streaming = '先想一想……<think';
    const partial = splitThinkTags('先想一想……<thinking>正在分析底物');
    if (!partial.thinking || !partial.reasoning.includes('正在分析底物') || partial.content !== '先想一想……') {
      throw new Error('流式未闭合 think 处理错误: ' + JSON.stringify(partial));
    }
    if (splitThinkTags(streaming).content !== streaming) {
      throw new Error('半截开标签被误当成思维链');
    }

    // D. 多段思考（模型中途重新进入思考）应全部合并，正文只保留真正的回答
    const multi = 'A<thought>t1</thought>B<thought>t2</thought>C';
    const d = splitThinkTags(multi);
    if (d.reasoning !== 't1t2' || d.content !== 'ABC') {
      throw new Error('多段思考合并错误: ' + JSON.stringify(d));
    }

  return 'native/content-tag/streaming/multi 4 通道全部正确拆分';
});

check('v0.4.0 全量离线知识库包核验（316+ 物质百科 / 170+ 结构模板 / 189+ 反应机理，OpenChemLib 全量解析通过）', () => {
  const kbDir = path.resolve(process.cwd(), 'public', 'data', 'kb');
  const subPack = JSON.parse(fs.readFileSync(path.join(kbDir, 'substances_extended.json'), 'utf8'));
  const tplPack = JSON.parse(fs.readFileSync(path.join(kbDir, 'templates_extended.json'), 'utf8'));
  const rxnPack = JSON.parse(fs.readFileSync(path.join(kbDir, 'reactions_extended.json'), 'utf8'));

  registerSubstancePack(subPack.entries);
  registerTemplatePack(tplPack.entries);
  registerReactionKbPack(rxnPack, 'test-extended');

  const allSubs = getAllSubstances();
  const allTpls = getAllStructureTemplates();
  const allRxns = getAllReactionKbEntries();

  if (allSubs.length < 300) throw new Error(`Expected >= 300 substances, got ${allSubs.length}`);
  if (allTpls.length < 165) throw new Error(`Expected >= 165 templates, got ${allTpls.length}`);
  if (allRxns.length < 185) throw new Error(`Expected >= 185 reactions, got ${allRxns.length}`);

  // 逐条 OpenChemLib SMILES 校验（零非法 SMILES 容忍）
  for (const s of allSubs) {
    const m = Molecule.fromSmiles(s.smiles);
    if (!m || m.getAllAtoms() === 0) throw new Error(`Invalid substance SMILES: ${s.id} -> ${s.smiles}`);
  }
  for (const t of allTpls) {
    const m = Molecule.fromSmiles(t.smiles);
    if (!m || m.getAllAtoms() === 0) throw new Error(`Invalid template SMILES: ${t.id} -> ${t.smiles}`);
  }
  // 校验内置核心数未被丢失
  if (BUILTIN_SUBSTANCES.length < 56 || STRUCTURE_TEMPLATES.length < 48) {
    throw new Error('Core builtin counts unexpectedly shrunk');
  }
  return `${allSubs.length} substances + ${allTpls.length} templates + ${allRxns.length} reactions (100% OCL SMILES verified)`;
});

check('三维笼状/桥环教材 2D 等轴测投影与全原子 SDF→XYZ 往返校验（金刚烷胺/立方烷/降冰片烷）', () => {
  const cases: Array<[string, string, number]> = [
    ['cubane', 'C12C3C4C1C5C2C3C45', 8],
    ['adamantane', 'C1C2CC3CC1CC(C2)C3', 10],
    ['amantadine', 'NC12CC3CC(CC(C3)C1)C2', 11],
    ['norbornane', 'C1CC2CCC1C2', 7],
    ['bicyclo222', 'C1CC2CCC1CC2', 8],
    ['prismane', 'C12C3C1C4C2C34', 6],
  ];
  for (const [name, smi, expectedHeavy] of cases) {
    const m = Molecule.fromSmiles(smi);
    m.inventCoordinates();
    const atoms = Array.from({ length: m.getAllAtoms() }, (_, i) => ({
      id: i + 1,
      atomic_num: m.getAtomicNo(i),
    }));
    const bonds = Array.from({ length: m.getAllBonds() }, (_, bi) => ({
      from: m.getBondAtom(0, bi) + 1,
      to: m.getBondAtom(1, bi) + 1,
    }));
    const existing = new Map<number, [number, number]>(
      atoms.map((a, i) => [a.id, [m.getAtomX(i) * 46, m.getAtomY(i) * 46]])
    );
    const coords = computeCageLayoutCoords(atoms, bonds, existing);
    if (!coords) throw new Error(`Cage template failed to match ${name} (${smi})`);
    const ids = Object.keys(coords).map(Number);
    if (ids.length !== expectedHeavy) {
      throw new Error(`${name}: expected ${expectedHeavy} placed atoms, got ${ids.length}`);
    }
    // 校验所有顶点两两距离 >= 28 px（杜绝坍缩或重叠）
    let minPair = Infinity;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = coords[ids[i]];
        const b = coords[ids[j]];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (d < minPair) minPair = d;
      }
    }
    if (minPair < 28) {
      throw new Error(`${name}: vertices collapsed (minPair=${minPair.toFixed(1)} px)`);
    }
  }

  // 全原子 SDF -> XYZ -> patchSdfWithCoords3D 往返验证（供 GFN2-xTB / ORCA 使用）
  const mockSdf = [
    'Water',
    '  Carbene',
    '',
    '  3  2  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '    0.7570    0.5860    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0',
    '   -0.7570    0.5860    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0',
    '  1  2  1  0',
    '  1  3  1  0',
    'M  END',
  ].join('\n');
  const xyz = sdfToAllAtomXyz(mockSdf, 'Water');
  if (!xyz || !xyz.startsWith('3\nWater\n') || !xyz.includes('H ')) {
    throw new Error(`sdfToAllAtomXyz failed: ${xyz}`);
  }
  const patched = patchSdfWithCoords3D(mockSdf, [
    [0.0, 0.011, 0.0],
    [0.772, 0.581, 0.0],
    [-0.772, 0.581, 0.0],
  ]);
  if (!patched || !patched.includes('0.7720')) {
    throw new Error('patchSdfWithCoords3D failed');
  }
  const nucCol = fukuiToHeatmapColor(0.35, 'nuc');
  const elecCol = fukuiToHeatmapColor(0.35, 'elec');
  if (!nucCol.startsWith('rgba(244, 63, 94') || !elecCol.startsWith('rgba(14, 165, 233')) {
    throw new Error(`Fukui heatmap colors unexpected: nuc=${nucCol}, elec=${elecCol}`);
  }
  return '6 cage projections (minDist >= 28px) + all-atom SDF<->XYZ + Fukui heatmap verified';
});

check('多反应物自动排版 + 13 套教材机理图谱 + 宇宙沙盒跨领域推演（卡宾单/三线态 + 无机配位 + 氧化还原）', () => {
  const domains = new Set(MECHANISM_VISUAL_ATLAS.map((m) => m.domain));
  if (!domains.has('carbene') || !domains.has('organic') || !domains.has('inorganic')) {
    throw new Error(`Missing mechanism atlas domains: ${Array.from(domains).join(',')}`);
  }
  if (MECHANISM_VISUAL_ATLAS.length < 13) {
    throw new Error(`Expected >= 13 visual mechanisms, got ${MECHANISM_VISUAL_ATLAS.length}`);
  }

  const mkNodeFromPreset = (presetId: string) => {
    const p = QUICK_SUBSTANCE_PRESETS.find((x) => x.id === presetId)!;
    return {
      id: `t-${presetId}`,
      title: p.title,
      x: 0,
      y: 0,
      notes: p.notes,
      kind: p.kind,
      spin_label: p.spinLabel,
      graph: buildPresetGraph(`t-${presetId}`, p.atoms, p.bonds, Boolean(p.explicitH)),
    };
  };

  const ccl2Res = deduceUniverseSandboxReaction([mkNodeFromPreset('org_chcl3'), mkNodeFromPreset('inorg_oh')]);
  if (!ccl2Res.matched || ccl2Res.atlasId !== 'carbene_ccl2_generation' || ccl2Res.newNodes.length < 3) {
    throw new Error(`Carbene CCl2 sandbox deduction failed`);
  }
  const skellRes = deduceUniverseSandboxReaction([mkNodeFromPreset('carbene_ch2_triplet'), mkNodeFromPreset('org_cis_2_butene')]);
  if (!skellRes.matched || skellRes.atlasId !== 'carbene_triplet_skell' || skellRes.newNodes.length < 3) {
    throw new Error(`Triplet carbene Skell deduction failed`);
  }
  const lewisRes = deduceUniverseSandboxReaction([mkNodeFromPreset('inorg_bf3'), mkNodeFromPreset('inorg_nh3')]);
  if (!lewisRes.matched || lewisRes.atlasId !== 'inorg_lewis_bf3_nh3') {
    throw new Error(`Inorganic BF3+NH3 deduction failed`);
  }
  const coRes = deduceUniverseSandboxReaction([mkNodeFromPreset('coord_co_cl'), mkNodeFromPreset('inorg_h2o')]);
  if (!coRes.matched || coRes.atlasId !== 'inorg_octahedral_d_sub' || !coRes.newNodes.some((n) => n.kind === 'intermediate')) {
    throw new Error(`Inorganic Co octahedral D-mechanism deduction failed`);
  }
  const naRes = deduceUniverseSandboxReaction([mkNodeFromPreset('inorg_na'), mkNodeFromPreset('inorg_h2o')]);
  if (!naRes.matched || !naRes.safetyWarning) {
    throw new Error(`Na + H2O safety warning missing`);
  }

  const sampleDoc = {
    id: 'layout-test',
    title: 'layout-test',
    nodes: [
      mkNodeFromPreset('carbene_ch2_triplet'),
      mkNodeFromPreset('org_cis_2_butene'),
      ...skellRes.newNodes.map((bp, i) => ({
        id: `out-${i}`,
        title: bp.title,
        x: 0,
        y: 0,
        notes: bp.notes,
        graph: bp.graph,
      })),
    ],
    edges: [
      {
        id: 'e1',
        reactants: [
          { node_id: 't-carbene_ch2_triplet', coeff: 1, equiv: 1, mass_g: 1, moles_mmol: 1, is_limiting: true },
          { node_id: 't-org_cis_2_butene', coeff: 1, equiv: 1, mass_g: 1, moles_mmol: 1, is_limiting: false },
        ],
        products: [{ node_id: 'out-0', coeff: 1, equiv: 1, mass_g: 1, moles_mmol: 1, is_limiting: false }],
        yield_percent: 95,
        reagents_text: '1e',
        mechanism_arrows: [],
      },
      {
        id: 'e2',
        reactants: [{ node_id: 'out-0', coeff: 1, equiv: 1, mass_g: 1, moles_mmol: 1, is_limiting: true }],
        products: [
          { node_id: 'out-1', coeff: 0.5, equiv: 1, mass_g: 1, moles_mmol: 1, is_limiting: false },
          { node_id: 'out-2', coeff: 0.5, equiv: 1, mass_g: 1, moles_mmol: 1, is_limiting: false },
        ],
        yield_percent: 85,
        reagents_text: 'ISC',
        mechanism_arrows: [],
      },
    ],
  };
  const laid = computeReactionCanvasLayout(sampleDoc);
  const posList = Object.entries(laid.positions);
  for (let i = 0; i < posList.length; i++) {
    for (let j = i + 1; j < posList.length; j++) {
      const a = posList[i][1];
      const b = posList[j][1];
      const overlapX = a.x < b.x + CANVAS_CARD_W && a.x + CANVAS_CARD_W > b.x;
      const overlapY = a.y < b.y + CANVAS_CARD_H && a.y + CANVAS_CARD_H > b.y;
      if (overlapX && overlapY) {
        throw new Error(`Auto-layout card overlap between ${posList[i][0]} and ${posList[j][0]}`);
      }
    }
  }
  // 校验全部 13 套机理图谱的语义几何锚点（每个键、孤对电子、自由基、弯箭头起点/终点均严格指向存在的原子或索引）
  let totalSteps = 0;
  let totalArrows = 0;
  let totalLonePairs = 0;
  for (const mech of MECHANISM_VISUAL_ATLAS) {
    for (const step of mech.steps) {
      totalSteps++;
      const atomMap = new Map(step.atoms.map((a) => [a.id, a]));
      for (const a of step.atoms) {
        for (const lp of a.lonePairs ?? []) {
          totalLonePairs++;
          if (!Number.isFinite(lp.angleDeg)) {
            throw new Error(`Invalid lonePair angleDeg in ${mech.id} step ${step.stepNumber} atom ${a.id}`);
          }
        }
        for (const rad of a.radicals ?? []) {
          if (!Number.isFinite(rad.angleDeg)) {
            throw new Error(`Invalid radical angleDeg in ${mech.id} step ${step.stepNumber} atom ${a.id}`);
          }
        }
      }
      for (const b of step.bonds) {
        if (!atomMap.has(b.from) || !atomMap.has(b.to)) {
          throw new Error(`Dangling bond ${b.from}-${b.to} in ${mech.id} step ${step.stepNumber}`);
        }
      }
      const checkAnchor = (anchor: unknown, side: string) => {
        if (Array.isArray(anchor)) {
          if (anchor.length !== 2 || !Number.isFinite(anchor[0]) || !Number.isFinite(anchor[1])) {
            throw new Error(`Invalid raw coordinate anchor (${side}) in ${mech.id} step ${step.stepNumber}`);
          }
          return;
        }
        const obj = anchor as Record<string, unknown>;
        if (typeof obj.atom === 'string') {
          if (!atomMap.has(obj.atom)) {
            throw new Error(`Missing atom anchor ${obj.atom} (${side}) in ${mech.id} step ${step.stepNumber}`);
          }
        } else if (typeof obj.lonePair === 'string') {
          const at = atomMap.get(obj.lonePair);
          const idx = typeof obj.index === 'number' ? obj.index : 0;
          if (!at || !at.lonePairs || !at.lonePairs[idx]) {
            throw new Error(`Missing lonePair anchor ${obj.lonePair}[${idx}] (${side}) in ${mech.id} step ${step.stepNumber}`);
          }
        } else if (typeof obj.radical === 'string') {
          const at = atomMap.get(obj.radical);
          const idx = typeof obj.index === 'number' ? obj.index : 0;
          if (!at || !at.radicals || !at.radicals[idx]) {
            throw new Error(`Missing radical anchor ${obj.radical}[${idx}] (${side}) in ${mech.id} step ${step.stepNumber}`);
          }
        } else if (Array.isArray(obj.bond)) {
          if (!atomMap.has(obj.bond[0]) || !atomMap.has(obj.bond[1])) {
            throw new Error(`Missing bond anchor ${obj.bond.join('-')} (${side}) in ${mech.id} step ${step.stepNumber}`);
          }
        } else if (Array.isArray(obj.midpoint)) {
          if (!atomMap.has(obj.midpoint[0]) || !atomMap.has(obj.midpoint[1])) {
            throw new Error(`Missing midpoint anchor ${obj.midpoint.join('-')} (${side}) in ${mech.id} step ${step.stepNumber}`);
          }
        } else {
          throw new Error(`Unknown arrow anchor (${side}) in ${mech.id} step ${step.stepNumber}`);
        }
      };
      for (const ar of step.arrows) {
        totalArrows++;
        checkAnchor(ar.from, 'from');
        checkAnchor(ar.to, 'to');
      }
    }
  }
  return `13 textbook visual mechanisms (${totalSteps} steps, ${totalArrows} anchored arrows, ${totalLonePairs} tangent lone pairs) + 5 sandbox pathways + 0-overlap hyperedge auto-layout OK`;
});

console.log('===== CARBENE v0.5.0 AUTOMATED TEST SUITE =====');
let failed = 0;
for (const r of results) {
  console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + ' :: ' + r.detail);
  if (!r.ok) failed++;
}
console.log(`TOTAL ${results.length} | PASS ${results.length - failed} | FAIL ${failed}`);
if (failed > 0) process.exit(1);
