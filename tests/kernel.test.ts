import {
  analyzeGraphLocal,
  applyCurvedArrowsLocal,
  elementByNum,
  ELEMENTS,
} from '../src/kernel/localKernel';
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

console.log('===== CARBENE v0.2.0 AUTOMATED TEST SUITE =====');
let failed = 0;
for (const r of results) {
  console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + ' :: ' + r.detail);
  if (!r.ok) failed++;
}
console.log(`TOTAL ${results.length} | PASS ${results.length - failed} | FAIL ${failed}`);
if (failed > 0) process.exit(1);
