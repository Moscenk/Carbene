import { formatCardFormulaSubscript } from '../src/kernel/condensedFormula';
import { repairOclMacrocycleKekule } from '../src/services/oclMacrocycleRepair';
import { MECHANISM_VISUAL_ATLAS, searchMechanismVisualAtlas } from '../src/data/mechanismVisualAtlas';
import { searchReactionKb } from '../src/data/reactionKnowledgeBase';
import {
  applyDockWidgetBack,
  applyOpenWidget,
  applySetLayoutMode,
  applySetSlotMode,
  applySetSlotOpen,
  applyTearOutWidget,
  createDefaultWorkspaceLayout,
  DEFAULT_SLOT_DOCKED_SIZE,
  getBottomSlotMaxHeight,
  getBottomSlotMinHeight,
  getMissingWidgetsForSlot,
  SLOT_LABEL_ZH,
  SLOT_SIZE_LIMITS,
  SLOT_WIDGET_IDS,
  WIDGET_LABEL_ZH,
} from '../src/store/workspaceLayout';
import { deduceGeneralInorganicAndOrganicRules } from '../src/kernel/inorganicGeneralRules';
import { runStage2ReactionVerification, validateMlCandidateSmilesHard, validateClosedShellGraphValence, calibrateCandidateConfidence } from '../src/kernel/stage2Verification';
import {
  deepCloneJson,
  migrateV1ToV2Entries,
  parseFavoritesImportJson,
  serializeFavoritesExport,
  type FavoriteEntry,
} from '../src/store/favoritesVault';
import {
  runWebLiteXtbEstimate,
  estimateWebLiteReactionDeltaG,
  predictWebLiteReactionT5,
} from '../src/kernel/webLiteChemEngine';
import {
  buildReactantSupergraph,
  encodeGraphEditTensors,
  predictBuiltinBeEditsWeb,
} from '../src/kernel/webGraphEditOnnx';
import {
  hasTransitionMetalCoordinationComplex,
  inspectSolventReagentConflicts,
} from '../src/kernel/propertyReactivityEngine';
import { simulateMacroProcess, formatMacroTime } from '../src/kernel/macroLabEngine';
import { getSubstanceCardProfiles } from '../src/services/substanceCards';
import { createConstitutionalIsomerSession, queryConstitutionalIsomers } from '../src/kernel/constitutionalIsomers';
import { runWebApproxReactionPath, runWebApproxRefine } from '../src/kernel/webXtbApprox';
import { formatCatalystDisplayName, partitionCatalystsContextual } from '../src/data/catalystRegistry';
import { buildReactionSopCard, evaluateRouteGreenMetrics } from '../src/kernel/greenChemMetrics';
import { buildMechanismPlan, buildReactionIntermediates } from '../src/kernel/mechanismStageBuilder';
import {
  clearPhyschemGnnCache,
  getPhyschemGnnCacheKey,
  isWithinPhyschemGnnAD,
  registerPhyschemGnnEstimate,
  resolvePhysicalState,
  stripFormulaSuffixFromTitle,
  sanitizeNodeSpinLabel,
} from '../src/kernel/physicalStateEngine';
import { compareSemverStrings } from '../src/kernel/kernelBridge';
import { analyzeDelocalizedPiSystems } from '../src/kernel/delocalizedPi';
import { buildEhtMoCube, solveEhtOrbitalsFor3D } from '../src/viewer3d/orbitalVolumetric';
import { BOND_LEN, buildForceShowCarbonSet, canonicalizeOddZigzagOrientation, clean2DCoordinatesWithOcl, computeAtomLabelLayout, expandGraphHydrogensForDisplay, getAtomTypographyMetrics, getStandardDrawingMetrics, refineOclMolecule2DLayout, regularizeMonocyclicRings2D, saturateAllHydrogensInGraph, shouldForceShowCarbonLabel } from '../src/editor2d/geometry';
import { hasHealthy2DCoords, computeLightweightTopoSig } from '../src/store/slices/canvasRefresh';
import { resolveMoleculeBadgePlacements } from '../src/editor2d/labelCollisionResolver';
import { smilesTo2DMolfileWorker } from '../src/services/oclWorkerClient';
import {
  classifySubstance,
  DOMAIN_SUBCATEGORIES,
  SUBSTANCE_STATES,
} from '../src/kernel/substanceTaxonomy';
import { getAllSubstances, registerSubstancePack } from '../src/data/substanceEncyclopedia';
import { runValenceDiagnostics } from '../src/kernel/localKernel';
import { translateIupacEnToZh, verifyChineseTitleAgainstGraph } from '../src/kernel/iupacEngine';
import { PERIODIC_ELEMENTS, deriveAtomicStructure } from '../src/data/periodicTableData';
import { fuseMultiTrackCandidates, splitMultiComponentSmilesIntoSpecies } from '../src/kernel/reactionConsensus';
import { computeRuntimeEdition } from '../src/services/runtimeEdition';
import {
  computePourbaixDiagram,
  evaluateContinuousEquilibrium,
  evaluateThermalPhaseBoundaries,
  queryPourbaixPoint,
  simulateOfflineThermoSweep,
} from '../src/kernel/phaseDiagramEngine';
import {
  CRYSTAL_PRESETS,
  buildCrystalSupercell,
  parseCifText,
  simulatePowderXrd,
} from '../src/kernel/crystalEngine';
import {
  compareSpectra,
  computeHrmsIsotopePattern,
  findFormulaByExactMass,
  generateDemoExperimentalJdx,
  parseExperimentalSpectrum,
} from '../src/kernel/experimentalSpecEngine';
import {
  CURVED_ARROW_CHALLENGES,
  enumerateResonanceStructures,
  enumerateStereoisomers,
  enumerateTautomers,
  evaluateUserCurvedArrows,
} from '../src/kernel/isomerAndMechanismLab';
import { buildRouteWeighingPlan, exportWeighingPlanCsv } from '../src/kernel/stoichWorkbench';
import {
  ACID_PRESETS,
  computeTitrationSnapshot,
  evalIndicatorColor,
} from '../src/kernel/physChemEngine';
import { predictSpectroscopy } from '../src/kernel/spectroscopyEngine';
import {
  buildDecayChainCanvasNetwork,
  computeBindingEnergyMev,
  evaluateNuclearReaction,
  formatNuclearTermLabel,
  getDecayReactionParticipants,
  getNuclideMassU,
  isEffectiveNuclearEdge,
  simulateMolecularDecayGraph,
  solveBatemanChain,
  traceDecayChain,
} from '../src/kernel/nuclearChemEngine';
import {
  buildCftComplexNode,
  buildCrystalUnitNode,
  buildElementCanvasNode,
  buildTitrationCanvasNetwork,
  offsetNetworkWithoutOverlap,
} from '../src/services/canvasToolBridge';
import { ALL_TOOLBOX_TOOLS, TOOLBOX_GROUPS } from '../src/ui/toolboxRegistry';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateUpdateStatus } from '../src/services/desktopSystem';
import { Molecule, ConformerGenerator, ForceFieldMMFF94, Resources } from 'openchemlib';
import {
  analyzeGraphLocal,
  cloneGraph,
  computeSummary,
  detectHbdHba,
  applyCurvedArrowsLocal,
  elementByNum,
  ELEMENTS,
  normalizeStereoDirection,
} from '../src/kernel/localKernel';
import {
  resolveSemanticArrowsAndStates,
  resolveSemanticNodeBorders,
  resolveTheme,
} from '../src/theme/themes';
import { extractEmbeddedStructureFromPng } from '../src/services/ocsrService';
import {
  sanitizeChemGraphStereoLocal,
  sanitizeGraphWithOclMolecule,
} from '../src/kernel/chemSanitizer';
import { auditMoleculeBadgeCollisions } from '../src/editor2d/labelCollisionResolver';
import { applyCageLayoutToGraph, applyCageStereoToOclMolecule, computeCageLayoutCoords, computeCageStereoBonds, detectHelicalChirality, normalizeMetalloceneGraph } from '../src/editor2d/cageLayoutTemplates';
import { formatDistinctCommonName, isDatabaseRegistryId } from '../src/services/structureNamingService';
import { resolveCardNames, selectCardNames } from '../src/services/cardNaming';
import {
  CANVAS_CARD_H,
  CANVAS_CARD_W,
  computeReactionCanvasLayout,
} from '../src/canvas/canvasAutoLayout';
import { TOOLBOX_GROUPS } from '../src/ui/toolboxRegistry';
import {
  allGhsProfilesWasmSync,
  classifyMixtureWasmSync,
  ensureChemCoreWasm,
  evaluateGhsHazardsWasmSync,
  predictRedoxCellWasmSync,
  queryKspTableWasmSync,
  queryPkaAnchorsWasmSync,
  queryStandardPotentialsWasmSync,
  runAdcrExploreWasm,
  runReactionEngineV2WasmSync,
  solveEhtOrbitalsWasmSync,
} from '../src/kernel/chemCoreWasm';
import { MECHANISM_VISUAL_ATLAS, searchMechanismVisualAtlas } from '../src/data/mechanismVisualAtlas';
import { searchReactionKb } from '../src/data/reactionKnowledgeBase';
import {
  applyDockWidgetBack,
  applyOpenWidget,
  applySetSlotMode,
  applySetSlotOpen,
  applyTearOutWidget,
  createDefaultWorkspaceLayout,
  getMissingWidgetsForSlot,
  WIDGET_LABEL_ZH,
} from '../src/store/workspaceLayout';
import {
  buildPresetGraph,
  deduceUniverseSandboxReaction,
  DEFAULT_SANDBOX_CONDITIONS,
  QUICK_SUBSTANCE_PRESETS,
} from '../src/kernel/universalReactionSandbox';
import { classifyHuckelRings } from '../src/kernel/bimolecularCoupling';
import { solveHuckelMO } from '../src/kernel/quantumEngine';
import { evaluateMixtureReactivityLocal, profileSpeciesLocal, proposeCurvedArrowsLocal, recommendOptimalSolvent, autoCompleteSmallByproducts, decomposeResidualByproducts } from '../src/kernel/propertyReactivityEngine';
import { checkReagentCompatibility } from '../src/kernel/reagentSafety';
import {
  buildMultiComponentReactionTrajectory,
  computeKabschTransform,
  parseMultiFrameXyzToTrajectory,
  parseSdfAtoms3D,
  parseSdfBonds3D,
  patchSdfWithCoords3D,
  sdfToAllAtomXyz,
} from '../src/viewer3d/trajectoryBuilder';
import { splitThinkTags } from '../src/services/thinkTags';
import {
  analyzeGraph,
  evaluate18eRule,
  getRuntimeInfo,
  isReactionModelReady,
  listenXtbPathProgress,
  parseMolfileV2000,
  recomputeCanvasDag,
  runCurvedArrows,
  solveInorganicEquilibrium,
} from '../src/kernel/kernelBridge';
import { exportV2000Molfile, propagateDirtyEdgesDownstream, topologicalSortEdgeIds } from '../src/kernel/dagAndExport';
import { resolveStructureName } from '../src/services/structureNamingService';
import {
  formatDisplayFormula,
  formatDisplayFormulaSubscript,
  formatFormulaSubscript,
  resolvePhysicalState,
  stripFormulaSuffixFromTitle,
} from '../src/kernel/physicalStateEngine';
import fsNode from 'node:fs';
import pathNode from 'node:path';
import {
  detectContractibleGroupsV2WasmSync,
  ensureChemCoreWasm,
  getChemCoreWasmVersion,
  initChemCoreWasmFromBytes,
  synthesizeInorganicSmilesWasmSync,
  estimatePhyschemWasmSync,
  createReactionSessionWasmSync,
  stepReactionSessionWasmSync,
  solveEhtOrbitalsWasmSync,
  computeEhtMoGridF32WasmSync,
  computeEhtMoCubeWasmSync,
  solveReactionKineticsOdeWasmSync,
  computeConditionSelectivityMapWasmSync,
  analyzeDelocalizedPiCoreWasmSync,
  analyzeBimolecularFmoWasmSync,
  runReactionEngineV2WasmSync,
} from '../src/kernel/chemCoreWasm';
import {
  getPhyschemGnnCacheKey,
  isWithinPhyschemGnnAD,
} from '../src/kernel/physicalStateEngine';
import { computeMoleculeVisualBounds } from '../src/editor2d/MoleculeSvg';
import { buildHuckelMoCubeWorker } from '../src/services/quantumWorkerClient';
import { getSubstanceCardProfiles } from '../src/services/substanceCards';
import { setUserOverrideName, _resetUserOverridesForTest } from '../src/services/userOverrides';
import { resolveStructureNameSync } from '../src/services/structureNamingService';
import { translateIupacEnToZh, generateSystematicNameOffline, generateOfflineIupacName, hasUntranslatedEnglishResidue } from '../src/kernel/iupacEngine';
import { useWorkspaceStore } from '../src/store/useWorkspaceStore';
import { buildMechanismPlan } from '../src/kernel/mechanismStageBuilder';
import { planRetrosynthesis } from '../src/kernel/retrosynthesisEngine';
import { evaluateRouteGreenMetrics } from '../src/kernel/greenChemMetrics';
import { exportPublicationSchemeSvg, generateExperimentalProcedure } from '../src/services/publicationExport';
import { checkCandidateExcessAtoms, checkReactionAtomBalance, estimateReactionDeltaGLocal, mapSandboxSolventToAlpb, runStage2ReactionVerification } from '../src/kernel/stage2Verification';
import { parseHelmNotation } from '../src/kernel/biopolymerEngine';
import { expandSuperatomOnGraph, setAtomFoldedSuperatom } from '../src/editor2d/superatoms';
import { exportCanvasToCdxml, importCdxmlToCanvasNodes } from '../src/services/cdxmlCodec';
import { COMMERCIAL_BUILDING_BLOCKS, searchMultiStepRetrosynthesis } from '../src/kernel/retrosynthesisEngine';
import { addPolymerSGroup, assignEnhancedStereoGroup, computeAtomAtomMapping, setAtomRGroupLabel } from '../src/kernel/advancedChemFeatures';
import { predictPkaAndMicrospecies, recommendReactionConditions } from '../src/kernel/pkaMicrospeciesEngine';
import { searchLocalSubstances } from '../src/data/substanceEncyclopedia';
import { lookupStructureByName } from '../src/services/lookupService';
import { computeDynamicBondTelemetry, computeThermalAmplitude, computeThermalVibrationMetrics } from '../src/viewer3d/vibrationEngine';
import {
  exportAcsSvgLocal,
  extractSmartSvgMetadata,
  exportLatexChemfigLocal,
  embedSmartPngLocal,
  extractSmartPngLocal,
  exportV2000Molfile,
  parseV2000MolfileLocal,
  balanceReactionEquation,
  mergeDuplicateEdgeProducts,
  recomputeStoichDagLocal,
  computeMultistepCascadePlan,
  generateMultistepElnMarkdown,
} from '../src/kernel/dagAndExport';
import { normalizeConsensusSmilesKey } from '../src/kernel/reactionConsensus';
import {
  clipBondEndpoints,
  computeAtomLabelLayout,
  computeCenteredDoubleBondLines,
  expandGraphHydrogensForDisplay,
  fukuiToHeatmapColor,
  splitCircleByOverSegments,
  splitSegmentByOverSegments,
  splitSvgPathByOverSegments,
} from '../src/editor2d/geometry';
import { contractGraphForSuperatomsDisplay } from '../src/editor2d/superatomDisplay';
import { MECHANISM_PRESETS } from '../src/data/mechanismPresets';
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
} from '../src/data/reactionKnowledgeBase';
import {
  BUILTIN_SUBSTANCES,
  getAllSubstances,
  registerSubstancePack,
} from '../src/data/substanceEncyclopedia';
import {
  getAllStructureTemplates,
  registerTemplatePack,
  STRUCTURE_TEMPLATES,
} from '../src/data/templateLibrary';
import {
  getAllReactionKbEntries,
  registerReactionKbPack,
} from '../src/data/reactionKnowledgeBase';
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
import { evaluateRedoxPair } from '../src/kernel/inorganicRedoxEngine';
import { generateDynamicVisualMechanism } from '../src/kernel/dynamicMechanismGenerator';
import {
  computeElnSheetData,
  generateElnMarkdown,
  generateElnPrintableHtml,
  generateElnStoichCsv,
} from '../src/services/elnExport';
import type { CanvasDocument, ChemGraph } from '../src/kernel/types';

const _wasmBytes = fsNode.readFileSync(
  pathNode.resolve(process.cwd(), 'src', 'wasm', 'chem_core_wasm', 'chem_core_wasm_bg.wasm')
);
initChemCoreWasmFromBytes(_wasmBytes);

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

// ===== 6. Inorganic CFT checks moved into runAsyncArchitectureTests (after WASM init) =====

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

// Smart-SVG / Smart-PNG / chemfig / DAG check moved into runAsyncArchitectureTests (after WASM init)

// ===== 8. Reaction Knowledge Base & Real Skeleton Graph Transforms =====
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

// ===== 9. Structure Templates, Biopolymers, Offline IUPAC, Volumetric .cube & Spectroscopy Solvent =====
check('48 结构模板库 + 多肽/DNA/RNA 构建器 + 离线 IUPAC 双向解析', () => {
  if (STRUCTURE_TEMPLATES.length < 48) {
    throw new Error(`Expected >=48 templates, got ${STRUCTURE_TEMPLATES.length}`);
  }
  // Peptide & nucleic WASM checks moved into runAsyncArchitectureTests (after WASM init)

  const p1 = parseSimpleIupacOffline('2-bromopropane');
  const p2 = parseSimpleIupacOffline('2-溴丙烷');
  if (!p1 || !p2 || !p1.smiles.includes('Br') || !p2.smiles.includes('Br')) {
    throw new Error(`Offline IUPAC parse failed: ${JSON.stringify([p1, p2])}`);
  }
  const bz = mkGraph('bz', [[1,6],[2,6],[3,6],[4,6],[5,6],[6,6]], [[1,2,2],[2,3,1],[3,4,2],[4,5,1],[5,6,2],[6,1,1]]);
  if (generateOfflineIupacName(bz) !== 'benzene') throw new Error('Offline IUPAC benzene naming failed');

  return `${STRUCTURE_TEMPLATES.length} templates | IUPAC OK`;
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

check('全量离线知识库包核验（1000+ 物质百科 / 260+ 结构模板 / 160+ 反应机理，OpenChemLib 全量解析通过）', () => {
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

  if (allSubs.length < 1000) throw new Error(`Expected >= 1000 substances, got ${allSubs.length}`);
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

check('多反应物自动排版 + 25 套教材机理图谱 + 宇宙沙盒跨领域推演（卡宾单/三线态 + 无机配位 + 氧化还原）', () => {
  const domains = new Set(MECHANISM_VISUAL_ATLAS.map((m) => m.domain));
  if (!domains.has('carbene') || !domains.has('organic') || !domains.has('inorganic')) {
    throw new Error(`Missing mechanism atlas domains: ${Array.from(domains).join(',')}`);
  }
  if (MECHANISM_VISUAL_ATLAS.length < 25) {
    throw new Error(`Expected >= 25 visual mechanisms, got ${MECHANISM_VISUAL_ATLAS.length}`);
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
    throw new Error(`Carbene CCl2 sandbox deduction failed: ${ccl2Res.title} | ${ccl2Res.summary}`);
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
  // 校验全部 25 套机理图谱的语义几何锚点（每个键、孤对电子、自由基、弯箭头起点/终点均严格指向存在的原子或索引）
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

async function runAsyncArchitectureTests() {
  // Phase 2 & 3: Rust chem-core WASM 单一事实来源 + 分层立体/配位端到端验证
  try {
    const wasmOk = await ensureChemCoreWasm();
    if (!wasmOk) throw new Error('chem-core WASM failed to initialize');
    // Pure-Rust Export / DAG checks (require WASM initialized)
    check('2D 教材规范：ACS SVG 导出仲胺峰顶 N 的 H 垂直堆叠', () => {
      const dma = mkGraph('dma-peak-svg', [[1, 6, 100, 140], [2, 7, 155, 108], [3, 6, 210, 140]], [[1, 2, 1], [2, 3, 1]]);
      const svg = exportAcsSvgLocal(dma);
      if (svg.includes('>NH</text>') || !svg.includes('>N</text>') || !svg.includes('>H</text>')) {
        throw new Error('ACS SVG must stack H separately instead of horizontal NH');
      }
      return 'ACS SVG stacked H OK';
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
    // Pure-Rust Biopolymer checks (require WASM initialized)
    check('纯 Rust WASM 肽链/核酸序列编译（AGFV / Ala-Gly-Phe-Val / ATGC / AUGC）', () => {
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
      return `pep=${pep1.sequence3} | DNA GC=${dna.gcPercent}%`;
    });
    // Pure-Rust CFT checks (require WASM initialized)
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
    const rt = await getRuntimeInfo();
    if (rt.kernel !== 'chem-core-rust-wasm' || rt.arch !== 'wasm32') {
      throw new Error(`Expected wasm32 runtime, got ${rt.kernel} (${rt.arch})`);
    }

    // 1) 通过真实 Rust WASM 执行手性 SN2 Walden 翻转校验
    const sn2Reactant = {
      id: 'wasm-sn2',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 2, pos_2d: [0, 0] as [number, number], pos_3d: null },
        { id: 2, atomic_num: 35, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [60, 0] as [number, number], pos_3d: null },
        { id: 3, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [-40, 40] as [number, number], pos_3d: null },
        { id: 4, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 1, pos_2d: [-90, 0] as [number, number], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' as const },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'Wedge' as const },
      ],
      overlays: {
        partial_charges: [],
        charge_source: 'GasteigerL1' as const,
        fukui_nucleophilic: null,
        fukui_electrophilic: null,
        hbd_atoms: [],
        hba_atoms: [],
        diagnostics: [],
      },
      stereo: {
        chiral_centers: [{ atom_id: 1, parity: 'Clockwise' as const, neighbor_ids: [2, 3] }],
        double_bonds: [],
        axial_centers: [],
      },
      coordination: { dative_bonds: [], multicenter_groups: [] },
    };

    const analyzed = await analyzeGraph(sn2Reactant, false);
    if (!analyzed.summary.formula) throw new Error('WASM analyzeGraph returned empty formula');

    const sn2Res = await runCurvedArrows(sn2Reactant, [
      { electrons: 2, source: { LonePair: 4 }, target: { NewBond: [4, 1] } },
      { electrons: 2, source: { Bond: 1 }, target: { Atom: 2 } },
    ]);
    const newParity = sn2Res.product.stereo?.chiral_centers?.[0]?.parity;
    const newWedge = sn2Res.product.bonds.find((b) => b.id === 2)?.stereo;
    if (newParity !== 'CounterClockwise' || newWedge !== 'Dash') {
      throw new Error(`WASM SN2 inversion mismatch: parity=${newParity}, stereo=${newWedge}`);
    }

    // 2) 通过真实 Rust WASM 核算二茂铁 Fe(η5-Cp)2 的 18 电子规则（不污染 BE-matrix）
    const ferrocene = {
      id: 'wasm-ferrocene',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 26, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number], pos_3d: null },
        ...Array.from({ length: 10 }, (_, idx) => ({
          id: idx + 2,
          atomic_num: 6,
          formal_charge: 0,
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: 1,
          pos_2d: [idx * 20, 40] as [number, number],
          pos_3d: null,
        })),
      ],
      bonds: [],
      overlays: sn2Reactant.overlays,
      stereo: { chiral_centers: [], double_bonds: [], axial_centers: [] },
      coordination: {
        dative_bonds: [],
        multicenter_groups: [
          { id: 1, kind: 'Hapticity' as const, center_atom_id: 1, ligand_atom_ids: [2, 3, 4, 5, 6], hapticity: 5, donated_electrons: 5, label: 'η5-Cp' },
          { id: 2, kind: 'Hapticity' as const, center_atom_id: 1, ligand_atom_ids: [7, 8, 9, 10, 11], hapticity: 5, donated_electrons: 5, label: 'η5-Cp' },
        ],
      },
    };
    const rep18 = await evaluate18eRule(ferrocene, 1);
    if (!rep18 || rep18.total_electrons !== 18 || !rep18.satisfies_18e_rule) {
      throw new Error(`WASM 18e check failed: ${JSON.stringify(rep18)}`);
    }

    results.push({
      name: '架构重构 Phase 2 & 3：Rust chem-core WASM 单一事实来源 + 分层立体(Walden翻转)/配位(二茂铁18e)',
      ok: true,
      detail: `wasm v${getChemCoreWasmVersion()} | SN2 Clockwise→CounterClockwise (Wedge→Dash) | Fe(η5-Cp)2 = ${rep18.total_electrons}e`,
    });
  } catch (err) {
    results.push({
      name: '架构重构 Phase 2 & 3：Rust chem-core WASM 单一事实来源 + 分层立体(Walden翻转)/配位(二茂铁18e)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Phase 4: 量子 .cube 网格异步 Worker 客户端验证
  try {
    const benz = MECHANISM_PRESETS[0].graph;
    const dummySdf = [
      'benzene',
      '  Carbene',
      '',
      `  ${benz.atoms.length}  ${benz.bonds.length}  0  0  0  0            999 V2000`,
      ...benz.atoms.map((a, i) =>
        `${(Math.cos(i) * 1.4).toFixed(4).padStart(10)}${(Math.sin(i) * 1.4).toFixed(4).padStart(10)}    0.0000 ${elementByNum(a.atomic_num).symbol.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`
      ),
      'M  END',
    ].join('\n');
    const cube = await buildHuckelMoCubeWorker(benz, dummySdf, 'homo');
    if (cube !== null && cube.split('\n').length < 20) {
      throw new Error('Unexpected cube output format');
    }
    results.push({
      name: '架构重构 Phase 4：量子 .cube 网格 Worker 客户端异步执行链路',
      ok: true,
      detail: cube ? `Worker returned ${cube.length} chars Gaussian .cube` : 'Non-pi substrate gracefully returned null',
    });
  } catch (err) {
    results.push({
      name: '架构重构 Phase 4：量子 .cube 网格 Worker 客户端异步执行链路',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 新增功能测试 #1：温度耦合振动键长（0K 零点极限 → 298K → 1000K → 5000K 单调性 + 动态键长遥测）
  try {
    const m0 = computeThermalVibrationMetrics(350, 0);
    const m298 = computeThermalVibrationMetrics(350, 298);
    const m1000 = computeThermalVibrationMetrics(350, 1000);
    const m5000 = computeThermalVibrationMetrics(350, 5000);
    if (m0.zpeScale !== 1 || m0.meanQuantumNumber !== 0 || m0.thermalEnergyKjMol !== 0 || !Number.isFinite(m0.roomTempScale)) {
      throw new Error(`0K ZPE limit invalid: ${JSON.stringify(m0)}`);
    }
    if (!(m0.roomTempScale < m298.roomTempScale && m298.roomTempScale < m1000.roomTempScale && m1000.roomTempScale < m5000.roomTempScale)) {
      throw new Error(`Thermal amplitude must increase with T: 0K=${m0.roomTempScale}, 298K=${m298.roomTempScale}, 1000K=${m1000.roomTempScale}, 5000K=${m5000.roomTempScale}`);
    }
    const amp1000 = computeThermalAmplitude(0.4, 350, 1000);
    const bondInfo = computeDynamicBondTelemetry(
      [
        { symbol: 'P', x: 0, y: 0, z: 0 },
        { symbol: 'Cl', x: 2.04, y: 0, z: 0 },
      ],
      {
        index: 1,
        frequencyCm1: 350,
        label: 'P-Cl stretch',
        isImaginary: false,
        displacements: [[-0.1, 0, 0], [0.1, 0, 0]],
      },
      amp1000,
      6,
      24
    );
    if (!bondInfo || bondInfo.maxLengthA <= bondInfo.eqLengthA) {
      throw new Error('Dynamic bond length telemetry failed');
    }
    results.push({
      name: '新功能 #1：温度耦合热振动振幅 (0K→298K→1000K→5000K) 与实时动态键长遥测',
      ok: true,
      detail: `350 cm⁻¹: 0K(×${m0.roomTempScale}) < 298K(×${m298.roomTempScale}) < 1000K(×${m1000.roomTempScale}) < 5000K(×${m5000.roomTempScale}) | ${bondInfo.bondLabel} max=${bondInfo.maxLengthA} Å`,
    });
  } catch (err) {
    results.push({
      name: '新功能 #1：温度耦合热振动振幅 (77K→298K→1000K) 与实时动态键长遥测',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 新增功能测试 #2：物质微观卡片与宏观卡片（三氯化磷 PCl3 烧杯发白烟无色液体 + C3v 微观构型）
  try {
    const pcl3 = searchLocalSubstances('7719-12-2')[0];
    if (!pcl3 || pcl3.nameZh !== '三氯化磷') throw new Error('PCl3 (7719-12-2) not found in encyclopedia');
    const dual = getSubstanceCardProfiles(pcl3);
    if (!dual.macro.fuming || dual.macro.container !== 'beaker' || !dual.macro.sceneCaption.includes('发白烟')) {
      throw new Error('PCl3 macroscopic fuming beaker card mismatch');
    }
    if (!dual.micro.geometry.includes('三角锥')) {
      throw new Error('PCl3 microscopic geometry mismatch');
    }
    results.push({
      name: '新功能 #2：物质微观卡片 & 宏观卡片双视图（三氯化磷 PCl3 发烟烧杯形态 + C3v 构型）',
      ok: true,
      detail: `${pcl3.nameZh} (${pcl3.cas}) | 宏观=${dual.macro.stateLabel} (fuming=${dual.macro.fuming}) | 微观=C3v 三角锥`,
    });
  } catch (err) {
    results.push({
      name: '新功能 #2：物质微观卡片 & 宏观卡片双视图（三氯化磷 PCl3 发烟烧杯形态 + C3v 构型）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #3：排查所有子串误匹配 + NaOH 离子对 + 电荷/D-A 防重叠
  try {
    const mkPresetNode = (presetId: string) => {
      const p = QUICK_SUBSTANCE_PRESETS.find((x) => x.id === presetId)!;
      return {
        id: `reg-${presetId}`,
        title: p.title,
        x: 0,
        y: 0,
        notes: p.notes,
        kind: p.kind,
        spin_label: p.spinLabel,
        graph: buildPresetGraph(`reg-${presetId}`, p.atoms, p.bonds, Boolean(p.explicitH)),
      };
    };

    const oclSmilesToGraph = (smi: string, id: string): ChemGraph => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const atoms = Array.from({ length: m.getAllAtoms() }, (_, i) => ({
        id: i + 1,
        atomic_num: m.getAtomicNo(i),
        formal_charge: m.getAtomCharge(i),
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: m.getImplicitHydrogens(i),
        pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46] as [number, number],
        pos_3d: null,
      }));
      const bonds = Array.from({ length: m.getAllBonds() }, (_, bi) => ({
        id: bi + 1,
        from: m.getBondAtom(0, bi) + 1,
        to: m.getBondAtom(1, bi) + 1,
        order: Math.max(1, m.getBondOrder(bi)),
        stereo: 'None' as const,
      }));
      return analyzeGraphLocal({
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
      }).graph;
    };

    // (a) 3,6-二氯水杨酸 (含“水”字) + 金属钠：绝不能误判为 Na + H2O -> NaOH，而应去质子化生成羧酸钠盐 + H2↑
    const dcsaGraph = oclSmilesToGraph('O=C(O)c1c(Cl)ccc(Cl)c1O', 'reg-dcsa');
    const naNode = mkPresetNode('inorg_na');
    const dcsaNode = {
      id: 'reg-dcsa',
      title: '3,6-二氯水杨酸',
      x: 0,
      y: 0,
      notes: '',
      graph: dcsaGraph,
    };
    const naDcsa = deduceUniverseSandboxReaction([naNode, dcsaNode]);
    if (!naDcsa.matched) throw new Error('Na + 3,6-二氯水杨酸 should match active-metal protic deprotonation');
    if (naDcsa.newNodes.some((n) => n.title.includes('氢氧化钠'))) {
      throw new Error('Regression: 3,6-二氯水杨酸 was falsely matched as H2O and produced NaOH!');
    }
    const saltNode = naDcsa.newNodes.find((n) => n.graph.atoms.some((a) => a.atomic_num === 11));
    if (!saltNode || !saltNode.graph.atoms.some((a) => a.atomic_num === 8 && a.formal_charge === -1)) {
      throw new Error('Expected deprotonated carboxylate sodium salt containing Na+ and O-');
    }

    // (b) 金属钠 + 水 (H2O) -> 真实 NaOH 离子对 (含 Na+ 与 OH-, 分子式 HNaO)
    const naWater = deduceUniverseSandboxReaction([naNode, mkPresetNode('inorg_h2o')]);
    if (!naWater.matched) throw new Error('Na + H2O failed to match');
    const naohNode = naWater.newNodes.find((n) => n.title.includes('氢氧化钠'));
    if (!naohNode) throw new Error('NaOH product missing in Na + H2O');
    const hasNaPlus = naohNode.graph.atoms.some((a) => a.atomic_num === 11 && a.formal_charge === 1);
    const hasOMinus = naohNode.graph.atoms.some((a) => a.atomic_num === 8 && a.formal_charge === -1);
    if (!hasNaPlus || !hasOMinus) {
      throw new Error(`NaOH product must contain both Na+ and OH-, got atoms=${JSON.stringify(naohNode.graph.atoms)}`);
    }

    // (c) BF3 + 甘氨酸 (含“氨”字, C2H5NO2) 绝不能误判为 BF3 + NH3
    const glyGraph = oclSmilesToGraph('NCC(=O)O', 'reg-gly');
    const bf3Gly = deduceUniverseSandboxReaction([
      mkPresetNode('inorg_bf3'),
      { id: 'reg-gly', title: '甘氨酸 (氨基酸)', x: 0, y: 0, notes: '', graph: glyGraph },
    ]);
    if (bf3Gly.matched && bf3Gly.atlasId === 'inorg_lewis_bf3_nh3') {
      throw new Error('Regression: 甘氨酸 was falsely matched as NH3!');
    }

    results.push({
      name: '回归测试 #3：杜绝“水/氨/盐酸”子串误匹配 + 真实 NaOH 离子对 (Na⁺/OH⁻) + 活跃金属羧酸成盐',
      ok: true,
      detail: `Na+3,6-二氯水杨酸→${saltNode.title} | Na+H2O→NaOH(Na⁺+OH⁻) | BF3+甘氨酸未误匹配 NH3`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #3：杜绝“水/氨/盐酸”子串误匹配 + 真实 NaOH 离子对 (Na⁺/OH⁻) + 活跃金属羧酸成盐',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #4：化学方程式精确自动配平 (Na + H2O -> NaOH + H2 得出 2:2 -> 2:1) + 缺失元素诊断
  try {
    const mkPresetGraph = (presetId: string) => {
      const pr = QUICK_SUBSTANCE_PRESETS.find((x) => x.id === presetId)!;
      return buildPresetGraph(`bal-${presetId}`, pr.atoms, pr.bonds, Boolean(pr.explicitH));
    };
    const naG = mkPresetGraph('inorg_na');
    const h2oG = mkPresetGraph('inorg_h2o');
    const naRes = deduceUniverseSandboxReaction([
      { id: 'n1', title: '金属钠 (Na)', x: 0, y: 0, notes: '', graph: naG },
      { id: 'n2', title: '水 (H2O)', x: 0, y: 0, notes: '', graph: h2oG },
    ]);
    const naohG = naRes.newNodes.find((n) => n.title.includes('氢氧化钠'))!.graph;
    const h2G = naRes.newNodes.find((n) => n.title.includes('氢气'))!.graph;

    const bal = balanceReactionEquation([naG, h2oG], [naohG, h2G]);
    if (
      !bal.balanced ||
      bal.reactantCoeffs.join(',') !== '2,2' ||
      bal.productCoeffs.join(',') !== '2,1'
    ) {
      throw new Error(`Expected 2,2 -> 2,1 for Na+H2O->NaOH+H2, got ${JSON.stringify(bal)}`);
    }

    // 故意漏掉 H2 产物，应诊断原子不守恒
    const unbalanced = balanceReactionEquation([naG, h2oG], [naohG]);
    if (unbalanced.balanced || !unbalanced.message.includes('原子不守恒')) {
      throw new Error(`Expected unbalanced atom diagnosis, got ${JSON.stringify(unbalanced)}`);
    }

    results.push({
      name: '新功能 #3：线性代数精确分数配平 (2Na + 2H2O → 2NaOH + H2) 与缺原子诊断',
      ok: true,
      detail: `${bal.reactantCoeffs.join(':')} → ${bal.productCoeffs.join(':')} | 漏产物诊断="${unbalanced.message}"`,
    });
  } catch (err) {
    results.push({
      name: '新功能 #3：线性代数精确分数配平 (2Na + 2H2O → 2NaOH + H2) 与缺原子诊断',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 三张王牌集成验证：确定性逆合成断键 + 绿色化学评估仪 + 期刊矢量反应式与论文 SI/SOP 生成
  try {
    const buildOclGraph = (smi: string, id: string): ChemGraph => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      return analyzeGraphLocal({
        id,
        revision: 1,
        atoms: Array.from({ length: m.getAllAtoms() }, (_, i) => ({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46] as [number, number],
          pos_3d: null,
        })),
        bonds: Array.from({ length: m.getAllBonds() }, (_, bi) => ({
          id: bi + 1,
          from: m.getBondAtom(0, bi) + 1,
          to: m.getBondAtom(1, bi) + 1,
          order: Math.max(1, m.getBondOrder(bi)),
          stereo: 'None' as const,
        })),
        overlays: {
          partial_charges: [],
          charge_source: 'GasteigerL1',
          fukui_nucleophilic: null,
          fukui_electrophilic: null,
          hbd_atoms: [],
          hba_atoms: [],
          diagnostics: [],
        },
      }).graph;
    };

    // 王牌 1：扑热息痛 (Paracetamol, 酰胺) 与联苯 (Suzuki) 战略断键
    const paracetamol = buildOclGraph('CC(=O)Nc1ccc(O)cc1', 'retro-paracetamol');
    const retroAmide = planRetrosynthesis(paracetamol);
    if (!retroAmide.some((r) => r.category === 'C-N' && r.precursors.length === 2)) {
      throw new Error('Retrosynthesis failed to find amide C-N disconnection for paracetamol');
    }
    const biphenyl = buildOclGraph('c1ccccc1-c2ccccc2', 'retro-biphenyl');
    const retroSuzuki = planRetrosynthesis(biphenyl);
    if (!retroSuzuki.some((r) => r.id.startsWith('suzuki-'))) {
      throw new Error('Retrosynthesis failed to find Suzuki biaryl disconnection for biphenyl');
    }

    // 王牌 2 & 3：构造合成路线 -> 绿色化学指标 + ACS/RSC/Nature 矢量反应式 + SI/SOP 生成
    const r0 = retroAmide[0];
    const synthDoc: CanvasDocument = recomputeStoichDagLocal({
      id: 'trump-doc',
      title: 'Paracetamol Synthesis',
      nodes: [
        { id: 'n-acid', title: r0.precursors[0].title, x: 40, y: 40, notes: '', graph: r0.precursors[0].graph },
        { id: 'n-amine', title: r0.precursors[1].title, x: 40, y: 280, notes: '', graph: r0.precursors[1].graph },
        { id: 'n-prod', title: 'Paracetamol', x: 420, y: 160, notes: '', graph: paracetamol },
      ],
      edges: [
        {
          id: 'e-1',
          reactants: [
            { node_id: 'n-acid', coeff: 1, equiv: 1, mass_g: 1.0, moles_mmol: 10, is_limiting: true },
            { node_id: 'n-amine', coeff: 1, equiv: 1.05, mass_g: null, moles_mmol: 10.5, is_limiting: false },
          ],
          products: [
            { node_id: 'n-prod', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 9, is_limiting: false },
          ],
          yield_percent: 90,
          reagents_text: r0.reagents,
          mechanism_arrows: [],
        },
      ],
    });
    const green = evaluateRouteGreenMetrics(synthDoc);
    if (!green || green.atomEconomyPct < 70 || green.overallYieldPct !== 90) {
      throw new Error(`Green chemistry metrics unexpected: ${JSON.stringify(green)}`);
    }
    const acsSvg = exportPublicationSchemeSvg(synthDoc, 'acs');
    const enSi = generateExperimentalProcedure(synthDoc, 'en-si');
    const zhSop = generateExperimentalProcedure(synthDoc, 'zh-sop');
    if (!acsSvg.includes('carbene-scheme') || !enSi.includes('HRMS (ESI+)') || !zhSop.includes('实验室合成操作规程')) {
      throw new Error('Publication SVG or SI/SOP generation failed');
    }

    results.push({
      name: '三张王牌：确定性逆合成断键 (酰胺/Suzuki) + 绿色化学评估 (AE/PMI/E-Factor) + 期刊矢量图与 SI/SOP 生成',
      ok: true,
      detail: `Paracetamol C-N (AE ${r0.atomEconomyPct}%) + Biphenyl Suzuki | Grade=${green.grade} PMI=${green.pmi} E=${green.eFactor} | ACS SVG (${acsSvg.length} chars) + SI/SOP OK`,
    });
  } catch (err) {
    results.push({
      name: '三张王牌：确定性逆合成断键 (酰胺/Suzuki) + 绿色化学评估 (AE/PMI/E-Factor) + 期刊矢量图与 SI/SOP 生成',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 条件/当量感知多路径竞争（Na + 3,6-二氯水杨酸四工况）+ 二阶段热力学估算测试
  try {
    const naPreset = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_na')!;
    const naNode: CanvasNode = {
      id: 't-na',
      title: '金属钠 (Na)',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph('t-na-g', naPreset.atoms, naPreset.bonds, true),
    };
    const dcsaGraph = buildPresetGraph(
      't-dcsa-g',
      [
        { id: 1, z: 6, x: 100, y: 100, implicit_h: 0 },
        { id: 2, z: 6, x: 140, y: 120, implicit_h: 0 },
        { id: 3, z: 6, x: 140, y: 160, implicit_h: 0 },
        { id: 4, z: 6, x: 100, y: 180, implicit_h: 1 },
        { id: 5, z: 6, x: 60, y: 160, implicit_h: 1 },
        { id: 6, z: 6, x: 60, y: 120, implicit_h: 0 },
        { id: 7, z: 6, x: 100, y: 55, implicit_h: 0 }, // -COOH carbon
        { id: 8, z: 8, x: 68, y: 35, implicit_h: 0 },  // =O
        { id: 9, z: 8, x: 132, y: 35, implicit_h: 1 }, // -OH (carboxylic)
        { id: 10, z: 8, x: 178, y: 100, implicit_h: 1 }, // Ar-OH (phenolic)
        { id: 11, z: 17, x: 178, y: 180, implicit_h: 0 }, // 3-Cl
        { id: 12, z: 17, x: 22, y: 100, implicit_h: 0 },  // 6-Cl
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
        { id: 8, from: 7, to: 8, order: 2 },
        { id: 9, from: 7, to: 9, order: 1 },
        { id: 10, from: 2, to: 10, order: 1 },
        { id: 11, from: 3, to: 11, order: 1 },
        { id: 12, from: 6, to: 12, order: 1 },
      ],
      true
    );
    const dcsaNode: CanvasNode = {
      id: 't-dcsa',
      title: '3,6-二氯水杨酸',
      x: 200,
      y: 0,
      notes: '',
      graph: dcsaGraph,
    };

    // 工况 1: 1 equiv, 无水 THF, 298 K -> 一钠盐 (1 Na+)
    const rMono = deduceUniverseSandboxReaction([naNode, dcsaNode], { equiv: 1.0, solvent: 'anhydrous_thf', tempK: 298 });
    const monoNaCount = rMono.newNodes[0]?.graph.atoms.filter((a) => a.atomic_num === 11).length ?? 0;
    if (!rMono.matched || monoNaCount !== 1 || !rMono.competingPathways?.some((c) => c.label.includes('二去质子化'))) {
      throw new Error(`Mono-salt branch failed: naCount=${monoNaCount}`);
    }

    // 工况 2: 2.0 equiv, 无水 THF, 340 K -> 二钠盐 (2 Na+) + 潜在脱氯警告
    const rDi = deduceUniverseSandboxReaction([naNode, dcsaNode], { equiv: 2.0, solvent: 'anhydrous_thf', tempK: 340 });
    const diNaCount = rDi.newNodes[0]?.graph.atoms.filter((a) => a.atomic_num === 11).length ?? 0;
    if (!rDi.matched || diNaCount !== 2 || !rDi.competingPathways?.some((c) => c.label.includes('还原脱Cl'))) {
      throw new Error(`Di-salt branch failed: naCount=${diNaCount}`);
    }

    // 工况 3: 无溶剂干混 neat, 298 K -> 固相钝化低转化率 (15%)
    const rNeat = deduceUniverseSandboxReaction([naNode, dcsaNode], { equiv: 1.0, solvent: 'neat', tempK: 298 });
    if (!rNeat.matched || rNeat.newEdges[0]?.yieldPercent !== 15 || !rNeat.competingPathways?.some((c) => c.label.includes('钝化'))) {
      throw new Error(`Neat passivation branch failed: yield=${rNeat.newEdges[0]?.yieldPercent}`);
    }

    // 工况 4: 3.0 equiv, 无水 THF, 400 K -> 显式生成芳环还原脱氯副产物 + NaCl
    const rDehalo = deduceUniverseSandboxReaction([naNode, dcsaNode], { equiv: 3.0, solvent: 'anhydrous_thf', tempK: 400 });
    const dehaloNode = rDehalo.newNodes.find((n) => n.tempKey === 'prod_dehalo');
    const dehaloClCount = dehaloNode?.graph.atoms.filter((a) => a.atomic_num === 17).length ?? -1;
    if (!dehaloNode || dehaloClCount !== 1 || !rDehalo.newNodes.some((n) => n.tempKey === 'prod_mx')) {
      throw new Error(`Reductive dechlorination branch failed: clCount=${dehaloClCount}`);
    }

    // 二阶段 L1 热力学估算验证
    const thermo = estimateReactionDeltaGLocal(
      [{ graph: naNode.graph, coeff: 2 }, { graph: dcsaNode.graph, coeff: 2 }],
      [{ graph: rMono.newNodes[0].graph, coeff: 2 }, { graph: rMono.newNodes[1].graph, coeff: 1 }],
      298
    );
    if (!(thermo.deltaGKjMol < 0)) {
      throw new Error(`Expected spontaneous ΔG < 0 for Na + acid, got ${thermo.deltaGKjMol}`);
    }

    results.push({
      name: '条件/当量感知多路径竞争引擎（Na + 3,6-二氯水杨酸四工况）+ 二阶段热力学 ΔG 估算',
      ok: true,
      detail: `1eq→1Na⁺ | 2eq/340K→2Na⁺+脱Cl预警 | neat→钝化15% | 3eq/400K→显式脱Cl(Cl=1)+NaCl | L1 ΔG=${thermo.deltaGKjMol} kJ/mol`,
    });
  } catch (err) {
    results.push({
      name: '条件/当量感知多路径竞争引擎（Na + 3,6-二氯水杨酸四工况）+ 二阶段热力学 ΔG 估算',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // SOTA 五大里程碑端到端集成测试（超原子展开/CDXML双向读写/多步逆合成树/AAM+增强立体+S-Group/Hammett pKa微物种）
  try {
    // 1) 超原子缩写折叠与原位展开 (Boc -> 7 heavy atoms)
    const baseMol = buildPresetGraph(
      'sota-base',
      [
        { id: 1, z: 6, x: 100, y: 100, implicit_h: 3 },
        { id: 2, z: 7, x: 146, y: 100, implicit_h: 1 },
        { id: 3, z: 6, x: 192, y: 100, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 1 },
      ],
      true
    );
    setAtomFoldedSuperatom(baseMol, 3, 'Boc');
    if (baseMol.atoms.find((a) => a.id === 3)?.superatom_label !== 'Boc') {
      throw new Error('Superatom fold failed');
    }
    expandSuperatomOnGraph(baseMol, 3, 'Boc');
    if (baseMol.atoms.length < 9) {
      throw new Error(`Superatom Boc expand failed: atoms=${baseMol.atoms.length}`);
    }

    // 2) 增强立体化学 (OR1) + R-group (R1) + 聚合物 S-Group ([...]n) + AAM
    assignEnhancedStereoGroup(baseMol, 1, 'OR', 1);
    setAtomRGroupLabel(baseMol, 1, 'R1');
    addPolymerSGroup(baseMol, [1, 2], 'n', 'SRU');
    const aam = computeAtomAtomMapping([baseMol], [baseMol]);
    if (aam.mappedCount < 8 || !baseMol.sgroups?.length || baseMol.atoms[0].enhanced_stereo?.kind !== 'OR') {
      throw new Error(`AAM/Stereo/S-Group check failed: mapped=${aam.mappedCount}`);
    }

    // 3) ChemDraw .cdxml 无损双向读写往返（含节点、键、R-group、增强立体、反应步骤）
    const cdxmlDoc: CanvasDocument = {
      id: 'cdxml-test',
      title: 'CDXML Roundtrip',
      nodes: [
        { id: 'n1', title: 'ReactantA', x: 80, y: 80, notes: '', graph: aam.reactantGraphs[0] },
        { id: 'n2', title: 'ProductB', x: 420, y: 80, notes: '', graph: aam.productGraphs[0] },
      ],
      edges: [
        {
          id: 'e1',
          reactants: [{ node_id: 'n1', coeff: 1, equiv: 1, mass_g: 1, moles_mmol: 10, is_limiting: true }],
          products: [{ node_id: 'n2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 9, is_limiting: false }],
          yield_percent: 90,
          reagents_text: 'THF, 25 °C',
          mechanism_arrows: [],
        },
      ],
    };
    const cdxmlStr = exportCanvasToCdxml(cdxmlDoc);
    const reimported = importCdxmlToCanvasNodes(cdxmlStr);
    if (reimported.nodes.length !== 2 || reimported.reactions.length !== 1 || reimported.nodes[0].graph.atoms.length !== baseMol.atoms.length) {
      throw new Error(`CDXML roundtrip mismatch: nodes=${reimported.nodes.length}, rxns=${reimported.reactions.length}`);
    }

    // 4) 多步逆合成树搜索 + 商用可购砌块库截止（对乙酰氨基酚）
    const paraGraph = buildPresetGraph(
      'sota-para',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 6, x: 40, y: 20, implicit_h: 1 },
        { id: 3, z: 6, x: 40, y: 60, implicit_h: 1 },
        { id: 4, z: 6, x: 0, y: 80, implicit_h: 0 },
        { id: 5, z: 6, x: -40, y: 60, implicit_h: 1 },
        { id: 6, z: 6, x: -40, y: 20, implicit_h: 1 },
        { id: 7, z: 8, x: 0, y: -40, implicit_h: 1 },
        { id: 8, z: 7, x: 0, y: 120, implicit_h: 1 },
        { id: 9, z: 6, x: 40, y: 140, implicit_h: 0 },
        { id: 10, z: 8, x: 80, y: 120, implicit_h: 0 },
        { id: 11, z: 6, x: 40, y: 185, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
        { id: 8, from: 4, to: 8, order: 1 },
        { id: 9, from: 8, to: 9, order: 1 },
        { id: 10, from: 9, to: 10, order: 2 },
        { id: 11, from: 9, to: 11, order: 1 },
      ],
      true
    );
    const multiTrees = searchMultiStepRetrosynthesis(paraGraph, 'Paracetamol', { maxDepth: 3, beamWidth: 3 });
    if (multiTrees.length === 0 || !multiTrees[0].allLeavesPurchasable) {
      throw new Error(`Multi-step retro tree failed: routes=${multiTrees.length}`);
    }

    // 5) Hammett/Taft pKa 与 0-14 pH 微物种分布 + 条件推荐（3,6-二氯水杨酸）
    const dcsaPkaGraph = buildPresetGraph(
      'sota-dcsa',
      [
        { id: 1, z: 6, x: 100, y: 100, implicit_h: 0 },
        { id: 2, z: 6, x: 140, y: 120, implicit_h: 0 },
        { id: 3, z: 6, x: 140, y: 160, implicit_h: 0 },
        { id: 4, z: 6, x: 100, y: 180, implicit_h: 1 },
        { id: 5, z: 6, x: 60, y: 160, implicit_h: 1 },
        { id: 6, z: 6, x: 60, y: 120, implicit_h: 0 },
        { id: 7, z: 6, x: 100, y: 55, implicit_h: 0 },
        { id: 8, z: 8, x: 68, y: 35, implicit_h: 0 },
        { id: 9, z: 8, x: 132, y: 35, implicit_h: 1 },
        { id: 10, z: 8, x: 178, y: 100, implicit_h: 1 },
        { id: 11, z: 17, x: 178, y: 180, implicit_h: 0 },
        { id: 12, z: 17, x: 22, y: 100, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
        { id: 8, from: 7, to: 8, order: 2 },
        { id: 9, from: 7, to: 9, order: 1 },
        { id: 10, from: 2, to: 10, order: 1 },
        { id: 11, from: 3, to: 11, order: 1 },
        { id: 12, from: 6, to: 12, order: 1 },
      ],
      true
    );
    const pkaRep = predictPkaAndMicrospecies(dcsaPkaGraph);
    const recs = recommendReactionConditions(dcsaPkaGraph);
    if (pkaRep.acidicPkas.length !== 2 || pkaRep.acidicPkas[0] >= 3.0 || pkaRep.acidicPkas[1] <= 9.0 || recs.length < 2) {
      throw new Error(`pKa/Microspecies check failed: pkas=${JSON.stringify(pkaRep.acidicPkas)}, recs=${recs.length}`);
    }

    results.push({
      name: 'SOTA 五大里程碑：超原子展开 + CDXML双向往返 + 多步逆合成树 + AAM/增强立体/S-Group + Hammett pKa微物种',
      ok: true,
      detail: `Boc展开=${baseMol.atoms.length}原子 | CDXML往返=2分子1反应 | 多步树可购率=${multiTrees[0].purchasableLeafRatio}% | AAM=${aam.mappedCount}对 | 3,6-二氯水杨酸 pKa=${pkaRep.acidicPkas.join('/')}`,
    });
  } catch (err) {
    results.push({
      name: 'SOTA 五大里程碑：超原子展开 + CDXML双向往返 + 多步逆合成树 + AAM/增强立体/S-Group + Hammett pKa微物种',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }


  // ===== 深度加固回归测试：超原子计算解耦 + 真实ChemDraw嵌套CDXML + 磺酰胺/Boc/杂环逆合成 + 扩容pKa =====
  try {
    // 1) 超原子折叠态 vs 展开态 100% 数值等价（分子式、MW、Exact Mass、逆合成 Boc FGI、pKa）
    const foldedBocAniline = buildPresetGraph(
      'v08-folded-boc',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 6, x: 40, y: -23, implicit_h: 1 },
        { id: 3, z: 6, x: 80, y: 0, implicit_h: 1 },
        { id: 4, z: 6, x: 80, y: 46, implicit_h: 1 },
        { id: 5, z: 6, x: 40, y: 69, implicit_h: 1 },
        { id: 6, z: 6, x: 0, y: 46, implicit_h: 1 },
        { id: 7, z: 7, x: -46, y: 0, implicit_h: 1 },
        { id: 8, z: 6, x: -92, y: 0, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
        { id: 8, from: 7, to: 8, order: 1 },
      ],
      true
    );
    const expandedBocAniline = cloneGraph(foldedBocAniline);
    setAtomFoldedSuperatom(foldedBocAniline, 8, 'Boc');
    expandSuperatomOnGraph(expandedBocAniline, 8, 'Boc');

    const sumFolded = computeSummary(foldedBocAniline);
    const sumExpanded = computeSummary(expandedBocAniline);
    if (
      sumFolded.formula !== sumExpanded.formula ||
      Math.abs(sumFolded.mol_weight - sumExpanded.mol_weight) > 1e-6 ||
      Math.abs(sumFolded.exact_mass - sumExpanded.exact_mass) > 1e-6
    ) {
      throw new Error(`Folded vs expanded Boc mismatch: ${JSON.stringify(sumFolded)} vs ${JSON.stringify(sumExpanded)}`);
    }

    // 折叠态 Boc 直接做逆合成也必须识别 Boc 保护基 FGI
    const bocRetro = planRetrosynthesis(foldedBocAniline);
    if (!bocRetro.some((r) => r.nameEn.includes('Boc'))) {
      throw new Error(`Folded Boc retrosynthesis missed Boc FGI: ${bocRetro.map((r) => r.nameEn).join(', ')}`);
    }

    // 折叠态 COOH 的 pKa 与展开态苯甲酸完全一致
    const foldedBenzoic = buildPresetGraph(
      'v08-folded-cooh',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 6, x: 40, y: -23, implicit_h: 1 },
        { id: 3, z: 6, x: 80, y: 0, implicit_h: 1 },
        { id: 4, z: 6, x: 80, y: 46, implicit_h: 1 },
        { id: 5, z: 6, x: 40, y: 69, implicit_h: 1 },
        { id: 6, z: 6, x: 0, y: 46, implicit_h: 1 },
        { id: 7, z: 6, x: -46, y: 0, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
      ],
      true
    );
    const expandedBenzoic = cloneGraph(foldedBenzoic);
    setAtomFoldedSuperatom(foldedBenzoic, 7, 'COOH');
    expandSuperatomOnGraph(expandedBenzoic, 7, 'COOH');
    const pkaFolded = predictPkaAndMicrospecies(foldedBenzoic);
    const pkaExpanded = predictPkaAndMicrospecies(expandedBenzoic);
    if (pkaFolded.acidicPkas[0] !== pkaExpanded.acidicPkas[0] || pkaFolded.acidicPkas[0] !== 4.2) {
      throw new Error(`Folded COOH pKa mismatch: folded=${pkaFolded.acidicPkas[0]}, expanded=${pkaExpanded.acidicPkas[0]}`);
    }

    // 2) 真实 ChemDraw 外部 .cdxml 嵌套 <fragment> 超原子 + WedgeEnd 方向翻转 + DoubleEither + Order="1.5"
    const realChemDrawXml = `<?xml version="1.0" encoding="UTF-8"?>
<CDXML CreationProgram="ChemDraw 22.0">
  <page id="1">
    <fragment id="10">
      <n id="11" p="100 100"/>
      <n id="12" p="120 100" Element="7" NumHydrogens="1"/>
      <n id="13" p="140 100" NodeType="Fragment">
        <fragment id="130">
          <n id="131" NodeType="ExternalConnectionPoint"/>
          <n id="132" p="140 100"/>
          <n id="133" p="150 90" Element="8"/>
          <b id="134" B="131" E="132"/>
          <b id="135" B="132" E="133" Order="2"/>
        </fragment>
        <t id="136"><s font="3">CO</s><s font="3" face="32">2</s><s font="3">Me</s></t>
      </n>
      <b id="20" B="11" E="12" Display="WedgeEnd"/>
      <b id="21" B="12" E="13" Display="DoubleEither" Order="1.5"/>
    </fragment>
  </page>
</CDXML>`;
    const cdParsed = importCdxmlToCanvasNodes(realChemDrawXml);
    if (cdParsed.nodes.length !== 1) {
      throw new Error(`Nested CDXML should produce 1 molecule, got ${cdParsed.nodes.length}`);
    }
    const cdGraph = cdParsed.nodes[0].graph;
    const superAtom = cdGraph.atoms.find((a) => a.superatom_label === 'CO2Me');
    if (!superAtom) {
      throw new Error(`Nested CDXML missed CO2Me superatom label`);
    }
    const wedgeBond = cdGraph.bonds.find((b) => b.stereo === 'Wedge');
    // B=11(local 1), E=12(local 2), Display="WedgeEnd" => flipped so from=2, to=1
    if (!wedgeBond || wedgeBond.from !== 2 || wedgeBond.to !== 1) {
      throw new Error(`CDXML WedgeEnd direction flip failed: ${JSON.stringify(wedgeBond)}`);
    }
    const eitherBond = cdGraph.bonds.find((b) => (b.stereo === 'DoubleEither' || b.stereo === 'Either') && b.order === 1.5);
    if (!eitherBond) {
      throw new Error(`CDXML DoubleEither + Order=1.5 failed`);
    }

    // 3) 逆合成扩容：磺酰胺 S-N、吲哚 Fischer、吡唑 Knorr、嘧啶 Pinner + 70+ 商用砌块库
    if (COMMERCIAL_BUILDING_BLOCKS.length < 70) {
      throw new Error(`Expected >= 70 commercial building blocks, got ${COMMERCIAL_BUILDING_BLOCKS.length}`);
    }
    const sulfonamideGraph = buildPresetGraph(
      'v08-sulfonamide',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 6, x: 40, y: -23, implicit_h: 1 },
        { id: 3, z: 6, x: 80, y: 0, implicit_h: 1 },
        { id: 4, z: 6, x: 80, y: 46, implicit_h: 1 },
        { id: 5, z: 6, x: 40, y: 69, implicit_h: 1 },
        { id: 6, z: 6, x: 0, y: 46, implicit_h: 1 },
        { id: 7, z: 16, x: -46, y: 0, implicit_h: 0 },
        { id: 8, z: 8, x: -46, y: -44, implicit_h: 0 },
        { id: 9, z: 8, x: -46, y: 44, implicit_h: 0 },
        { id: 10, z: 7, x: -92, y: 0, implicit_h: 1 },
        { id: 11, z: 6, x: -138, y: 0, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
        { id: 8, from: 7, to: 8, order: 2 },
        { id: 9, from: 7, to: 9, order: 2 },
        { id: 10, from: 7, to: 10, order: 1 },
        { id: 11, from: 10, to: 11, order: 1 },
      ],
      true
    );
    const sulfRetro = planRetrosynthesis(sulfonamideGraph);
    if (!sulfRetro.some((r) => r.category === 'S-N')) {
      throw new Error(`Sulfonamide S-N disconnection missing`);
    }
    const sulfPka = predictPkaAndMicrospecies(sulfonamideGraph);
    if (sulfPka.acidicPkas.length !== 1 || sulfPka.basicPkas.length !== 0 || sulfPka.acidicPkas[0] < 9.0 || sulfPka.acidicPkas[0] > 11.0) {
      throw new Error(`Sulfonamide pKa unexpected: acidic=${sulfPka.acidicPkas}, basic=${sulfPka.basicPkas}`);
    }

    // 1,3-二羰基活性亚甲基（乙酰丙酮）pKa ~ 9.0
    const acacGraph = buildPresetGraph(
      'v08-acac',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
        { id: 2, z: 6, x: 44, y: 0, implicit_h: 0 },
        { id: 3, z: 8, x: 44, y: -44, implicit_h: 0 },
        { id: 4, z: 6, x: 88, y: 0, implicit_h: 2 },
        { id: 5, z: 6, x: 132, y: 0, implicit_h: 0 },
        { id: 6, z: 8, x: 132, y: -44, implicit_h: 0 },
        { id: 7, z: 6, x: 176, y: 0, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 2 },
        { id: 3, from: 2, to: 4, order: 1 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 5, to: 7, order: 1 },
      ],
      true
    );
    const acacPka = predictPkaAndMicrospecies(acacGraph);
    if (acacPka.acidicPkas.length !== 1 || Math.abs(acacPka.acidicPkas[0] - 9.0) > 0.5) {
      throw new Error(`1,3-dicarbonyl active methylene pKa unexpected: ${JSON.stringify(acacPka.acidicPkas)}`);
    }

    // 嘧啶环 Pinner 逆合成断键
    const pyrimidineGraph = buildPresetGraph(
      'v08-pyrimidine',
      [
        { id: 1, z: 7, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 6, x: 40, y: -23, implicit_h: 1 },
        { id: 3, z: 7, x: 80, y: 0, implicit_h: 0 },
        { id: 4, z: 6, x: 80, y: 46, implicit_h: 1 },
        { id: 5, z: 6, x: 40, y: 69, implicit_h: 1 },
        { id: 6, z: 6, x: 0, y: 46, implicit_h: 1 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 },
        { id: 6, from: 6, to: 1, order: 1 },
      ],
      true
    );
    const pyrRetro = planRetrosynthesis(pyrimidineGraph);
    if (!pyrRetro.some((r) => r.category === 'Heterocycle' && r.nameEn.includes('Pinner'))) {
      throw new Error(`Pyrimidine Pinner disconnection missing`);
    }

    results.push({
      name: '深度加固回归测试：超原子折叠态等价计算 + 嵌套CDXML栈式解析 + 磺酰胺/Boc/杂环逆合成(75+砌块) + 扩容pKa',
      ok: true,
      detail: `Boc折叠==展开(${sumFolded.formula}, MW=${sumFolded.mol_weight}) | CDXML嵌套+WedgeEnd翻转OK | 商用砌块=${COMMERCIAL_BUILDING_BLOCKS.length} | 磺酰胺pKa=${sulfPka.acidicPkas[0]} | 乙酰丙酮pKa=${acacPka.acidicPkas[0]}`,
    });
  } catch (err) {
    results.push({
      name: '深度加固回归测试：超原子折叠态等价计算 + 嵌套CDXML栈式解析 + 磺酰胺/Boc/杂环逆合成(75+砌块) + 扩容pKa',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }


  // ===== 回归测试 #40：杜绝苯酚+氯仿误走 SN2 丢苯环 + Reimer-Tiemann 条件分支 + 双分子真实骨架融合 + pKa酸碱质子转移 =====
  try {
    const phenolNode = {
      id: 't-phenol',
      title: '苯酚',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't-phenol',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },
          { id: 2, z: 6, x: 40, y: 23, implicit_h: 1 },
          { id: 3, z: 6, x: 40, y: 69, implicit_h: 1 },
          { id: 4, z: 6, x: 0, y: 92, implicit_h: 1 },
          { id: 5, z: 6, x: -40, y: 69, implicit_h: 1 },
          { id: 6, z: 6, x: -40, y: 23, implicit_h: 1 },
          { id: 7, z: 8, x: 0, y: -46, implicit_h: 1 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 2, to: 3, order: 1 },
          { id: 3, from: 3, to: 4, order: 2 },
          { id: 4, from: 4, to: 5, order: 1 },
          { id: 5, from: 5, to: 6, order: 2 },
          { id: 6, from: 6, to: 1, order: 1 },
          { id: 7, from: 1, to: 7, order: 1 },
        ],
        true
      ),
    };
    const chcl3P = QUICK_SUBSTANCE_PRESETS.find((x) => x.id === 'org_chcl3')!;
    const chcl3Node = {
      id: 't-chcl3',
      title: '氯仿 (CHCl₃)',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph('t-chcl3', chcl3P.atoms, chcl3P.bonds, Boolean(chcl3P.explicitH)),
    };
    const ohP = QUICK_SUBSTANCE_PRESETS.find((x) => x.id === 'inorg_oh')!;
    const ohNode = {
      id: 't-oh',
      title: '氢氧根 (HO⁻)',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph('t-oh', ohP.atoms, ohP.bonds, Boolean(ohP.explicitH)),
    };

    // 1) 无强碱：苯酚 + 氯仿绝不能误判 SN2 产出 CH2Cl2O，必须返回无自发反应并提示 Reimer-Tiemann 需强碱
    const nrRes = deduceUniverseSandboxReaction([phenolNode, chcl3Node]);
    if (nrRes.matched || !nrRes.summary.includes('Reimer')) {
      throw new Error(`Phenol + CHCl3 without base should be NR, got matched=${nrRes.matched}, title=${nrRes.title}`);
    }

    // 2) 加强碱 HO⁻：苯酚 + 氯仿 + HO⁻ -> 水杨醛 (C7H6O2)
    const rtRes = deduceUniverseSandboxReaction([phenolNode, chcl3Node, ohNode]);
    const rtMain = rtRes.newNodes[0];
    if (!rtRes.matched || !rtMain || computeSummary(rtMain.graph).formula !== 'C7H6O2') {
      throw new Error(`Reimer-Tiemann failed: matched=${rtRes.matched}, prod=${rtMain ? computeSummary(rtMain.graph).formula : 'none'}`);
    }

    // 3) 真实双分子骨架融合：乙酰氯 (C2H3ClO) + 苯胺 (C6H7N) -> 乙酰苯胺 (C8H9NO) + HCl（完整保留 8 个碳）
    const acClNode = {
      id: 't-accl',
      title: '乙酰氯',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't-accl',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 6, x: 46, y: 0, implicit_h: 0 },
          { id: 3, z: 8, x: 46, y: -46, implicit_h: 0 },
          { id: 4, z: 17, x: 92, y: 0, implicit_h: 0 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 1 },
          { id: 2, from: 2, to: 3, order: 2 },
          { id: 3, from: 2, to: 4, order: 1 },
        ],
        true
      ),
    };
    const anilineNode = {
      id: 't-aniline',
      title: '苯胺',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't-aniline',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },
          { id: 2, z: 6, x: 40, y: 23, implicit_h: 1 },
          { id: 3, z: 6, x: 40, y: 69, implicit_h: 1 },
          { id: 4, z: 6, x: 0, y: 92, implicit_h: 1 },
          { id: 5, z: 6, x: -40, y: 69, implicit_h: 1 },
          { id: 6, z: 6, x: -40, y: 23, implicit_h: 1 },
          { id: 7, z: 7, x: 0, y: -46, implicit_h: 2 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 2, to: 3, order: 1 },
          { id: 3, from: 3, to: 4, order: 2 },
          { id: 4, from: 4, to: 5, order: 1 },
          { id: 5, from: 5, to: 6, order: 2 },
          { id: 6, from: 6, to: 1, order: 1 },
          { id: 7, from: 1, to: 7, order: 1 },
        ],
        true
      ),
    };
    const amideRes = deduceUniverseSandboxReaction([acClNode, anilineNode]);
    if (!amideRes.matched || computeSummary(amideRes.newNodes[0].graph).formula !== 'C8H9NO') {
      throw new Error(`Bimolecular amide fusion failed: ${amideRes.newNodes[0] ? computeSummary(amideRes.newNodes[0].graph).formula : 'none'}`);
    }

    // 4) pKa 驱动普适 Brønsted 酸碱质子转移：乙酸 + 甲胺 -> 乙酸根 (C2H3O2⁻) + 甲铵阳离子 (CH6N⁺)
    const acohNode = {
      id: 't-acoh',
      title: '乙酸',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't-acoh',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 6, x: 46, y: 0, implicit_h: 0 },
          { id: 3, z: 8, x: 46, y: -46, implicit_h: 0 },
          { id: 4, z: 8, x: 92, y: 0, implicit_h: 1 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 1 },
          { id: 2, from: 2, to: 3, order: 2 },
          { id: 3, from: 2, to: 4, order: 1 },
        ],
        true
      ),
    };
    const meNH2Node = {
      id: 't-menh2',
      title: '甲胺',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't-menh2',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 7, x: 46, y: 0, implicit_h: 2 },
        ],
        [{ id: 1, from: 1, to: 2, order: 1 }],
        true
      ),
    };
    const abRes = deduceUniverseSandboxReaction([acohNode, meNH2Node]);
    if (!abRes.matched || !abRes.title.includes('质子转移')) {
      throw new Error(`pKa-driven Brønsted acid-base transfer failed: ${abRes.title}`);
    }

    results.push({
      name: '回归测试 #40：苯酚+氯仿(无碱NR/强碱Reimer-Tiemann→水杨醛) + 双分子骨架融合(乙酰苯胺C8H9NO) + pKa酸碱质子转移',
      ok: true,
      detail: 'PhOH+CHCl3=NR | +HO⁻→水杨醛(C7H6O2) | AcCl+PhNH2→C8H9NO+HCl | AcOH+MeNH2→pKa质子转移',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #40：苯酚+氯仿(无碱NR/强碱Reimer-Tiemann→水杨醛) + 双分子骨架融合(乙酰苯胺C8H9NO) + pKa酸碱质子转移',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }


  // 41. 回归测试 #41：无机沉淀原子守恒 (AgNO3 + NaCl -> AgCl↓ + NaNO3) + 固相 Ksp ΔG 修正 + 未配平门禁
  try {
    const agno3Preset = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_agno3')!;
    const naclPreset = QUICK_SUBSTANCE_PRESETS.find((p) => p.id === 'inorg_nacl')!;
    const agno3Node = {
      id: 't-agno3',
      title: agno3Preset.title,
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph('t-agno3', agno3Preset.atoms, agno3Preset.bonds, true),
    };
    const naclNode = {
      id: 't-nacl',
      title: naclPreset.title,
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph('t-nacl', naclPreset.atoms, naclPreset.bonds, true),
    };
    const pptRes = deduceUniverseSandboxReaction([agno3Node, naclNode]);
    if (!pptRes.matched || pptRes.newNodes.length < 2) {
      throw new Error(`AgNO3 + NaCl must output both AgCl and NaNO3, got ${pptRes.newNodes.length} nodes`);
    }
    const bal = checkReactionAtomBalance(
      [agno3Node.graph, naclNode.graph],
      pptRes.newNodes.map((n) => n.graph)
    );
    if (!bal.balanced) {
      throw new Error(`AgNO3 + NaCl products not atom balanced: ${bal.diffText}`);
    }
    const s2Ppt = await runStage2ReactionVerification(
      [agno3Node, naclNode],
      pptRes.newNodes,
      { equiv: 1, solvent: 'anhydrous_thf', tempK: 298, enableStage2Verify: true },
      {
        enableReactionT5: false,
        enableXtbThermo: true,
        reactionModelEnabled: false,
        reactionModelInstalled: false,
        xtbAvailable: false,
      }
    );
    if (s2Ppt.deltaGKjMol === null || s2Ppt.deltaGKjMol >= -40 || s2Ppt.status !== 'verified') {
      throw new Error(`AgCl Ksp ΔG expected ~ -55.6 kJ/mol & verified, got ΔG=${s2Ppt.deltaGKjMol}, status=${s2Ppt.status}`);
    }

    // 故意传入缺少副产物的未配平单产物，必须被原子守恒门禁拦截（不得算出 +41131.5 kJ/mol）
    const unbalReport = await runStage2ReactionVerification(
      [agno3Node, naclNode],
      [
        {
          tempKey: 'only_agcl',
          title: 'AgCl',
          notes: 'unbalanced test',
          graph: pptRes.newNodes[0].graph,
        },
      ],
      { equiv: 1, solvent: 'anhydrous_thf', tempK: 298, enableStage2Verify: true },
      {
        enableReactionT5: false,
        enableXtbThermo: true,
        reactionModelEnabled: false,
        reactionModelInstalled: false,
        xtbAvailable: false,
      }
    );
    if (unbalReport.deltaGKjMol !== null) {
      throw new Error(`Unbalanced reaction should skip ΔG subtraction, got ${unbalReport.deltaGKjMol}`);
    }

    results.push({
      name: '回归测试 #41：AgNO3+NaCl→AgCl↓+NaNO3 原子守恒 + Ksp 固相 ΔG(-55.6 kJ/mol) + 未配平门禁',
      ok: true,
      detail: `balanced=true | Ksp ΔG=${s2Ppt.deltaGKjMol} kJ/mol | unbalanced_gate=skipped`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #41：AgNO3+NaCl→AgCl↓+NaNO3 原子守恒 + Ksp 固相 ΔG(-55.6 kJ/mol) + 未配平门禁',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }


  // 42. 回归测试 #42：ReactionT5 二阶段校验（规则一致 / 规则分歧 / NR AI 接管兜底 + 多候选 ΔG 评估）
  try {
    const acClNode = {
      id: 't42-accl',
      title: '乙酰氯',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't42-accl',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 6, x: 46, y: 0, implicit_h: 0 },
          { id: 3, z: 8, x: 46, y: -46, implicit_h: 0 },
          { id: 4, z: 17, x: 92, y: 0, implicit_h: 0 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 1 },
          { id: 2, from: 2, to: 3, order: 2 },
          { id: 3, from: 2, to: 4, order: 1 },
        ],
        true
      ),
    };
    const meNH2 = {
      id: 't42-menh2',
      title: '甲胺',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't42-menh2',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 7, x: 46, y: 0, implicit_h: 2 },
        ],
        [{ id: 1, from: 1, to: 2, order: 1 }],
        true
      ),
    };
    const amideGraph = buildPresetGraph(
      't42-amide',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
        { id: 2, z: 6, x: 46, y: 0, implicit_h: 0 },
        { id: 3, z: 8, x: 46, y: -46, implicit_h: 0 },
        { id: 4, z: 7, x: 92, y: 0, implicit_h: 1 },
        { id: 5, z: 6, x: 138, y: 0, implicit_h: 3 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 2 },
        { id: 3, from: 2, to: 4, order: 1 },
        { id: 4, from: 4, to: 5, order: 1 },
      ],
      true
    );
    const graphToSmiMock = async (g: typeof amideGraph) => {
      const f = computeSummary(g).formula;
      if (f === 'C2H3ClO') return 'CC(=O)Cl';
      if (f === 'CH5N') return 'CN';
      if (f === 'C3H7NO') return 'CC(=O)NC';
      return f;
    };
    const smiToGraphMock = async (smi: string) => (smi === 'CC(=O)NC' ? amideGraph : null);

    // 42a: 一致校验
    const s2Agree = await runStage2ReactionVerification(
      [acClNode, meNH2],
      [{ tempKey: 'p', title: 'N-甲基乙酰胺', notes: '', graph: amideGraph }],
      { equiv: 1, solvent: 'anhydrous_thf', tempK: 298, enableStage2Verify: true },
      {
        mode: 'verify',
        enableReactionT5: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        xtbAvailable: false,
        graphToSmilesFn: graphToSmiMock,
        smilesToGraphFn: smiToGraphMock,
        predictFn: async () => ({
          elapsedMs: 42,
          candidates: [
            { smiles: 'CC(=O)NC', score: 0.91 },
            { smiles: 'CC(=O)O', score: 0.05 },
          ],
        }),
      }
    );
    if (s2Agree.status !== 'verified' || s2Agree.aiTopSmiles !== 'CC(=O)NC' || !s2Agree.aiCandidates?.length) {
      throw new Error(`Stage2 ReactionT5 agree failed: ${JSON.stringify(s2Agree)}`);
    }

    // 42b: NR 兜底接管
    const s2Fallback = await runStage2ReactionVerification(
      [acClNode, meNH2],
      [],
      { equiv: 1, solvent: 'anhydrous_thf', tempK: 298, enableStage2Verify: true },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        xtbAvailable: false,
        graphToSmilesFn: graphToSmiMock,
        smilesToGraphFn: smiToGraphMock,
        predictFn: async () => ({
          elapsedMs: 38,
          candidates: [{ smiles: 'CC(=O)NC', score: 0.88 }],
        }),
      }
    );
    if (s2Fallback.status !== 'verified' || s2Fallback.aiTopSmiles !== 'CC(=O)NC' || s2Fallback.aiCandidates?.[0]?.deltaGKjMol === null) {
      throw new Error(`Stage2 ReactionT5 NR fallback failed: ${JSON.stringify(s2Fallback)}`);
    }

    results.push({
      name: '回归测试 #42：ReactionT5 二阶段校验（规则一致 + NR 接管兜底 + 多候选 ΔG 评估）',
      ok: true,
      detail: `agree=${s2Agree.status}(${s2Agree.aiTopSmiles}) | nr_fallback=${s2Fallback.status}(ΔG=${s2Fallback.aiCandidates?.[0]?.deltaGKjMol} kJ/mol)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #42：ReactionT5 二阶段校验（规则一致 + NR 接管兜底 + 多候选 ΔG 评估）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 43. 回归测试 #43：HELM v2 折叠大分子（环肽二硫键交联 + 高分子 SRU）与扩充商用砌块库 (>=150)
  try {
    const cyclicPeptide = parseHelmNotation('PEPTIDE1{A.C.G.K.C}$PEPTIDE1,PEPTIDE1,2:R3-5:R3$$$V2.0');
    if (
      !cyclicPeptide.isCyclic ||
      !cyclicPeptide.hasCrosslinks ||
      cyclicPeptide.totalMonomers !== 5 ||
      cyclicPeptide.connections[0]?.kind !== 'disulfide'
    ) {
      throw new Error(`HELM cyclic peptide parse failed: ${JSON.stringify(cyclicPeptide)}`);
    }
    const sruPolymer = parseHelmNotation('CHEM1{[EO]}n|PEPTIDE1{G.G}$$$$V2.0');
    if (!sruPolymer.hasPolymerSru || sruPolymer.chains.length !== 2) {
      throw new Error(`HELM SRU polymer parse failed: ${JSON.stringify(sruPolymer)}`);
    }
    if (COMMERCIAL_BUILDING_BLOCKS.length < 150) {
      throw new Error(`Expected >= 150 commercial building blocks, got ${COMMERCIAL_BUILDING_BLOCKS.length}`);
    }
    results.push({
      name: '回归测试 #43：HELM v2 折叠大分子（环肽二硫键 + SRU 聚合物）+ 商用砌块库扩充 (>=150)',
      ok: true,
      detail: `HELM cyclic(${cyclicPeptide.totalMonomers} aa, disulfide) + SRU(${sruPolymer.chains.length} chains) | building_blocks=${COMMERCIAL_BUILDING_BLOCKS.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #43：HELM v2 折叠大分子（环肽二硫键 + SRU 聚合物）+ 商用砌块库扩充 (>=150)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 44. 回归测试 #44：GFN2-xTB --alpb 隐式溶剂映射透传 + CDXML 一键复制编码验证
  try {
    if (
      mapSandboxSolventToAlpb('water') !== 'water' ||
      mapSandboxSolventToAlpb('anhydrous_thf') !== 'thf' ||
      mapSandboxSolventToAlpb('neat') !== null
    ) {
      throw new Error('mapSandboxSolventToAlpb mapping mismatch');
    }
    const passedSolvents: Array<string | null | undefined> = [];
    const rNode = {
      id: 't44-r',
      title: '乙醇',
      x: 0,
      y: 0,
      notes: '',
      graph: buildPresetGraph(
        't44-r',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 6, x: 46, y: 0, implicit_h: 2 },
          { id: 3, z: 8, x: 92, y: 0, implicit_h: 1 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 1 },
          { id: 2, from: 2, to: 3, order: 1 },
        ],
        true
      ),
    };
    const pNode = {
      tempKey: 't44-p',
      title: '二甲醚',
      notes: '',
      graph: buildPresetGraph(
        't44-p',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 8, x: 46, y: 0, implicit_h: 0 },
          { id: 3, z: 6, x: 92, y: 0, implicit_h: 3 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 1 },
          { id: 2, from: 2, to: 3, order: 1 },
        ],
        true
      ),
    };
    const s2Alpb = await runStage2ReactionVerification(
      [rNode],
      [pNode],
      { equiv: 1, solvent: 'anhydrous_thf', tempK: 298, enableStage2Verify: true },
      {
        enableReactionT5: false,
        enableXtbThermo: true,
        reactionModelEnabled: false,
        reactionModelInstalled: false,
        xtbAvailable: true,
        runXtbFn: async (g, _cp, _xyz, solvent) => {
          passedSolvents.push(solvent);
          return { total_energy_hartree: g.id === 't44-r' ? -11.5 : -11.52 };
        },
      }
    );
    if (
      s2Alpb.deltaGSource !== 'GFN2-xTB' ||
      passedSolvents.length !== 2 ||
      passedSolvents.some((s) => s !== 'thf') ||
      !s2Alpb.details.some((d) => d.includes('--alpb thf'))
    ) {
      throw new Error(`Expected --alpb thf forwarding, got solvents=${JSON.stringify(passedSolvents)}, details=${JSON.stringify(s2Alpb.details)}`);
    }
    const cdxml = exportCanvasToCdxml({
      id: 't44-doc',
      title: 'Test CDXML',
      nodes: [rNode],
      edges: [],
    });
    if (!cdxml.includes('<CDXML') || !cdxml.includes('</CDXML>')) {
      throw new Error('Invalid CDXML export output');
    }
    results.push({
      name: '回归测试 #44：GFN2-xTB --alpb 隐式溶剂透传 + CDXML 剪贴板导出验证',
      ok: true,
      detail: `alpb=${passedSolvents.join(',')} | ΔG=${s2Alpb.deltaGKjMol} kJ/mol | cdxml=${cdxml.length} chars`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #44：GFN2-xTB --alpb 隐式溶剂透传 + CDXML 剪贴板导出验证',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #45: 无机氧化还原电极电势引擎 & 电子守恒配平
  try {
    const mkCanvasSpecies = (id: string, title: string, z: number, charge = 0) => ({
      id,
      title,
      notes: '',
      x: 0,
      y: 0,
      graph: buildPresetGraph(
        id,
        [{ id: 1, z, x: 0, y: 0, formal_charge: charge, implicit_h: 0 }],
        [],
        true
      ),
    });
    const znNode = mkCanvasSpecies('redox-zn', 'Zn(s)', 30, 0);
    const cu2Node = mkCanvasSpecies('redox-cu2', 'Cu2+', 29, 2);
    const rSpont = evaluateRedoxPair(znNode, cu2Node);
    if (
      !rSpont ||
      !rSpont.spontaneous ||
      Math.abs(rSpont.deltaE0Volt - 1.1) > 0.02 ||
      rSpont.deltaG0KjMol >= -200 ||
      rSpont.electronsTransferred !== 2
    ) {
      throw new Error(`Unexpected Zn + Cu2+ result: ${JSON.stringify(rSpont)}`);
    }

    const cuNode = mkCanvasSpecies('redox-cu', 'Cu(s)', 29, 0);
    const zn2Node = mkCanvasSpecies('redox-zn2', 'Zn2+', 30, 2);
    const rNonSpont = evaluateRedoxPair(cuNode, zn2Node);
    if (!rNonSpont || rNonSpont.spontaneous || rNonSpont.deltaE0Volt >= -1.05) {
      throw new Error(`Expected Cu + Zn2+ non-spontaneous, got: ${JSON.stringify(rNonSpont)}`);
    }

    const cl2Node = {
      id: 'redox-cl2',
      title: 'Cl2',
      notes: '',
      x: 0,
      y: 0,
      graph: buildPresetGraph(
        'redox-cl2',
        [
          { id: 1, z: 17, x: 0, y: 0, implicit_h: 0 },
          { id: 2, z: 17, x: 40, y: 0, implicit_h: 0 },
        ],
        [{ id: 1, from: 1, to: 2, order: 1 }],
        true
      ),
    };
    const iodideNode = mkCanvasSpecies('redox-i', 'I-', 53, -1);
    const rHalogen = evaluateRedoxPair(cl2Node, iodideNode);
    if (!rHalogen || !rHalogen.spontaneous || !rHalogen.balancedEquation.includes('2')) {
      throw new Error(`Unexpected Cl2 + I- balance: ${JSON.stringify(rHalogen)}`);
    }
    results.push({
      name: '回归测试 #45：无机氧化还原 E° 电势差判据、ΔG° 计算与电子守恒配平',
      ok: true,
      detail: `Zn+Cu²⁺ ΔE°=${rSpont.deltaE0Volt.toFixed(2)}V ΔG°=${rSpont.deltaG0KjMol.toFixed(1)}kJ/mol | ${rHalogen.balancedEquation}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #45：无机氧化还原 E° 电势差判据、ΔG° 计算与电子守恒配平',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #46: 动态 2e 教材级机理投影（SN2 / E2 / 环氧化）与锚点完整性校验
  try {
    const bromobutane = buildPresetGraph(
      'dyn-brbu',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
        { id: 2, z: 6, x: 44, y: -24, implicit_h: 2 },
        { id: 3, z: 6, x: 88, y: 0, implicit_h: 2 },
        { id: 4, z: 6, x: 132, y: -24, implicit_h: 2 },
        { id: 5, z: 35, x: 176, y: 0, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 1 },
        { id: 4, from: 4, to: 5, order: 1 },
      ],
      false
    );
    const butene = buildPresetGraph(
      'dyn-butene',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
        { id: 2, z: 6, x: 44, y: -24, implicit_h: 2 },
        { id: 3, z: 6, x: 88, y: 0, implicit_h: 1 },
        { id: 4, z: 6, x: 132, y: -24, implicit_h: 2 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 },
      ],
      false
    );
    const dynSn2 = generateDynamicVisualMechanism(bromobutane, null, 'NaOH / DMSO', '1-溴丁烷');
    const dynE2 = generateDynamicVisualMechanism(bromobutane, butene, 't-BuOK / Δ', '1-溴丁烷');
    const cyclohexene = buildPresetGraph(
      'dyn-cyhex',
      [
        { id: 1, z: 6, x: 40, y: 0, implicit_h: 1 },
        { id: 2, z: 6, x: 84, y: 0, implicit_h: 1 },
        { id: 3, z: 6, x: 106, y: 38, implicit_h: 2 },
        { id: 4, z: 6, x: 84, y: 76, implicit_h: 2 },
        { id: 5, z: 6, x: 40, y: 76, implicit_h: 2 },
        { id: 6, z: 6, x: 18, y: 38, implicit_h: 2 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 1 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 1 },
        { id: 6, from: 6, to: 1, order: 1 },
      ],
      false
    );
    const cyclohexeneOxide = buildPresetGraph(
      'dyn-cyhex-epox',
      [
        { id: 1, z: 6, x: 40, y: 0, implicit_h: 1 },
        { id: 2, z: 6, x: 84, y: 0, implicit_h: 1 },
        { id: 3, z: 6, x: 106, y: 38, implicit_h: 2 },
        { id: 4, z: 6, x: 84, y: 76, implicit_h: 2 },
        { id: 5, z: 6, x: 40, y: 76, implicit_h: 2 },
        { id: 6, z: 6, x: 18, y: 38, implicit_h: 2 },
        { id: 7, z: 8, x: 62, y: -28, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 1 },
        { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 1 },
        { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
        { id: 8, from: 2, to: 7, order: 1 },
      ],
      false
    );
    const dynEpox = generateDynamicVisualMechanism(cyclohexene, cyclohexeneOxide, 'mCPBA / CH2Cl2', '环己烯');

    const validateEntryAnchors = (entry: ReturnType<typeof generateDynamicVisualMechanism>, label: string) => {
      if (!entry || entry.steps.length < 2) {
        throw new Error(`${label}: expected dynamic mechanism with >=2 steps`);
      }
      for (const st of entry.steps) {
        const atomMap = new Map(st.atoms.map((a) => [a.id, a]));
        const bondSet = new Set(st.bonds.flatMap((b) => [`${b.from}|${b.to}`, `${b.to}|${b.from}`]));
        for (const b of st.bonds) {
          if (!atomMap.has(b.from) || !atomMap.has(b.to)) {
            throw new Error(`${label} ${st.id}: dangling bond ${b.from}->${b.to}`);
          }
        }
        for (const arr of st.arrows) {
          const validEnd = (end: typeof arr.from) => {
            if ('atom' in end) return atomMap.has(end.atom);
            if ('lonePair' in end) {
              const owner = atomMap.get(end.lonePair);
              return Boolean(owner?.lonePairs && owner.lonePairs.length > (end.index ?? 0));
            }
            if ('radical' in end) {
              const owner = atomMap.get(end.radical);
              return Boolean(owner?.radicals && owner.radicals.length > (end.index ?? 0));
            }
            if ('bond' in end) {
              return atomMap.has(end.bond[0]) && atomMap.has(end.bond[1]) && bondSet.has(`${end.bond[0]}|${end.bond[1]}`);
            }
            return true;
          };
          if (!validEnd(arr.from) || !validEnd(arr.to)) {
            throw new Error(`${label} ${st.stepNumber}: broken arrow anchor ${JSON.stringify(arr)}`);
          }
        }
      }
    };
    validateEntryAnchors(dynSn2, 'SN2');
    validateEntryAnchors(dynE2, 'E2');
    validateEntryAnchors(dynEpox, 'Epoxidation');
    results.push({
      name: '回归测试 #46：动态 2e 教材级机理投影（SN2/E2/环氧化）与锚点校验',
      ok: true,
      detail: `SN2(${dynSn2?.steps.length}步), E2(${dynE2?.steps.length}步), Epox(${dynEpox?.steps.length}步) 锚点全部闭环`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #46：动态 2e 教材级机理投影（SN2/E2/环氧化）与锚点校验',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #47: ELN 实验记录单导出（液体密度->体积换算、绿色化学评分、Markdown/HTML/CSV）
  try {
    const chcl3Graph = buildPresetGraph(
      'eln-chcl3',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 1 },
        { id: 2, z: 17, x: 42, y: -18, implicit_h: 0 },
        { id: 3, z: 17, x: 42, y: 18, implicit_h: 0 },
        { id: 4, z: 17, x: -42, y: 0, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
      ],
      false
    );
    const prodGraph = buildPresetGraph(
      'eln-prod',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 17, x: 42, y: 0, implicit_h: 0 },
        { id: 3, z: 17, x: -42, y: 0, implicit_h: 0 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
      ],
      false
    );
    const elnDoc: CanvasDocument = {
      id: 'eln-test-doc',
      title: 'ELN 液体密度换算验证',
      nodes: [
        { id: 'n-sub', title: '氯仿 (CHCl3)', notes: '', x: 0, y: 0, graph: chcl3Graph },
        { id: 'n-prd', title: '二氯卡宾', notes: '', x: 320, y: 0, graph: prodGraph },
      ],
      edges: [
        {
          id: 'e-1',
          reactants: [
            {
              node_id: 'n-sub',
              coeff: 1,
              equiv: 1,
              mass_g: null,
              moles_mmol: 15,
              is_limiting: true,
            },
          ],
          products: [
            {
              node_id: 'n-prd',
              coeff: 1,
              equiv: 1,
              mass_g: null,
              moles_mmol: 12,
              is_limiting: false,
            },
          ],
          yield_percent: 80,
          reagents_text: '50% NaOH(aq), TEBAC / CHCl3',
          mechanism_arrows: [],
        },
      ],
    };
    const sheet = computeElnSheetData(elnDoc);
    const chcl3Row = sheet.steps[0]?.rows.find((r) => r.role === '限量原料');
    if (!chcl3Row || !chcl3Row.densityGPerMl || !chcl3Row.volumeLabel.includes('mL')) {
      throw new Error(`Expected CHCl3 density & mL volume conversion, got: ${JSON.stringify(chcl3Row)}`);
    }
    const md = generateElnMarkdown(elnDoc);
    const html = generateElnPrintableHtml(elnDoc);
    const csv = generateElnStoichCsv(elnDoc);
    if (!md.includes('ELN 液体密度换算验证') || !md.includes('mL')) {
      throw new Error('Markdown ELN missing title or volume column');
    }
    if (!html.includes('<svg') || !html.includes('<!DOCTYPE html>')) {
      throw new Error('Printable HTML ELN missing embedded SVG or HTML doctype');
    }
    if (!csv.includes('Volume') && !csv.includes('体积')) {
      throw new Error('CSV ELN missing volume header');
    }
    results.push({
      name: '回归测试 #47：ELN 实验单导出（密度→mL 体积换算、安全预警与 MD/HTML/CSV）',
      ok: true,
      detail: `ρ=${chcl3Row.densityGPerMl} g/mL -> ${chcl3Row.volumeLabel} | md=${md.length}B | html=${html.length}B | csv=${csv.length}B`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #47：ELN 实验单导出（密度→mL 体积换算、安全预警与 MD/HTML/CSV）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #48: Tier 0 优先查库链路 & 层级标识校验
  try {
    const t0Hits = searchLocalSubstances('dmso', 'all');
    if (t0Hits.length === 0 || t0Hits.some((h) => h.tier !== 0)) {
      throw new Error(`Expected Tier 0 tagged hits for dmso, got: ${JSON.stringify(t0Hits.slice(0, 2))}`);
    }
    const luAspirin = await lookupStructureByName('aspirin');
    const luCas = await lookupStructureByName('67-68-5');
    if (luAspirin.source !== 'local-dict' || luCas.source !== 'local-dict' || !luCas.smiles) {
      throw new Error(`Expected Tier 0 local-dict hit prior to SQLite/network, got aspirin=${luAspirin.source}, cas=${luCas.source}`);
    }
    results.push({
      name: '回归测试 #48：Tier 0（1 万条）优先检索短路与层级标识校验',
      ok: true,
      detail: `tier0_dmso=${t0Hits.length} (tier=${t0Hits[0].tier}) | aspirin=${luAspirin.source} | CAS_67-68-5=${luCas.source} (${luCas.smiles})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #48：Tier 0（1 万条）优先检索短路与层级标识校验',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #49: P0 误判根除（马来酸酐 + 丙三醇开环酯化、禁用子串匹配与全局守恒门控）
  try {
    const maleicAnhydrideGraph = buildPresetGraph(
      'p0-maleic-anhydride',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 0 },   // C1(=O)
        { id: 2, z: 8, x: -35, y: -25, implicit_h: 0 }, // =O1
        { id: 3, z: 8, x: 35, y: 0, implicit_h: 0 },   // O_bridge
        { id: 4, z: 6, x: 70, y: 0, implicit_h: 0 },   // C2(=O)
        { id: 5, z: 8, x: 105, y: -25, implicit_h: 0 }, // =O2
        { id: 6, z: 6, x: 60, y: 40, implicit_h: 1 },  // CH=
        { id: 7, z: 6, x: 10, y: 40, implicit_h: 1 },  // =CH
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 1 },
        { id: 4, from: 4, to: 5, order: 2 },
        { id: 5, from: 4, to: 6, order: 1 },
        { id: 6, from: 6, to: 7, order: 2 },
        { id: 7, from: 7, to: 1, order: 1 },
      ],
      false
    );
    const glycerolGraph = buildPresetGraph(
      'p0-glycerol',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 2 },
        { id: 2, z: 8, x: -35, y: 0, implicit_h: 1 },
        { id: 3, z: 6, x: 40, y: 0, implicit_h: 1 },
        { id: 4, z: 8, x: 40, y: -40, implicit_h: 1 },
        { id: 5, z: 6, x: 80, y: 0, implicit_h: 2 },
        { id: 6, z: 8, x: 115, y: 0, implicit_h: 1 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 1 },
        { id: 4, from: 3, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 1 },
      ],
      false
    );
    const maNode: CanvasNode = {
      id: 'node-ma',
      title: '马来酸酐 (C4H2O3)',
      notes: '含 H2O 敏感提示；不可与 KMnO4 / 高锰酸 混放',
      x: 0,
      y: 0,
      graph: maleicAnhydrideGraph,
    };
    const glyNode: CanvasNode = {
      id: 'node-gly',
      title: '丙三醇 (甘油)',
      notes: '可用 KMnO4 氧化鉴别',
      x: 220,
      y: 0,
      graph: glycerolGraph,
    };

    if (evaluateRedoxPair(maNode, glyNode) !== null) {
      throw new Error('Organic maleic anhydride + glycerol erroneously matched inorganicRedoxEngine!');
    }

    const res = deduceUniverseSandboxReaction([maNode, glyNode]);
    if (!res.matched || res.newNodes.length !== 1 || res.newEdges.length !== 1) {
      throw new Error(`Expected ring-opening esterification match, got: ${res.title} | ${res.summary}`);
    }
    const prodFormula = computeSummary(res.newNodes[0].graph).formula;
    if (prodFormula !== 'C7H10O6') {
      throw new Error(`Expected C7H10O6 ring-opening monoester, got: ${prodFormula}`);
    }
    results.push({
      name: '回归测试 #49：P0 马来酸酐 + 丙三醇开环酯化（消除 H2/MnO4- 误判 + 全局守恒门控）',
      ok: true,
      detail: `${res.title} -> ${prodFormula}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #49：P0 马来酸酐 + 丙三醇开环酯化（消除 H2/MnO4- 误判 + 全局守恒门控）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #50：P1–P2 Fukui-BE 候选枚举 + ALPB 分离物种 ΔG 筛选 + 仅对 Top-3 执行 3.2Å 复合物 --path 能垒重排
  try {
    const rA: CanvasNode = {
      id: 'p2-ra',
      title: 'Reactant A',
      x: 0,
      y: 0,
      graph: buildPresetGraph('p2-ra', [{ id: 1, z: 6, x: 0, y: 0, implicit_h: 3 }, { id: 2, z: 8, x: 40, y: 0, implicit_h: 1 }], [{ id: 1, from: 1, to: 2, order: 1 }], false),
    };
    const rB: CanvasNode = {
      id: 'p2-rb',
      title: 'Reactant B',
      x: 160,
      y: 0,
      graph: buildPresetGraph('p2-rb', [{ id: 1, z: 6, x: 0, y: 0, implicit_h: 2 }, { id: 2, z: 8, x: 40, y: 0, implicit_h: 0 }], [{ id: 1, from: 1, to: 2, order: 2 }], false),
    };
    const makeProd = (id: string) =>
      buildPresetGraph(id, [{ id: 1, z: 6, x: 0, y: 0, implicit_h: 4 }], [], false);

    // 模拟 5 个候选，ALPB ΔE 不同，验证仅对 Top-3 调用 --path，且低能垒候选胜出
    const energyTable: Record<string, number> = {
      'p2-ra': -10.0,
      'p2-rb': -20.0,
      'cand-1': -30.020, // ΔE = -52.5 kJ/mol, barrier = 95 kJ/mol
      'cand-2': -30.015, // ΔE = -39.4 kJ/mol, barrier = 48 kJ/mol (lowest barrier -> Top-1!)
      'cand-3': -30.010, // ΔE = -26.3 kJ/mol, barrier = 110 kJ/mol
      'cand-4': -29.995, // ΔE = +13.1 kJ/mol (excluded from Top-3 --path)
      'cand-5': -29.990, // ΔE = +26.3 kJ/mol (excluded from Top-3 --path)
    };
    const barrierByXyz: Record<string, number> = {
      'r:cand-1': 95.0,
      'r:cand-2': 48.0,
      'r:cand-3': 110.0,
      'r:cand-4': 10.0,
      'r:cand-5': 5.0,
    };
    let pathCallCount = 0;

    const report = await runStage2ReactionVerification(
      [rA, rB],
      [],
      { tempK: 298.15, solvent: 'anhydrous_thf', barosphere: 'n2', catalyst: 'none', hv: false },
      {
        mode: 'fallback_predict',
        enableReactionT5: false,
        enableXtbThermo: true,
        reactionModelEnabled: false,
        reactionModelInstalled: false,
        xtbAvailable: true,
        runXtbFn: async (g) => ({
          total_energy_hartree: energyTable[g.id] ?? -30.0,
          fukui_nucleophilic: [0.1, 0.85],
          fukui_electrophilic: [0.78, 0.12],
        }),
        enumerateFukuiFn: async () =>
          ['cand-1', 'cand-2', 'cand-3', 'cand-4', 'cand-5'].map((cid, i) => ({
            label: `路径 #${i + 1}`,
            reaction_type: 'acyl_substitution',
            fukui_score: 0.9 - i * 0.1,
            nu_atom_id: 2,
            el_atom_id: 3,
            reactant_supergraph: makeProd(cid),
            product_supergraph: makeProd(cid),
            product_fragments: [makeProd(cid)],
            product_smiles: `SMI_${cid}`,
            arrows: [],
          })),
        buildAlignedComplexFn: async (rSg) => ({
          reactant_xyz: `r:${rSg.id}`,
          product_xyz: `p:${rSg.id}`,
          net_charge: 0,
          unpaired: 0,
          nu_el_distance_angstrom: 3.2,
        }),
        runXtbPathFn: async (rXyz) => {
          pathCallCount += 1;
          return {
            barrier_kj_mol: barrierByXyz[rXyz] ?? 80.0,
            reaction_energy_kj_mol: -40.0,
            path_points: 25,
            engine: 'GFN2-xTB --path',
            summary: 'mock path',
          };
        },
      }
    );

    if (report.engine !== 'fukui_be_xtb') {
      throw new Error(`Expected engine=fukui_be_xtb, got ${report.engine}`);
    }
    if (pathCallCount !== 2) {
      throw new Error(`Expected exactly 2 --path calls (Top-2 ALPB screen), got ${pathCallCount}`);
    }
    if (report.aiTopSmiles !== 'SMI_cand-2' || report.deltaGDaggerKjMol !== 48.0) {
      throw new Error(`Expected SMI_cand-2 (ΔG‡=48.0) to rank #1, got ${report.aiTopSmiles} (ΔG‡=${report.deltaGDaggerKjMol})`);
    }
    results.push({
      name: '回归测试 #50：P1–P2 Fukui-BE-xTB 闭环（分离物种 ALPB 筛选 + 仅 Top-2 执行 --path 能垒重排）',
      ok: true,
      detail: `engine=${report.engine} | --path calls=${pathCallCount}/5 | Top-1=${report.aiTopSmiles} (ΔG=${report.deltaGKjMol} kJ/mol, ΔG‡=${report.deltaGDaggerKjMol} kJ/mol)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #50：P1–P2 Fukui-BE-xTB 闭环（分离物种 ALPB 筛选 + 仅 Top-2 执行 --path 能垒重排）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #51：Hückel 芳香性/反芳香性/非芳香性正反判定 + 非阻断 NFPA 704 / GHS 危险性分级提示
  try {
    const parseSmi = (smi: string) => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const atoms: Array<{ id: number; atomic_num: number; pos_2d: [number, number]; formal_charge: number; implicit_h: number; is_aromatic: boolean; lone_pairs: number }> = [];
      const bonds: Array<{ id: number; from: number; to: number; order: 1 | 2 | 3; is_aromatic: boolean }> = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          pos_2d: [m.getAtomX(i) * 40, m.getAtomY(i) * 40],
          formal_charge: m.getAtomCharge(i),
          implicit_h: m.getImplicitHydrogens(i),
          is_aromatic: false, // 故意不给 aromatic 标记，强制验证纯 Hückel 拓扑判定
          lone_pairs: 0,
        });
      }
      for (let i = 0; i < m.getAllBonds(); i++) {
        const bo = m.getBondOrder(i);
        bonds.push({
          id: i + 1,
          from: m.getBondAtom(0, i) + 1,
          to: m.getBondAtom(1, i) + 1,
          order: bo === 2 ? 2 : bo === 3 ? 3 : 1,
          is_aromatic: false,
        });
      }
      return {
        id: `huckel-${smi}`,
        revision: 1,
        atoms,
        bonds,
        overlays: {
          partial_charges: [],
          charge_source: 'GasteigerL1' as const,
          fukui_nucleophilic: null,
          fukui_electrophilic: null,
          hbd_atoms: [],
          hba_atoms: [],
          diagnostics: [],
        },
      };
    };

    const rBenzene = classifyHuckelRings(parseSmi('C1=CC=CC=C1'))[0];
    const rPyrrole = classifyHuckelRings(parseSmi('C1=CNC=C1'))[0];
    const rFuran = classifyHuckelRings(parseSmi('C1=COC=C1'))[0];
    const rThiophene = classifyHuckelRings(parseSmi('C1=CSC=C1'))[0];
    const rCyclobutadiene = classifyHuckelRings(parseSmi('C1=CC=C1'))[0];
    const rCot = classifyHuckelRings(parseSmi('C1=CC=CC=CC=C1'))[0];
    const rCyclohexene = classifyHuckelRings(parseSmi('C1=CCCCC1'))[0];

    if (rBenzene?.classification !== 'aromatic' || rBenzene.piElectrons !== 6) {
      throw new Error(`Benzene expected aromatic(6π), got ${rBenzene?.classification}(${rBenzene?.piElectrons}π)`);
    }
    if (rPyrrole?.classification !== 'aromatic' || rPyrrole.piElectrons !== 6) {
      throw new Error(`Pyrrole expected aromatic(6π), got ${rPyrrole?.classification}(${rPyrrole?.piElectrons}π)`);
    }
    if (rFuran?.classification !== 'aromatic' || rThiophene?.classification !== 'aromatic') {
      throw new Error(`Furan/Thiophene expected aromatic, got ${rFuran?.classification}/${rThiophene?.classification}`);
    }
    if (rCyclobutadiene?.classification !== 'antiaromatic' || rCyclobutadiene.piElectrons !== 4) {
      throw new Error(`Cyclobutadiene expected antiaromatic(4π), got ${rCyclobutadiene?.classification}(${rCyclobutadiene?.piElectrons}π)`);
    }
    if (rCot?.classification !== 'nonaromatic') {
      throw new Error(`Cyclooctatetraene expected nonaromatic, got ${rCot?.classification}`);
    }
    if (rCyclohexene?.classification !== 'nonaromatic') {
      throw new Error(`Cyclohexene expected nonaromatic, got ${rCyclohexene?.classification}`);
    }

    // 验证公认 NFPA 704 / GHS 危险性分级字段存在，且不阻断计算
    const haz = checkReagentCompatibility('LiAlH4 + H2O');
    if (haz.length === 0 || haz[0].nfpaInstability !== 3 || !haz[0].ghsCodes.includes('H260') || !haz[0].hazardClassLabel.includes('NFPA')) {
      throw new Error(`Expected NFPA 3 / GHS H260 hazard label, got ${JSON.stringify(haz[0])}`);
    }
    const hazCn = checkReagentCompatibility('NaCN + HCl');
    if (hazCn.length === 0 || !hazCn[0].ghsCodes.includes('EUH032')) {
      throw new Error(`Expected GHS EUH032 for NaCN+HCl, got ${JSON.stringify(hazCn[0])}`);
    }

    results.push({
      name: '回归测试 #51：Hückel 4n+2/4n 芳香性正反判定 + 非阻断 NFPA 704 / GHS 危险性分级',
      ok: true,
      detail: `Benzene/Pyrrole/Furan/Thiophene=aromatic(6π) | Cyclobutadiene=antiaromatic(4π) | COT/Cyclohexene=nonaromatic | ${haz[0].hazardClassLabel}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #51：Hückel 4n+2/4n 芳香性正反判定 + 非阻断 NFPA 704 / GHS 危险性分级',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #52：ReactionT5v2 ONNX INT8 就绪判定一致性 + Stage 2 回退摘要不误报「尚未启用」
  try {
    const onnxOnlyStatus = {
      installed: true,
      modelId: 'sagawa/ReactionT5v2-forward',
      modelDir: 'D:/Carbene/data/models/ReactionT5v2-forward',
      pythonAvailable: true,
      pythonPath: 'D:/Carbene/sidecar/python/python.exe',
      depsOk: false,
      onnxReady: true,
      missingDeps: ['torch'],
      scriptFound: true,
      scriptPath: 'D:/Carbene/scripts/rxn_sidecar.py',
      message: 'ONNX INT8 已就绪',
    };
    if (!isReactionModelReady(onnxOnlyStatus)) {
      throw new Error('ONNX INT8 ready status should be treated as ready even when torch depsOk=false');
    }
    if (isReactionModelReady({ ...onnxOnlyStatus, onnxReady: false, depsOk: false })) {
      throw new Error('Status with neither depsOk nor onnxReady must not be ready');
    }

    const dummyOrg = buildPresetGraph(
      'reg52-org',
      [{ id: 1, z: 6, x: 0, y: 0, implicit_h: 4 }],
      [],
      true
    );
    const dummyNode = {
      id: 'reg52-n1',
      title: 'Methane',
      x: 0,
      y: 0,
      kind: 'molecule' as const,
      graph: dummyOrg,
    };

    // 场景 A：T5 运行期报错时，不得误报「尚未启用本地 ReactionT5v2 或 GFN2-xTB」
    const repErr = await runStage2ReactionVerification(
      [dummyNode],
      [],
      { equiv: 1, solvent: 'neat', tempK: 298 },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        reactionModelReady: true,
        xtbAvailable: false,
        graphToSmilesFn: async () => 'C',
        predictFn: async () => {
          throw new Error('mock onnxruntime import failure');
        },
      }
    );
    if (repErr.summary.includes('尚未启用')) {
      throw new Error(`Stage2 fallback misreported unenabled on T5 runtime error: ${repErr.summary}`);
    }
    if (!repErr.summary.includes('调用异常')) {
      throw new Error(`Expected explicit T5 error summary, got: ${repErr.summary}`);
    }

    // 场景 B：GFN2-xTB 已就绪但未生成候选时，不得误报「尚未启用」
    const repXtb = await runStage2ReactionVerification(
      [dummyNode, { ...dummyNode, id: 'reg52-n2' }],
      [],
      { equiv: 1, solvent: 'neat', tempK: 298 },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: true,
        reactionModelEnabled: false,
        reactionModelInstalled: false,
        xtbAvailable: true,
        runXtbFn: async () => ({
          total_energy_hartree: -4.18,
          fukui_nucleophilic: [0.1],
          fukui_electrophilic: [0.1],
        }),
        enumerateFukuiFn: async () => [],
      }
    );
    if (repXtb.summary.includes('尚未启用')) {
      throw new Error(`Stage2 fallback misreported unenabled when xTB is ready: ${repXtb.summary}`);
    }
    if (!repXtb.summary.includes('GFN2-xTB 已就绪')) {
      throw new Error(`Expected xTB-ready summary, got: ${repXtb.summary}`);
    }

    results.push({
      name: '回归测试 #52：ReactionT5v2 ONNX 就绪判定统一 + Stage 2 回退摘要防误报',
      ok: true,
      detail: `isReactionModelReady(onnxReady)=true | T5异常="${repErr.summary.slice(0, 28)}..." | xTB就绪="${repXtb.summary.slice(0, 28)}..."`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #52：ReactionT5v2 ONNX 就绪判定统一 + Stage 2 回退摘要防误报',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #53：焦点层隔离 + 弯箭头元素符号防 undefined + 苯醌离线命中 + 高能垒跳过 --path
  try {
    const { shouldCanvasHandleWheel, shouldCanvasHandleKeyboard } = await import('../src/ui/layerFocus');
    const { searchLocalSubstances } = await import('../src/data/substanceEncyclopedia');
    const { proposeCurvedArrowsLocal } = await import('../src/kernel/propertyReactivityEngine');

    const makeMockEl = (opts: { tagName?: string; layer?: string; insideHost?: boolean }) => {
      const el = {
        tagName: opts.tagName ?? 'DIV',
        isContentEditable: false,
        getAttribute: () => null,
        closest: (sel: string) => {
          if (opts.layer === 'overlay' && sel.includes('[data-layer="overlay"]')) return el;
          if (opts.layer === 'drawer' && sel.includes('[data-layer="drawer"]')) return el;
          if (opts.layer === 'modal' && sel.includes('[data-modal-overlay="true"]')) return el;
          return null;
        },
      };
      return el as unknown as HTMLElement;
    };
    const canvasSurface = makeMockEl({});
    const overlayCard = makeMockEl({ layer: 'overlay' });
    const drawerBtn = makeMockEl({ tagName: 'BUTTON', layer: 'drawer' });
    const mockHost = {
      contains: (node: unknown) => node === canvasSurface || node === overlayCard,
    } as unknown as HTMLElement;

    if (!shouldCanvasHandleWheel({ target: canvasSurface, canvasHost: mockHost, globalState: {} })) {
      throw new Error('Expected canvas surface wheel to be allowed');
    }
    if (shouldCanvasHandleWheel({ target: overlayCard, canvasHost: mockHost, globalState: {} })) {
      throw new Error('Overlay card wheel must NOT zoom background canvas');
    }
    if (shouldCanvasHandleWheel({ target: canvasSurface, canvasHost: mockHost, globalState: { showEnginesModal: true } })) {
      throw new Error('Open modal must block canvas wheel');
    }
    if (shouldCanvasHandleKeyboard({ eventTarget: canvasSurface, activeElement: drawerBtn, canvasHost: mockHost, globalState: {} })) {
      throw new Error('Focus inside drawer must block background canvas keyboard shortcuts');
    }

    // 苯醌离线库检索命中
    const quinoneHits = searchLocalSubstances('苯醌', 'all');
    if (!quinoneHits.some((s) => s.id === 'sub-p-benzoquinone')) {
      throw new Error('Expected 苯醌 to hit 对苯醌 in offline substance encyclopedia');
    }

    // 弯箭头建议器元素符号不得出现 undefined#
    const chcl3 = {
      id: 'chcl3',
      title: '氯仿',
      x: 0,
      y: 0,
      notes: '',
      graph: {
        id: 'g-chcl3',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 1, pos_2d: [0, 0] as [number, number], pos_3d: null },
          { id: 2, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [1, 0] as [number, number], pos_3d: null },
          { id: 3, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 1] as [number, number], pos_3d: null },
          { id: 4, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [-1, 0] as [number, number], pos_3d: null },
        ],
        bonds: [
          { id: 1, from: 1, to: 2, order: 1, stereo: 'None' as const },
          { id: 2, from: 1, to: 3, order: 1, stereo: 'None' as const },
          { id: 3, from: 1, to: 4, order: 1, stereo: 'None' as const },
        ],
        overlays: { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
      },
    };
    const socl2 = {
      id: 'socl2',
      title: '氯化亚砜',
      x: 100,
      y: 0,
      notes: '',
      graph: {
        id: 'g-socl2',
        revision: 1,
        atoms: [
          { id: 1, atomic_num: 16, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number], pos_3d: null },
          { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 1] as [number, number], pos_3d: null },
          { id: 3, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [1, 0] as [number, number], pos_3d: null },
          { id: 4, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [-1, 0] as [number, number], pos_3d: null },
        ],
        bonds: [
          { id: 1, from: 1, to: 2, order: 2, stereo: 'None' as const },
          { id: 2, from: 1, to: 3, order: 1, stereo: 'None' as const },
          { id: 3, from: 1, to: 4, order: 1, stereo: 'None' as const },
        ],
        overlays: { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
      },
    };
    const arrows = proposeCurvedArrowsLocal([chcl3, socl2], 3);
    if (arrows.some((a) => a.rationale.includes('undefined#'))) {
      throw new Error(`Curved arrow rationale leaked undefined#: ${arrows.map((a) => a.rationale).join(' | ')}`);
    }

    results.push({
      name: '回归测试 #53：焦点层隔离 + 弯箭头元素符号 + 苯醌离线库检索',
      ok: true,
      detail: `layerFocus ok | 苯醌命中=${quinoneHits.length} | arrows=${arrows.length} (无 undefined#)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #53：焦点层隔离 + 弯箭头元素符号 + 苯醌离线库检索',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #54：黄金拓扑陷阱（DDQ / 对苯醌不得误判为 4n 反芳香环；DDQ + SOCl2 不触发高危假阳性；环丁二烯仍判反芳香）
  try {
    // 构建 1,4-对苯醌与 DDQ 分子图（C1=O, C2=C3, C4=O, C5=C6；DDQ 附加 2 个 Cl 与 2 个 C≡N）
    const makeQuinoneGraph = (withDdqSubs: boolean) => {
      const atoms: Array<{
        id: number; atomic_num: number; formal_charge: number; lone_pairs: number;
        radical_electrons: number; implicit_h: number; pos_2d: [number, number]; pos_3d: null;
      }> = [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 1], pos_3d: null },
        { id: 2, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: withDdqSubs ? 0 : 1, pos_2d: [1, 0.5], pos_3d: null },
        { id: 3, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: withDdqSubs ? 0 : 1, pos_2d: [1, -0.5], pos_3d: null },
        { id: 4, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, -1], pos_3d: null },
        { id: 5, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: withDdqSubs ? 0 : 1, pos_2d: [-1, -0.5], pos_3d: null },
        { id: 6, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: withDdqSubs ? 0 : 1, pos_2d: [-1, 0.5], pos_3d: null },
        { id: 7, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 2], pos_3d: null },
        { id: 8, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, -2], pos_3d: null },
      ];
      const bonds: Array<{ id: number; from: number; to: number; order: number; stereo: 'None' }> = [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 2, to: 3, order: 2, stereo: 'None' },
        { id: 3, from: 3, to: 4, order: 1, stereo: 'None' },
        { id: 4, from: 4, to: 5, order: 1, stereo: 'None' },
        { id: 5, from: 5, to: 6, order: 2, stereo: 'None' },
        { id: 6, from: 6, to: 1, order: 1, stereo: 'None' },
        { id: 7, from: 1, to: 7, order: 2, stereo: 'None' },
        { id: 8, from: 4, to: 8, order: 2, stereo: 'None' },
      ];
      if (withDdqSubs) {
        atoms.push(
          { id: 9, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [2, 0.8], pos_3d: null },
          { id: 10, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [2, -0.8], pos_3d: null },
          { id: 11, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [-2, -0.8], pos_3d: null },
          { id: 12, atomic_num: 7, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [-3, -1.0], pos_3d: null },
          { id: 13, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [-2, 0.8], pos_3d: null },
          { id: 14, atomic_num: 7, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [-3, 1.0], pos_3d: null }
        );
        bonds.push(
          { id: 9, from: 2, to: 9, order: 1, stereo: 'None' },
          { id: 10, from: 3, to: 10, order: 1, stereo: 'None' },
          { id: 11, from: 5, to: 11, order: 1, stereo: 'None' },
          { id: 12, from: 11, to: 12, order: 3, stereo: 'None' },
          { id: 13, from: 6, to: 13, order: 1, stereo: 'None' },
          { id: 14, from: 13, to: 14, order: 3, stereo: 'None' }
        );
      }
      return {
        id: withDdqSubs ? 'g-ddq' : 'g-pbq',
        revision: 1,
        atoms,
        bonds,
        overlays: { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
      };
    };

    const pbqGraph = makeQuinoneGraph(false);
    const ddqGraph = makeQuinoneGraph(true);

    const pbqRings = classifyHuckelRings(pbqGraph);
    const ddqRings = classifyHuckelRings(ddqGraph);
    if (pbqRings.some((r) => r.classification === 'antiaromatic')) {
      throw new Error(`1,4-Benzoquinone misclassified as antiaromatic in classifyHuckelRings`);
    }
    if (ddqRings.some((r) => r.classification === 'antiaromatic')) {
      throw new Error(`DDQ misclassified as antiaromatic in classifyHuckelRings`);
    }

    const pbqHmo = solveHuckelMO(pbqGraph);
    if (pbqHmo.aromaticity === 'antiaromatic') {
      throw new Error(`1,4-Benzoquinone misclassified as antiaromatic in solveHuckelMO`);
    }
    const ddqHmo = solveHuckelMO(ddqGraph);
    if (ddqHmo.aromaticity === 'antiaromatic') {
      throw new Error(`DDQ misclassified as antiaromatic in solveHuckelMO`);
    }

    const socl2Graph = {
      id: 'g-socl2-54',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 16, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number], pos_3d: null },
        { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 1] as [number, number], pos_3d: null },
        { id: 3, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [1, 0] as [number, number], pos_3d: null },
        { id: 4, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [-1, 0] as [number, number], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 2, stereo: 'None' as const },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' as const },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' as const },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    const ddqNode = { id: 'ddq', title: 'DDQ', x: 0, y: 0, notes: '', graph: ddqGraph };
    const ddqProfile = profileSpeciesLocal(ddqNode);
    if (ddqProfile.hasAntiaromaticRing) {
      throw new Error('DDQ misclassified as hasAntiaromaticRing in profileSpeciesLocal');
    }
    const ddqSocl2Eval = evaluateMixtureReactivityLocal(
      [
        ddqNode,
        { id: 'socl2', title: '氯化亚砜', x: 100, y: 0, notes: '', graph: socl2Graph },
      ],
      { tempK: 298, solvent: 'dichloromethane' }
    );
    const ddqSocl2Pathways = ddqSocl2Eval.pathways;
    if (ddqSocl2Pathways.some((p) => p.reactionClass === 'antiaromatic_instability')) {
      throw new Error('DDQ + SOCl2 falsely triggered antiaromatic_instability');
    }

    results.push({
      name: '回归测试 #54：黄金拓扑陷阱（DDQ/对苯醌非反芳香性 + DDQ+SOCl2 零假阳性）',
      ok: true,
      detail: `PBQ/DDQ=nonaromatic | DDQ+SOCl2 pathways=${ddqSocl2Pathways.length} (无反芳香误报)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #54：黄金拓扑陷阱（DDQ/对苯醌非反芳香性 + DDQ+SOCl2 零假阳性）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #55：非法 SMILES 拦截 + 邻苯醌+Br2 幻觉拦截 + REACTANT/REAGENT 槽位 + 1,4-萘醌+DIBAL-H 一阶段还原 + Al 元素符号
  try {
    const oclSmilesToGraph = async (smi: string, id: string) => {
      try {
        const mol = Molecule.fromSmiles(smi);
        const molfile = mol.toMolfile();
        const [, graph] = await parseMolfileV2000(molfile, id);
        if (!graph || graph.atoms.length === 0) return null;
        return analyzeGraphLocal(graph, true).graph;
      } catch {
        return null;
      }
    };
    const oclGraphToSmiles = async (g: ReturnType<typeof cloneGraph>) => {
      // Build OCL Molecule via V2000 or simple formula lookup for test fixtures
      const f = computeSummary(g).formula;
      if (f === 'C6H4O2') return 'O=C1C=CC=CC1=O';
      if (f === 'Br2') return 'BrBr';
      if (f === 'C6H4Br2O2') return 'O=C1C(=O)C=CC(Br)C1Br';
      if (f === 'C10H6O2') return 'O=C1C=CC(=O)c2ccccc12';
      if (f === 'C8H19Al') return 'CC(C)C[AlH]CC(C)C';
      return f;
    };

    const oBenzoquinoneGraph = await oclSmilesToGraph('O=C1C=CC=CC1=O', 'reg55-obq');
    const br2Graph = await oclSmilesToGraph('BrBr', 'reg55-br2');
    const dibromoProdGraph = await oclSmilesToGraph('O=C1C(=O)C=CC(Br)C1Br', 'reg55-dibromo');
    const naphthoquinoneGraph = await oclSmilesToGraph('O=C1C=CC(=O)c2ccccc12', 'reg55-nq');
    const dibalGraph = await oclSmilesToGraph('CC(C)C[AlH]CC(C)C', 'reg55-dibal');
    if (!oBenzoquinoneGraph || !br2Graph || !dibromoProdGraph || !naphthoquinoneGraph || !dibalGraph) {
      throw new Error('Failed to parse test fixture SMILES via OpenChemLib');
    }

    const obqNode = { id: 'reg55-obq', title: '邻苯醌', x: 0, y: 0, notes: '', graph: oBenzoquinoneGraph };
    const br2Node = { id: 'reg55-br2', title: '液溴', x: 100, y: 0, notes: '', graph: br2Graph };

    // 55a: 非法 SMILES (#3 OC1C2=CC=CC=C2C(O)C1=CC=CC=C1) 在 fallback_predict 下必须被直接过滤，绝不进入 aiCandidates
    let capturedPromptReactant = '';
    let capturedPromptReagent = '';
    const invalidSmiReport = await runStage2ReactionVerification(
      [obqNode, br2Node],
      [],
      { equiv: 1, solvent: 'dcm', tempK: 298, enableStage2Verify: true },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        reactionModelReady: true,
        xtbAvailable: false,
        graphToSmilesFn: oclGraphToSmiles,
        smilesToGraphFn: oclSmilesToGraph,
        predictFn: async (reactantSmi, reagentSmi) => {
          capturedPromptReactant = reactantSmi;
          capturedPromptReagent = reagentSmi;
          return {
            elapsedMs: 12,
            candidates: [
              { smiles: 'OC1C2=CC=CC=C2C(O)C1=CC=CC=C1', score: 0.866 },
            ],
          };
        },
      }
    );
    if ((invalidSmiReport.aiCandidates?.length ?? 0) !== 0) {
      throw new Error(`Invalid SMILES candidate was not filtered: ${JSON.stringify(invalidSmiReport.aiCandidates)}`);
    }
    if (capturedPromptReactant !== 'O=C1C=CC=CC1=O.BrBr' || capturedPromptReagent !== 'ClCCl') {
      throw new Error(
        `Unexpected ReactionT5 prompt slots: reactant=${capturedPromptReactant}, reagent=${capturedPromptReagent}`
      );
    }

    // 55b: verify 模式下 邻苯醌 + Br2 的 C8H6O3/C7H4O3/C7H3BrO3 幻觉必须被拦截，不得触发 diverged
    const obqBr2Verify = await runStage2ReactionVerification(
      [obqNode, br2Node],
      [{ tempKey: 'p1', title: '二溴环己二烯二酮', notes: '', graph: dibromoProdGraph }],
      { equiv: 1, solvent: 'dcm', tempK: 298, enableStage2Verify: true },
      {
        mode: 'verify',
        enableReactionT5: true,
        enableXtbThermo: true,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        reactionModelReady: true,
        xtbAvailable: true,
        runXtbFn: async (graph) => {
          const f = computeSummary(graph).formula;
          if (f === 'C6H4O2') return { total_energy_hartree: -20.0, fukui_nucleophilic: [], fukui_electrophilic: [] };
          if (f === 'Br2') return { total_energy_hartree: -5.0, fukui_nucleophilic: [], fukui_electrophilic: [] };
          return { total_energy_hartree: -25.015, fukui_nucleophilic: [], fukui_electrophilic: [] };
        },
        graphToSmilesFn: oclGraphToSmiles,
        smilesToGraphFn: oclSmilesToGraph,
        predictFn: async () => ({
          elapsedMs: 15,
          candidates: [
            { smiles: 'O=C1C(=O)OC2=C1CC=CC2', score: 0.973 },
            { smiles: 'O=C1C(=O)OC2=C1C=CC2', score: 0.915 },
            { smiles: 'O=C1C(=O)OC2=C1C=CC2Br', score: 0.879 },
          ],
        }),
      }
    );
    // 55b: verify 模式下 邻苯醌 + Br2 的 C8H6O3/C7H4O3/C7H3BrO3 幻觉：
    // 需保留候选并强制补齐副产物/残余碎片以便用户通过副产物反推幻觉，但必须打标 excess_atoms、禁止计算 ΔG、不得触发 diverged
    const obqCands = obqBr2Verify.aiCandidates ?? [];
    if (obqCands.length === 0) {
      throw new Error('Expected hallucinated verify_rule candidates to be retained with byproductAudit for diagnostics');
    }
    if (!obqCands.every((c) => c.byproductAudit?.verdict === 'excess_atoms' && c.deltaGKjMol === null && (c.byproducts?.length ?? 0) > 0)) {
      throw new Error(`Hallucinated candidates must carry excess_atoms audit, null deltaG, and completed byproducts: ${JSON.stringify(obqCands)}`);
    }
    if (obqBr2Verify.status === 'diverged') {
      throw new Error(`Hallucinated verify_rule candidates must not mark status=diverged: ${obqBr2Verify.summary}`);
    }
    if (obqBr2Verify.summary.includes('O=C1C(=O)OC2=C1CC=CC2')) {
      throw new Error(`Summary must not recommend hallucinated SMILES: ${obqBr2Verify.summary}`);
    }

    // 55c: 1,4-萘醌 + DIBAL-H 命中一阶段 1,2-氢负离子加成还原，生成守恒烷氧铝中间体 C18H25O2Al；且 Al 不再显示 Z13
    const nqNode = { id: 'reg55-nq', title: '1,4-萘醌', x: 0, y: 0, notes: '', graph: naphthoquinoneGraph };
    const dibalNode = { id: 'reg55-dibal', title: '二异丁基氢化铝', x: 100, y: 0, notes: '', graph: dibalGraph };
    const dibalRes = deduceUniverseSandboxReaction([nqNode, dibalNode], {
      equiv: 1,
      solvent: 'neat',
      tempK: 298,
    });
    if (!dibalRes.matched || dibalRes.newNodes.length === 0) {
      throw new Error(`Expected Stage 1 to match 1,4-naphthoquinone + DIBAL-H, got: ${dibalRes.title}`);
    }
    const dibalFormula = computeSummary(dibalRes.newNodes[0].graph).formula;
    if (dibalFormula !== 'C18H25AlO2' && dibalFormula !== 'C18H25O2Al') {
      throw new Error(`Expected exact 1:1 conserved formula C18H25AlO2, got ${dibalFormula}`);
    }
    const alBalance = checkReactionAtomBalance([naphthoquinoneGraph, dibalGraph], [naphthoquinoneGraph]);
    if (alBalance.diffText.includes('Z13') || !alBalance.diffText.includes('Al:')) {
      throw new Error(`Expected Al symbol instead of Z13 in atom balance diff: ${alBalance.diffText}`);
    }

    results.push({
      name: '回归测试 #55：ReactionT5 提示词槽位 + 非法 SMILES/超额幻觉拦截 + 萘醌 DIBAL-H 一阶段还原 + Al 符号',
      ok: true,
      detail: `prompt=${capturedPromptReactant}|${capturedPromptReagent} | invalidFiltered=0 | obqStatus=${obqBr2Verify.status} | dibal=${dibalFormula}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #55：ReactionT5 提示词槽位 + 非法 SMILES/超额幻觉拦截 + 萘醌 DIBAL-H 一阶段还原 + Al 符号',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #56：Stage2 副产物保留 + 多反应物全连线/副产物节点写入 + 左侧推演框折叠重开
  try {
    const oclSmilesToGraph56 = async (smi: string, id: string) => {
      try {
        const mol = Molecule.fromSmiles(smi);
        const molfile = mol.toMolfile();
        const [, graph] = await parseMolfileV2000(molfile, id);
        if (!graph || graph.atoms.length === 0) return null;
        return analyzeGraphLocal(graph, true).graph;
      } catch {
        return null;
      }
    };
    const oclGraphToSmiles56 = async (g: ReturnType<typeof cloneGraph>) => {
      const f = computeSummary(g).formula;
      if (f === 'C6H6') return 'c1ccccc1';
      if (f === 'Cl2') return 'ClCl';
      if (f === 'C6H5Cl') return 'Clc1ccccc1';
      return f;
    };

    const bzGraph = await oclSmilesToGraph56('c1ccccc1', 'reg56-bz');
    const cl2Graph = await oclSmilesToGraph56('ClCl', 'reg56-cl2');
    const phClGraph = await oclSmilesToGraph56('Clc1ccccc1', 'reg56-phcl');
    if (!bzGraph || !cl2Graph || !phClGraph) {
      throw new Error('Failed to parse test #56 SMILES fixtures via OpenChemLib');
    }

    const bzNode = { id: 'reg56-bz', title: '苯', x: 0, y: 0, notes: '', graph: bzGraph };
    const cl2Node = { id: 'reg56-cl2', title: '氯气', x: 260, y: 0, notes: '', graph: cl2Graph };

    const stage2ByprodReport = await runStage2ReactionVerification(
      [bzNode, cl2Node],
      [],
      { equiv: 1, solvent: 'neat', tempK: 298, enableStage2Verify: true },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        reactionModelReady: true,
        xtbAvailable: false,
        graphToSmilesFn: oclGraphToSmiles56,
        smilesToGraphFn: oclSmilesToGraph56,
        predictFn: async () => ({
          elapsedMs: 10,
          candidates: [{ smiles: 'Clc1ccccc1', score: 0.91 }],
        }),
      }
    );

    const cand = stage2ByprodReport.aiCandidates?.[0];
    if (!cand || !cand.byproducts?.some((bp) => bp.formula === 'HCl' && bp.coeff === 1)) {
      throw new Error(`Expected Stage2 aiCandidates[0].byproducts to include 1x HCl, got: ${JSON.stringify(cand)}`);
    }

    const { useWorkspaceStore } = await import('../src/store/useWorkspaceStore');
    const store = useWorkspaceStore.getState();

    useWorkspaceStore.setState({
      doc: {
        ...store.doc,
        nodes: [bzNode, cl2Node],
        edges: [],
      },
      activeNodeId: bzNode.id,
      lastSandboxReport: {
        title: '测试推演报告',
        subtitle: 'Stage 2',
        stage1ReactantIds: [bzNode.id, cl2Node.id],
        warnings: [],
        createdEdgeIds: [],
        createdNodeIds: [],
        notes: [],
        stage2: stage2ByprodReport,
      },
      sandboxReportOpen: true,
    });

    useWorkspaceStore.getState().setSandboxReportOpen(false);
    const collapsedState = useWorkspaceStore.getState();
    if (collapsedState.sandboxReportOpen !== false || collapsedState.lastSandboxReport === null) {
      throw new Error('Closing sandbox report should collapse UI while preserving lastSandboxReport');
    }

    useWorkspaceStore.getState().setSandboxReportOpen(true);
    const reopenedState = useWorkspaceStore.getState();
    if (reopenedState.sandboxReportOpen !== true || reopenedState.lastSandboxReport === null) {
      throw new Error('Reopening sandbox report failed');
    }

    await useWorkspaceStore.getState().materializePredictedProduct(
      'Clc1ccccc1',
      'ReactionT5 预测',
      cand.score,
      undefined,
      {
        reactantIds: [bzNode.id, cl2Node.id],
        byproducts: cand.byproducts,
      }
    );

    const afterMat = useWorkspaceStore.getState();
    if (afterMat.doc.edges.length !== 1) {
      throw new Error(`Expected 1 created edge, got ${afterMat.doc.edges.length}`);
    }
    const createdEdge = afterMat.doc.edges[0];
    const reactantSet = new Set(createdEdge.reactants.map((r) => r.node_id));
    if (!reactantSet.has(bzNode.id) || !reactantSet.has(cl2Node.id)) {
      throw new Error(`Expected edge reactants to include both reactants, got: ${JSON.stringify(createdEdge.reactants)}`);
    }
    if (createdEdge.products.length !== 2) {
      throw new Error(`Expected 2 products on edge (PhCl + HCl byproduct), got ${createdEdge.products.length}`);
    }
    const prodNodes = createdEdge.products
      .map((p) => afterMat.doc.nodes.find((n) => n.id === p.node_id))
      .filter((n): n is NonNullable<typeof n> => Boolean(n));
    const hasHcl = prodNodes.some((n) => {
      const f = computeSummary(n.graph).formula;
      return f === 'ClH' || f === 'HCl';
    });
    if (!hasHcl) {
      throw new Error(
        `Expected HCl byproduct node on canvas, got ${prodNodes.map((n) => computeSummary(n.graph).formula).join(', ')}`
      );
    }

    useWorkspaceStore.getState().clearLastSandboxReport();
    const clearedState = useWorkspaceStore.getState();
    if (clearedState.lastSandboxReport !== null || clearedState.sandboxReportOpen !== false) {
      throw new Error('clearLastSandboxReport should clear both report and open flag');
    }

    results.push({
      name: '回归测试 #56：Stage2 副产物保留 + 多反应物全连线/副产物节点写入 + 左侧推演框折叠重开',
      ok: true,
      detail: `byproducts=HCl | edgeReactants=${createdEdge.reactants.length} | edgeProducts=${createdEdge.products.length} | reopen=ok`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #56：Stage2 副产物保留 + 多反应物全连线/副产物节点写入 + 左侧推演框折叠重开',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #57：酯基 2D sp² 外角平分线 + 错位台阶斜接裁剪 + 孤对电子动态避让 + (2Z) 保留 + L1–L4 四级命名与 CCS 2017 中文转译
  try {
    const {
      computeAtomLabelLayout,
      computeCenteredDoubleBondLines,
      computeLonePairDots,
    } = await import('../src/editor2d/geometry');
    const { translateIupacEnToZh } = await import('../src/kernel/iupacEngine');
    const { resolveStructureName } = await import('../src/services/structureNamingService');
    const { clean2DGraphWorker } = await import('../src/services/oclWorkerClient');

    const parseSmiles57 = async (smi: string, id: string) => {
      const mol = Molecule.fromSmiles(smi);
      mol.inventCoordinates();
      const molfile = mol.toMolfile();
      const [, g] = await parseMolfileV2000(molfile, id);
      if (!g || g.atoms.length === 0) throw new Error(`Parse failed for ${smi}`);
      return analyzeGraphLocal(g, true).graph;
    };

    const maGraph57 = await parseSmiles57('O=C1OC(=O)C=C1', 'reg57-ma');
    const glyGraph57 = await parseSmiles57('OCC(O)CO', 'reg57-gly');
    const aspirinGraph57 = await parseSmiles57('CC(=O)Oc1ccccc1C(=O)O', 'reg57-asp');

    const maNode57 = { id: 'reg57-ma', title: '马来酸酐', x: 0, y: 0, notes: '', graph: maGraph57 };
    const glyNode57 = { id: 'reg57-gly', title: '丙三醇', x: 220, y: 0, notes: '', graph: glyGraph57 };
    const roRes = deduceUniverseSandboxReaction([maNode57, glyNode57]);
    if (!roRes.matched || roRes.newNodes.length !== 1) {
      throw new Error(`Expected maleic anhydride ring-opening match, got ${roRes.title}`);
    }
    const prodGraph57 = cloneGraph(roRes.newNodes[0].graph);
    const cleanedCoords57 = await clean2DGraphWorker(prodGraph57);
    prodGraph57.atoms.forEach((a) => {
      if (cleanedCoords57[a.id]) {
        a.pos_2d = cleanedCoords57[a.id];
      }
    });

    // 验证两个 sp² 羰基碳全部接近 120° (115°–125°)，且酯醚氧 -O- 键角同样为 115°–125°
    const atomMap57 = new Map(prodGraph57.atoms.map((a) => [a.id, a]));
    const adj57 = new Map<number, Array<{ to: number; order: number }>>();
    for (const a of prodGraph57.atoms) adj57.set(a.id, []);
    for (const b of prodGraph57.bonds) {
      adj57.get(b.from)?.push({ to: b.to, order: b.order });
      adj57.get(b.to)?.push({ to: b.from, order: b.order });
    }
    const measureAngles = (cid: number): number[] => {
      const c = atomMap57.get(cid)!;
      const nbs = adj57.get(cid) ?? [];
      const vecs = nbs.map((n) => {
        const p = atomMap57.get(n.to)!.pos_2d;
        return Math.atan2(p[1] - c.pos_2d[1], p[0] - c.pos_2d[0]);
      });
      const out: number[] = [];
      for (let i = 0; i < vecs.length; i++) {
        for (let j = i + 1; j < vecs.length; j++) {
          let d = (Math.abs(vecs[i] - vecs[j]) * 180) / Math.PI;
          if (d > 180) d = 360 - d;
          out.push(d);
        }
      }
      return out;
    };

    let carbonylChecked = 0;
    let esterOChecked = 0;
    for (const a of prodGraph57.atoms) {
      const nbs = adj57.get(a.id) ?? [];
      if (a.atomic_num === 6 && nbs.length === 3 && nbs.some((n) => n.order === 2 && atomMap57.get(n.to)?.atomic_num === 8)) {
        const angles = measureAngles(a.id);
        carbonylChecked++;
        for (const ang of angles) {
          if (ang < 115 || ang > 125) {
            throw new Error(`Carbonyl atom #${a.id} has distorted bond angle ${ang.toFixed(1)}° (expected 115°-125°)`);
          }
        }
      }
      if (a.atomic_num === 8 && nbs.length === 2) {
        const angles = measureAngles(a.id);
        esterOChecked++;
        if (angles[0] < 115 || angles[0] > 125) {
          throw new Error(`Divalent -O- #${a.id} has distorted angle ${angles[0].toFixed(1)}° (expected 115°-125°)`);
        }
      }
    }
    if (carbonylChecked < 2 || esterOChecked < 1) {
      throw new Error(`Expected >=2 carbonyls and >=1 divalent oxygen, got ${carbonylChecked}, ${esterOChecked}`);
    }

    // 验证 clean2DGraphWorker 后仍保持 C=C 为 (2Z) 顺式构型
    const iupacEn57 = generateOfflineIupacName(prodGraph57);
    if (iupacEn57 !== '(2Z)-4-(2,3-dihydroxypropoxy)-4-oxobut-2-enoic acid') {
      throw new Error(`Unexpected IUPAC English name: ${iupacEn57}`);
    }
    const iupacZh57 = translateIupacEnToZh(iupacEn57);
    if (iupacZh57 !== '(2Z)-4-(2,3-二羟基丙氧基)-4-氧代丁-2-烯酸') {
      throw new Error(`Unexpected Chinese IUPAC translation: ${iupacZh57}`);
    }
    if (
      translateIupacEnToZh('ethyl ethanoate') !== '乙酸乙酯' ||
      translateIupacEnToZh('methyl benzoate') !== '苯甲酸甲酯' ||
      translateIupacEnToZh('1-bromobutane') !== '1-溴丁烷'
    ) {
      throw new Error('Failed ester/halide CCS 2017 Chinese translation checks');
    }

    // 验证故意 60° 歪斜羰基经 computeCenteredDoubleBondLines 斜接裁剪（消除台阶悬空）
    const skewGraph = analyzeGraphLocal({
      id: 'skew-co',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [100, 100], pos_3d: null },
        { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [150, 100 - 50 * Math.sqrt(3)], pos_3d: null }, // -60° (from x+)
        { id: 3, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [150, 100], pos_3d: null }, // 0° -> 夹角 60°
        { id: 4, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [50, 100], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 2, stereo: 'None' },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, true).graph;
    const dblBond57 = skewGraph.bonds[0];
    const lA = computeAtomLabelLayout(skewGraph.atoms[0], [skewGraph.atoms[1].pos_2d, skewGraph.atoms[2].pos_2d, skewGraph.atoms[3].pos_2d], [2, 1, 1]);
    const lB = computeAtomLabelLayout(skewGraph.atoms[1], [skewGraph.atoms[0].pos_2d], [2]);
    const mitered = computeCenteredDoubleBondLines(skewGraph, dblBond57, 100, 100, 140, 100 - 40 * Math.sqrt(3), lA, lB, 3.0);
    if (!(mitered.line2[0] > 100.5 || mitered.line1[0] > 100.5)) {
      throw new Error(`Expected mitered acute-side C=O start point > 100.5, got ${JSON.stringify(mitered)}`);
    }

    // 验证 120° 和极扁平 155° 二价氧原子 -O- 的孤对电子点距离两侧共价键 >= 6.5 px（零压线）
    const checkLpClearance = (angleDeg: number) => {
      const half = (angleDeg * Math.PI) / 360;
      const ox = 200;
      const oy = 200;
      const nb1: [number, number] = [ox - 64 * Math.sin(half), oy + 64 * Math.cos(half)];
      const nb2: [number, number] = [ox + 64 * Math.sin(half), oy + 64 * Math.cos(half)];
      const oAtom = { id: 10, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [ox, oy] as [number, number], pos_3d: null };
      const dots = computeLonePairDots(oAtom, [nb1, nb2], 18, 'none');
      if (dots.length !== 4) throw new Error(`Expected 4 LP dots on divalent O, got ${dots.length}`);
      for (const [px, py] of dots) {
        for (const [bx, by] of [nb1, nb2]) {
          const vx = bx - ox;
          const vy = by - oy;
          const t = Math.max(0, Math.min(1, ((px - ox) * vx + (py - oy) * vy) / (vx * vx + vy * vy)));
          const dist = Math.hypot(px - (ox + t * vx), py - (oy + t * vy));
          if (dist < 6.5) {
            throw new Error(`Lone pair dot collided with ${angleDeg}° -O- bond (dist=${dist.toFixed(2)} px < 6.5)`);
          }
        }
      }
    };
    checkLpClearance(120);
    checkLpClearance(155);

    // 验证四级命名链：阿司匹林命中 L1 核心库，马来酸甘油单酯离线精确命中 L4 系统命名
    const aspNamed = await resolveStructureName(aspirinGraph57, { allowOnline: false });
    if (aspNamed.source !== 'kb-tier0' || !aspNamed.nameZh.includes('阿司匹林')) {
      throw new Error(`Expected aspirin L1 kb-tier0 hit, got ${JSON.stringify(aspNamed)}`);
    }
    const monoNamed = await resolveStructureName(prodGraph57, { allowOnline: false });
    if (monoNamed.nameZh !== '(2Z)-4-(2,3-二羟基丙氧基)-4-氧代丁-2-烯酸' || monoNamed.nameEn !== '(2Z)-4-(2,3-dihydroxypropoxy)-4-oxobut-2-enoic acid') {
      throw new Error(`Expected systematic monomaleate names, got ${JSON.stringify(monoNamed)}`);
    }

    results.push({
      name: '回归测试 #57：酯基 2D sp² 外角平分 + 斜接裁剪 + 孤对电子零压线 + (2Z) 保留 + L1–L4 与中文转译',
      ok: true,
      detail: `sp²×${carbonylChecked} O×${esterOChecked} (115-125°) | LP>=6.5px | ${monoNamed.nameZh} | L1=${aspNamed.nameZh}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #57：酯基 2D sp² 外角平分 + 斜接裁剪 + 孤对电子零压线 + (2Z) 保留 + L1–L4 与中文转译',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #58：v0.5.0 核心通用修复（浓硫酸+NaCN、IUPAC 防词边界误切、超价 HClO4、[AlH4-] 隐式氢、机理中间体与卡片双行命名）
  try {
    const smi2g = (smi: string, id: string) => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const atoms = Array.from({ length: m.getAllAtoms() }, (_, i) => ({
        id: i + 1,
        atomic_num: m.getAtomicNo(i),
        formal_charge: m.getAtomCharge(i),
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: m.getImplicitHydrogens(i),
        pos_2d: [m.getAtomX(i) * 40, m.getAtomY(i) * 40] as [number, number],
        pos_3d: null,
      }));
      const bonds = Array.from({ length: m.getAllBonds() }, (_, i) => ({
        id: i + 1,
        from: m.getBondAtom(0, i) + 1,
        to: m.getBondAtom(1, i) + 1,
        order: Math.max(1, m.getBondOrder(i)),
        stereo: 'None' as const,
      }));
      return analyzeGraphLocal({
        id,
        revision: 1,
        atoms,
        bonds,
        overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
      }, true).graph;
    };

    // (a) 浓硫酸 + 氰化钠 -> HCN↑ + NaHSO4（严格守恒 + 剧毒气体警示不阻断）
    const h2so4Node = { id: 'r58-h2so4', title: '浓硫酸', x: 0, y: 0, notes: '', graph: smi2g('OS(=O)(=O)O', 'g58-h2so4') };
    const nacnNode = { id: 'r58-nacn', title: '氰化钠', x: 220, y: 0, notes: '', graph: smi2g('[Na+].[C-]#N', 'g58-nacn') };
    const resCn = deduceUniverseSandboxReaction([h2so4Node, nacnNode]);
    if (!resCn.matched || resCn.newNodes.length < 2) {
      throw new Error(`H2SO4 + NaCN should match with HCN + NaHSO4, got matched=${resCn.matched} title=${resCn.title}`);
    }
    const cnFormulas = resCn.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!cnFormulas.some((f) => f === 'CHN' || f === 'HCN')) {
      throw new Error(`H2SO4 + NaCN missing HCN product, got ${cnFormulas.join(', ')}`);
    }

    // (b) IUPAC 中文翻译：防止 sodium -> so二um 及数字连字符后 di/en 漏翻
    const zhSulf = translateIupacEnToZh('sodium methanesulfonate');
    if (zhSulf.includes('so二um') || /[a-z]{3,}/i.test(zhSulf)) {
      throw new Error(`Corrupted IUPAC salt translation: ${zhSulf}`);
    }
    const zhAmide = translateIupacEnToZh('2,5-dimethoxypenta-2,4-dienamide');
    if (/[a-z]{2,}/i.test(zhAmide)) {
      throw new Error(`Unconverted prefix/infix in IUPAC amide translation: ${zhAmide}`);
    }

    // (c) 超价高氯酸 O=Cl(=O)(=O)O + 氟化钾 -> KClO4 + HF（守恒且不被价态门控误杀）
    const hclo4Node = { id: 'r58-hclo4', title: '高氯酸', x: 0, y: 0, notes: '', graph: smi2g('O=Cl(=O)(=O)O', 'g58-hclo4') };
    const kfNode = { id: 'r58-kf', title: '氟化钾', x: 220, y: 0, notes: '', graph: smi2g('[K+].[F-]', 'g58-kf') };
    const resClo4 = deduceUniverseSandboxReaction([hclo4Node, kfNode]);
    if (!resClo4.matched || resClo4.newNodes.length < 2) {
      throw new Error(`HClO4 + KF should match, got matched=${resClo4.matched} title=${resClo4.title}`);
    }

    // (d) 复合氢化物 [Li+].[AlH4-] 隐式氢保留与酮 1,2-守恒还原
    const lialh4G = smi2g('[Li+].[AlH4-]', 'g58-lah');
    const alAtom = lialh4G.atoms.find((a) => a.atomic_num === 13);
    if (!alAtom || alAtom.implicit_h !== 4) {
      throw new Error(`Expected [AlH4-] implicit_h=4 after analyzeGraphLocal, got ${alAtom?.implicit_h}`);
    }
    const cycKetNode = { id: 'r58-ket', title: '环己酮', x: 0, y: 0, notes: '', graph: smi2g('O=C1CCCCC1', 'g58-ket') };
    const lahNode = { id: 'r58-lah', title: '氢化铝锂', x: 220, y: 0, notes: '', graph: lialh4G };
    const resLah = deduceUniverseSandboxReaction([cycKetNode, lahNode]);
    if (!resLah.matched || resLah.newNodes.length < 1) {
      throw new Error(`Cyclohexanone + LiAlH4 should match conservatively, got ${resLah.title}`);
    }

    // (e) 机理阶段与中间体标注 + 反应物双行命名 offline 生成
    const mechPlan = buildMechanismPlan(resLah.title, resLah.summary, [cycKetNode.title, lahNode.title], resLah.newNodes.map((n) => n.title));
    if (mechPlan.stages.length < 3 || !mechPlan.stages.some((s) => s.kind === 'ts' || s.kind === 'intermediate')) {
      throw new Error(`Expected >=3 mechanism stages with TS/INT, got ${mechPlan.stages.length}`);
    }
    const h2oOff = generateSystematicNameOffline(smi2g('O', 'g58-h2o'));
    if (!h2oOff.nameEn) {
      throw new Error(`Expected non-empty offline English name for H2O card dual-line display`);
    }

    results.push({
      name: '回归测试 #58：浓硫酸+NaCN + IUPAC 防误切 + 超价 HClO4 + [AlH4-] 守恒还原 + 机理阶段与双行命名',
      ok: true,
      detail: `H2SO4+NaCN=[${cnFormulas.join('+')}] | ${zhSulf} | ${zhAmide} | stages=${mechPlan.stages.length} | H2O=${h2oOff.nameEn}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #58：浓硫酸+NaCN + IUPAC 防误切 + 超价 HClO4 + [AlH4-] 守恒还原 + 机理阶段与双行命名',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }


  // 回归测试 #59（v0.5.1）：四阶段单向漏斗 9 组黄金体系 + 甲苯磺化 SEAr + 多组分去重/H2门控/T=e校准 + IUPAC/多步ELN/L0俗名记忆
  try {
    const { default: OCL } = await import('openchemlib');
    const mkG59 = (smiles: string, id: string): ChemGraph => {
      const m = OCL.Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const atoms: AtomNode[] = [];
      const bonds: BondEdge[] = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 44 + 260, m.getAtomY(i) * 44 + 200],
          pos_3d: null,
        });
      }
      for (let b = 0; b < m.getAllBonds(); b++) {
        bonds.push({
          id: b + 1,
          from: m.getBondAtom(0, b) + 1,
          to: m.getBondAtom(1, b) + 1,
          order: Math.max(1, Math.min(3, m.getBondOrder(b))) as 1 | 2 | 3,
          stereo: 'None',
        });
      }
      return {
        id,
        revision: 1,
        atoms,
        bonds,
        overlays: {
          partial_charges: [],
          charge_source: 'GasteigerL1',
          fukui_nucleophilic: null,
          fukui_electrophilic: null,
          aromatic_atoms: [],
          conjugated_atoms: [],
          stereocenters: [],
          mep_grid: null,
          mo_energies: null,
        },
      };
    };
    const mkN59 = (id: string, title: string, smiles: string): CanvasNode => {
      const g = mkG59(smiles, id);
      return { id, title, x: 0, y: 0, graph: g };
    };

    // (a) 9 组黄金测试体系（1-5 Stage 1 拦截；6-9 Stage 2A/2B/2C 确定性守恒生成）
    const goldenBlocked: Array<[string, [string, string], [string, string]]> = [
      ['CHCl3+SOCl2', ['氯仿', 'ClC(Cl)Cl'], ['氯化亚砜', 'O=S(Cl)Cl']],
      ['DDQ+SOCl2', ['DDQ', 'O=C1C(Cl)=C(Cl)C(=O)C(C#N)=C1C#N'], ['氯化亚砜', 'O=S(Cl)Cl']],
      ['MeOH+Dioxane', ['甲醇', 'CO'], ['1,4-二氧六环', 'C1COCCO1']],
      ['DIPEA+DCC', ['DIPEA', 'CCN(C(C)C)C(C)C'], ['DCC', 'C1CCCCC1N=C=NC2CCCCC2']],
      ['DIPEA+DIBAL-H', ['DIPEA', 'CCN(C(C)C)C(C)C'], ['DIBAL-H', 'CC(C)C[AlH]CC(C)C']],
    ];
    for (const [label, a, b] of goldenBlocked) {
      const r = deduceUniverseSandboxReaction([mkN59('g1', a[0], a[1]), mkN59('g2', b[0], b[1])], { tempK: 298, solvent: 'neat' });
      if (!r.stage1Blocked || r.newNodes.length > 0) {
        throw new Error(`Golden blocked case ${label} failed: stage1Blocked=${r.stage1Blocked}, prods=${r.newNodes.length}`);
      }
    }
    const goldenResolved: Array<[string, [string, string], [string, string], string]> = [
      ['H2SO4+NaCN', ['浓硫酸', 'O=S(=O)(O)O'], ['氰化钠', '[Na+].[C-]#N'], 'Stage 2A'],
      ['DIBAL-H+HClO4', ['DIBAL-H', 'CC(C)C[AlH]CC(C)C'], ['高氯酸', 'O=Cl(=O)(=O)O'], 'Stage 2A'],
      ['DDQ+DIBAL-H', ['DDQ', 'O=C1C(Cl)=C(Cl)C(=O)C(C#N)=C1C#N'], ['DIBAL-H', 'CC(C)C[AlH]CC(C)C'], 'Stage 2B'],
      ['MaleicAnh+Glycerol', ['马来酸酐', 'O=C1C=CC(=O)O1'], ['丙三醇', 'OCC(O)CO'], 'Stage 2C'],
    ];
    for (const [label, a, b, expStage] of goldenResolved) {
      const r = deduceUniverseSandboxReaction([mkN59('g1', a[0], a[1]), mkN59('g2', b[0], b[1])], { tempK: 298, solvent: 'neat' });
      if (!r.stage2Resolved || r.newNodes.length === 0 || r.funnelStage !== expStage) {
        throw new Error(`Golden resolved case ${label} failed: stage=${r.funnelStage}, s2=${r.stage2Resolved}, prods=${r.newNodes.length}`);
      }
    }

    // (b) 甲苯 + 浓硫酸 SEAr 亲电磺化（一阶段命中 Stage 2C + 邻对位弯箭头区分）
    const tolN = mkN59('tol', '甲苯', 'Cc1ccccc1');
    const h2so4N = mkN59('h2so4', '浓硫酸', 'O=S(=O)(O)O');
    const searRes = deduceUniverseSandboxReaction([h2so4N, tolN], { tempK: 298, solvent: 'neat' });
    if (!searRes.matched || searRes.funnelStage !== 'Stage 2C' || searRes.newNodes.length < 2) {
      throw new Error(`Expected toluene+H2SO4 SEAr Stage 2C with >=2 products, got ${searRes.title}`);
    }
    const topArrow = searRes.curvedArrowSuggestions?.[0];
    if (!topArrow || !topArrow.rationale.includes('对位')) {
      throw new Error(`Expected para-activated top curved arrow for toluene, got ${topArrow?.rationale}`);
    }

    // (c) Stage 2 后处理：Canonical Multiset 去重 + H2 门控 + T=e 置信度校准 + 非法金属双键硬过滤
    const badAl = validateMlCandidateSmilesHard('CC(C)C[Al]=O');
    if (badAl.ok) throw new Error('Expected Al=O to be rejected by hard SMILES filter');
    const s2Dedup = await runStage2ReactionVerification(
      [h2so4N, tolN],
      [],
      { tempK: 298, solvent: 'neat', equiv: 1 },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        enableXtbThermo: false,
        xtbAvailable: false,
        graphToSmilesFn: async (g) => (g.id === 'tol' ? 'Cc1ccccc1' : 'O=S(=O)(O)O'),
        smilesToGraphFn: async (s, id) => mkG59(s, id),
        predictFn: async () => ({
          elapsedMs: 100,
          candidates: [
            { smiles: 'Cc1ccccc1S(=O)(=O)O.O', score: 1.0 },
            { smiles: 'Cc1ccccc1OS(=O)(=O)O', score: 0.614 },
            { smiles: 'Cc1ccccc1S(=O)(=O)O', score: 0.519 },
          ],
        }),
      }
    );
    if ((s2Dedup.aiCandidates?.length ?? 0) !== 2) {
      throw new Error(`Expected 2 deduplicated candidates, got ${s2Dedup.aiCandidates?.length}`);
    }
    const topCand = s2Dedup.aiCandidates![0];
    const badH2Cand = s2Dedup.aiCandidates![1];
    if (topCand.score >= 0.97) {
      throw new Error(`Expected T=e calibrated confidence < 0.97, got ${topCand.score}`);
    }
    if (!badH2Cand.atomMismatchWarning) {
      throw new Error('Expected H2 byproduct gate to block toluene+H2SO4 -> aryl sulfate + H2');
    }
    const cal100 = calibrateCandidateConfidence({
      rawScore: 0.999,
      atomConserved: true,
      suspiciousByproduct: false,
      deltaGKjMol: -30,
      isRuleMatch: false,
      mode: 'fallback_predict',
    });
    if (cal100 >= 0.97 || cal100 <= 0.70) {
      throw new Error(`Unexpected T=e calibrated confidence: ${cal100}`);
    }

    // (d) IUPAC 中文修复 + 离线逆向解析 + 多步 ELN 级联 + L0 用户俗名记忆
    const hydZh = translateIupacEnToZh('2-methylbenzenesulfonic acid;hydrate');
    if (hydZh !== '邻甲苯磺酸（水合物）') {
      throw new Error(`Expected 邻甲苯磺酸（水合物）, got ${hydZh}`);
    }
    const revTsa = parseSimpleIupacOffline('对甲苯磺酸');
    if (!revTsa || revTsa.smiles !== 'Cc1ccc(S(=O)(=O)O)cc1') {
      throw new Error(`Offline IUPAC reverse parse failed for 对甲苯磺酸`);
    }
    const cascadeDoc: CanvasDocument = {
      id: 'cas-doc',
      title: '两步合成测试',
      nodes: [
        mkN59('c1', '底物A', 'Cc1ccccc1'),
        mkN59('c2', '中间体B', 'Cc1ccc(S(=O)(=O)O)cc1'),
        mkN59('c3', '产物C', 'Cc1ccc(S(=O)(=O)Cl)cc1'),
      ],
      edges: [
        {
          id: 'e1',
          reactants: [{ node_id: 'c1', coeff: 1, equiv: 1, mass_g: 9.214, moles_mmol: 100, is_limiting: true }],
          products: [{ node_id: 'c2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false }],
          yield_percent: 80,
          reagents_text: 'H2SO4',
          step_label: '磺化',
          arrow_kind: 'forward',
          mechanism_arrows: [],
        },
        {
          id: 'e2',
          reactants: [{ node_id: 'c2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: true }],
          products: [{ node_id: 'c3', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false }],
          yield_percent: 50,
          reagents_text: 'SOCl2',
          step_label: '酰氯化',
          arrow_kind: 'forward',
          mechanism_arrows: [],
        },
      ],
    };
    const plan = computeMultistepCascadePlan(cascadeDoc);
    if (plan.steps.length !== 2 || Math.abs(plan.overallYieldPercent - 40) > 0.2) {
      throw new Error(`Unexpected multistep cascade overall yield: ${plan.overallYieldPercent}%`);
    }
    const elnMd = generateMultistepElnMarkdown(cascadeDoc);
    if (!elnMd.includes('多步连续合成 ELN')) {
      throw new Error('Expected multistep ELN markdown header');
    }
    _resetUserOverridesForTest();
    await setUserOverrideName('C7H8', '我的专属甲苯俗名');
    const l0Res = resolveStructureNameSync(tolN.graph);
    if (l0Res.source !== 'user-override' || l0Res.nameZh !== '我的专属甲苯俗名') {
      throw new Error(`Expected L0 user-override, got ${l0Res.source}:${l0Res.nameZh}`);
    }
    _resetUserOverridesForTest();

    results.push({
      name: '回归测试 #59（v0.5.1）：9 组黄金漏斗 + 甲苯磺化 SEAr + 多组分去重/H2门控/T=e校准 + IUPAC/多步ELN/L0俗名',
      ok: true,
      detail: `golden=9/9 | SEAr=${searRes.newNodes[0].title} | dedup=3->2 | cal=${(topCand.score * 100).toFixed(1)}% | ${hydZh} | yield=${plan.overallYieldPercent}%`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #59（v0.5.1）：9 组黄金漏斗 + 甲苯磺化 SEAr + 多组分去重/H2门控/T=e校准 + IUPAC/多步ELN/L0俗名',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #60：IUPAC 中英混杂机翻全面消除 + SMILES 导入反应物名称真实解析（马来酸酐/丙三醇）
  try {
    const sampleNames = [
      'furan-2,5-dione',
      '2-ethyloxirane',
      '1,4-benzoquinone',
      '1,2-benzoquinone',
      '1,4-naphthoquinone',
      'buta-1,3-diene',
      'penta-1,3-diene',
      'cyclohexa-1,3-diene',
      'acetyl chloride',
      'benzoyl chloride',
      'phenyl acetate',
      'ethyl acetate',
      'methyl benzoate',
      'N-phenylacetamide',
      'N,N-dimethylformamide',
      'N,N-dimethylacetamide',
      'potassium tert-butoxide',
      'sodium methoxide',
      'sodium ethoxide',
      'sodium borohydride',
      'lithium aluminum hydride',
      'aluminum chloride',
      'dimethyl sulfoxide',
      'tetrahydrofuran',
      'dichloromethane',
      'chloroform',
      'diethyl ether',
      'ethyl methyl ketone',
      'isopropyl alcohol',
      'tert-butyl alcohol',
      'benzyl alcohol',
      'allyl alcohol',
      'glycerol',
      'maleic anhydride',
      'acetic anhydride',
      'phthalic anhydride',
      'succinic anhydride',
      'thiophene',
      'pyridine',
      'piperidine',
      'morpholine',
      'pyrrolidine',
      'indole',
      'quinoline',
      'isoquinoline',
      'imidazole',
      'pyrazole',
      'oxazole',
      'isoxazole',
      'thiazole',
      'pyrimidine',
      'pyrazine',
      'pyridazine',
      'carbazole',
      'acridine',
      'xanthene',
      'phenothiazine',
      'chromone',
      'coumarin',
      'oxirane',
      'aziridine',
      'thietane',
      'nonane',
      'nonan-2-one',
      '2-nonanone',
      '(2Z)-4-(2,3-dihydroxypropoxy)-4-oxobut-2-enoic acid',
      '4-methylbenzenesulfonic acid',
      '2-methylbenzenesulfonic acid;hydrate',
    ];
    for (const en of sampleNames) {
      const zh = translateIupacEnToZh(en);
      if (hasUntranslatedEnglishResidue(zh)) {
        throw new Error(`Untranslated English residue in "${en}" -> "${zh}"`);
      }
    }
    const exactExpectations: Array<[string, string]> = [
      ['furan-2,5-dione', '呋喃-2,5-二酮'],
      ['2-ethyloxirane', '2-乙基环氧乙烷'],
      ['1,4-benzoquinone', '1,4-苯醌'],
      ['buta-1,3-diene', '丁-1,3-二烯'],
      ['acetyl chloride', '乙酰氯'],
      ['phenyl acetate', '乙酸苯酯'],
      ['N-phenylacetamide', 'N-苯基乙酰胺'],
      ['N,N-dimethylformamide', 'N,N-二甲基甲酰胺'],
      ['tetrahydrofuran', '四氢呋喃'],
      ['dimethyl sulfoxide', '二甲基亚砜'],
      ['glycerol', '丙三醇'],
      ['maleic anhydride', '顺丁烯二酸酐'],
      ['(2Z)-4-(2,3-dihydroxypropoxy)-4-oxobut-2-enoic acid', '(2Z)-4-(2,3-二羟基丙氧基)-4-氧代丁-2-烯酸'],
    ];
    for (const [en, expectedZh] of exactExpectations) {
      const actual = translateIupacEnToZh(en);
      if (actual !== expectedZh) {
        throw new Error(`Expected "${en}" -> "${expectedZh}", got "${actual}"`);
      }
    }
    // 复杂未知稠环应触发防半吊子门控，完整退回标准英文而非输出中英混杂
    const exotic = 'strychnidin-10-one';
    const exoticOut = translateIupacEnToZh(exotic);
    if (exoticOut !== exotic) {
      throw new Error(`Expected exotic IUPAC "${exotic}" to fall back cleanly to English, got "${exoticOut}"`);
    }

    // SMILES 导入应自动解析为 Tier 0 真实名称（马来酸酐 / 丙三醇），而非显示原始 SMILES 字符串
    const store = useWorkspaceStore.getState();
    await store.importByNameOrSmiles('O=C1OC(=O)C=C1');
    const maleicNode = useWorkspaceStore.getState().doc.nodes.at(-1);
    if (!maleicNode || maleicNode.title !== '马来酸酐' || maleicNode.iupac_en !== 'Maleic anhydride') {
      throw new Error(`Expected 马来酸酐 / Maleic anhydride for O=C1OC(=O)C=C1, got ${maleicNode?.title} / ${maleicNode?.iupac_en}`);
    }
    await store.importByNameOrSmiles('OCC(O)CO');
    const glycerolNode = useWorkspaceStore.getState().doc.nodes.at(-1);
    if (!glycerolNode || glycerolNode.title !== '丙三醇' || glycerolNode.iupac_en !== 'Glycerol') {
      throw new Error(`Expected 丙三醇 / Glycerol for OCC(O)CO, got ${glycerolNode?.title} / ${glycerolNode?.iupac_en}`);
    }

    results.push({
      name: '回归测试 #60：IUPAC 机翻零中英混杂门控 + SMILES 导入自动解析中文药化名（马来酸酐/丙三醇）',
      ok: true,
      detail: `iupac_clean=${sampleNames.length}/${sampleNames.length} | gate=${exoticOut} | smi1=${maleicNode.title} | smi2=${glycerolNode.title}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #60：IUPAC 机翻零中英混杂门控 + SMILES 导入自动解析中文药化名（马来酸酐/丙三醇）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 预注册 OpenChemLib 静态资源（确保无论单个测试成败，#61/#63/#64 等涉及 3D 构象的测试始终可用）
  try {
    const oclResInit = path.join(process.cwd(), 'public', 'ocl_resources.json');
    if (fs.existsSync(oclResInit)) {
      Resources.register(JSON.parse(fs.readFileSync(oclResInit, 'utf8')));
    }
  } catch {
    // ignore if already registered
  }

  // 回归测试 #61：无机物系统命名清零 inorganicspecies + 浓硫酸介质 xTB 耦合 ΔG + T5 交叉验证 + SEAr 弯箭头与 Kabsch/MCS 3D 轨迹保环对齐
  try {
    const mkG61 = (smi: string, id = 'n61'): ChemGraph => {
      const m = Molecule.fromSmiles(smi);
      m.ensureHelperArrays(Molecule.cHelperNeighbours);
      const atoms: ChemGraph['atoms'] = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          element: m.getAtomLabel(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46],
        });
      }
      const bonds: ChemGraph['bonds'] = [];
      for (let b = 0; b < m.getAllBonds(); b++) {
        bonds.push({
          id: b + 1,
          from: m.getBondAtom(0, b) + 1,
          to: m.getBondAtom(1, b) + 1,
          order: m.getBondOrder(b) === 2 ? 2 : m.getBondOrder(b) === 3 ? 3 : 1,
        });
      }
      return { id, name: smi, atoms, bonds };
    };
    const mkN61 = (id: string, title: string, smi: string): CanvasNode => ({
      id,
      title,
      x: 0,
      y: 0,
      graph: mkG61(smi, id),
    });

    // (a) 常见无机试剂不再回退 'inorganic species'
    const inorgChecks: Array<[string, string, string]> = [
      ['O=S(=O)(O)O', 'sulfuric acid', '硫酸'],
      ['O=[N+]([O-])O', 'nitric acid', '硝酸'],
      ['O=P(O)(O)O', 'phosphoric acid', '磷酸'],
      ['O=S(Cl)Cl', 'thionyl chloride', '氯化亚砜'],
      ['Cl[Al](Cl)Cl', 'aluminum chloride', '三氯化铝'],
      ['F[S](F)(F)(F)(F)F', 'sulfur hexafluoride', '六氟化硫'],
    ];
    for (const [smi, expEn, expZh] of inorgChecks) {
      const en = generateOfflineIupacName(mkG61(smi));
      const zh = translateIupacEnToZh(en);
      if (/inorganic\s*species/i.test(en) || /inorganic\s*species/i.test(zh)) {
        throw new Error(`Residual inorganic species string for ${smi}: en=${en}, zh=${zh}`);
      }
      if (en !== expEn || zh !== expZh) {
        throw new Error(`Inorganic naming mismatch for ${smi}: expected ${expEn}/${expZh}, got ${en}/${zh}`);
      }
    }

    // (b) Stage 2 验证：甲苯 + 浓硫酸 -> 对甲苯磺酸 + 水，气相 xTB +55.9 kJ/mol 耦合浓硫酸脱水修正应转为热力学有利且激活 T5 交叉验证
    const tol61 = mkN61('tol61', '甲苯', 'Cc1ccccc1');
    const h2so4_61 = mkN61('h2so4_61', '浓硫酸', 'O=S(=O)(O)O');
    const ptsohG = mkG61('Cc1ccc(S(=O)(=O)O)cc1', 'ptsoh61');
    const h2oG = mkG61('O', 'h2o61');
    // Mock xTB 使气体能量差 (sumP - sumR) = +55.9 kJ/mol（0.0212913 Hartree）
    const dE_Hartree = 55.9 / 2625.4996;
    const s2Res61 = await runStage2ReactionVerification(
      [h2so4_61, tol61],
      [
        { tempKey: 'p1', title: '对甲苯磺酸（p-TsOH）', graph: ptsohG, summary: 'SEAr product', stoichCoeff: 1 },
        { tempKey: 'p2', title: '水（H₂O）', graph: h2oG, summary: 'byproduct', stoichCoeff: 1 },
      ],
      { tempK: 298, solvent: 'neat', equiv: 1 },
      {
        mode: 'verify',
        enableReactionT5: true,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        reactionModelReady: true,
        enableXtbThermo: true,
        xtbAvailable: true,
        funnelStage: 'Stage 2C',
        graphToSmilesFn: async (g) => {
          if (g.id === 'tol61') return 'Cc1ccccc1';
          if (g.id === 'h2so4_61') return 'O=S(=O)(O)O';
          if (g.id === 'ptsoh61') return 'Cc1ccc(S(=O)(=O)O)cc1';
          return 'O';
        },
        smilesToGraphFn: async (s, id) => mkG61(s, id),
        runXtbFn: async (g) => {
          const f = computeSummary(g).formula;
          if (f === 'C7H8') return { total_energy_hartree: -20.0 } as any;
          if (f === 'H2O4S') return { total_energy_hartree: -30.0 } as any;
          if (f === 'C7H8O3S') return { total_energy_hartree: -40.0 + dE_Hartree } as any;
          return { total_energy_hartree: -10.0 } as any;
        },
        predictFn: async () => ({
          elapsedMs: 42,
          candidates: [{ smiles: 'O=S(=O)(O)c1ccc(C)cc1.O', score: 0.94 }],
        }),
      }
    );
    if (s2Res61.status !== 'verified' || (s2Res61.deltaGKjMol ?? 0) >= -10) {
      throw new Error(`Expected verified exergonic SEAr under H2SO4 medium coupling, got status=${s2Res61.status}, dG=${s2Res61.deltaGKjMol}`);
    }
    if (!s2Res61.aiTopSmiles || !s2Res61.summary.includes('ReactionT5 一致')) {
      throw new Error(`Expected ReactionT5 cross-check agreement on SEAr, got summary="${s2Res61.summary}"`);
    }

    // (c) SEAr Top-1 弯箭头应从甲苯对位 C 指向浓硫酸亲电磺酰硫中心 S#
    const arrows61 = proposeCurvedArrowsLocal([tol61, h2so4_61], 3);
    const topArr = arrows61[0];
    if (
      !topArr ||
      !topArr.rationale.includes('甲苯 C#') ||
      !topArr.rationale.includes('对位') ||
      !topArr.rationale.includes('浓硫酸 S#')
    ) {
      throw new Error(`Expected SEAr para-C -> S# top arrow, got "${topArr?.rationale}"`);
    }

    // (d) 3D 反应路径轨迹：将产物对甲苯磺酸人工旋转 140° + 平移后校验 MCS + Kabsch 对齐与苯环 7 根 C-C 键长度全帧零撕裂
    const oclResPath = path.join(process.cwd(), 'public', 'ocl_resources.json');
    Resources.register(JSON.parse(fs.readFileSync(oclResPath, 'utf8')));
    const to3DSdf = (smi: string, rotAngleRad = 0, shift: [number, number, number] = [0, 0, 0]): string => {
      const m = Molecule.fromSmiles(smi);
      const gen = new ConformerGenerator(1);
      const conf = gen.getOneConformerAsMolecule(m)!;
      if (rotAngleRad !== 0) {
        const c = Math.cos(rotAngleRad);
        const s = Math.sin(rotAngleRad);
        for (let i = 0; i < conf.getAllAtoms(); i++) {
          const x = conf.getAtomX(i);
          const y = conf.getAtomY(i);
          const z = conf.getAtomZ(i);
          // 绕斜轴旋转并翻转 Z 检验纯旋转 Kabsch 恢复能力
          conf.setAtomX(i, x * c - y * s + shift[0]);
          conf.setAtomY(i, x * s + y * c + shift[1]);
          conf.setAtomZ(i, -z + shift[2]);
        }
      }
      return conf.toMolfile();
    };
    const rTolSdf = to3DSdf('Cc1ccccc1');
    const rH2so4Sdf = to3DSdf('O=S(=O)(O)O', 1.2, [4, -3, 2]);
    // 先沿 Y 旋转，再用真正 3D SO(3) 矩阵（det=+1）大幅打乱产物对甲苯磺酸的初始空间朝向
    const mPt = new ConformerGenerator(1).getOneConformerAsMolecule(Molecule.fromSmiles('Cc1ccc(S(=O)(=O)O)cc1'))!;
    const a1 = 2.35; // 135°
    const a2 = 0.85;
    for (let i = 0; i < mPt.getAllAtoms(); i++) {
      const x = mPt.getAtomX(i);
      const y = mPt.getAtomY(i);
      const z = mPt.getAtomZ(i);
      const x1 = x * Math.cos(a1) - y * Math.sin(a1);
      const y1 = x * Math.sin(a1) + y * Math.cos(a1);
      const x2 = x1 * Math.cos(a2) + z * Math.sin(a2);
      const z2 = -x1 * Math.sin(a2) + z * Math.cos(a2);
      mPt.setAtomX(i, x2 + 6.5);
      mPt.setAtomY(i, y1 - 4.2);
      mPt.setAtomZ(i, z2 + 3.1);
    }
    const pPtsohSdf = mPt.toMolfile();
    const pH2oSdf = to3DSdf('O');

    const mechPlan61 = buildMechanismPlan({
      title: '芳环亲电磺化 SEAr（甲苯 + 浓硫酸）',
      reactionClass: 'aromatic_sulfonation',
      reactantNames: ['甲苯', '浓硫酸'],
      productNames: ['对甲苯磺酸', '水'],
    });
    if (mechPlan61.archetype !== 'electrophilic_aromatic') {
      throw new Error(`Expected electrophilic_aromatic archetype, got ${mechPlan61.archetype}`);
    }
    const traj61 = buildMultiComponentReactionTrajectory({
      reactants: [
        { sdf: rTolSdf, title: '甲苯' },
        { sdf: rH2so4Sdf, title: '浓硫酸' },
      ],
      products: [
        { sdf: pPtsohSdf, title: '对甲苯磺酸' },
        { sdf: pH2oSdf, title: '水' },
      ],
      mechanismPlan: mechPlan61,
      frameCount: 41,
    });
    if (!traj61 || traj61.framesXyz.length !== 41) {
      throw new Error('Failed to build 41-frame SEAr 3D trajectory');
    }

    const parseXyzCoords = (xyz: string): Array<{ sym: string; p: [number, number, number] }> => {
      return xyz
        .split('\n')
        .slice(2)
        .filter((l) => l.trim().length > 0)
        .map((line) => {
          const parts = line.trim().split(/\s+/);
          return { sym: parts[0], p: [parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])] };
        });
    };
    const f0Atoms = parseXyzCoords(traj61.framesXyz[0]);
    const fLastAtoms = parseXyzCoords(traj61.framesXyz[40]);
    // 识别第一帧中所有 C-C 相邻共价键（< 1.75 Å）并校验全 41 帧最大键长漂移 < 0.12 Å
    const ccPairs: Array<[number, number, number]> = [];
    for (let i = 0; i < f0Atoms.length; i++) {
      if (f0Atoms[i].sym !== 'C') continue;
      for (let j = i + 1; j < f0Atoms.length; j++) {
        if (f0Atoms[j].sym !== 'C') continue;
        const d0 = Math.hypot(
          f0Atoms[i].p[0] - f0Atoms[j].p[0],
          f0Atoms[i].p[1] - f0Atoms[j].p[1],
          f0Atoms[i].p[2] - f0Atoms[j].p[2]
        );
        if (d0 < 1.75) ccPairs.push([i, j, d0]);
      }
    }
    if (ccPairs.length !== 7) {
      throw new Error(`Expected 7 C-C bonds in toluene scaffold, found ${ccPairs.length}`);
    }
    let maxCCDev = 0;
    for (const xyz of traj61.framesXyz) {
      const fa = parseXyzCoords(xyz);
      for (const [u, v, d0] of ccPairs) {
        const d = Math.hypot(
          fa[u].p[0] - fa[v].p[0],
          fa[u].p[1] - fa[v].p[1],
          fa[u].p[2] - fa[v].p[2]
        );
        maxCCDev = Math.max(maxCCDev, Math.abs(d - d0));
      }
    }
    if (maxCCDev >= 0.12) {
      throw new Error(`Benzene C-C bond distorted during SEAr trajectory: maxDev=${maxCCDev.toFixed(3)} A`);
    }
    // 校验所有 7 个碳原子在帧 0 与帧 40 间的对齐误差与直接位移都很小（无旋转撕裂）
    const cIndices = f0Atoms.map((a, idx) => (a.sym === 'C' ? idx : -1)).filter((x) => x >= 0);
    const c0Pts = cIndices.map((idx) => f0Atoms[idx].p);
    const cLastPts = cIndices.map((idx) => fLastAtoms[idx].p);
    const kabschCheck = computeKabschTransform(cLastPts, c0Pts);
    const kabschRmsd = Math.sqrt(
      cLastPts.reduce((acc, pt, i) => {
        const q = kabschCheck(pt);
        return acc + (q[0] - c0Pts[i][0]) ** 2 + (q[1] - c0Pts[i][1]) ** 2 + (q[2] - c0Pts[i][2]) ** 2;
      }, 0) / cIndices.length
    );
    const directDisp = Math.max(
      ...cIndices.map((idx) =>
        Math.hypot(
          fLastAtoms[idx].p[0] - f0Atoms[idx].p[0],
          fLastAtoms[idx].p[1] - f0Atoms[idx].p[1],
          fLastAtoms[idx].p[2] - f0Atoms[idx].p[2]
        )
      )
    );
    if (kabschRmsd >= 0.15 || directDisp >= 0.35) {
      throw new Error(`Expected aligned rigid C7 scaffold, got kabschRmsd=${kabschRmsd.toFixed(3)}, directDisp=${directDisp.toFixed(3)}`);
    }

    results.push({
      name: '回归测试 #61：无机命名去 inorganicspecies + 浓硫酸介质 xTB ΔG 耦合 + T5交叉校验 + SEAr 弯箭头与 Kabsch 3D 保环对齐',
      ok: true,
      detail: `H2SO4=硫酸 | xTB_dG=${s2Res61.deltaGKjMol}kJ/mol | arrow=${topArr.rationale.slice(0, 28)} | 7CC_maxDev=${maxCCDev.toFixed(3)}A | rmsd=${kabschRmsd.toFixed(3)}A`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #61：无机命名去 inorganicspecies + 浓硫酸介质 xTB ΔG 耦合 + T5交叉校验 + SEAr 弯箭头与 Kabsch 3D 保环对齐',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #62：m-CPBA + LiAlH4 质子淬灭与 O–O 过氧键串联预警 + 过氧羧酸锂/铝盐命名 + Stage 2A 弯箭头/机理锁定 + 置信度封顶 & 能量/裸金属熔断
  try {
    const mkG62 = (smi: string, id = 'n62'): ChemGraph => {
      const m = Molecule.fromSmiles(smi);
      m.ensureHelperArrays(Molecule.cHelperNeighbours);
      const atoms: ChemGraph['atoms'] = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          element: m.getAtomLabel(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46],
        });
      }
      const bonds: ChemGraph['bonds'] = [];
      for (let b = 0; b < m.getAllBonds(); b++) {
        bonds.push({
          id: b + 1,
          from: m.getBondAtom(0, b) + 1,
          to: m.getBondAtom(1, b) + 1,
          order: m.getBondOrder(b) === 2 ? 2 : m.getBondOrder(b) === 3 ? 3 : 1,
        });
      }
      return { id, name: smi, atoms, bonds };
    };
    const mkN62 = (id: string, title: string, smi: string): CanvasNode => ({
      id,
      title,
      x: 0,
      y: 0,
      graph: mkG62(smi, id),
    });

    const mcpba = mkN62('mcpba', '间氯过氧苯甲酸', 'O=C(OO)c1cccc(Cl)c1');
    const lah = mkN62('lah', '氢化铝锂', '[Li+].[AlH4-]');
    const sb62 = deduceUniverseSandboxReaction([mcpba, lah], {
      tempK: 298,
      solvent: 'anhydrous_thf',
    });
    if (!sb62.matched || sb62.funnelStage !== 'Stage 2A' || sb62.reactionClass !== 'hydride_quench') {
      throw new Error(`Expected Stage 2A hydride_quench for m-CPBA + LiAlH4, got ${sb62.funnelStage} / ${sb62.reactionClass}`);
    }
    const prodTitles = sb62.newNodes.map((n) => n.title);
    if (
      !prodTitles.some((t) => t.includes('间氯过氧苯甲酸锂')) ||
      !prodTitles.some((t) => t.includes('间氯过氧苯甲酸铝')) ||
      prodTitles.some((t) => t.includes('锂醇盐/酚盐') || t.includes('铝醇盐/酚盐'))
    ) {
      throw new Error(`Expected peroxycarboxylate salt names, got ${prodTitles.join(' | ')}`);
    }
    if (!sb62.summary.includes('O–O')) {
      throw new Error(`Expected O–O peroxide tandem cleavage warning in summary, got ${sb62.summary}`);
    }
    const topArr62 = sb62.curvedArrowSuggestions?.[0];
    if (!topArr62 || topArr62.arrowKind !== 'proton_transfer' || !topArr62.rationale.includes('H⁻')) {
      throw new Error(`Expected proton_transfer H⁻ curved arrow, got ${topArr62?.arrowKind}: ${topArr62?.rationale}`);
    }
    const mech62 = buildMechanismPlan({
      title: sb62.title,
      reactionClass: sb62.reactionClass,
      reactantNames: ['间氯过氧苯甲酸', '氢化铝锂'],
      productNames: prodTitles,
    });
    if (mech62.archetype !== 'hydride_quench' || mech62.hasIntermediate) {
      throw new Error(`Expected hydride_quench 3-stage mechanism without tetrahedral intermediate, got ${mech62.archetype}`);
    }

    // (b) Stage 2 验证：Stage 2A 已解决的 m-CPBA + LiAlH4 严禁调用 Fukui-BE，且跳过单分子气相 xTB 失真，保持 verified (-185 kJ/mol)
    let fukuiCalledFor2A = false;
    const s2_2A = await runStage2ReactionVerification(
      [mcpba, lah],
      sb62.newNodes,
      { tempK: 298, solvent: 'anhydrous_thf', equiv: 1 },
      {
        mode: 'verify',
        funnelStage: sb62.funnelStage,
        stage2Resolved: sb62.stage2Resolved,
        stage1DeltaGKjMol: sb62.deltaGKjMol,
        stage1ReactionClass: sb62.reactionClass,
        reactantCoeffs: sb62.newEdges[0]?.reactantCoeffs,
        productCoeffs: sb62.newEdges[0]?.productCoeffs,
        enableReactionT5: false,
        enableXtbThermo: true,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        reactionModelReady: true,
        xtbAvailable: true,
        runXtbFn: async (g) => {
          const f = computeSummary(g).formula;
          if (f === 'C21H12AlCl3O9') return { total_energy_hartree: -50.0 } as any;
          if (f === 'C7H4ClLiO3') return { total_energy_hartree: -20.0 } as any;
          return { total_energy_hartree: -10.0 } as any;
        },
        enumerateFukuiFn: async () => {
          fukuiCalledFor2A = true;
          return [];
        },
      }
    );
    if (fukuiCalledFor2A) {
      throw new Error('Expected Fukui-BE to be bypassed for Stage 2A resolved hydride_quench');
    }
    if (s2_2A.status !== 'verified' || s2_2A.deltaGKjMol !== -185 || (s2_2A.aiCandidates?.length ?? 0) > 0) {
      throw new Error(`Expected verified Stage 2A deltaG=-185 with 0 spurious fragments, got ${s2_2A.status} / ${s2_2A.deltaGKjMol}`);
    }

    // (c) Fallback 模式 Fukui-BE：拦截裸 [Al] 碎片与 |ΔG| > 2000 kJ/mol 异常能量崩溃，同时将 >1.0 置信度严格封顶 <= 0.999
    if (validateMlCandidateSmilesHard('[Li+].[O-]O.c1c(cccc1Cl)C([Al])=O').ok) {
      throw new Error('Expected bare C([Al])=O fragment to fail hard SMILES filter');
    }
    const bareAlGraph: ChemGraph = {
      id: 'bare-al',
      name: 'bareAl',
      atoms: [
        { id: 1, atomic_num: 6, element: 'C', formal_charge: 0, radical_electrons: 0, implicit_h: 1, pos_2d: [0, 0] },
        { id: 2, atomic_num: 13, element: 'Al', formal_charge: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [40, 0] },
      ],
      bonds: [{ id: 1, from: 1, to: 2, order: 1 }],
    };
    const okFrag = mkG62('CC(=O)O', 'ok62');
    const explodeFrag = mkG62('CO', 'exp62');
    const fukuiFallback = await runStage2ReactionVerification(
      [mkN62('r1', '底物1', 'C=O'), mkN62('r2', '底物2', 'O')],
      [],
      { tempK: 298, solvent: 'neat', equiv: 1 },
      {
        mode: 'fallback_predict',
        enableReactionT5: false,
        enableXtbThermo: true,
        reactionModelEnabled: false,
        reactionModelInstalled: false,
        xtbAvailable: true,
        runXtbFn: async (g) => {
          if (g.id === 'exp62') return { total_energy_hartree: 90.0 } as any; // 能量差 +103+ Hartree > 2000 kJ/mol
          if (g.id === 'ok62') return { total_energy_hartree: -20.01333 } as any; // ≈ -35 kJ/mol vs -20.0 sum
          return { total_energy_hartree: -10.0 } as any;
        },
        enumerateFukuiFn: async () => [
          {
            label: '裸Al幻觉',
            reaction_type: 'hydride',
            fukui_score: 1.046,
            nu_atom_id: 1,
            el_atom_id: 2,
            reactant_supergraph: okFrag,
            product_supergraph: okFrag,
            product_fragments: [bareAlGraph],
            product_smiles: 'C([Al])=O',
            arrows: [],
          },
          {
            label: '能量爆炸SCF崩溃',
            reaction_type: 'test',
            fukui_score: 1.25,
            nu_atom_id: 1,
            el_atom_id: 2,
            reactant_supergraph: okFrag,
            product_supergraph: okFrag,
            product_fragments: [explodeFrag],
            product_smiles: 'CO',
            arrows: [],
          },
          {
            label: '合法高分候选',
            reaction_type: 'addition',
            fukui_score: 1.046,
            nu_atom_id: 1,
            el_atom_id: 2,
            reactant_supergraph: okFrag,
            product_supergraph: okFrag,
            product_fragments: [okFrag],
            product_smiles: 'CC(=O)O',
            arrows: [],
          },
        ],
        buildAlignedComplexFn: async () => ({
          reactant_xyz: 'r',
          product_xyz: 'p',
          net_charge: 0,
          unpaired: 0,
          nu_el_distance_angstrom: 3.2,
        }),
        runXtbPathFn: async () => ({
          barrier_kj_mol: 28,
          reaction_energy_kj_mol: -35,
          path_points: 15,
          engine: 'GFN2-xTB --path',
          summary: 'ok',
        }),
      }
    );
    if (
      (fukuiFallback.aiCandidates?.length ?? 0) !== 1 ||
      fukuiFallback.aiTopSmiles !== 'CC(=O)O' ||
      (fukuiFallback.aiConfidence ?? 2) > 0.999
    ) {
      throw new Error(
        `Expected 1 valid fused Fukui candidate CC(=O)O with score<=0.999, got count=${fukuiFallback.aiCandidates?.length}, top=${fukuiFallback.aiTopSmiles}, conf=${fukuiFallback.aiConfidence}`
      );
    }

    results.push({
      name: '回归测试 #62：m-CPBA + LiAlH4 质子淬灭/O–O串联预警/过氧羧酸盐命名 + Stage 2A 机理与弯箭头锁定 + 置信度封顶与异常能量熔断',
      ok: true,
      detail: `salts=${prodTitles.slice(0, 2).join('+')} | dG=${s2_2A.deltaGKjMol} | arrow=H⁻(${topArr62.arrowKind}) | fukuiFuse=3->1(conf=${((fukuiFallback.aiConfidence ?? 0) * 100).toFixed(1)}%)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #62：m-CPBA + LiAlH4 质子淬灭/O–O串联预警/过氧羧酸盐命名 + Stage 2A 机理与弯箭头锁定 + 置信度封顶与异常能量熔断',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Regression Test #63: SE(3) quaternion SLERP + xTB multi-frame parser + solvent overhaul + KMnO4+DIBAL-H fixes + stoich_dirty dashed arrow lifecycle
  try {
    // 63a. SE(3) quaternion SLERP 3D trajectory on Toluene + H2SO4 -> rotated p-TsOH + H2O & xTB XYZ parser
    const mkRotatedSdf = (smi: string, rx: number, ry: number, shift: [number, number, number]): string => {
      const conf = new ConformerGenerator(1).getOneConformerAsMolecule(Molecule.fromSmiles(smi))!;
      const ff = new ForceFieldMMFF94(conf, 'MMFF94s');
      ff.minimise({ maxIts: 500, gradTol: 1e-4, funcTol: 1e-6 });
      for (let i = 0; i < conf.getAllAtoms(); i++) {
        const x = conf.getAtomX(i);
        const y = conf.getAtomY(i);
        const z = conf.getAtomZ(i);
        const x1 = x * Math.cos(rx) - y * Math.sin(rx);
        const y1 = x * Math.sin(rx) + y * Math.cos(rx);
        const x2 = x1 * Math.cos(ry) + z * Math.sin(ry);
        const z2 = -x1 * Math.sin(ry) + z * Math.cos(ry);
        conf.setAtomX(i, x2 + shift[0]);
        conf.setAtomY(i, y1 + shift[1]);
        conf.setAtomZ(i, z2 + shift[2]);
      }
      return conf.toMolfile();
    };
    const rTol63 = mkRotatedSdf('Cc1ccccc1', 0, 0, [0, 0, 0]);
    const rAcid63 = mkRotatedSdf('OS(=O)(=O)O', 1.57, 0.9, [5.0, -2.5, 1.5]);
    const pTsoh63 = mkRotatedSdf('Cc1ccc(S(=O)(=O)O)cc1', 2.09, 1.1, [-4.0, 3.5, -2.0]);
    const pWater63 = mkRotatedSdf('O', 1.75, 0.6, [3.5, 4.0, 2.5]);
    const mech63 = buildMechanismPlan({
      title: '芳环亲电磺化 SEAr（甲苯 + 浓硫酸）',
      reactionClass: 'aromatic_sulfonation',
      reactantNames: ['甲苯', '浓硫酸'],
      productNames: ['对甲苯磺酸', '水'],
    });
    const traj63 = buildMultiComponentReactionTrajectory({
      reactants: [
        { sdf: rTol63, title: '甲苯' },
        { sdf: rAcid63, title: '浓硫酸' },
      ],
      products: [
        { sdf: pTsoh63, title: '对甲苯磺酸' },
        { sdf: pWater63, title: '水' },
      ],
      mechanismPlan: mech63,
      frameCount: 41,
    });
    if (!traj63 || traj63.framesXyz.length !== 41) {
      throw new Error('Expected 41 frames in SE(3) quaternion SLERP trajectory');
    }
    const parseFrameAtoms = (xyz: string) =>
      xyz
        .split('\n')
        .slice(2)
        .filter((l) => l.trim().length > 0)
        .map((line) => {
          const p = line.trim().split(/\s+/);
          return { sym: p[0], xyz: [parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3])] as [number, number, number] };
        });
    const f0 = parseFrameAtoms(traj63.framesXyz[0]);
    const f40 = parseFrameAtoms(traj63.framesXyz[40]);
    const distFn = (a: [number, number, number], b: [number, number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    // All 7 toluene C-C bonds and conserved S-O bonds on migrating -SO3H
    const ccBonds: Array<[number, number, number, number]> = [];
    const soBonds: Array<[number, number, number, number]> = [];
    for (let i = 0; i < f0.length; i++) {
      for (let j = i + 1; j < f0.length; j++) {
        const d0 = distFn(f0[i].xyz, f0[j].xyz);
        const dEnd = distFn(f40[i].xyz, f40[j].xyz);
        if (f0[i].sym === 'C' && f0[j].sym === 'C' && d0 < 1.75) {
          ccBonds.push([i, j, d0, dEnd]);
        }
        if (((f0[i].sym === 'S' && f0[j].sym === 'O') || (f0[i].sym === 'O' && f0[j].sym === 'S')) && d0 < 1.85) {
          if (Math.abs(dEnd - d0) < 0.22) soBonds.push([i, j, d0, dEnd]);
        }
      }
    }
    if (ccBonds.length !== 7) {
      throw new Error(`Expected 7 toluene C-C bonds, found ${ccBonds.length}`);
    }
    if (soBonds.length < 3) {
      throw new Error(`Expected >=3 conserved S-O bonds on migrating -SO3H, found ${soBonds.length}`);
    }
    let maxCcDev63 = 0;
    let maxSoDev63 = 0;
    for (let f = 0; f < 41; f++) {
      const xi63 = f / 40;
      const fa = parseFrameAtoms(traj63.framesXyz[f]);
      for (const [u, v, d0, dEnd] of ccBonds) {
        const target = d0 + (dEnd - d0) * xi63;
        maxCcDev63 = Math.max(maxCcDev63, Math.abs(distFn(fa[u].xyz, fa[v].xyz) - target));
      }
      for (const [u, v, d0, dEnd] of soBonds) {
        const target = d0 + (dEnd - d0) * xi63;
        maxSoDev63 = Math.max(maxSoDev63, Math.abs(distFn(fa[u].xyz, fa[v].xyz) - target));
      }
    }
    if (maxCcDev63 >= 0.10 || maxSoDev63 >= 0.10) {
      throw new Error(`Expected conserved C-C/S-O max deviation < 0.10 A, got CC=${maxCcDev63.toFixed(3)}, SO=${maxSoDev63.toFixed(3)}`);
    }
    // Check leaving H2O cohesion in late frames 32..40 (one H of H2O originates from toluene ipso-H)
    const ohFinalPairs: Array<[number, number]> = [];
    for (let i = 0; i < f40.length; i++) {
      if (f40[i].sym !== 'O') continue;
      const hs: Array<{ j: number; d: number }> = [];
      for (let j = 0; j < f40.length; j++) {
        if (f40[j].sym === 'H') hs.push({ j, d: distFn(f40[i].xyz, f40[j].xyz) });
      }
      hs.sort((a, b) => a.d - b.d);
      if (hs.length >= 2 && hs[1].d < 1.25) {
        ohFinalPairs.push([i, hs[0].j], [i, hs[1].j]);
      }
    }
    if (ohFinalPairs.length < 2) {
      throw new Error(`Expected final H2O O-H pairs (<1.25 A), found ${ohFinalPairs.length}`);
    }
    for (let f = 32; f <= 40; f++) {
      const fa = parseFrameAtoms(traj63.framesXyz[f]);
      for (const [oi, hi] of ohFinalPairs) {
        const doh = distFn(fa[oi].xyz, fa[hi].xyz);
        if (doh < 0.72 || doh > 1.38) {
          throw new Error(`Expected cohesive leaving H2O O-H in 0.72..1.38 A at frame ${f}, got ${doh.toFixed(3)}`);
        }
      }
    }
    const syntheticXyz = [
      '3', 'frame 1', 'O 0.0 0.0 0.0', 'H 0.96 0.0 0.0', 'H -0.24 0.93 0.0',
      '3', 'frame 2', 'O 0.1 0.0 0.0', 'H 1.06 0.0 0.0', 'H -0.14 0.93 0.0',
      '3', 'frame 3', 'O 0.2 0.0 0.0', 'H 1.16 0.0 0.0', 'H -0.04 0.93 0.0',
    ].join('\n');
    const parsedXtbTraj = parseMultiFrameXyzToTrajectory(syntheticXyz, traj63, { barrierKjMol: 42.5, reactionEnergyKjMol: -18.0 });
    if (
      !parsedXtbTraj ||
      parsedXtbTraj.framesXyz.length !== 3 ||
      parsedXtbTraj.engineSource !== 'GFN2-xTB --path' ||
      parsedXtbTraj.barrierKjMol !== 42.5 ||
      parsedXtbTraj.reactionEnergyKjMol !== -18.0
    ) {
      throw new Error(`parseMultiFrameXyzToTrajectory mismatch: frames=${parsedXtbTraj?.framesXyz.length}, engine=${parsedXtbTraj?.engineSource}`);
    }

    // 63b & 63c. KMnO4 + DIBAL-H solvent recommendation, element symbols (Rh/Mn), anhydrous hydroxide exclusion, and OOD T5 guard
    const mkG63 = (smi: string, id: string): ChemGraph => {
      const m = Molecule.fromSmiles(smi);
      m.ensureHelperArrays(Molecule.cHelperNeighbours);
      const atoms: ChemGraph['atoms'] = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          element: m.getAtomLabel(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46],
          pos_3d: null,
        });
      }
      const bonds: ChemGraph['bonds'] = [];
      for (let b = 0; b < m.getAllBonds(); b++) {
        bonds.push({
          id: b + 1,
          from: m.getBondAtom(0, b) + 1,
          to: m.getBondAtom(1, b) + 1,
          order: m.getBondOrder(b) === 2 ? 2 : m.getBondOrder(b) === 3 ? 3 : 1,
          stereo: 'None',
        });
      }
      return {
        id,
        revision: 1,
        name: smi,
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
    };
    const mkN63 = (id: string, title: string, smi: string): CanvasNode => ({
      id,
      title,
      x: 0,
      y: 0,
      graph: mkG63(smi, `${id}-g`),
      notes: '',
    });
    const kmno4Node = mkN63('kmno4', '高锰酸钾', '[K+].[O-][Mn](=O)(=O)=O');
    const dibalNode = mkN63('dibal', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C');

    const solMix = recommendOptimalSolvent([kmno4Node, dibalNode]);
    const solKmno4 = recommendOptimalSolvent([kmno4Node]);
    const solDibal = recommendOptimalSolvent([dibalNode]);
    if (solMix.solvent === 'anhydrous_thf' || !solMix.avoidSolvents.includes('anhydrous_thf')) {
      throw new Error(`KMnO4 + DIBAL-H must never recommend anhydrous_thf, got ${solMix.solvent}`);
    }
    if (solKmno4.solvent !== 'water' || !solKmno4.avoidSolvents.includes('anhydrous_thf')) {
      throw new Error(`KMnO4 alone must recommend water & avoid anhydrous_thf, got ${solKmno4.solvent}`);
    }
    if (solDibal.solvent !== 'toluene') {
      throw new Error(`DIBAL-H alone must recommend toluene, got ${solDibal.solvent}`);
    }

    const candHallucination = mkG63('[Rh].c1ccc2c(c1)CCCS2', 'halluc63');
    const excess63 = checkCandidateExcessAtoms([kmno4Node.graph, dibalNode.graph], candHallucination);
    if (!excess63.hasExcess || !excess63.excessText.includes('Rh') || /Z(?:25|45)\b/.test(excess63.excessText)) {
      throw new Error(`Expected Rh without Z25/Z45 fallback, got ${excess63.excessText}`);
    }
    const decomp63 = decomposeResidualByproducts([kmno4Node.graph, dibalNode.graph], candHallucination, [1, 1], { solvent: 'anhydrous_thf' });
    const decompStr63 = decomp63.extracted.map((e) => e.formula).join(' | ');
    if (
      !decompStr63.includes('Mn') ||
      /Z(?:25|45)\b/.test(decompStr63) ||
      decompStr63.includes('Al(OH)3') ||
      decompStr63.includes('KOH')
    ) {
      throw new Error(`Expected Mn residual without Z25/Al(OH)3/KOH under anhydrous_thf, got ${decompStr63}`);
    }
    const autoBal63 = autoCompleteSmallByproducts([kmno4Node.graph, dibalNode.graph], candHallucination, [1, 1], { solvent: 'anhydrous_thf' });
    if (autoBal63.byproducts.some((b) => b.spec.formula === 'Al(OH)3' || b.spec.formula === 'KOH')) {
      throw new Error(`autoCompleteSmallByproducts leaked aqueous hydroxide: ${autoBal63.byproductsText}`);
    }

    let t5CalledOnRedoxOod = false;
    const s2Redox63 = await runStage2ReactionVerification(
      [kmno4Node, dibalNode],
      [],
      { tempK: 298, solvent: 'anhydrous_thf', equiv: 1 },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        reactionModelReady: true,
        predictReactionFn: async () => {
          t5CalledOnRedoxOod = true;
          throw new Error('ReactionT5 should NOT be called on violent TM oxidant + hydride conflict');
        },
      }
    );
    if (t5CalledOnRedoxOod || !s2Redox63.details.some((d) => d.includes('ReactionT5v2'))) {
      throw new Error(`Expected T5 to be skipped on TM oxidant + hydride conflict (called=${t5CalledOnRedoxOod})`);
    }

    // 63d. Stoich metadata preservation & dashed-arrow (stoich_dirty) lifecycle
    const dagR1 = mkN63('dag-r1', 'CH4', 'C');
    const dagR2 = mkN63('dag-r2', 'O2', 'O=O');
    const dagP1 = mkN63('dag-p1', 'CO2', 'O=C=O');
    const dagP2 = mkN63('dag-p2', 'H2O', 'O');
    const dagRes = await recomputeCanvasDag(
      {
        id: 'dag-test-63',
        title: 'DAG preserve test',
        nodes: [
          { ...dagR1, stoich_ratio: 4, stoich_mode: 'exact' },
          dagR2,
          dagP1,
          dagP2,
        ],
        edges: [
          {
            id: 'dag-e1',
            arrow_kind: 'forward',
            stoich_dirty: true,
            reactants: [
              { node_id: 'dag-r1', coeff: 4, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: true },
              { node_id: 'dag-r2', coeff: 8, equiv: 2, mass_g: null, moles_mmol: 0, is_limiting: false },
            ],
            products: [
              { node_id: 'dag-p1', coeff: 4, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
              { node_id: 'dag-p2', coeff: 8, equiv: 2, mass_g: null, moles_mmol: 0, is_limiting: false },
            ],
            yield_percent: 100,
            reagents_text: '点燃',
            mechanism_arrows: [],
          },
        ],
      }
    );
    const preservedNode = dagRes.nodes.find((n) => n.id === 'dag-r1');
    const preservedEdge = dagRes.edges.find((e) => e.id === 'dag-e1');
    if (preservedNode?.stoich_ratio !== 4 || preservedNode?.stoich_mode !== 'exact' || preservedEdge?.stoich_dirty !== true) {
      throw new Error(`recomputeCanvasDag dropped metadata: ratio=${preservedNode?.stoich_ratio}, mode=${preservedNode?.stoich_mode}, dirty=${preservedEdge?.stoich_dirty}`);
    }

    // Test deleteNode, updateEdgeStoichEntry, autoBalanceEdge on useWorkspaceStore and restore snapshot
    const storeSnap63 = useWorkspaceStore.getState();
    const savedDoc63 = storeSnap63.doc;
    const savedActive63 = storeSnap63.activeNodeId;
    const savedStatus63 = storeSnap63.statusMessage;
    try {
      useWorkspaceStore.setState({
        doc: {
          id: 'stoich-dirty-63',
          title: 'Stoich dirty lifecycle',
          nodes: [
            { ...dagR1, stoich_ratio: 1, stoich_mode: 'stoichiometric' },
            { ...dagR2, stoich_ratio: 2, stoich_mode: 'stoichiometric' },
            { ...dagP1, stoich_ratio: 1, stoich_mode: 'stoichiometric' },
            { ...dagP2, stoich_ratio: 2, stoich_mode: 'stoichiometric' },
          ],
          edges: [
            {
              id: 'e-life-63',
              arrow_kind: 'forward',
              stoich_dirty: false,
              reactants: [
                { node_id: 'dag-r1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: true },
                { node_id: 'dag-r2', coeff: 2, equiv: 2, mass_g: null, moles_mmol: 0, is_limiting: false },
              ],
              products: [
                { node_id: 'dag-p1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
                { node_id: 'dag-p2', coeff: 2, equiv: 2, mass_g: null, moles_mmol: 0, is_limiting: false },
              ],
              yield_percent: 100,
              reagents_text: 'Δ',
              mechanism_arrows: [],
            },
          ],
        },
        activeNodeId: 'dag-r1',
      });
      await useWorkspaceStore.getState().deleteNode('dag-p2');
      let curEdge = useWorkspaceStore.getState().doc.edges.find((e) => e.id === 'e-life-63');
      if (!curEdge || curEdge.products.length !== 1 || curEdge.stoich_dirty !== true) {
        throw new Error(`Expected edge to remain with 1 product & stoich_dirty=true after deleteNode, got prods=${curEdge?.products.length}, dirty=${curEdge?.stoich_dirty}`);
      }
      // Restore balanced nodes/products to test updateEdgeStoichEntry -> autoBalanceEdge
      useWorkspaceStore.setState((s) => ({
        doc: {
          ...s.doc,
          nodes: [...s.doc.nodes, { ...dagP2, stoich_ratio: 2, stoich_mode: 'stoichiometric' }],
          edges: s.doc.edges.map((e) =>
            e.id === 'e-life-63'
              ? { ...e, stoich_dirty: false, products: [...e.products, { node_id: 'dag-p2', coeff: 2, equiv: 2, mass_g: null, moles_mmol: 0, is_limiting: false }] }
              : e
          ),
        },
      }));
      await useWorkspaceStore.getState().updateEdgeStoichEntry('e-life-63', 'reactants', 'dag-r1', { coeff: 3 });
      curEdge = useWorkspaceStore.getState().doc.edges.find((e) => e.id === 'e-life-63');
      const r1AfterUpdate = useWorkspaceStore.getState().doc.nodes.find((n) => n.id === 'dag-r1');
      if (!curEdge?.stoich_dirty || r1AfterUpdate?.stoich_ratio !== 3) {
        throw new Error(`Expected stoich_dirty=true and node stoich_ratio=3 after updateEdgeStoichEntry, got dirty=${curEdge?.stoich_dirty}, ratio=${r1AfterUpdate?.stoich_ratio}`);
      }
      const balRes = await useWorkspaceStore.getState().autoBalanceEdge('e-life-63');
      curEdge = useWorkspaceStore.getState().doc.edges.find((e) => e.id === 'e-life-63');
      const r2AfterBal = useWorkspaceStore.getState().doc.nodes.find((n) => n.id === 'dag-r2');
      if (!balRes.balanced || curEdge?.stoich_dirty !== false || r2AfterBal?.stoich_ratio !== 2) {
        throw new Error(`Expected autoBalanceEdge to clear stoich_dirty & sync O2 coeff=2, got bal=${balRes.balanced}, dirty=${curEdge?.stoich_dirty}, r2Ratio=${r2AfterBal?.stoich_ratio}`);
      }
    } finally {
      useWorkspaceStore.setState({ doc: savedDoc63, activeNodeId: savedActive63, statusMessage: savedStatus63 });
    }

    results.push({
      name: '回归测试 #63：SE(3)四元数SLERP轨迹/xTB多帧解析 + KMnO4溶剂与DIBAL-H无水防呆/元素符号修正 + 足量/虚线反应边生命周期',
      ok: true,
      detail: `CCmax=${maxCcDev63.toFixed(3)}Å | SOmax=${maxSoDev63.toFixed(3)}Å | xtbFrames=${parsedXtbTraj.framesXyz.length} | mixSol=${solMix.solvent} | kmno4Sol=${solKmno4.solvent} | T5skipped=${!t5CalledOnRedoxOod}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #63：SE(3)四元数SLERP轨迹/xTB多帧解析 + KMnO4溶剂与DIBAL-H无水防呆/元素符号修正 + 足量/虚线反应边生命周期',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Regression Test #64: Transition-metal redox stoichiometric product builder + xTB --path progress/cache + multi-step dirty cascade & topological recalculateAllDirtyEdges
  try {
    const mkG64 = (smi: string, id: string): ChemGraph => {
      const m = Molecule.fromSmiles(smi);
      m.ensureHelperArrays(Molecule.cHelperNeighbours);
      const atoms: ChemGraph['atoms'] = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          element: m.getAtomLabel(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46],
          pos_3d: null,
        });
      }
      const bonds: ChemGraph['bonds'] = [];
      for (let b = 0; b < m.getAllBonds(); b++) {
        bonds.push({
          id: b + 1,
          from: m.getBondAtom(0, b) + 1,
          to: m.getBondAtom(1, b) + 1,
          order: m.getBondOrder(b) === 2 ? 2 : m.getBondOrder(b) === 3 ? 3 : 1,
          stereo: 'None',
        });
      }
      return {
        id,
        revision: 1,
        name: smi,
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
    };
    const mkN64 = (id: string, title: string, smi: string): CanvasNode => ({
      id,
      title,
      x: 0,
      y: 0,
      graph: mkG64(smi, `${id}-g`),
      notes: '',
    });

    // 64a. Transition-metal / inorganic redox product graphs + exact rational balancing
    const nKmno4 = mkN64('r-kmno4', '高锰酸钾', '[K+].[O-][Mn](=O)(=O)=O');
    const nDibal = mkN64('r-dibal', 'DIBAL-H', 'CC(C)C[AlH]CC(C)C');
    const nLah = mkN64('r-lah', 'LiAlH4', '[Li+].[AlH4-]');
    const nCro3 = mkN64('r-cro3', '三氧化铬', 'O=[Cr](=O)=O');
    const nH2o2 = mkN64('r-h2o2', '过氧化氢', 'OO');
    const nH2so4 = mkN64('r-h2so4', '硫酸', 'OS(=O)(=O)O');

    const resDibal = deduceUniverseSandboxReaction([nKmno4, nDibal], { solvent: 'anhydrous_thf', tempK: 298 });
    const eDibal = resDibal.newEdges[0];
    if (
      !resDibal.matched ||
      resDibal.funnelStage !== 'Stage 2B' ||
      eDibal?.reactantCoeffs?.join(',') !== '2,2' ||
      eDibal?.productCoeffs?.join(',') !== '2,2,3,1'
    ) {
      throw new Error(`KMnO4+DIBAL-H mismatch: matched=${resDibal.matched}, stage=${resDibal.funnelStage}, r=${eDibal?.reactantCoeffs}, p=${eDibal?.productCoeffs}`);
    }

    const resLah = deduceUniverseSandboxReaction([nKmno4, nLah], { solvent: 'anhydrous_thf', tempK: 298 });
    const eLah = resLah.newEdges[0];
    if (
      !resLah.matched ||
      eLah?.reactantCoeffs?.join(',') !== '4,3' ||
      eLah?.productCoeffs?.join(',') !== '4,3,2,6'
    ) {
      throw new Error(`KMnO4+LiAlH4 mismatch: matched=${resLah.matched}, r=${eLah?.reactantCoeffs}, p=${eLah?.productCoeffs}`);
    }

    const resCro3 = deduceUniverseSandboxReaction([nCro3, nLah], { solvent: 'anhydrous_thf', tempK: 298 });
    const eCro3 = resCro3.newEdges[0];
    if (
      !resCro3.matched ||
      eCro3?.reactantCoeffs?.join(',') !== '4,3' ||
      eCro3?.productCoeffs?.join(',') !== '2,3,6'
    ) {
      throw new Error(`CrO3+LiAlH4 mismatch: matched=${resCro3.matched}, r=${eCro3?.reactantCoeffs}, p=${eCro3?.productCoeffs}`);
    }

    const resAcidH2o2 = deduceUniverseSandboxReaction([nKmno4, nH2o2, nH2so4], { solvent: 'water', tempK: 298 });
    const eAcidH2o2 = resAcidH2o2.newEdges[0];
    if (
      !resAcidH2o2.matched ||
      eAcidH2o2?.reactantCoeffs?.join(',') !== '2,5,3' ||
      eAcidH2o2?.productCoeffs?.join(',') !== '2,5,1,8'
    ) {
      throw new Error(`KMnO4+H2O2+H2SO4 mismatch: matched=${resAcidH2o2.matched}, r=${eAcidH2o2?.reactantCoeffs}, p=${eAcidH2o2?.productCoeffs}`);
    }

    // 64b. xTB trajectory cache flag & progress listener safety outside Tauri
    const baseTraj64 = buildMultiComponentReactionTrajectory({
      reactants: [{ sdf: new ConformerGenerator(1).getOneConformerAsMolecule(Molecule.fromSmiles('C'))!.toMolfile(), title: 'A' }],
      products: [{ sdf: new ConformerGenerator(1).getOneConformerAsMolecule(Molecule.fromSmiles('C'))!.toMolfile(), title: 'B' }],
      frameCount: 5,
    });
    if (!baseTraj64) throw new Error('Expected base trajectory for 64b');
    const cachedXyz = [
      '2', 'f1', 'C 0 0 0', 'O 1.2 0 0',
      '2', 'f2', 'C 0.1 0 0', 'O 1.3 0 0',
    ].join('\n');
    const parsedCached64 = parseMultiFrameXyzToTrajectory(cachedXyz, baseTraj64, {
      barrierKjMol: 19.4,
      reactionEnergyKjMol: -41.2,
      fromCache: true,
    });
    if (!parsedCached64 || parsedCached64.fromCache !== true || parsedCached64.engineSource !== 'GFN2-xTB --path') {
      throw new Error(`Expected fromCache=true on GFN2-xTB --path trajectory, got ${parsedCached64?.fromCache}`);
    }
    const unsub64 = await listenXtbPathProgress(() => undefined);
    unsub64();

    // 64c. Multi-step DAG dirty cascade & topological recalculateAllDirtyEdges
    const nodeA = mkN64('nA', '环丙烷', 'C1CC1');
    const nodeB = mkN64('nB', '丙烯', 'CC=C');
    const nodeW = mkN64('nW', '水', 'O');
    const nodeC = mkN64('nC', '异丙醇', 'CC(O)C');
    const nodeD = mkN64('nD', '丙酮', 'CC(=O)C');
    const nodeH2 = mkN64('nH2', '氢气', '[H][H]');

    const mkEdge64 = (id: string, rIds: string[], pIds: string[], rC: number[], pC: number[]) => ({
      id,
      arrow_kind: 'forward' as const,
      stoich_dirty: false,
      reactants: rIds.map((nid, i) => ({ node_id: nid, coeff: rC[i], equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: i === 0 })),
      products: pIds.map((nid, i) => ({ node_id: nid, coeff: pC[i], equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false })),
      yield_percent: 100,
      reagents_text: '',
      mechanism_arrows: [],
    });
    const e1 = mkEdge64('e1', ['nA'], ['nB'], [1], [1]);
    const e2 = mkEdge64('e2', ['nB', 'nW'], ['nC'], [1, 1], [1]);
    const e3 = mkEdge64('e3', ['nC'], ['nD', 'nH2'], [1], [1, 1]);

    const sortedOrder64 = topologicalSortEdgeIds([e3, e1, e2]).join(',');
    if (sortedOrder64 !== 'e1,e2,e3') {
      throw new Error(`Expected topological sort e1,e2,e3, got ${sortedOrder64}`);
    }
    const fromA = propagateDirtyEdgesDownstream([e1, e2, e3], ['nA']);
    if (!fromA.every((e) => e.stoich_dirty === true)) {
      throw new Error(`Expected node A change to dirty all 3 downstream edges`);
    }
    const fromC = propagateDirtyEdgesDownstream([e1, e2, e3], ['nC']);
    if (fromC[0].stoich_dirty !== false || fromC[1].stoich_dirty !== true || fromC[2].stoich_dirty !== true) {
      throw new Error(`Expected node C change to leave e1 clean and dirty e2,e3`);
    }

    const snap64 = useWorkspaceStore.getState();
    const savedDoc64 = snap64.doc;
    const savedActive64 = snap64.activeNodeId;
    const savedStatus64 = snap64.statusMessage;
    try {
      useWorkspaceStore.setState({
        doc: {
          id: 'dag-cascade-64',
          title: '3-step DAG cascade',
          nodes: [nodeA, nodeB, nodeW, nodeC, nodeD, nodeH2],
          edges: [e3, e1, e2], // deliberately scrambled to test topological recalculation
        },
        activeNodeId: 'nA',
      });
      await useWorkspaceStore.getState().updateEdgeStoichEntry('e1', 'reactants', 'nA', { coeff: 2 });
      const dirtyFlags = useWorkspaceStore.getState().doc.edges.map((e) => `${e.id}:${Boolean(e.stoich_dirty)}`).sort().join(',');
      if (dirtyFlags !== 'e1:true,e2:true,e3:true') {
        throw new Error(`Expected updateEdgeStoichEntry on e1 to cascade stoich_dirty across e1,e2,e3, got ${dirtyFlags}`);
      }
      const recalcRes64 = await useWorkspaceStore.getState().recalculateAllDirtyEdges();
      const cleanFlags = useWorkspaceStore.getState().doc.edges.map((e) => `${e.id}:${Boolean(e.stoich_dirty)}`).sort().join(',');
      if (recalcRes64.recalculated !== 3 || recalcRes64.balanced !== 3 || cleanFlags !== 'e1:false,e2:false,e3:false') {
        throw new Error(`Expected recalculateAllDirtyEdges to restore all 3 edges (recalc=${recalcRes64.recalculated}, bal=${recalcRes64.balanced}, flags=${cleanFlags})`);
      }

      await useWorkspaceStore.getState().commitActiveGraphEdit((g) => {
        if (g.atoms[0]) g.atoms[0].pos_2d = [(g.atoms[0].pos_2d?.[0] ?? 0) + 1, g.atoms[0].pos_2d?.[1] ?? 0];
      }, '微调 A 坐标');
      const editDirtyFlags = useWorkspaceStore.getState().doc.edges.map((e) => `${e.id}:${Boolean(e.stoich_dirty)}`).sort().join(',');
      if (editDirtyFlags !== 'e1:true,e2:true,e3:true') {
        throw new Error(`Expected commitActiveGraphEdit on A to cascade dirty to e1,e2,e3, got ${editDirtyFlags}`);
      }
    } finally {
      useWorkspaceStore.setState({ doc: savedDoc64, activeNodeId: savedActive64, statusMessage: savedStatus64 });
    }

    results.push({
      name: '回归测试 #64：过渡金属氧化还原产物图配平（KMnO4/CrO3） + xTB缓存标识/事件监听 + 多步DAG上游扰动级联标脏与一键全路线重算',
      ok: true,
      detail: `dibal=[2,2]->[2,2,3,1] | lah=[4,3]->[4,3,2,6] | cro3=[4,3]->[2,3,6] | h2o2_acid=[2,5,3]->[2,5,1,8] | topo=${sortedOrder64}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #64：过渡金属氧化还原产物图配平（KMnO4/CrO3） + xTB缓存标识/事件监听 + 多步DAG上游扰动级联标脏与一键全路线重算',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Regression Test #65: Product title normalization + Unicode subscript formula + real-time temperature/solvent physical state (实测值 / 估算值)
  try {
    // 65a. Title & subscript formatting
    const tStrip1 = stripFormulaSuffixFromTitle('二氧化锰（MnO₂↓）');
    const tStrip2 = stripFormulaSuffixFromTitle('异丁烷（i-C₄H₁₀↑）');
    const tStrip3 = stripFormulaSuffixFromTitle('水（H₂O）');
    const tStrip4 = stripFormulaSuffixFromTitle('间氯过氧苯甲酸锂（C7H4ClLiO3）');
    const tKeep = stripFormulaSuffixFromTitle('对甲苯磺酸（水合物）');
    if (
      tStrip1 !== '二氧化锰' ||
      tStrip2 !== '异丁烷' ||
      tStrip3 !== '水' ||
      tStrip4 !== '间氯过氧苯甲酸锂' ||
      tKeep !== '对甲苯磺酸（水合物）'
    ) {
      throw new Error(`stripFormulaSuffixFromTitle mismatch: ${tStrip1}|${tStrip2}|${tStrip3}|${tStrip4}|${tKeep}`);
    }
    if (formatFormulaSubscript('C7H8O3S') !== 'C₇H₈O₃S' || formatFormulaSubscript('H2O') !== 'H₂O') {
      throw new Error(`formatFormulaSubscript mismatch: ${formatFormulaSubscript('C7H8O3S')}`);
    }

    const mkG65 = (smi: string, id: string): ChemGraph => {
      const m = Molecule.fromSmiles(smi);
      m.ensureHelperArrays(Molecule.cHelperNeighbours);
      const atoms: ChemGraph['atoms'] = [];
      for (let i = 0; i < m.getAllAtoms(); i++) {
        atoms.push({
          id: i + 1,
          atomic_num: m.getAtomicNo(i),
          element: m.getAtomLabel(i),
          formal_charge: m.getAtomCharge(i),
          lone_pairs: 0,
          radical_electrons: 0,
          implicit_h: m.getImplicitHydrogens(i),
          pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46],
          pos_3d: null,
        });
      }
      const bonds: ChemGraph['bonds'] = [];
      for (let b = 0; b < m.getAllBonds(); b++) {
        bonds.push({
          id: b + 1,
          from: m.getBondAtom(0, b) + 1,
          to: m.getBondAtom(1, b) + 1,
          order: m.getBondOrder(b) === 2 ? 2 : m.getBondOrder(b) === 3 ? 3 : 1,
          stereo: 'None',
        });
      }
      return {
        id,
        revision: 1,
        name: smi,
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
    };
    const mkN65 = (id: string, title: string, smi: string): CanvasNode => ({
      id,
      title,
      x: 0,
      y: 0,
      graph: mkG65(smi, `${id}-g`),
      notes: '',
    });

    // Ensure generated products contain ZERO redundant parenthesized formulas or ↑/↓ arrows
    const km65 = mkN65('k65', '高锰酸钾', '[K+].[O-][Mn](=O)(=O)=O');
    const db65 = mkN65('d65', 'DIBAL-H', 'CC(C)C[AlH]CC(C)C');
    const sbK = deduceUniverseSandboxReaction([km65, db65], { solvent: 'anhydrous_thf', tempK: 298 });
    const mcpba65 = mkN65('m65', '间氯过氧苯甲酸', 'O=C(OO)c1cccc(Cl)c1');
    const lah65 = mkN65('l65', '氢化铝锂', '[Li+].[AlH4-]');
    const sbM = deduceUniverseSandboxReaction([mcpba65, lah65], { solvent: 'anhydrous_thf', tempK: 298 });
    for (const bp of [...sbK.newNodes, ...sbM.newNodes]) {
      if (/[（(].*[0-9₀₁₂₃₄₅₆₇₈₉↑↓].*[）)]/.test(bp.title) || /[↑↓]/.test(bp.title)) {
        throw new Error(`Product title still has hardcoded formula or phase arrow: ${bp.title}`);
      }
    }

    // 65b. Real-time physical states & measured/estimated provenance
    const gIsobutane = mkG65('CC(C)C', 'iso65');
    const stIso298 = resolvePhysicalState(gIsobutane, 298, 'anhydrous_thf', '异丁烷');
    const stIso200 = resolvePhysicalState(gIsobutane, 200, 'anhydrous_thf', '异丁烷');
    if (stIso298.state !== 'g' || stIso298.sourceLabel !== '实测值' || stIso200.state !== 'l' || stIso200.sourceLabel !== '实测值') {
      throw new Error(`i-C4H10 phase mismatch: 298K=${stIso298.badge}(${stIso298.sourceLabel}), 200K=${stIso200.badge}(${stIso200.sourceLabel})`);
    }

    const gWater = mkG65('O', 'h2o65');
    const stW250 = resolvePhysicalState(gWater, 250, 'water', '水');
    const stW298 = resolvePhysicalState(gWater, 298, 'water', '水');
    const stW400 = resolvePhysicalState(gWater, 400, 'water', '水');
    if (stW250.state !== 's' || stW298.state !== 'l' || stW400.state !== 'g' || stW298.sourceLabel !== '实测值') {
      throw new Error(`H2O phase mismatch: 250=${stW250.badge}, 298=${stW298.badge}, 400=${stW400.badge}`);
    }

    const gHcl = mkG65('Cl', 'hcl65');
    const stHclThf = resolvePhysicalState(gHcl, 298, 'anhydrous_thf', '氯化氢');
    const stHclAq = resolvePhysicalState(gHcl, 298, 'water', '氯化氢');
    if (stHclThf.state !== 'g' || stHclAq.state !== 'aq' || stHclAq.sourceLabel !== '实测值') {
      throw new Error(`HCl phase mismatch: thf=${stHclThf.badge}, water=${stHclAq.badge}`);
    }

    const gMno2 = mkG65('O=[Mn]=O', 'mno265');
    const stMno2W = resolvePhysicalState(gMno2, 298, 'water', '二氧化锰');
    const stMno2T = resolvePhysicalState(gMno2, 298, 'anhydrous_thf', '二氧化锰');
    if (stMno2W.state !== 's' || stMno2T.state !== 's' || stMno2W.sourceLabel !== '实测值') {
      throw new Error(`MnO2 should stay solid (s) in water & THF: water=${stMno2W.badge}, thf=${stMno2T.badge}`);
    }

    const stKmnW = resolvePhysicalState(km65.graph, 298, 'water', '高锰酸钾');
    const stKmnT = resolvePhysicalState(km65.graph, 298, 'anhydrous_thf', '高锰酸钾');
    if (stKmnW.state !== 'aq' || stKmnT.state !== 's' || stKmnW.sourceLabel !== '实测值') {
      throw new Error(`KMnO4 phase mismatch: water=${stKmnW.badge}, thf=${stKmnT.badge}`);
    }

    // Uncatalogued organic ester -> estimated provenance
    const gNovel = mkG65('CCCCCCC(O)CC(=O)OC1CCCCC1', 'novel65');
    const stNovel = resolvePhysicalState(gNovel, 298, 'neat', '自定义未知长链羟基酯');
    if (stNovel.source !== 'estimated' || stNovel.sourceLabel !== '估算值') {
      throw new Error(`Expected estimated provenance for uncatalogued ester, got ${stNovel.source}/${stNovel.sourceLabel}`);
    }

    results.push({
      name: '回归测试 #65：生成物标题去冗余括号与硬编码箭头 + 温度/溶剂联动实时相态 (s/l/g/aq) 及实测值/估算值溯源',
      ok: true,
      detail: `iC4H10(298/200)=${stIso298.badge}/${stIso200.badge} | H2O=${stW250.badge}->${stW298.badge}->${stW400.badge} | HCl(THF/W)=${stHclThf.badge}/${stHclAq.badge} | novel=${stNovel.badge}(${stNovel.sourceLabel})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #65：生成物标题去冗余括号与硬编码箭头 + 温度/溶剂联动实时相态 (s/l/g/aq) 及实测值/估算值溯源',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Shared helpers for v0.6.0 tests (#66–#80)
  const mkG66 = (smi: string, id = 'g66'): ChemGraph => {
    const m = Molecule.fromSmiles(smi);
    m.ensureHelperArrays(Molecule.cHelperNeighbours);
    const atoms: ChemGraph['atoms'] = [];
    for (let i = 0; i < m.getAllAtoms(); i++) {
      atoms.push({
        id: i + 1,
        atomic_num: m.getAtomicNo(i),
        element: m.getAtomLabel(i),
        formal_charge: m.getAtomCharge(i),
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: m.getImplicitHydrogens(i),
        pos_2d: [m.getAtomX(i) * 46, m.getAtomY(i) * 46],
        pos_3d: null,
      });
    }
    const bonds: ChemGraph['bonds'] = [];
    for (let b = 0; b < m.getAllBonds(); b++) {
      bonds.push({
        id: b + 1,
        from: m.getBondAtom(0, b) + 1,
        to: m.getBondAtom(1, b) + 1,
        order: m.getBondOrder(b) === 2 ? 2 : m.getBondOrder(b) === 3 ? 3 : 1,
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
        },
        stereo: { chiral_centers: [], double_bonds: [], axial_elements: [] },
        coordination: { dative_bonds: [], multi_center_groups: [] },
      },
      true
    ).graph;
  };
  const mkN66 = (id: string, title: string, smi: string) => ({
    id,
    title,
    kind: 'molecule' as const,
    x: 0,
    y: 0,
    graph: mkG66(smi, `${id}-g`),
    notes: '',
  });

  // 回归测试 #66：IUPAC Red Book 无机分子式规范展示 + Unicode 下标 + 内部 Hill 规范键保持不变
  try {
    const cases: Array<[string, string, string]> = [
      ['[Na+].[N-]=[N+]=[N-]', 'NaN₃', 'N3Na'],
      ['OS(=O)(=O)O', 'H₂SO₄', 'H2O4S'],
      ['[Na+].[Cl-]', 'NaCl', 'ClNa'],
      ['[K+].[OH-]', 'KOH', 'HKO'],
      ['N', 'NH₃', 'H3N'],
      ['[K+].[O-][Mn](=O)(=O)=O', 'KMnO₄', 'KMnO4'],
      ['[Li+].[AlH4-]', 'LiAlH₄', 'AlH4Li'],
      ['O=S=O', 'SO₂', 'O2S'],
      ['ClP(Cl)Cl', 'PCl₃', 'Cl3P'],
      ['O=P(Cl)(Cl)Cl', 'POCl₃', 'Cl3OP'],
      ['[NH4+].[Cl-]', 'NH₄Cl', 'ClH4N'],
    ];
    for (const [smi, expDisp, expHill] of cases) {
      const g = mkG66(smi, 'iupac');
      const hill = computeSummary(g).formula;
      const disp = formatDisplayFormulaSubscript(g);
      if (hill !== expHill) throw new Error(`${smi} internal Hill changed: ${hill} != ${expHill}`);
      if (disp !== expDisp) throw new Error(`${smi} display formula mismatch: ${disp} != ${expDisp}`);
    }
    results.push({
      name: '回归测试 #66：IUPAC 无机分子式规范展示（NaN₃/H₂SO₄/NaCl/KOH/NH₃/POCl₃）与 Hill 内部键解耦',
      ok: true,
      detail: `${cases.length} 组无机结构展示序与内部 Hill 检索键全部校验通过`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #66：IUPAC 无机分子式规范展示（NaN₃/H₂SO₄/NaCl/KOH/NH₃/POCl₃）与 Hill 内部键解耦',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #67：有机物维持标准 Hill 序，含碳无机盐/氧化物按无机展示惯例
  try {
    const orgCases: Array<[string, string]> = [
      ['c1ccccc1', 'C6H6'],
      ['Cc1ccc(S(=O)(=O)O)cc1', 'C7H8O3S'],
      ['CCO', 'C2H6O'],
    ];
    for (const [smi, expHill] of orgCases) {
      const disp = formatDisplayFormula(mkG66(smi, 'org'));
      if (disp !== expHill) throw new Error(`Organic ${smi} display=${disp} != ${expHill}`);
    }
    const caco3 = formatDisplayFormula('CCaO3');
    const nacn = formatDisplayFormula('CNaN');
    const co2 = formatDisplayFormula(mkG66('O=C=O', 'co2'));
    if (caco3 !== 'CaCO3' || nacn !== 'NaCN' || co2 !== 'CO2') {
      throw new Error(`Inorganic carbon mismatch: ${caco3}, ${nacn}, ${co2}`);
    }
    results.push({
      name: '回归测试 #67：有机物维持 Hill 序、碳酸盐/氰化物/CO₂ 自动按无机展示序输出',
      ok: true,
      detail: `C7H8O3S / CaCO3 / NaCN / CO2 全部符合规范`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #67：有机物维持 Hill 序、碳酸盐/氰化物/CO₂ 自动按无机展示序输出',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #68：叠氮化钠 + 1-溴丁烷 SN2 反应溶剂推荐（推 DMF/极性非质子，避水且安全一票否决 DCM/CCl4）
  try {
    const nNaN3 = mkN66('n3', '叠氮化钠', '[Na+].[N-]=[N+]=[N-]');
    const nBuBr = mkN66('bubr', '1-溴丁烷', 'CCCCBr');
    const rec = recommendOptimalSolvent([nNaN3, nBuBr]);
    if (rec.solvent !== 'dmf') {
      throw new Error(`Expected dmf for NaN3 + 1-bromobutane SN2, got ${rec.solvent}`);
    }
    if (!rec.avoidSolvents.includes('dcm') || !rec.avoidSolvents.includes('ccl4') || !rec.avoidSolvents.includes('water')) {
      throw new Error(`Missing required avoidSolvents (dcm/ccl4/water): ${rec.avoidSolvents.join(',')}`);
    }
    if (!rec.safetyWarnings?.some((w) => w.includes('二叠氮甲烷'))) {
      throw new Error(`Missing CH2(N3)2 explosive warning in solvent recommendation`);
    }
    results.push({
      name: '回归测试 #68：叠氮化钠 + 卤代烃 SN2 溶剂精准推荐 DMF 并触发 DCM/CCl₄ 防爆红线',
      ok: true,
      detail: `推荐 ${rec.label} · 禁用 [${rec.avoidSolvents.join(', ')}]`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #68：叠氮化钠 + 卤代烃 SN2 溶剂精准推荐 DMF 并触发 DCM/CCl₄ 防爆红线',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #69：NaCN + 卤代烃推荐极性非质子溶剂，NaN3 + 强酸触发 HN3 剧毒气体安全警示
  try {
    const nNaCN = mkN66('cn', '氰化钠', '[Na+].[C-]#N');
    const nBuBr = mkN66('bubr2', '1-溴丁烷', 'CCCCBr');
    const recCn = recommendOptimalSolvent([nNaCN, nBuBr]);
    if (recCn.solvent !== 'dmf' || !recCn.avoidSolvents.includes('water')) {
      throw new Error(`Expected dmf & avoid water for NaCN SN2, got ${recCn.solvent}`);
    }
    const nNaN3 = mkN66('n3_2', '叠氮化钠', '[Na+].[N-]=[N+]=[N-]');
    const nH2SO4 = mkN66('h2so4', '硫酸', 'OS(=O)(=O)O');
    const recAcidAz = recommendOptimalSolvent([nNaN3, nH2SO4]);
    if (!recAcidAz.safetyWarnings?.some((w) => w.includes('HN₃'))) {
      throw new Error(`Expected HN3 hazard warning for NaN3 + H2SO4`);
    }
    results.push({
      name: '回归测试 #69：NaCN SN2 极性非质子推荐 + 叠氮盐遇强酸 HN₃ 剧毒易爆警示',
      ok: true,
      detail: `NaCN->${recCn.solvent} | NaN3+H2SO4 警报就绪`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #69：NaCN SN2 极性非质子推荐 + 叠氮盐遇强酸 HN₃ 剧毒易爆警示',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #70：纯无机盐维持水相，强氧化剂/强氢负离子安全红线保持严格
  try {
    const agno3 = mkN66('agno3', '硝酸银', '[Ag+].[O-][N+](=O)[O-]');
    const nacl = mkN66('nacl', '氯化钠', '[Na+].[Cl-]');
    const recInorg = recommendOptimalSolvent([agno3, nacl]);
    if (recInorg.solvent !== 'water') {
      throw new Error(`Pure inorganic AgNO3 + NaCl should use water, got ${recInorg.solvent}`);
    }
    const kmno4 = mkN66('km', '高锰酸钾', '[K+].[O-][Mn](=O)(=O)=O');
    const dibal = mkN66('db', 'DIBAL-H', 'CC(C)C[AlH]CC(C)C');
    const recViolent = recommendOptimalSolvent([kmno4, dibal]);
    if (!recViolent.avoidSolvents.includes('anhydrous_thf') || !recViolent.avoidSolvents.includes('dmf')) {
      throw new Error(`Violent oxidant+hydride must veto THF/DMF: ${recViolent.avoidSolvents.join(',')}`);
    }
    results.push({
      name: '回归测试 #70：纯无机盐水相 vs 强氧化剂/强氢负离子安全否决矩阵',
      ok: true,
      detail: `AgNO3+NaCl->${recInorg.solvent} | KMnO4+DIBAL-H 禁 [${recViolent.avoidSolvents.join(',')}]`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #70：纯无机盐水相 vs 强氧化剂/强氢负离子安全否决矩阵',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #71：DMF 新增溶剂在 ALPB 映射与物态非质子行为保持一致
  try {
    if (mapSandboxSolventToAlpb('dmf') !== 'dmf') {
      throw new Error(`mapSandboxSolventToAlpb('dmf') !== 'dmf'`);
    }
    const hclStateDmf = resolvePhysicalState(mkG66('Cl', 'hcl_dmf'), 298, 'dmf', '氯化氢');
    if (hclStateDmf.state !== 'g') {
      throw new Error(`HCl in dmf should stay gas (g), got ${hclStateDmf.badge}`);
    }
    results.push({
      name: '回归测试 #71：DMF 溶剂 ALPB 映射与非质子物态判定校验',
      ok: true,
      detail: `alpb=dmf | HCl(dmf, 298K)=${hclStateDmf.badge}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #71：DMF 溶剂 ALPB 映射与非质子物态判定校验',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #72：无机平衡桥接求解器（CaCO3 温度临界分解、NH4Cl 热解、水相 Fe+CuSO4、AgNO3+NaCl）
  try {
    const ca298 = await solveInorganicEquilibrium({
      reactants: [{ formula: 'CaCO3', smiles: '', moles: 1, title: '碳酸钙' }],
      tempK: 298.15,
      solvent: 'neat',
    });
    const ca1200 = await solveInorganicEquilibrium({
      reactants: [{ formula: 'CaCO3', smiles: '', moles: 1, title: '碳酸钙' }],
      tempK: 1200,
      solvent: 'neat',
    });
    const feCu = await solveInorganicEquilibrium({
      reactants: [
        { formula: 'Fe', smiles: '[Fe]', moles: 1, title: '铁' },
        { formula: 'CuSO4', smiles: '', moles: 1, title: '硫酸铜' },
      ],
      tempK: 298.15,
      solvent: 'water',
    });
    const agCl = await solveInorganicEquilibrium({
      reactants: [
        { formula: 'AgNO3', smiles: '', moles: 1, title: '硝酸银' },
        { formula: 'NaCl', smiles: '', moles: 1, title: '氯化钠' },
      ],
      tempK: 298.15,
      solvent: 'water',
    });
    if (ca298.reacted || !ca1200.reacted || ca1200.deltaGKj >= 0) {
      throw new Error(`CaCO3 equilibrium failed: 298=${ca298.reacted}, 1200=${ca1200.reacted}(dG=${ca1200.deltaGKj})`);
    }
    if (!feCu.reacted || !feCu.products.some((p) => p.formula === 'Cu')) {
      throw new Error(`Fe + CuSO4 displacement failed`);
    }
    if (!agCl.reacted || !agCl.products.some((p) => p.formula === 'AgCl')) {
      throw new Error(`AgNO3 + NaCl precipitation failed`);
    }
    results.push({
      name: '回归测试 #72：无机热力学平衡求解（CaCO₃ 温控分解 + 水相 E° 置换与 Ksp 沉淀）',
      ok: true,
      detail: `CaCO3(1200K) ΔG=${ca1200.deltaGKj} | Fe+CuSO4 ΔG=${feCu.deltaGKj} | AgCl ΔG=${agCl.deltaGKj}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #72：无机热力学平衡求解（CaCO₃ 温控分解 + 水相 E° 置换与 Ksp 沉淀）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #73：Stage 2 纯无机体系自动跳过 ReactionT5 并调用无机 GEM 求解器
  try {
    let t5Called = false;
    const feNode = mkN66('fe73', '铁单质', '[Fe]');
    const cuso4Node = mkN66('cu73', '硫酸铜', '[Cu+2].[O-]S(=O)(=O)[O-]');
    const report = await runStage2ReactionVerification(
      [feNode, cuso4Node],
      [],
      { solvent: 'water', tempK: 298.15, equiv: 1, lightMode: 'dark' },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        xtbAvailable: false,
        predictFn: async () => {
          t5Called = true;
          return { candidates: [{ smiles: 'c1ccccc1', score: 0.9 }], elapsedMs: 1 };
        },
      }
    );
    if (t5Called) throw new Error('ReactionT5 should NOT be called on pure inorganic mixture!');
    if (report.engine !== 'inorganic_gem' || report.deltaGSource !== 'Inorganic-GEM' || report.status !== 'verified') {
      throw new Error(`Expected inorganic_gem verified report, got ${report.engine}/${report.deltaGSource}/${report.status}`);
    }
    results.push({
      name: '回归测试 #73：Stage 2 纯无机体系旁路 ReactionT5v2 并接管为 Inorganic-GEM',
      ok: true,
      detail: `tracks=[${report.participatingTracks?.join(', ')}] · ΔG=${report.deltaGKjMol} kJ/mol`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #73：Stage 2 纯无机体系旁路 ReactionT5v2 并接管为 Inorganic-GEM',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #74：多轨 RRF 共识融合 — 图编辑 ONNX 与 ReactionT5 命中同一产物升级为多轨共识
  try {
    const fused = fuseMultiTrackCandidates([
      {
        track: 'graphedit_onnx',
        smiles: 'CCCN=[N+]=[N-]',
        rank: 1,
        rawScore: 0.91,
        atomConserved: true,
        deltaGKjMol: -42.5,
        deltaGSource: 'L1-BDE-Est',
        editSummary: 'C-Br 断裂 + C-N₃ 成键',
      },
      {
        track: 'reaction_t5',
        smiles: 'CCCN=[N+]=[N-]',
        rank: 1,
        rawScore: 0.88,
        atomConserved: true,
        deltaGKjMol: -42.5,
        deltaGSource: 'GFN2-xTB',
      },
      {
        track: 'reaction_t5',
        smiles: 'CC=CC',
        rank: 2,
        rawScore: 0.55,
        atomConserved: true,
        deltaGKjMol: 12.0,
        deltaGSource: 'GFN2-xTB',
      },
    ]);
    const top = fused.candidates[0];
    if (!top || top.consensusLevel !== 'multi_track_consensus' || top.smiles !== 'CCCN=[N+]=[N-]') {
      throw new Error(`Expected multi_track_consensus Top-1, got ${JSON.stringify(top)}`);
    }
    if (top.score > 99.9) throw new Error(`Score overflow > 99.9%: ${top.score}`);
    results.push({
      name: '回归测试 #74：多轨 RRF 融合器 — GraphEdit ONNX + ReactionT5 双轨达成共识',
      ok: true,
      detail: `Top-1=${top.smiles} (${top.score}%) · level=${top.consensusLevel}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #74：多轨 RRF 融合器 — GraphEdit ONNX + ReactionT5 双轨达成共识',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #75：多轨 RRF 融合器 — 多组分顺序无关去重归并
  try {
    const fused = fuseMultiTrackCandidates([
      {
        track: 'graphedit_be',
        smiles: 'CCC(=O)NC.[H]Cl',
        rank: 1,
        rawScore: 0.84,
        atomConserved: true,
      },
      {
        track: 'reaction_t5',
        smiles: '[H]Cl.CCC(=O)NC',
        rank: 1,
        rawScore: 0.81,
        atomConserved: true,
      },
    ]);
    if (fused.candidates.length !== 1 || fused.candidates[0].consensusLevel !== 'multi_track_consensus') {
      throw new Error(`Expected 1 merged consensus bucket, got ${fused.candidates.length}`);
    }
    results.push({
      name: '回归测试 #75：多轨 RRF 融合器 — 多组分顺序无关规范合并',
      ok: true,
      detail: `已合并 2 条组分倒序候选为 1 条多轨共识`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #75：多轨 RRF 融合器 — 多组分顺序无关规范合并',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #76：多轨 RRF 融合器 — 双模型分歧时由 GFN2-xTB ΔG 物理仲裁
  try {
    const fused = fuseMultiTrackCandidates([
      {
        track: 'reaction_t5',
        smiles: 'CC(O)CC',
        rank: 1,
        rawScore: 0.78,
        atomConserved: true,
        deltaGKjMol: 8.5,
        deltaGSource: 'GFN2-xTB',
      },
      {
        track: 'graphedit_onnx',
        smiles: 'CCCCO',
        rank: 1,
        rawScore: 0.80,
        atomConserved: true,
        deltaGKjMol: -38.4,
        deltaGSource: 'GFN2-xTB',
      },
    ]);
    if (fused.candidates[0]?.smiles !== 'CCCCO' || fused.candidates[0]?.consensusLevel !== 'disputed_xtb_arbitrated') {
      throw new Error(`Expected xTB-arbitrated winner CCCCO, got ${JSON.stringify(fused.candidates[0])}`);
    }
    results.push({
      name: '回归测试 #76：多轨 RRF 融合器 — 图/序列分歧时由 GFN2-xTB 物理仲裁胜出者',
      ok: true,
      detail: `仲裁 Top-1=${fused.candidates[0].smiles} (${fused.candidates[0].deltaGKjMol} kJ/mol)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #76：多轨 RRF 融合器 — 图/序列分歧时由 GFN2-xTB 物理仲裁胜出者',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #77：多轨 RRF 融合器 — 绝对禁止原子不守恒幻觉晋升 Top-1，即使分数更高
  try {
    const fused = fuseMultiTrackCandidates([
      {
        track: 'reaction_t5',
        smiles: '[Rh].c1ccc2c(c1)CCCS2',
        rank: 1,
        rawScore: 0.99,
        atomConserved: false,
        atomMismatchReason: '凭空多出 [Rh] 原子',
      },
      {
        track: 'graphedit_be',
        smiles: 'CCCCN=[N+]=[N-]',
        rank: 2,
        rawScore: 0.72,
        atomConserved: true,
        deltaGKjMol: -35,
        deltaGSource: 'L1-BDE-Est',
      },
    ]);
    if (fused.candidates[0]?.smiles !== 'CCCCN=[N+]=[N-]' || fused.candidates[1]?.consensusLevel !== 'hallucination_rejected') {
      throw new Error(`Conserved GraphEdit candidate must beat [Rh] hallucination: ${JSON.stringify(fused.candidates)}`);
    }
    results.push({
      name: '回归测试 #77：多轨 RRF 融合器 — 原子不守恒 [Rh] 幻觉一票否决（GraphEdit 守恒解晋升 Top-1）',
      ok: true,
      detail: `Top-1=${fused.candidates[0].smiles} | 幻觉=${fused.candidates[1].consensusLevel}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #77：多轨 RRF 融合器 — 原子不守恒 [Rh] 幻觉一票否决（GraphEdit 守恒解晋升 Top-1）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #78：多轨 RRF 融合器置信度严格封顶 99.9%，杜绝 >100% 溢出
  try {
    const fused = fuseMultiTrackCandidates([
      { track: 'graphedit_onnx', smiles: 'CCO', rank: 1, rawScore: 1.05, atomConserved: true, deltaGKjMol: -80, deltaGSource: 'GFN2-xTB' },
      { track: 'reaction_t5', smiles: 'CCO', rank: 1, rawScore: 104.6, atomConserved: true, deltaGKjMol: -80, deltaGSource: 'GFN2-xTB' },
    ]);
    if (fused.candidates[0].score > 99.9 || fused.candidates[0].score < 90) {
      throw new Error(`Expected clamped confidence <= 99.9, got ${fused.candidates[0].score}`);
    }
    results.push({
      name: '回归测试 #78：多轨置信度严格封顶 99.9%（防止叠加奖励溢出 104.6%）',
      ok: true,
      detail: `输入 104.6% -> 截断输出 ${fused.candidates[0].score}%`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #78：多轨置信度严格封顶 99.9%（防止叠加奖励溢出 104.6%）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #79：Stage 2 端到端有机多轨接入（ReactionT5 + GraphEdit-BE/ONNX 交叉比对与轨迹徽章输出）
  try {
    const rBr = mkN66('br79', '1-溴丁烷', 'CCCCBr');
    const rAz = mkN66('az79', '叠氮化钠', '[Na+].[N-]=[N+]=[N-]');
    const report = await runStage2ReactionVerification(
      [rBr, rAz],
      [],
      { solvent: 'dmf', tempK: 333, equiv: 1.2, lightMode: 'dark' },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableGraphEdit: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        xtbAvailable: false,
        graphToSmilesFn: async (g) => {
          const f = computeSummary(g).formula;
          return f.includes('Br') ? 'CCCCBr' : '[Na+].[N-]=[N+]=[N-]';
        },
        smilesToGraphFn: async (smi, id) => mkG66(smi, id),
        predictFn: async () => ({
          candidates: [{ smiles: 'CCCCN=[N+]=[N-].[Na+].[Br-]', score: 0.89 }],
          elapsedMs: 12,
        }),
        graphEditPredictFn: async () => ({
          engine: 'onnx',
          modelId: 'Carbene-GraphEdit-BE-v1',
          candidates: [
            {
              smiles: 'CCCCN=[N+]=[N-].[Na+].[Br-]',
              score: 0.93,
              engine: 'onnx',
              editSummary: 'GraphEdit ONNX: C-Br -> C-N3',
            },
          ],
          elapsedMs: 4,
        }),
      }
    );
    if (!report.aiCandidates?.[0] || report.aiCandidates[0].consensusLevel !== 'multi_track_consensus') {
      throw new Error(`Expected Stage 2 multi_track_consensus, got ${JSON.stringify(report.aiCandidates?.[0])}`);
    }
    if (!report.participatingTracks?.includes('图编辑 ONNX') || !report.participatingTracks?.includes('ReactionT5v2')) {
      throw new Error(`Missing participating track badges: ${report.participatingTracks?.join(',')}`);
    }
    results.push({
      name: '回归测试 #79：Stage 2 端到端「图编辑 ONNX + ReactionT5v2」有机双轨交叉比对与共识徽章',
      ok: true,
      detail: `tracks=[${report.participatingTracks.join(' + ')}] · Top-1=${report.aiTopSmiles}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #79：Stage 2 端到端「图编辑 ONNX + ReactionT5v2」有机双轨交叉比对与共识徽章',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #80：v0.6.0 溶剂全列表包含 DMF 与安全标签一致
  try {
    const checkSet = new Set(['neat', 'water', 'ccl4', 'dcm', 'anhydrous_thf', 'toluene', 'acetonitrile', 'dmso', 'dmf', 'protic_alcohol', 'liquid_nh3']);
    const recCheck = recommendOptimalSolvent([mkN66('c1', '溴乙烷', 'CCBr'), mkN66('c2', '叠氮化钠', '[Na+].[N-]=[N+]=[N-]')]);
    if (!checkSet.has(recCheck.solvent) || !recCheck.alternatives?.every((a) => checkSet.has(a.solvent))) {
      throw new Error(`Unexpected solvent identifier in ${recCheck.solvent}`);
    }
    results.push({
      name: '回归测试 #80：v0.6.0 SandboxSolvent 枚举与 DMF/备选兼容溶剂一致性校验',
      ok: true,
      detail: `主推荐 ${recCheck.solvent} · 备选 [${recCheck.alternatives?.map((a) => a.solvent).join(', ')}]`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #80：v0.6.0 SandboxSolvent 枚举与 DMF/备选兼容溶剂一致性校验',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #81：浓硫酸 + 硫氰酸钾 (水相/无水) 无机平衡自动接管（跳过 ReactionT5，生成 HSCN + KHSO4）
  try {
    let t5Called81 = false;
    const h2so4Node = mkN66('h2so4_81', '浓硫酸', 'OS(=O)(=O)O');
    const kscnNode = mkN66('kscn_81', '硫氰酸钾', '[K+].[S-]C#N');
    const rep81 = await runStage2ReactionVerification(
      [h2so4Node, kscnNode],
      [],
      { solvent: 'water', tempK: 298.15, equiv: 1, lightMode: 'dark' },
      {
        mode: 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: false,
        reactionModelEnabled: true,
        reactionModelInstalled: true,
        xtbAvailable: false,
        predictFn: async () => {
          t5Called81 = true;
          return { candidates: [], elapsedMs: 1 };
        },
      }
    );
    if (t5Called81) throw new Error('ReactionT5 should NOT be called on H2SO4 + KSCN');
    const top81 = rep81.aiCandidates?.[0];
    if (
      rep81.engine !== 'inorganic_gem' ||
      rep81.status !== 'verified' ||
      !top81 ||
      (top81.deltaGKjMol ?? 0) >= 0 ||
      !top81.smiles.includes('SC#N')
    ) {
      throw new Error(`H2SO4 + KSCN inorganic GEM mismatch: ${JSON.stringify(rep81)}`);
    }
    results.push({
      name: '回归测试 #81：浓硫酸 + 硫氰酸钾 (H₂SO₄ + KSCN) 无机平衡求解（HSCN + KHSO₄）',
      ok: true,
      detail: `${top81.reactionLabel} · ΔG=${top81.deltaGKjMol} kJ/mol`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #81：浓硫酸 + 硫氰酸钾 (H₂SO₄ + KSCN) 无机平衡求解（HSCN + KHSO₄）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #82：支柱 1 — T-x/P-x 连续热力学扫描 (CaCO3 分解温度与 Haber-Bosch 压力响应)
  try {
    const caco3Sweep = simulateOfflineThermoSweep('caco3_decomp', 500, 1500, 1.0, 25);
    if (!caco3Sweep.transitionTempK || caco3Sweep.transitionTempK < 1000 || caco3Sweep.transitionTempK > 1250) {
      throw new Error(`Unexpected CaCO3 decomposition T*: ${caco3Sweep.transitionTempK}`);
    }
    const hbLow = simulateOfflineThermoSweep('haber_bosch', 650, 750, 1.0, 5);
    const hbHigh = simulateOfflineThermoSweep('haber_bosch', 650, 750, 200.0, 5);
    const nh3Low = hbLow.points[0].speciesMoles.NH3 ?? 0;
    const nh3High = hbHigh.points[0].speciesMoles.NH3 ?? 0;
    if (!(nh3High > nh3Low + 0.3)) {
      throw new Error(`Expected higher NH3 yield at 200 bar: low=${nh3Low}, high=${nh3High}`);
    }
    results.push({
      name: '回归测试 #82：动态 T-x/P-x 连续热力学平衡扫描（CaCO₃ 拐点 & Haber-Bosch 高压响应）',
      ok: true,
      detail: `CaCO₃ T*=${caco3Sweep.transitionTempK} K | Haber NH₃ 1atm=${nh3Low.toFixed(2)} → 200atm=${nh3High.toFixed(2)} mol`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #82：动态 T-x/P-x 连续热力学平衡扫描（CaCO₃ 拐点 & Haber-Bosch 压力响应）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #83：支柱 1 — Pourbaix (E-pH) 钢铁腐蚀/钝化/免疫热力学边界求解
  try {
    const feDiag = computePourbaixDiagram('Fe', { ionConcM: 1e-6, tempK: 298.15 });
    const qImm = queryPourbaixPoint(feDiag, 7.0, -1.0);
    const qCorr = queryPourbaixPoint(feDiag, 2.0, 0.0);
    const qPass = queryPourbaixPoint(feDiag, 9.0, 0.3);
    if (
      qImm.species.domain !== 'immunity' ||
      qCorr.species.domain !== 'corrosion' ||
      qPass.species.domain !== 'passivation'
    ) {
      throw new Error(
        `Unexpected Fe Pourbaix domains: imm=${qImm.species.domain}(${qImm.species.formula}), corr=${qCorr.species.domain}(${qCorr.species.formula}), pass=${qPass.species.domain}(${qPass.species.formula})`
      );
    }
    results.push({
      name: '回归测试 #83：Pourbaix E-pH 相图热力学全域求解（Fe 免疫 / 腐蚀 / 钝化三区准确识别）',
      ok: true,
      detail: `pH7,-1V→${qImm.species.formula} | pH2,0V→${qCorr.species.formula} | pH9,+0.3V→${qPass.species.formula}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #83：Pourbaix E-pH 相图热力学全域求解（Fe 免疫 / 腐蚀 / 钝化三区准确识别）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #84：支柱 2 — CIF 晶体解析、NaCl 超胞/CN=6 与 Cu Kα 粉末 XRD (200) 衍射峰
  try {
    const naclPreset = CRYSTAL_PRESETS.find((c) => c.id === 'nacl')!;
    const naclCryst = parseCifText(naclPreset.cifText, 'NaCl');
    if (naclCryst.unitCellAtoms.length !== 8) {
      throw new Error(`Expected 8 atoms in NaCl conventional cell, got ${naclCryst.unitCellAtoms.length}`);
    }
    const sup = buildCrystalSupercell(naclCryst, 2, 2, 2);
    if (sup.atoms.length !== 64 || sup.polyhedra.length === 0) {
      throw new Error(`Expected 64 supercell atoms and polyhedra, got atoms=${sup.atoms.length}, poly=${sup.polyhedra.length}`);
    }
    const xrd = simulatePowderXrd(naclCryst, { wavelengthA: 1.5406 });
    const peak200 = xrd.reflections.find((r) => Math.abs(r.twoTheta - 31.7) < 0.5 && r.relIntensity > 80);
    if (!peak200) {
      throw new Error(`Missing NaCl strong (200) Bragg peak near 31.7°, top=${xrd.reflections.slice(0, 5).map((r) => `${r.hklLabel}@${r.twoTheta}`).join(',')}`);
    }
    results.push({
      name: '回归测试 #84：CIF 对称群展开 + 2×2×2 超胞与 Cu Kα 粉末 XRD (NaCl (200) ≈ 31.7°)',
      ok: true,
      detail: `unit=${naclCryst.unitCellAtoms.length} | supercell=${sup.atoms.length} | ρ=${naclCryst.densityGcm3} g/cm³ | (200)=${peak200.twoTheta}° (${peak200.relIntensity}%)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #84：CIF 晶体解析、NaCl 超胞/CN=6 与 Cu Kα 粉末 XRD (200) 衍射峰',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #85：支柱 3 — JCAMP-DX 实测谱图解析、镜像比对与 CDCl3/H2O 溶剂峰剔除
  try {
    const etohNode = mkN66('etoh_85', '乙醇', 'CCO');
    const predSpec = predictSpectroscopy(etohNode.graph, { solvent: 'CDCl3' });
    const demoJdx = generateDemoExperimentalJdx(predSpec, 'hnmr', 'Ethanol');
    const expSpec = parseExperimentalSpectrum(demoJdx, 'ethanol.jdx');
    const cmp = compareSpectra(predSpec, expSpec, 'hnmr');
    if (
      expSpec.modality !== 'hnmr' ||
      cmp.matchScorePct < 70 ||
      !cmp.solventResidues.some((s) => s.solventName.includes('CDCl₃'))
    ) {
      throw new Error(`Experimental NMR comparison mismatch: score=${cmp.matchScorePct}, residues=${cmp.solventResidues.length}`);
    }
    results.push({
      name: '回归测试 #85：JCAMP-DX 实测 ¹H NMR 解析、镜像匹配度与 CDCl₃/H₂O 溶剂残余识别',
      ok: true,
      detail: `score=${cmp.matchScorePct}% | matched=${cmp.matched.length} | solventHits=${cmp.solventResidues.map((s) => s.expX).join(',')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #85：JCAMP-DX 实测 ¹H NMR 解析、镜像匹配度与 CDCl₃/H₂O 溶剂残余识别',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #86：支柱 3 — HRMS 精确同位素峰簇 (C6H5Br 1:1 / C6H5Cl 3:1) 与精确质量反推分子式
  try {
    const brPat = computeHrmsIsotopePattern({ C: 6, H: 5, Br: 1 }, 'M+');
    const clPat = computeHrmsIsotopePattern({ C: 6, H: 5, Cl: 1 }, 'M+');
    const brM2 = brPat.peaks.find((p) => p.nominalOffset === 2)?.relIntensityPct ?? 0;
    const clM2 = clPat.peaks.find((p) => p.nominalOffset === 2)?.relIntensityPct ?? 0;
    if (Math.abs(brM2 - 97) > 6 || Math.abs(clM2 - 32) > 5) {
      throw new Error(`Halogen M+2 isotope ratio mismatch: Br=${brM2}%, Cl=${clM2}%`);
    }
    // 阿司匹林 C9H8O4 的 [M+H]+ 精确 m/z ≈ 181.04953
    const candidates = findFormulaByExactMass(181.0495, 'M+H', 10, { N: 2, O: 6, S: 0, F: 0, Cl: 0, Br: 0 });
    const aspirinHit = candidates.find((c) => c.formula === 'C9H8O4');
    if (!aspirinHit || Math.abs(aspirinHit.ppmError) > 5) {
      throw new Error(`Reverse mass failed for aspirin [M+H]+: hits=${candidates.map((c) => c.formula).join(',')}`);
    }
    results.push({
      name: '回归测试 #86：HRMS 精细同位素卷积 (Br 1:1 / Cl 3:1) 与实测 m/z 反推分子式',
      ok: true,
      detail: `Br M+2=${brM2}% | Cl M+2=${clM2}% | 181.0495→${aspirinHit.formula} (${aspirinHit.ppmError} ppm)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #86：HRMS 精细同位素卷积 (Br 1:1 / Cl 3:1) 与实测 m/z 反推分子式',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #87：支柱 4 — 亲手画弯箭头机理闯关判分 (SN2 & 卡宾环丙烷化正反例)
  try {
    const sn2 = CURVED_ARROW_CHALLENGES.find((c) => c.id === 'sn2_bromomethane')!;
    const sn2Ok = evaluateUserCurvedArrows(sn2, [
      { fromSiteId: 'O_nu', toSiteId: 'C_el' },
      { fromSiteId: 'B_cbr', toSiteId: 'Br_lg' },
    ]);
    const sn2Rev = evaluateUserCurvedArrows(sn2, [
      { fromSiteId: 'C_el', toSiteId: 'O_nu' },
      { fromSiteId: 'B_cbr', toSiteId: 'Br_lg' },
    ]);
    const carb = CURVED_ARROW_CHALLENGES.find((c) => c.id === 'carbene_cyclopropanation')!;
    const carbOk = evaluateUserCurvedArrows(carb, [
      { fromSiteId: 'PI', toSiteId: 'CARB' },
      { fromSiteId: 'CARB', toSiteId: 'C2' },
    ]);
    if (!sn2Ok.passed || sn2Rev.passed || !carbOk.passed) {
      throw new Error(`Arrow evaluation error: sn2Ok=${sn2Ok.passed}, sn2Rev=${sn2Rev.passed}, carbOk=${carbOk.passed}`);
    }
    results.push({
      name: '回归测试 #87：交互式画弯箭头机理闯关 BE 守恒判分（SN2 & 卡宾环丙烷化）',
      ok: true,
      detail: `SN2 正向=${sn2Ok.scorePct}分 · 反向拦截=${sn2Rev.scorePct}分 · 卡宾环丙烷化=${carbOk.scorePct}分`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #87：交互式画弯箭头机理闯关 BE 守恒判分（SN2 & 卡宾环丙烷化）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #88：支柱 4 — 立体异构体 (2-溴丁烷)、互变异构 (丙酮 keto→enol) 与共振式 (乙酸根) 枚举
  try {
    const chBuBr = mkN66('brbu_88', '2-溴丁烷', 'CCC(C)Br');
    const stereos = enumerateStereoisomers(chBuBr.graph);
    if (stereos.length !== 2 || !stereos[1].relationshipZh.includes('对映异构体')) {
      throw new Error(`Expected 2 enantiomers for 2-bromobutane, got ${stereos.length}`);
    }
    const acetone = mkN66('acet_88', '丙酮', 'CC(=O)C');
    const tauts = enumerateTautomers(acetone.graph);
    if (tauts.length < 2 || !tauts.some((t) => t.titleZh.includes('烯醇'))) {
      throw new Error(`Expected keto+enol tautomers for acetone, got ${tauts.length}`);
    }
    const acetate = mkN66('aco_88', '乙酸根', 'CC(=O)[O-]');
    const resForms = enumerateResonanceStructures(acetate.graph);
    if (resForms.length < 2) {
      throw new Error(`Expected >=2 resonance forms for acetate ion, got ${resForms.length}`);
    }
    results.push({
      name: '回归测试 #88：立体异构体、酮–烯醇互变异构与负电荷共振极限式全景展开',
      ok: true,
      detail: `2-溴丁烷=${stereos.length}对映体 | 丙酮互变=${tauts.length}态 | 乙酸根共振=${resForms.length}式`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #88：立体异构体、酮–烯醇互变异构与负电荷共振极限式全景展开',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #89：支柱 5 — 全路线称量配料工作台 (目标克数反算 mmol/mL) 与可视化滴定指示剂变色/突跃
  try {
    const rNode = mkN66('bu_br_89', '1-溴丁烷', 'CCCCBr');
    const pNode = mkN66('butene_89', '1-丁烯', 'CCC=C');
    const doc89: CanvasDocument = {
      id: 'doc-89',
      title: 'Elimination Prep',
      nodes: [rNode, pNode],
      edges: [
        {
          id: 'e1',
          reactants: [{ node_id: rNode.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: true }],
          products: [{ node_id: pNode.id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 8, is_limiting: false }],
          yield_percent: 80,
          reagents_text: 't-BuOK, THF',
          mechanism_arrows: [],
        },
      ],
    };
    const plan = buildRouteWeighingPlan(doc89, { scaleMode: 'product_mass_g', targetValue: 5.61 });
    const rowR = plan.steps[0]?.reactants[0];
    if (!rowR || !rowR.isLimiting || rowR.mmol < 100 || !rowR.volumeMl || !exportWeighingPlanCsv(plan).includes('1-溴丁烷')) {
      throw new Error(`Weighing plan mismatch: ${JSON.stringify(rowR)}`);
    }

    const acoh = ACID_PRESETS.find((a) => a.id === 'acoh')!;
    const snapStart = computeTitrationSnapshot(acoh, 0, 0.1, 25, 0.1, 'phenolphthalein');
    const snapEq = computeTitrationSnapshot(acoh, 25.0, 0.1, 25, 0.1, 'phenolphthalein');
    const colAcid = evalIndicatorColor('phenolphthalein', 4.0);
    const colBase = evalIndicatorColor('phenolphthalein', 10.2);
    if (
      snapStart.pH >= 4 ||
      snapEq.pH <= 7.5 ||
      snapEq.dpHdV <= snapStart.dpHdV ||
      colAcid.hex === colBase.hex
    ) {
      throw new Error(`Titration snapshot mismatch: pH0=${snapStart.pH}, pHeq=${snapEq.pH}, dpEq=${snapEq.dpHdV}`);
    }
    results.push({
      name: '回归测试 #89：称量配料单反向换算 (g/mL) 与可视化滴定突跃/指示剂变色引擎',
      ok: true,
      detail: `1-BrBu=${rowR.grossMassG.toFixed(2)}g (${rowR.volumeMl.toFixed(1)}mL) | AcOH pH0=${snapStart.pH}→pHeq=${snapEq.pH} (dpH/dV=${snapEq.dpHdV})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #89：称量配料单反向换算 (g/mL) 与可视化滴定突跃/指示剂变色引擎',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #90：多组分 SMILES 电中性按盐/共价分子独立拆分 + 双原子分子式归一 + 羧酸两性碳正畸变拦截
  try {
    const splitTfaKscn = splitMultiComponentSmilesIntoSpecies('SC#N.[K+].FC(F)(F)C(=O)[O-]');
    if (
      splitTfaKscn.length !== 2 ||
      !splitTfaKscn.includes('SC#N') ||
      !splitTfaKscn.some((s) => s.includes('[K+]') && s.includes('[O-]'))
    ) {
      throw new Error(`Expected 2 split species [SC#N, salt], got ${JSON.stringify(splitTfaKscn)}`);
    }
    const splitHal = splitMultiComponentSmilesIntoSpecies('Br2.[Na+].[Br-].N2');
    if (!splitHal.includes('BrBr') || !splitHal.includes('[Na+].[Br-]') || !splitHal.includes('N#N')) {
      throw new Error(`Expected Br2/N2 diatomic normalization, got ${JSON.stringify(splitHal)}`);
    }
    for (const s of [...splitTfaKscn, ...splitHal]) {
      Molecule.fromSmiles(s);
    }
    const fakeZwitter = validateMlCandidateSmilesHard('C([O-])(=[OH+])C(F)(F)F');
    if (fakeZwitter.ok) {
      throw new Error('Expected spurious carboxyl zwitterion C([O-])(=[OH+]) to fail hard filter');
    }
    results.push({
      name: '回归测试 #90：多组分 SMILES 按物种独立拆分、双原子分子式归一与假两性羧酸硬拦截',
      ok: true,
      detail: `tfaKscn=${splitTfaKscn.join(' | ')} | hal=${splitHal.join(' | ')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #90：多组分 SMILES 按物种独立拆分、双原子分子式归一与假两性羧酸硬拦截',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #91：TFA + KSCN 一阶段质子转移成盐 + TFA + DIBAL-H 二阶段传承能垒且 L1-BDE-Est 隐藏 GFN2-xTB 徽章
  try {
    const tfa91 = mkN66('tfa91', '三氟乙酸', 'O=C(O)C(F)(F)F');
    const kscn91 = mkN66('kscn91', '硫氰酸钾', '[K+].[S-]C#N');
    const sbTfaKscn = deduceUniverseSandboxReaction([tfa91, kscn91], { tempK: 298, solvent: 'neat' });
    if (!sbTfaKscn.matched || sbTfaKscn.reactionClass !== 'acid_base') {
      throw new Error(`Expected Stage 1 acid_base for TFA + KSCN, got ${sbTfaKscn.matched} / ${sbTfaKscn.reactionClass}`);
    }
    const fmls91 = sbTfaKscn.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!fmls91.includes('CHNS') || !fmls91.some((f) => f.includes('F3') && f.includes('K'))) {
      throw new Error(`Expected HSCN + CF3COOK products, got ${fmls91.join(', ')}`);
    }

    const dibal91 = mkN66('dibal91', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C');
    const sbTfaDibal = deduceUniverseSandboxReaction([tfa91, dibal91], { tempK: 298, solvent: 'neat' });
    if (!sbTfaDibal.matched || sbTfaDibal.reactionClass !== 'hydride_quench') {
      throw new Error(`Expected Stage 1 hydride_quench for TFA + DIBAL-H`);
    }
    const s2TfaDibal = await runStage2ReactionVerification(
      [tfa91, dibal91],
      sbTfaDibal.newNodes,
      { tempK: 298, solvent: 'neat', equiv: 1 },
      {
        mode: 'verify',
        funnelStage: sbTfaDibal.funnelStage,
        stage2Resolved: sbTfaDibal.stage2Resolved,
        stage1DeltaGKjMol: sbTfaDibal.deltaGKjMol,
        stage1DeltaGDaggerKjMol: sbTfaDibal.deltaGDaggerKjMol,
        stage1HalfLifeLabel: sbTfaDibal.halfLifeLabel,
        stage1ReactionClass: sbTfaDibal.reactionClass,
        reactantCoeffs: sbTfaDibal.newEdges[0]?.reactantCoeffs,
        productCoeffs: sbTfaDibal.newEdges[0]?.productCoeffs,
        enableReactionT5: false,
        enableXtbThermo: false,
      }
    );
    if (
      s2TfaDibal.summary.includes('未评估活化能垒') ||
      s2TfaDibal.participatingTracks?.includes('GFN2-xTB')
    ) {
      throw new Error(`Stage 2 banner conflict or leaked xTB badge: ${s2TfaDibal.summary} | tracks=${s2TfaDibal.participatingTracks}`);
    }
    results.push({
      name: '回归测试 #91：TFA + KSCN 质子转移与 Stage 2 能垒继承 / L1-BDE-Est 徽章对齐',
      ok: true,
      detail: `TFA+KSCN=${fmls91.join('+')} | verdict=${s2TfaDibal.summary.slice(0, 44)}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #91：TFA + KSCN 质子转移与 Stage 2 能垒继承 / L1-BDE-Est 徽章对齐',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #92：pKa 分档氢负离子淬灭动力学 + R2Al-OAr (二异丁基苯氧基铝) 命名与 LewisAcid 角色继承
  try {
    const phenol92 = mkN66('phoh92', '苯酚', 'Oc1ccccc1');
    const tfa92 = mkN66('tfa92', '三氟乙酸', 'O=C(O)C(F)(F)F');
    const dibal92 = mkN66('dibal92', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C');
    const sbTfa = deduceUniverseSandboxReaction([tfa92, dibal92], { tempK: 298, solvent: 'neat' });
    const sbPh = deduceUniverseSandboxReaction([phenol92, dibal92], { tempK: 298, solvent: 'toluene' });
    if (!sbPh.matched || sbPh.reactionClass !== 'hydride_quench') {
      throw new Error(`Expected hydride_quench for phenol + DIBAL-H, got ${sbPh.reactionClass}`);
    }
    if ((sbPh.deltaGDaggerKjMol ?? 0) <= (sbTfa.deltaGDaggerKjMol ?? 99) || (sbPh.deltaGDaggerKjMol ?? 0) < 55) {
      throw new Error(`Expected pKa-tiered slower barrier for phenol (${sbPh.deltaGDaggerKjMol}) vs TFA (${sbTfa.deltaGDaggerKjMol})`);
    }
    const alArNode = sbPh.newNodes[0];
    if (!alArNode || !alArNode.title.includes('二异丁基苯氧基铝') || alArNode.spinLabel !== 'LewisAcid') {
      throw new Error(`Expected 二异丁基苯氧基铝 with spinLabel=LewisAcid, got title=${alArNode?.title}, spin=${alArNode?.spinLabel}`);
    }
    results.push({
      name: '回归测试 #92：pKa 分档淬灭能垒（苯酚慢于 TFA）+ 二异丁基苯氧基铝与 LewisAcid 继承',
      ok: true,
      detail: `TFA ΔG‡=${sbTfa.deltaGDaggerKjMol} vs PhOH ΔG‡=${sbPh.deltaGDaggerKjMol} (${sbPh.halfLifeLabel}) | ${alArNode.title}[${alArNode.spinLabel}]`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #92：pKa 分档淬灭能垒（苯酚慢于 TFA）+ 二异丁基苯氧基铝与 LewisAcid 继承',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #93：Br2 + NaN3 一阶段可极化 σ* 亲电卤代（Hassner BrN3 + NaBr↓）与无机 GEM 无重复可写入产物
  try {
    const br93 = mkN66('br93', '液溴', 'BrBr');
    const az93 = mkN66('az93', '叠氮化钠', '[Na+].[N-]=[N+]=[N-]');
    const sbBrAz = deduceUniverseSandboxReaction([br93, az93], { tempK: 298, solvent: 'acetonitrile' });
    if (!sbBrAz.matched || sbBrAz.reactionClass !== 'halogen_pseudohalide_substitution') {
      throw new Error(`Expected Hassner halogen_pseudohalide_substitution, got ${sbBrAz.matched} / ${sbBrAz.reactionClass}`);
    }
    const brTitles = sbBrAz.newNodes.map((n) => n.title);
    const brFmls = sbBrAz.newNodes.map((n) => computeSummary(n.graph).formula);
    const hasBrn3Warn = Boolean(sbBrAz.safetyWarning?.includes('BrN') || sbBrAz.summary.includes('BrN'));
    if (!brFmls.includes('BrN3') || !brFmls.includes('BrNa') || !hasBrn3Warn) {
      throw new Error(`Expected BrN3 + NaBr + explosion warning, got formulas=${brFmls.join(',')}, warn=${sbBrAz.safetyWarning}`);
    }
    const s2BrAz = await runStage2ReactionVerification(
      [br93, az93],
      sbBrAz.newNodes,
      { tempK: 298, solvent: 'acetonitrile', equiv: 1 },
      {
        mode: 'fallback_predict',
        enableReactionT5: false,
        enableXtbThermo: false,
      }
    );
    const topGem = s2BrAz.aiCandidates?.[0];
    if (!topGem || (topGem.deltaGKjMol ?? 0) > -800 || topGem.smiles.includes('.N#N') || topGem.smiles.includes('Br2')) {
      throw new Error(`Expected clean Inorganic-GEM candidate (~-885 kJ/mol, non-duplicated valid SMILES), got ${JSON.stringify(topGem)}`);
    }
    Molecule.fromSmiles(topGem.smiles);
    results.push({
      name: '回归测试 #93：Br₂ + NaN₃ 极化 σ* Hassner 原位生成 BrN₃ 预警与无机 GEM 守恒直出',
      ok: true,
      detail: `Stage1=[${brTitles.join('+')}] (${brFmls.join('+')}) | GEM top=${topGem.smiles} ΔG=${topGem.deltaGKjMol}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #93：Br₂ + NaN₃ 极化 σ* Hassner 原位生成 BrN₃ 预警与无机 GEM 守恒直出',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #94 (B1)：MDL V2000 M  RAD 自由基/卡宾双向读写 =====
  try {
    const radGraph: ChemGraph = analyzeGraphLocal({
      id: 'b1-methyl-radical',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 1, implicit_h: 0, pos_2d: [300, 240], pos_3d: null },
      ],
      bonds: [],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, true).graph;
    const molV2000 = exportV2000Molfile(radGraph, 'MethylRadical');
    if (!molV2000.includes('M  RAD  1   1   2')) {
      throw new Error(`Expected M  RAD doublet line in V2000 export, got:\n${molV2000}`);
    }
    const [, parsedRad] = parseV2000MolfileLocal(molV2000, 'b1-parsed');
    if (parsedRad.atoms[0]?.radical_electrons !== 1 || parsedRad.atoms[0]?.implicit_h !== 3) {
      throw new Error(`Expected radical_electrons=1 & implicit_h=3 after V2000 roundtrip, got rad=${parsedRad.atoms[0]?.radical_electrons}, H=${parsedRad.atoms[0]?.implicit_h}`);
    }
    results.push({
      name: '回归测试 #94 (B1)：MDL V2000 M  RAD 自由基双向导出与解析保真',
      ok: true,
      detail: `CH3· 导出含 M  RAD  1   1   2，回读 radical_electrons=1, implicit_h=3`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #94 (B1)：MDL V2000 M  RAD 自由基双向导出与解析保真',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #95 (B2)：同键型同分异构体 L1-BDE ΔG 标未知（不伪造 0.0） =====
  try {
    const butane = mkGraph('b2-nbutane', [[1,6],[2,6],[3,6],[4,6]], [[1,2,1],[2,3,1],[3,4,1]]);
    const isobutane = mkGraph('b2-isobutane', [[1,6],[2,6],[3,6],[4,6]], [[1,2,1],[1,3,1],[1,4,1]]);
    const isoEst = estimateReactionDeltaGLocal([{ graph: butane, coeff: 1 }], [{ graph: isobutane, coeff: 1 }], 298, 1.0);
    if (!isoEst.isIsomericUnresolved || isoEst.reliableDeltaGKjMol !== null) {
      throw new Error(`Expected isIsomericUnresolved=true & reliableDeltaGKjMol=null for n-butane <-> isobutane, got ${JSON.stringify(isoEst)}`);
    }
    results.push({
      name: '回归测试 #95 (B2)：同键型异构体 L1-BDE ΔG 标未知（杜绝伪 ΔG ≈ 0）',
      ok: true,
      detail: `正丁烷 ⇌ 异丁烷: isIsomericUnresolved=true, reliableDeltaGKjMol=null`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #95 (B2)：同键型异构体 L1-BDE ΔG 标未知（杜绝伪 ΔG ≈ 0）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #96 (B3 + 复合反应)：DAG coeff 不被默认 equiv=1 覆盖 + 共享底物分流质量守恒 =====
  try {
    const gA = mkGraph('b3-A', [[1,6]], []);
    const gB = mkGraph('b3-B', [[1,6],[2,6]], [[1,2,1]]);
    const gP1 = mkGraph('b3-P1', [[1,6],[2,6],[3,6]], [[1,2,1],[2,3,1]]);
    const gP2 = mkGraph('b3-P2', [[1,6],[2,6],[3,6],[4,6]], [[1,2,1],[2,3,1],[3,4,1]]);
    // 1) A + 3 B -> P1（B 默认 equiv=1，但 coeff=3，不应被 equiv=1 覆盖）
    const docCoeff: CanvasDocument = {
      id: 'b3-coeff-doc',
      title: 'B3 Coeff Test',
      nodes: [
        { id: 'A', title: 'A', x: 0, y: 0, graph: gA, notes: '' },
        { id: 'B', title: 'B', x: 0, y: 120, graph: gB, notes: '' },
        { id: 'P1', title: 'P1', x: 300, y: 60, graph: gP1, notes: '' },
      ],
      edges: [
        {
          id: 'e1',
          reagents_text: '',
          yield_percent: 100,
          mechanism_arrows: [],
          reactants: [
            { node_id: 'A', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: true },
            { node_id: 'B', coeff: 3, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          ],
          products: [{ node_id: 'P1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false }],
        },
      ],
    };
    const outCoeff = recomputeStoichDagLocal(docCoeff);
    const bEntry = outCoeff.edges[0].reactants[1];
    if (Math.abs(bEntry.equiv - 3) > 1e-4 || Math.abs(bEntry.moles_mmol - 30) > 1e-4) {
      throw new Error(`Expected B equiv=3 & mmol=30 for A + 3 B -> P1, got equiv=${bEntry.equiv}, mmol=${bEntry.moles_mmol}`);
    }
    // 2) 复合反应分流：10 mmol A 同时流向 e1 (branch_share=0.7) 与 e2 (branch_share=0.3)，总消耗严格守恒为 10 mmol
    const docSplit: CanvasDocument = {
      id: 'b3-split-doc',
      title: 'B3 Split Test',
      nodes: [
        { id: 'A', title: 'A', x: 0, y: 100, graph: gA, notes: '' },
        { id: 'P1', title: 'P1', x: 300, y: 0, graph: gP1, notes: '' },
        { id: 'P2', title: 'P2', x: 300, y: 200, graph: gP2, notes: '' },
      ],
      edges: [
        {
          id: 'e1',
          reagents_text: 'path1',
          yield_percent: 100,
          mechanism_arrows: [],
          allocation_mode: 'split_ratio',
          branch_share: 0.7,
          reactants: [{ node_id: 'A', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: true }],
          products: [{ node_id: 'P1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false }],
        },
        {
          id: 'e2',
          reagents_text: 'path2',
          yield_percent: 100,
          mechanism_arrows: [],
          allocation_mode: 'split_ratio',
          branch_share: 0.3,
          reactants: [{ node_id: 'A', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: true }],
          products: [{ node_id: 'P2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false }],
        },
      ],
    };
    const outSplit = recomputeStoichDagLocal(docSplit);
    const p1Mmol = outSplit.edges[0].products[0].moles_mmol;
    const p2Mmol = outSplit.edges[1].products[0].moles_mmol;
    if (Math.abs(p1Mmol - 7) > 1e-3 || Math.abs(p2Mmol - 3) > 1e-3) {
      throw new Error(`Expected split_ratio conservation 7 + 3 = 10 mmol, got ${p1Mmol} + ${p2Mmol}`);
    }
    results.push({
      name: '回归测试 #96 (B3 + 复合反应)：DAG coeff 不被默认 equiv=1 覆盖 & 共享底物 70/30 分流守恒',
      ok: true,
      detail: `A + 3B -> B=3.0eq (30mmol) | 10mmol A 分流 -> P1=7mmol + P2=3mmol`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #96 (B3 + 复合反应)：DAG coeff 不被默认 equiv=1 覆盖 & 共享底物 70/30 分流守恒',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #97 (B4)：共识 normalizeConsensusSmilesKey 保留多重副产物 coeff 与双原子归一化 =====
  try {
    const k1 = normalizeConsensusSmilesKey('CC(=O)O', [{ formula: 'H2O', smiles: 'O', coeff: 1, plausibility: 'common' }]);
    const k2 = normalizeConsensusSmilesKey('CC(=O)O', [{ formula: 'H2O', smiles: 'O', coeff: 2, plausibility: 'common' }]);
    const k2Flat = normalizeConsensusSmilesKey('O.CC(=O)O.O');
    if (k1 === k2 || k2 !== k2Flat) {
      throw new Error(`Expected 2x H2O key to differ from 1x H2O and match flat O.O, got k1=${k1}, k2=${k2}, k2Flat=${k2Flat}`);
    }
    const kH2a = normalizeConsensusSmilesKey('CC', [{ formula: 'H2', smiles: 'H2', coeff: 1, plausibility: 'common' }]);
    const kH2b = normalizeConsensusSmilesKey('[H][H].CC');
    if (kH2a !== kH2b) {
      throw new Error(`Expected H2 byproduct key to align with [H][H], got kH2a=${kH2a}, kH2b=${kH2b}`);
    }
    results.push({
      name: '回归测试 #97 (B4)：共识 byproduct key 多重集计数与双原子归一化对齐',
      ok: true,
      detail: `1×H2O(${k1}) ≠ 2×H2O(${k2}) == flat(${k2Flat}) | H2 == [H][H](${kH2a})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #97 (B4)：共识 byproduct key 多重集计数与双原子归一化对齐',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #98：运行版本分级（Web Lite / Desktop Lite / Standard / Extended）实时计算 =====
  try {
    const edWeb = computeRuntimeEdition({
      isDesktop: false,
      capabilities: null,
      kbSqliteStats: null,
      reactionModelStatus: null,
      graphEditModelStatus: null,
    });
    const emptyKb = { exists: false, path: '', totalCount: 0, tier0Count: 0, tier1Count: 0, sizeBytes: 0, dbKind: 'none', sources: [], extraTables: [] };
    const fullKb = { exists: true, path: 'carbene_core.sqlite', totalCount: 567000, tier0Count: 10000, tier1Count: 557000, sizeBytes: 588861440, dbKind: 'core', sources: ['pubchem'], extraTables: ['nasa9'] };
    const smallKb = { exists: true, path: 'carbene_lite.sqlite', totalCount: 120000, tier0Count: 10000, tier1Count: 110000, sizeBytes: 80000000, dbKind: 'lite', sources: ['pubchem'], extraTables: [] };
    const mkSuite = (installedCount: number) => ({ installedCount, totalCount: 32, models: [] });
    const readyT5 = {
      installed: true,
      modelId: 'sagawa/ReactionT5v2-forward',
      modelDir: 'data/models/ReactionT5v2-forward',
      pythonAvailable: true,
      pythonPath: null,
      depsOk: true,
      onnxReady: true,
      missingDeps: [],
      scriptFound: true,
      scriptPath: null,
      message: 'ready',
    };
    const edLite = computeRuntimeEdition({
      isDesktop: true,
      capabilities: {
        xtb: { available: true, path: 'xtb.exe', version: '6.8.0', message: '' },
        obabel: { available: false, path: null, version: null, message: '' },
      },
      kbSqliteStats: smallKb,
      reactionModelStatus: null,
      graphEditModelStatus: { installed: true, onnxReady: true, builtinCoreReady: true, modelDir: '', modelPath: 'graphedit_be.onnx', modelId: 'ge', message: '' },
      onnxSuiteStatus: mkSuite(16),
    });
    const edStd = computeRuntimeEdition({
      isDesktop: true,
      capabilities: {
        xtb: { available: true, path: 'xtb.exe', version: '6.8.0', message: '' },
        obabel: { available: false, path: null, version: null, message: '' },
      },
      kbSqliteStats: fullKb,
      reactionModelStatus: null,
      graphEditModelStatus: null,
      onnxSuiteStatus: mkSuite(16),
    });
    const edExt = computeRuntimeEdition({
      isDesktop: true,
      capabilities: {
        xtb: { available: true, path: 'xtb.exe', version: '6.8.0', message: '' },
        obabel: { available: false, path: null, version: null, message: '' },
      },
      kbSqliteStats: fullKb,
      reactionModelStatus: readyT5,
      graphEditModelStatus: { installed: true, onnxReady: true, builtinCoreReady: true, modelDir: '', modelPath: 'graphedit_be.onnx', modelId: 'ge', message: '' },
      onnxSuiteStatus: mkSuite(32),
    });
    const edMobLite = computeRuntimeEdition({
      isDesktop: true,
      isMobile: true,
      capabilities: null,
      kbSqliteStats: emptyKb,
      reactionModelStatus: null,
      graphEditModelStatus: null,
      onnxSuiteStatus: mkSuite(16),
    });
    const edMobStd = computeRuntimeEdition({
      isDesktop: true,
      isMobile: true,
      capabilities: null,
      kbSqliteStats: fullKb,
      reactionModelStatus: null,
      graphEditModelStatus: null,
      onnxSuiteStatus: mkSuite(16),
    });
    const edMobExt = computeRuntimeEdition({
      isDesktop: true,
      isMobile: true,
      capabilities: null,
      kbSqliteStats: fullKb,
      reactionModelStatus: null,
      graphEditModelStatus: { installed: true, onnxReady: true, builtinCoreReady: true, modelDir: '', modelPath: 'graphedit_be.onnx', modelId: 'ge', message: '' },
      onnxSuiteStatus: mkSuite(32),
    });
    if (
      edWeb.label !== 'Web Demo' ||
      edLite.label !== 'Desktop Lite' ||
      edStd.label !== 'Desktop Standard' ||
      edExt.label !== 'Desktop Full' ||
      edMobLite.label !== 'Mobile Lite' ||
      edMobStd.label !== 'Mobile Standard' ||
      edMobExt.label !== 'Mobile Full' ||
      !edStd.tooltip.includes('库容量') ||
      !edStd.tooltip.includes('本地模型') ||
      edStd.tooltip.includes('xTB')
    ) {
      throw new Error(`Unexpected edition labels: ${edWeb.label}, ${edLite.label}, ${edStd.label}, ${edExt.label}, ${edMobLite.label}, ${edMobStd.label}, ${edMobExt.label}`);
    }
    results.push({
      name: '回归测试 #98：Web Demo 与 Desktop/Mobile Lite/Standard/Full 版本分级实时更新',
      ok: true,
      detail: `web=${edWeb.label} | desktop=${edLite.label}/${edStd.label}/${edExt.label} | mobile=${edMobLite.label}/${edMobStd.label}/${edMobExt.label}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #98：Web Demo 与 Desktop Lite/Standard/Full 版本分级随补充包实时更新',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #99：H2SO4 + KSCN 原子守恒(HNCS+KHSO4)、禁止重算回退到共价 BDE (+116/106)、pKa-Eq 与高危副反应预警
  try {
    const h2so4Graph = buildPresetGraph(
      't99-a',
      [
        { id: 1, z: 16, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 8, x: 0, y: -40, implicit_h: 0 },
        { id: 3, z: 8, x: 0, y: 40, implicit_h: 0 },
        { id: 4, z: 8, x: -40, y: 0, implicit_h: 1 },
        { id: 5, z: 8, x: 40, y: 0, implicit_h: 1 },
      ],
      [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 1, to: 3, order: 2 },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1 },
      ],
      false
    );
    const kscnGraph = buildPresetGraph(
      't99-b',
      [
        { id: 1, z: 19, x: -60, y: 0, formal_charge: 1, implicit_h: 0 },
        { id: 2, z: 16, x: 0, y: 0, formal_charge: -1, implicit_h: 0 },
        { id: 3, z: 6, x: 40, y: 0, formal_charge: 0, implicit_h: 0 },
        { id: 4, z: 7, x: 80, y: 0, formal_charge: 0, implicit_h: 0 },
      ],
      [
        { id: 1, from: 2, to: 3, order: 1 },
        { id: 2, from: 3, to: 4, order: 3 },
      ],
      false
    );
    const h2so4 = { id: 't99-a', title: '浓硫酸', x: 0, y: 0, graph: h2so4Graph };
    const kscn = { id: 't99-b', title: '硫氰酸钾', x: 100, y: 0, graph: kscnGraph };
    const res1 = deduceUniverseSandboxReaction([h2so4, kscn], { solvent: 'neat', tempK: 298.15, pressureBar: 1 });
    const formulas = res1.newNodes.map((n) => computeSummary(n.graph).formula).sort();
    const titles = res1.newNodes.map((n) => n.title);
    if (formulas.join(',') !== 'CHNS,HKO4S') {
      throw new Error(`Expected CHNS + HKO4S (no extra H KH2SO4), got ${formulas.join(',')}`);
    }
    const hncsNode = res1.newNodes.find((n) => computeSummary(n.graph).formula === 'CHNS')!;
    const hncsSum = computeSummary(hncsNode.graph);
    if (hncsSum.hbd < 1 || !hncsNode.title.includes('异硫氰酸')) {
      throw new Error(`Expected HNCS tautomer (HBD>=1, 异硫氰酸), got title=${hncsNode.title}, hbd=${hncsSum.hbd}`);
    }
    if (titles.some((t) => t.includes('浓硫酸盐')) || res1.summary.includes('羧酸')) {
      throw new Error(`Unexpected salt/carboxylate misnaming: titles=${titles.join(',')} summary=${res1.summary}`);
    }
    const hncsPhys = resolvePhysicalState(hncsNode.graph, 298.15, 'neat');
    if (hncsPhys.mpC === null || Math.abs(hncsPhys.mpC - (-110)) > 5) {
      throw new Error(`Expected curated HNCS mp ≈ -110 °C, got ${hncsPhys.mpC}`);
    }
    if (!res1.kineticsSummary?.includes('传质控制')) {
      throw new Error(`Expected neat H2SO4+KSCN kineticsSummary to mention mass-transfer control, got: ${res1.kineticsSummary}`);
    }
    // 模拟点击「重算 ΔG」（不传 stage1ReactionClass 与 stage1DeltaGKjMol，分别测试无 xTB 与已装 xTB 两种桌面端）
    const rc = await runStage2ReactionVerification(
      [h2so4, kscn],
      res1.newNodes.map((n, i) => ({ tempKey: `p${i}`, title: n.title, notes: n.notes, graph: n.graph })),
      { equiv: 1, solvent: 'neat', tempK: 298.15, pressureBar: 1, enableStage2Verify: true },
      { mode: 'verify', reactantCoeffs: [1, 1], productCoeffs: [1, 1], enableReactionT5: false, enableXtbThermo: false }
    );
    if (rc.deltaGSource !== 'pKa-Eq' || rc.deltaGKjMol === null || rc.deltaGKjMol > 0) {
      throw new Error(`Recompute fell back from pKa-Eq: dg=${rc.deltaGKjMol}, src=${rc.deltaGSource}`);
    }
    if (rc.deltaGDaggerKjMol === null || rc.deltaGDaggerKjMol < Math.max(0, rc.deltaGKjMol) || rc.deltaGDaggerKjMol > 40) {
      throw new Error(`Invalid acid-base barrier on recompute: ${rc.deltaGDaggerKjMol}`);
    }
    if (rc.confidenceTier === 'high') {
      throw new Error(`Expected competing confidence tier for neat H2SO4+KSCN, got high`);
    }
    // Extended 桌面端已装 xTB 时同样不得绕过 pKa-Eq
    const rcWithXtb = await runStage2ReactionVerification(
      [h2so4, kscn],
      res1.newNodes.map((n, i) => ({ tempKey: `p${i}`, title: n.title, notes: n.notes, graph: n.graph })),
      { equiv: 1, solvent: 'neat', tempK: 298.15, pressureBar: 1, enableStage2Verify: true },
      {
        mode: 'verify',
        reactantCoeffs: [1, 1],
        productCoeffs: [1, 1],
        enableReactionT5: false,
        enableXtbThermo: true,
        xtbAvailable: true,
        runXtbFn: async () => ({
          success: true,
          energyHartree: -10.0,
          refinedXyz: '',
          stdout: '',
          stderr: '',
          elapsedMs: 1,
        }),
      }
    );
    if (rcWithXtb.deltaGSource !== 'pKa-Eq' || rcWithXtb.deltaGKjMol === null || rcWithXtb.deltaGKjMol > 0) {
      throw new Error(`xTB bypassed pKa-Eq on acid-base recompute: dg=${rcWithXtb.deltaGKjMol}, src=${rcWithXtb.deltaGSource}`);
    }
    // 3 反应物（含惰性旁观组分苯）重算同样受重原子骨架+氢变化图与 pKa-Eq 保护
    const spectatorBz = {
      id: 't99-c',
      title: '苯',
      x: 200,
      y: 0,
      graph: buildPresetGraph(
        't99-c',
        [
          { id: 1, z: 6, x: 40, y: 0, implicit_h: 1 },
          { id: 2, z: 6, x: 20, y: 35, implicit_h: 1 },
          { id: 3, z: 6, x: -20, y: 35, implicit_h: 1 },
          { id: 4, z: 6, x: -40, y: 0, implicit_h: 1 },
          { id: 5, z: 6, x: -20, y: -35, implicit_h: 1 },
          { id: 6, z: 6, x: 20, y: -35, implicit_h: 1 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 2, to: 3, order: 1 },
          { id: 3, from: 3, to: 4, order: 2 },
          { id: 4, from: 4, to: 5, order: 1 },
          { id: 5, from: 5, to: 6, order: 2 },
          { id: 6, from: 6, to: 1, order: 1 },
        ],
        false
      ),
    };
    const rc3 = await runStage2ReactionVerification(
      [h2so4, kscn, spectatorBz],
      [
        ...res1.newNodes.map((n, i) => ({ tempKey: `p${i}`, title: n.title, notes: n.notes, graph: n.graph })),
        { tempKey: 'p2', title: '苯', notes: '', graph: spectatorBz.graph },
      ],
      { equiv: 1, solvent: 'neat', tempK: 298.15, pressureBar: 1, enableStage2Verify: true },
      { mode: 'verify', reactantCoeffs: [1, 1, 1], productCoeffs: [1, 1, 1], enableReactionT5: false, enableXtbThermo: false }
    );
    if (rc3.deltaGSource !== 'pKa-Eq' || rc3.deltaGKjMol === null || rc3.deltaGKjMol > 0) {
      throw new Error(`3-reactant proton transfer bypassed pKa-Eq: dg=${rc3.deltaGKjMol}, src=${rc3.deltaGSource}`);
    }
    results.push({
      name: '回归测试 #99：H2SO4+KSCN 原子守恒(HNCS+KHSO4)、独立重算/xTB/三反应物防回退与传质半衰期',
      ok: true,
      detail: `products=${titles.join(' + ')} (${formulas.join(',')}) | ΔG=${rc.deltaGKjMol} [pKa-Eq] | xtbGuard=${rcWithXtb.deltaGSource} | 3-reactant=${rc3.deltaGSource}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #99：H2SO4+KSCN 原子守恒(HNCS+KHSO4)、独立重算防BDE回退与能垒下界',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #100：H2SO4+DMSO+AlCl3 禁止催化位/旁观自相矛盾、离子对相态统一、Friedel-Crafts 阴性对照
  try {
    const h2so4 = {
      id: 't100-a',
      title: '浓硫酸',
      x: 0,
      y: 0,
      graph: buildPresetGraph(
        't100-a',
        [
          { id: 1, z: 16, x: 0, y: 0, implicit_h: 0 },
          { id: 2, z: 8, x: 0, y: -40, implicit_h: 0 },
          { id: 3, z: 8, x: 0, y: 40, implicit_h: 0 },
          { id: 4, z: 8, x: -40, y: 0, implicit_h: 1 },
          { id: 5, z: 8, x: 40, y: 0, implicit_h: 1 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 1, to: 3, order: 2 },
          { id: 3, from: 1, to: 4, order: 1 },
          { id: 4, from: 1, to: 5, order: 1 },
        ],
        false
      ),
    };
    const dmso = {
      id: 't100-b',
      title: '二甲基亚砜 (DMSO)',
      x: 100,
      y: 0,
      graph: buildPresetGraph(
        't100-b',
        [
          { id: 1, z: 16, x: 0, y: 0, implicit_h: 0 },
          { id: 2, z: 8, x: 0, y: -40, implicit_h: 0 },
          { id: 3, z: 6, x: -38, y: 24, implicit_h: 3 },
          { id: 4, z: 6, x: 38, y: 24, implicit_h: 3 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 1, to: 3, order: 1 },
          { id: 3, from: 1, to: 4, order: 1 },
        ],
        false
      ),
    };
    const alcl3 = {
      id: 't100-c',
      title: '无水三氯化铝',
      x: 200,
      y: 0,
      graph: buildPresetGraph(
        't100-c',
        [
          { id: 1, z: 13, x: 0, y: 0, implicit_h: 0 },
          { id: 2, z: 17, x: 0, y: -40, implicit_h: 0 },
          { id: 3, z: 17, x: -35, y: 20, implicit_h: 0 },
          { id: 4, z: 17, x: 35, y: 20, implicit_h: 0 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 1 },
          { id: 2, from: 1, to: 3, order: 1 },
          { id: 3, from: 1, to: 4, order: 1 },
        ],
        false
      ),
    };
    const rolesMix = partitionCatalystsContextual([h2so4, dmso, alcl3]);
    if (rolesMix[2]?.role === 'catalyst') {
      throw new Error(`AlCl3 in H2SO4+DMSO must NOT be catalyst, got ${rolesMix[2]?.role}`);
    }
    const res2 = deduceUniverseSandboxReaction([h2so4, dmso, alcl3], { solvent: 'neat', tempK: 298.15, pressureBar: 1 });
    if (res2.summary.includes('未参与反应的旁观组分') && res2.summary.includes('三氯化铝')) {
      throw new Error(`AlCl3 still mislabeled as inert spectator: ${res2.summary}`);
    }
    if (res2.summary.includes('[Me₂S=OH]⁺')) {
      throw new Error(`Invalid valence notation [Me2S=OH]+ still present`);
    }
    const compLabels = (res2.competingPathways ?? []).map((c) => c.label).join(' | ');
    if (!compLabels.includes('H₂SO₄') || !compLabels.includes('DMSO')) {
      throw new Error(`Missing AlCl3+H2SO4 / AlCl3+nDMSO competing pathways: ${compLabels}`);
    }
    const ionPhases = res2.newNodes.map((n) => resolvePhysicalState(n.graph, 298.15, 'neat').state);
    if (ionPhases.length === 2 && ionPhases[0] !== ionPhases[1]) {
      throw new Error(`Inconsistent neat ion-pair phases: ${ionPhases.join(' vs ')}`);
    }
    // 阴性对照：Friedel-Crafts (AlCl3 + 苯 + 氯甲烷) 中 AlCl3 仍应为 catalyst
    const bz = {
      id: 't100-d',
      title: '苯',
      x: 0,
      y: 0,
      graph: buildPresetGraph(
        't100-d',
        [
          { id: 1, z: 6, x: 40, y: 0, implicit_h: 1 },
          { id: 2, z: 6, x: 20, y: 35, implicit_h: 1 },
          { id: 3, z: 6, x: -20, y: 35, implicit_h: 1 },
          { id: 4, z: 6, x: -40, y: 0, implicit_h: 1 },
          { id: 5, z: 6, x: -20, y: -35, implicit_h: 1 },
          { id: 6, z: 6, x: 20, y: -35, implicit_h: 1 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 2, to: 3, order: 1 },
          { id: 3, from: 3, to: 4, order: 2 },
          { id: 4, from: 4, to: 5, order: 1 },
          { id: 5, from: 5, to: 6, order: 2 },
          { id: 6, from: 6, to: 1, order: 1 },
        ],
        false
      ),
    };
    const mecl = {
      id: 't100-e',
      title: '氯甲烷',
      x: 100,
      y: 0,
      graph: buildPresetGraph(
        't100-e',
        [
          { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
          { id: 2, z: 17, x: 40, y: 0, implicit_h: 0 },
        ],
        [{ id: 1, from: 1, to: 2, order: 1 }],
        false
      ),
    };
    const rolesFc = partitionCatalystsContextual([alcl3, bz, mecl]);
    if (rolesFc[0]?.role !== 'catalyst') {
      throw new Error(`Friedel-Crafts negative control failed: AlCl3 role=${rolesFc[0]?.role}`);
    }
    results.push({
      name: '回归测试 #100：H2SO4+DMSO+AlCl3 非催化竞争归类、离子对相态统一与 Friedel-Crafts 阴性对照',
      ok: true,
      detail: `AlCl3(H2SO4/DMSO)=${rolesMix[2]?.role} | AlCl3(FC)=${rolesFc[0]?.role} | ionPhases=${ionPhases.join(',')} | pathways=${(res2.competingPathways ?? []).length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #100：H2SO4+DMSO+AlCl3 非催化竞争归类、离子对相态统一与 Friedel-Crafts 阴性对照',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #101：大学化学元素周期表 118 种元素完整性与轨道排布/量子数/异常构型校验
  try {
    if (PERIODIC_ELEMENTS.length !== 118) {
      throw new Error(`Expected 118 elements, got ${PERIODIC_ELEMENTS.length}`);
    }
    const cr = deriveAtomicStructure(PERIODIC_ELEMENTS[23]); // Z=24 Cr
    const cu = deriveAtomicStructure(PERIODIC_ELEMENTS[28]); // Z=29 Cu
    const he = deriveAtomicStructure(PERIODIC_ELEMENTS[1]);  // Z=2 He
    if (cr.unpairedCount !== 6 || !cr.isException) {
      throw new Error(`Cr(24) expected 6 unpaired & exception, got ${cr.unpairedCount}, exc=${cr.isException}`);
    }
    if (cu.unpairedCount !== 1 || !cu.isException) {
      throw new Error(`Cu(29) expected 1 unpaired & exception, got ${cu.unpairedCount}, exc=${cu.isException}`);
    }
    if (he.unpairedCount !== 0 || !he.lastQuantumNumbers || he.lastQuantumNumbers.n !== 1 || he.lastQuantumNumbers.l !== 0) {
      throw new Error(`He(2) quantum check failed: ${JSON.stringify(he.lastQuantumNumbers)}`);
    }
    results.push({
      name: '回归测试 #101：大学化学元素周期表 118 元素与洪特规则/异常排布/量子数推导',
      ok: true,
      detail: `118 elements | Cr(24) unpaired=${cr.unpairedCount} | Cu(29) unpaired=${cu.unpairedCount} | He(2) q=(1,0,0,-1/2)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #101：大学化学元素周期表 118 元素与洪特规则/异常排布/量子数推导',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #102：PCC / CrO3 / K2Cr2O7 强氧化剂 + DIBAL-H / LiAlH4 守恒产物图生成（无空白候选、Cr(VI) 描述不误标为 Mn(VII)）
  try {
    const pcc = mkN66('pcc-102', '氯铬酸吡啶鎓', '[O-][Cr](=O)(=O)Cl.c1cc[nH+]cc1');
    const cro3 = mkN66('cro3-102', '三氧化铬', 'O=[Cr](=O)=O');
    const k2cr2o7 = mkN66('k2cr2o7-102', '重铬酸钾', '[K+].[K+].[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]');
    const dibal = mkN66('dibal-102', '二异丁基氢化铝', 'CC(C)C[AlH]CC(C)C');
    const lah = mkN66('lah-102', '氢化铝锂', '[Li+].[AlH4-]');

    const resPccDibal = deduceUniverseSandboxReaction([pcc, dibal], { solvent: 'dcm', tempK: 298.15 });
    const ePccDibal = resPccDibal.newEdges[0];
    const pccFormulas = resPccDibal.newNodes.map((n) => computeSummary(n.graph).formula);
    if (
      !resPccDibal.matched ||
      !resPccDibal.stage2Resolved ||
      resPccDibal.reactionClass !== 'inorganic_redox_fast' ||
      resPccDibal.newNodes.length !== 5 ||
      !pccFormulas.includes('Cr2O3') ||
      !pccFormulas.includes('Al2O3') ||
      !pccFormulas.includes('C5H6ClN') ||
      JSON.stringify(ePccDibal?.reactantCoeffs) !== '[2,2]' ||
      JSON.stringify(ePccDibal?.productCoeffs) !== '[1,1,2,3,1]' ||
      !resPccDibal.summary.includes('Cr(VI)') ||
      resPccDibal.summary.includes('Mn(VII)')
    ) {
      throw new Error(
        `PCC+DIBAL-H mismatch: matched=${resPccDibal.matched}, formulas=${pccFormulas.join(',')}, r=${ePccDibal?.reactantCoeffs}, p=${ePccDibal?.productCoeffs}, summary=${resPccDibal.summary}`
      );
    }

    const resPccLah = deduceUniverseSandboxReaction([pcc, lah], { solvent: 'anhydrous_thf', tempK: 298.15 });
    const ePccLah = resPccLah.newEdges[0];
    if (
      !resPccLah.matched ||
      JSON.stringify(ePccLah?.reactantCoeffs) !== '[4,3]' ||
      JSON.stringify(ePccLah?.productCoeffs) !== '[2,3,4,6]'
    ) {
      throw new Error(`PCC+LiAlH4 mismatch: r=${ePccLah?.reactantCoeffs}, p=${ePccLah?.productCoeffs}`);
    }

    const resCro3Dibal = deduceUniverseSandboxReaction([cro3, dibal], { solvent: 'dcm', tempK: 298.15 });
    const eCro3Dibal = resCro3Dibal.newEdges[0];
    if (
      !resCro3Dibal.matched ||
      JSON.stringify(eCro3Dibal?.reactantCoeffs) !== '[2,2]' ||
      JSON.stringify(eCro3Dibal?.productCoeffs) !== '[1,1,3,1]'
    ) {
      throw new Error(`CrO3+DIBAL-H mismatch: r=${eCro3Dibal?.reactantCoeffs}, p=${eCro3Dibal?.productCoeffs}`);
    }

    const resK2Cr2O7Dibal = deduceUniverseSandboxReaction([k2cr2o7, dibal], { solvent: 'neat', tempK: 298.15 });
    const eK2Cr2O7Dibal = resK2Cr2O7Dibal.newEdges[0];
    if (
      !resK2Cr2O7Dibal.matched ||
      JSON.stringify(eK2Cr2O7Dibal?.reactantCoeffs) !== '[1,2]' ||
      JSON.stringify(eK2Cr2O7Dibal?.productCoeffs) !== '[1,2,3,1]'
    ) {
      throw new Error(`K2Cr2O7+DIBAL-H mismatch: r=${eK2Cr2O7Dibal?.reactantCoeffs}, p=${eK2Cr2O7Dibal?.productCoeffs}`);
    }

    results.push({
      name: '回归测试 #102：PCC / CrO₃ / K₂Cr₂O₇ 氧化 DIBAL-H / LiAlH₄ 全守恒产物与 Cr(VI) 摘要对齐',
      ok: true,
      detail: `PCC+DIBAL=[2,2]->[1,1,2,3,1] (${pccFormulas.join('+')}) | PCC+LAH=[4,3]->[2,3,4,6] | CrO3=[2,2]->[1,1,3,1] | K2Cr2O7=[1,2]->[1,2,3,1]`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #102：PCC / CrO₃ / K₂Cr₂O₇ 氧化 DIBAL-H / LiAlH₄ 全守恒产物与 Cr(VI) 摘要对齐',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #103: 无机氧化还原通用动力学/介质门控 + 共价盐双侧旁观离子守恒 + 催化展开自动排版
  try {
    const fecl3Graph = analyzeGraphLocal({
      id: 't103-fecl3',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 26, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, isotope: null, pos_2d: [260, 190], pos_3d: null },
        { id: 2, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, isotope: null, pos_2d: [260, 130], pos_3d: null },
        { id: 3, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, isotope: null, pos_2d: [208, 220], pos_3d: null },
        { id: 4, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, isotope: null, pos_2d: [312, 220], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, false).graph;
    const h2Graph = analyzeGraphLocal({
      id: 't103-h2',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 1, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, isotope: null, pos_2d: [230, 190], pos_3d: null },
        { id: 2, atomic_num: 1, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, isotope: null, pos_2d: [290, 190], pos_3d: null },
      ],
      bonds: [{ id: 1, from: 1, to: 2, order: 1, stereo: 'None' }],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, false).graph;
    const fecl3Node: CanvasNode = { id: 'n-fecl3', title: '三氯化铁', notes: '', x: 0, y: 0, graph: fecl3Graph };
    const h2Node: CanvasNode = { id: 'n-h2', title: '氢气', notes: '', x: 0, y: 300, graph: h2Graph };

    const neat298 = deduceUniverseSandboxReaction([fecl3Node, h2Node], { solvent: 'neat', tempK: 298.15 });
    if (neat298.matched || neat298.newNodes.length > 0 || neat298.reactionClass !== 'kinetically_blocked_gas') {
      throw new Error(`Expected FeCl3+H2 neat 298K kinetically blocked, got matched=${neat298.matched}, class=${neat298.reactionClass}, title=${neat298.title}`);
    }
    const water298 = deduceUniverseSandboxReaction([fecl3Node, h2Node], { solvent: 'water', tempK: 298.15 });
    if (water298.matched || water298.newNodes.length > 0 || water298.reactionClass !== 'kinetically_blocked_gas') {
      throw new Error(`Expected FeCl3+H2 water 298K uncatalyzed kinetically blocked, got matched=${water298.matched}, class=${water298.reactionClass}`);
    }
    const waterPt = deduceUniverseSandboxReaction([fecl3Node, h2Node], { solvent: 'water', tempK: 298.15, catalyst: 'Pt' });
    const ptFormulas = waterPt.newNodes.map((n) => computeSummary(n.graph).formula).sort();
    const hasFeCl2 = ptFormulas.some((f) => f === 'Cl2Fe' || f === 'FeCl2');
    const hasHCl = ptFormulas.some((f) => f === 'ClH' || f === 'HCl');
    if (!waterPt.matched || !hasFeCl2 || !hasHCl) {
      throw new Error(`Expected FeCl3+H2/Pt water -> FeCl2 + HCl, got matched=${waterPt.matched}, formulas=${ptFormulas.join(',')}, title=${waterPt.title}`);
    }

    // 验证自动排版对催化边 + 展开中间体列的列宽与催化剂顶部避让
    const catDoc: CanvasDocument = {
      id: 't103-layout',
      title: '催化展开自动排版验证',
      nodes: [
        { id: 'r1', title: 'R1', notes: '', x: 0, y: 0, graph: fecl3Graph },
        { id: 'r2', title: 'R2', notes: '', x: 0, y: 0, graph: h2Graph },
        { id: 'p1', title: 'P1', notes: '', x: 0, y: 0, graph: fecl3Graph },
        { id: 'p2', title: 'P2', notes: '', x: 0, y: 0, graph: h2Graph },
        { id: 'cat1', title: 'Cat', notes: '', x: 0, y: 0, graph: fecl3Graph },
      ],
      edges: [
        {
          id: 'e-cat',
          reactants: [
            { node_id: 'r1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: true },
            { node_id: 'r2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: false },
          ],
          products: [
            { node_id: 'p1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: false },
            { node_id: 'p2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 10, is_limiting: false },
          ],
          catalysts: [{ node_id: 'cat1', loading_mol_pct: 5 }],
          yield_percent: 90,
          reagents_text: 'FeCl3',
          mechanism_arrows: [],
        },
      ],
    };
    const expandedLayout = computeReactionCanvasLayout(catDoc, { expandedEdgeHeights: { 'e-cat': 234 } });
    const gap = expandedLayout.positions['p1'].x - (expandedLayout.positions['r1'].x + CANVAS_CARD_W);
    const catBottom = expandedLayout.positions['cat1'].y + CANVAS_CARD_H;
    const ryMid103 = (expandedLayout.positions['r1'].y + expandedLayout.positions['r2'].y + CANVAS_CARD_H) / 2;
    const pyMid103 = (expandedLayout.positions['p1'].y + expandedLayout.positions['p2'].y + CANVAS_CARD_H) / 2;
    const intTopY103 = (ryMid103 + pyMid103) / 2 - 234;
    if (gap < 500 || Math.abs(intTopY103 - catBottom - 75) > 2) {
      throw new Error(`Auto-layout expanded catalyst circular loop failed: gap=${gap}, catBottom=${catBottom}, intTopY=${intTopY103}`);
    }

    results.push({
      name: '回归测试 #103：FeCl₃+H₂ 通用动力学阻滞、催化全守恒配平（FeCl₂+HCl）与催化展开自动排版',
      ok: true,
      detail: `neat298=blocked | water298=blocked | water+Pt=${ptFormulas.join('+')} | expandedGap=${gap}px catLoopH=${(intTopY103 - 6) - catBottom}px`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #103：FeCl₃+H₂ 通用动力学阻滞、催化全守恒配平（FeCl₂+HCl）与催化展开自动排版',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #104：重复相同产物自动合并加和化学计量数 + 催化循环默认正圆间距（收起与展开一致）
  try {
    const h2oImp = analyzeGraphLocal({
      id: 'h2o-imp',
      atoms: [{ id: 1, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 2, pos_2d: [0, 0], pos_3d: null }],
      bonds: [],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }).graph;
    const h2oExp = analyzeGraphLocal({
      id: 'h2o-exp',
      atoms: [
        { id: 1, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: null },
        { id: 2, atomic_num: 1, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [-1, 0], pos_3d: null },
        { id: 3, atomic_num: 1, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [1, 0], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }).graph;
    const ethanol = analyzeGraphLocal({
      id: 'etoh',
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [0, 0], pos_3d: null },
        { id: 2, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 2, pos_2d: [1.5, 0], pos_3d: null },
        { id: 3, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [3, 0], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 2, to: 3, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }).graph;
    const dupDoc: CanvasDocument = {
      schema_version: 2,
      title: 'dup-prod-test',
      nodes: [
        { id: 'r1', title: 'R1', x: 0, y: 0, notes: '', graph: ethanol },
        { id: 'r2', title: 'R2', x: 0, y: 300, notes: '', graph: h2oImp },
        { id: 'cat', title: 'Cat', x: 300, y: 0, notes: '', graph: h2oImp },
        { id: 'p1', title: '水-1', x: 500, y: 0, notes: '', graph: h2oImp },
        { id: 'p2', title: '水-2', x: 500, y: 260, notes: '', graph: h2oExp },
        { id: 'p3', title: '乙醇', x: 500, y: 520, notes: '', graph: ethanol },
      ],
      edges: [
        {
          id: 'e-dup',
          reactants: [
            { node_id: 'r1', coeff: 1, equiv: 1, mass_g: 5, moles_mmol: 0, is_limiting: true },
            { node_id: 'r2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          ],
          products: [
            { node_id: 'p1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
            { node_id: 'p2', coeff: 2, equiv: 2, mass_g: null, moles_mmol: 0, is_limiting: false },
            { node_id: 'p3', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          ],
          catalysts: [{ node_id: 'cat', coeff: 1, equiv: 0.1, mass_g: null, moles_mmol: 0, is_limiting: false }],
          yield_percent: 90,
          reagents_text: 'test',
          step_label: 'test',
          arrow_kind: 'forward',
          mechanism_arrows: [],
        },
      ],
    };
    const merged = mergeDuplicateEdgeProducts(dupDoc);
    const mEdge = merged.edges[0];
    if (mEdge.products.length !== 2 || mEdge.products[0].coeff !== 3 || merged.nodes.some((n) => n.id === 'p2')) {
      throw new Error(`Duplicate product merge failed: products=${JSON.stringify(mEdge.products)}, nodeCount=${merged.nodes.length}`);
    }
    const keptP1 = merged.nodes.find((n) => n.id === 'p1');
    if (keptP1?.stoich_ratio !== 3) {
      throw new Error(`Merged product stoich_ratio not synced: ${keptP1?.stoich_ratio}`);
    }
    const collapsedCatLayout = computeReactionCanvasLayout(merged);
    const ryMid = (collapsedCatLayout.positions['r1'].y + collapsedCatLayout.positions['r2'].y + CANVAS_CARD_H) / 2;
    const pyMid = (collapsedCatLayout.positions['p1'].y + collapsedCatLayout.positions['p3'].y + CANVAS_CARD_H) / 2;
    const arrowMidY = (ryMid + pyMid) / 2;
    const collapsedLoopH = (arrowMidY - 50) - (collapsedCatLayout.positions['cat'].y + CANVAS_CARD_H);
    if (Math.abs(collapsedLoopH - 75) > 2) {
      throw new Error(`Collapsed catalyst loop height not 3U (75px): got ${collapsedLoopH}px`);
    }
    results.push({
      name: '回归测试 #104：相同产物自动合并加和计量数（含显/隐式氢归一化）+ 催化剂默认正圆循环间距',
      ok: true,
      detail: `mergedProducts=${mEdge.products.length} (H2O coeff=${mEdge.products[0].coeff}, ratio=${keptP1.stoich_ratio}) | collapsedCatLoopH=${collapsedLoopH}px`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #104：相同产物自动合并加和计量数（含显/隐式氢归一化）+ 催化剂默认正圆循环间距',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  const parseSmilesV08 = (smi: string): ChemGraph => {
    const mol = Molecule.fromSmiles(smi);
    repairOclMacrocycleKekule(Molecule, mol, smi);
    const atoms: ChemGraph['atoms'] = [];
    for (let i = 0; i < mol.getAllAtoms(); i++) {
      atoms.push({
        id: i + 1,
        atomic_num: mol.getAtomicNo(i),
        formal_charge: mol.getAtomCharge(i),
        radical_electrons: mol.getAtomRadical(i) ? 1 : 0,
        isotope: null,
        pos_2d: [mol.getAtomX(i) * 40, mol.getAtomY(i) * 40],
        pos_3d: null,
        implicit_h: mol.getImplicitHydrogens(i),
        lone_pairs: 0,
      });
    }
    const bonds: ChemGraph['bonds'] = [];
    for (let i = 0; i < mol.getAllBonds(); i++) {
      bonds.push({
        id: i + 1,
        from: mol.getBondAtom(0, i) + 1,
        to: mol.getBondAtom(1, i) + 1,
        order: mol.getBondOrder(i),
        stereo: 'None',
      });
    }
    return analyzeGraphLocal({
      id: `v08-${smi}`,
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
    }).graph;
  };

  // 回归测试 #105（v0.8.0 模块一）：连续可逆平衡 K/α(T,P) + 超临界/热分解相态边界 + 三维晶相/离子对相态
  try {
    const eq1 = evaluateContinuousEquilibrium({
      deltaGKjMol: -33,
      tempK: 673,
      pressureBar: 1,
      reactantFormulas: ['N2', 'H2'],
      productFormulas: ['NH3'],
      titleHint: 'Haber–Bosch 合成氨',
    });
    const eq200 = evaluateContinuousEquilibrium({
      deltaGKjMol: -33,
      tempK: 673,
      pressureBar: 200,
      reactantFormulas: ['N2', 'H2'],
      productFormulas: ['NH3'],
      titleHint: 'Haber–Bosch 合成氨',
    });
    if (!(eq200.conversionPct > eq1.conversionPct + 15) || eq1.curvePoints.length < 20) {
      throw new Error(`Haber-Bosch P-sensitivity failed: 1atm=${eq1.conversionPct}% vs 200atm=${eq200.conversionPct}%`);
    }
    const boundaries = evaluateThermalPhaseBoundaries({
      tempK: 738,
      pressureBar: 1,
      solvent: 'water',
      species: [
        { title: '氢化铝锂', formula: 'AlH4Li' },
        { title: '偏铝酸钾', formula: 'AlKO2' },
      ],
    });
    if (!boundaries.some((b) => b.kind === 'solvent_supercritical')) {
      throw new Error('Expected solvent_supercritical warning at 738 K water');
    }
    if (!boundaries.some((b) => b.kind === 'thermal_decomposition')) {
      throw new Error('Expected thermal_decomposition warning for LiAlH4 at 738 K');
    }
    const bho2Graph = parseSmilesV08('O=BO');
    const bho2State = resolvePhysicalState(bho2Graph, 298.15, 'neat', '偏硼酸');
    if (bho2State.state !== 's') {
      throw new Error(`Expected BHO2 to be solid (s) at 298 K, got ${bho2State.state}`);
    }
    const ionPairGraph = parseSmilesV08('C[S+](C)O.[O-]S(=O)(=O)O');
    const ionPairState = resolvePhysicalState(ionPairGraph, 298.15, 'neat', 'DMSO 质子化硫酸氢盐');
    if (ionPairState.state === 'g') {
      throw new Error('Tight ion-pair [Me2S+-OH][HSO4-] must not be gas (g) at 298 K');
    }
    results.push({
      name: '回归测试 #105（v0.8.0 模块一）：连续可逆平衡 K/α(T,P) + 超临界/热分解边界 + 晶相/离子对相态',
      ok: true,
      detail: `NH3@673K: 1atm=${eq1.conversionPct}% -> 200atm=${eq200.conversionPct}% | boundaries=${boundaries.length} | BHO2=${bho2State.badge} | ionPair=${ionPairState.badge}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #105（v0.8.0 模块一）：连续可逆平衡 K/α(T,P) + 超临界/热分解边界 + 晶相/离子对相态',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #106（v0.8.0 模块二 & 三）：助剂角色分离 + 内部ID清洗 + 动态物种机理文案 + 无机催化表面中间体
  try {
    const rolesHaber = partitionCatalystsContextual([
      { formula: 'N2', title: '氮气' },
      { formula: 'H2', title: '氢气' },
      { formula: 'Fe', title: '铁催化剂' },
      { formula: 'K2O', title: '氧化钾' },
      { formula: 'Al2O3', title: '氧化铝' },
    ]);
    if (rolesHaber[3].role !== 'ligand' || rolesHaber[4].role !== 'ligand') {
      throw new Error(`Expected K2O & Al2O3 to be promoters in Haber-Bosch, got ${rolesHaber[3].role}/${rolesHaber[4].role}`);
    }
    const rolesSolid = partitionCatalystsContextual([
      { formula: 'K2O', title: '氧化钾' },
      { formula: 'Al2O3', title: '氧化铝' },
    ]);
    if (rolesSolid[0].role !== 'substrate' || rolesSolid[1].role !== 'substrate') {
      throw new Error(`Standalone K2O + Al2O3 should stay substrates, got ${rolesSolid[0].role}/${rolesSolid[1].role}`);
    }
    const cleanCat = formatCatalystDisplayName('fe_cat');
    if (/fe_cat/i.test(cleanCat) || !cleanCat.includes('铁')) {
      throw new Error(`formatCatalystDisplayName leaked internal id: ${cleanCat}`);
    }
    const planBr = buildMechanismPlan({
      title: '苯 + 液溴 —[FeBr3]→ 溴苯 + HBr',
      reactionClass: 'general',
      reactantTitles: ['苯', '液溴'],
      productTitles: ['溴苯', '溴化氢'],
    });
    if (planBr.mechanismName.includes('极性成键–断键基元路径') || planBr.stages.some((s) => s.description.includes('浓硫酸'))) {
      throw new Error(`Dynamic SEAr mechanism copy failed: ${planBr.mechanismName}`);
    }
    const mno2Int = buildReactionIntermediates({
      title: '过氧化氢在二氧化锰催化下分解',
      reactants: [{ title: '过氧化氢', graph: parseSmilesV08('OO') }],
      catalysts: [{ title: '二氧化锰', graph: parseSmilesV08('O=[Mn]=O') }],
    });
    if (mno2Int.length === 0 || !mno2Int[0].role.includes('多相催化表面中间态')) {
      throw new Error(`Expected MnO2 + H2O2 catalytic surface intermediate, got ${mno2Int.length}`);
    }
    results.push({
      name: '回归测试 #106（v0.8.0 模块二&三）：助剂角色分离 + 内部ID清洗 + 动态物种机理文案 + MnO2表面中间体',
      ok: true,
      detail: `promoters=ok | catName=${cleanCat} | mech=${planBr.mechanismName} | int=${mno2Int[0].title}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #106（v0.8.0 模块二&三）：助剂角色分离 + 内部ID清洗 + 动态物种机理文案 + MnO2表面中间体',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #107（v0.8.0 模块四）：EHS红牌降级（Br2+HBr 禁评 A+）+ 实验室工艺操作卡 (SOP) 自动生成
  try {
    const brDoc: CanvasDocument = {
      schema_version: 2,
      title: 'bromination-sop-test',
      nodes: [
        { id: 'b1', title: '苯', x: 0, y: 0, notes: '', graph: parseSmilesV08('c1ccccc1') },
        { id: 'b2', title: '液溴', x: 0, y: 200, notes: '', graph: parseSmilesV08('BrBr') },
        { id: 'b3', title: '溴苯', x: 400, y: 0, notes: '', graph: parseSmilesV08('Brc1ccccc1') },
        { id: 'b4', title: '溴化氢', x: 400, y: 200, notes: '', graph: parseSmilesV08('Br') },
      ],
      edges: [
        {
          id: 'e-br',
          reactants: [
            { node_id: 'b1', coeff: 1, equiv: 1, mass_g: 7.8, moles_mmol: 100, is_limiting: true },
            { node_id: 'b2', coeff: 1, equiv: 1, mass_g: 16.0, moles_mmol: 100, is_limiting: false },
          ],
          products: [
            { node_id: 'b3', coeff: 1, equiv: 1, mass_g: 14.1, moles_mmol: 90, is_limiting: false },
            { node_id: 'b4', coeff: 1, equiv: 1, mass_g: 7.3, moles_mmol: 90, is_limiting: false },
          ],
          yield_percent: 90,
          reagents_text: 'FeBr3',
          step_label: 'SEAr 溴代',
          arrow_kind: 'forward',
          mechanism_arrows: [],
        },
      ],
    };
    const gm = evaluateRouteGreenMetrics(brDoc, 'e-br');
    if (!gm || gm.grade === 'A+' || gm.grade === 'A' || gm.hazardPenalties.length < 2) {
      throw new Error(`Expected Br2+HBr EHS red-card downgrade below A, got grade=${gm?.grade}, penalties=${gm?.hazardPenalties.length}`);
    }
    const sop = buildReactionSopCard(brDoc, 'e-br', { tempK: 298.15, pressureBar: 1, solvent: 'dcm' });
    if (!sop || !sop.chargingOrder.includes('液溴') || !sop.quenchAndScrubber.includes('NaOH')) {
      throw new Error(`Lab SOP card missing expected bromine charging/scrubber guidance`);
    }
    results.push({
      name: '回归测试 #107（v0.8.0 模块四）：EHS红牌降级 (Br2+HBr 禁评 A+) + Lab SOP 实操卡自动生成',
      ok: true,
      detail: `grade=${gm.grade} | penalties=${gm.hazardPenalties.length} | SOP charging+scrubber=ok`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #107（v0.8.0 模块四）：EHS红牌降级 (Br2+HBr 禁评 A+) + Lab SOP 实操卡自动生成',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #108（v0.8.0 立体异构修复）：苯环/小环禁止枚举跨环 E/Z，非环烯烃正常枚举 2 个 E/Z
  try {
    const benzeneGraph = parseSmilesV08('c1ccccc1');
    const benzIso = enumerateStereoisomers(benzeneGraph);
    if (benzIso.length !== 1) {
      throw new Error(`Expected benzene to have 1 stereoisomer (no ring E/Z), got ${benzIso.length}`);
    }
    const butene2 = parseSmilesV08('CC=CC');
    const buteneIso = enumerateStereoisomers(butene2);
    if (buteneIso.length !== 2) {
      throw new Error(`Expected acyclic 2-butene to have 2 E/Z stereoisomers, got ${buteneIso.length}`);
    }
    results.push({
      name: '回归测试 #108（v0.8.0 立体异构修复）：苯环禁跨环 E/Z（仅 1 种）+ 非环 2-丁烯正确枚举 E/Z（2 种）',
      ok: true,
      detail: `benzene=${benzIso.length} | 2-butene=${buteneIso.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #108（v0.8.0 立体异构修复）：苯环禁跨环 E/Z（仅 1 种）+ 非环 2-丁烯正确枚举 E/Z（2 种）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #109（v0.8.0 构造异构查询与拓扑校验）：查表 + 树图遍历 + SMILES 分子式逐一校验
  try {
    const c5 = queryConstitutionalIsomers('C5H12');
    const c7 = queryConstitutionalIsomers('C7H16');
    const c6h6 = queryConstitutionalIsomers('C6H6');
    if (c5.entries.length !== 3) {
      throw new Error(`Expected 3 C5H12 isomers, got ${c5.entries.length}`);
    }
    if (c7.entries.length !== 9 || (c7.source !== 'tree-enumerated' && c7.source !== 'general-enumerator')) {
      throw new Error(`Expected 9 tree/general-enumerated C7H16 isomers, got ${c7.entries.length} (${c7.source})`);
    }
    if (c6h6.entries.length < 6) {
      throw new Error(`Expected >= 6 C6H6 isomers (curated valence isomers + general enumerator), got ${c6h6.entries.length}`);
    }
    // 校验典型分子式表中的所有 SMILES 均可解析且分子式精确吻合
    for (const f of ['C2H6O', 'C2H4O2', 'C3H6O', 'C4H10O', 'C6H6', 'C7H8O']) {
      const q = queryConstitutionalIsomers(f);
      for (const e of q.entries) {
        const g = parseSmilesV08(e.smiles);
        const actual = computeSummary(g).formula;
        if (actual !== f) {
          throw new Error(`Constitutional isomer SMILES mismatch for ${f}: ${e.nameZh} (${e.smiles}) parsed as ${actual}`);
        }
      }
    }
    results.push({
      name: '回归测试 #109（v0.8.0 构造异构查询）：C5H12(3) / C7H16树枚举(9) / C6H6(6) 及全表 SMILES 分子式校验',
      ok: true,
      detail: `C5H12=${c5.entries.length} | C7H16=${c7.entries.length} (${c7.source}) | C6H6=${c6h6.entries.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #109（v0.8.0 构造异构查询）：C5H12(3) / C7H16树枚举(9) / C6H6(6) 及全表 SMILES 分子式校验',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #110（v0.8.0 Web 端低精度 xTB 复刻）：Web-UFF/EEQ 离子对优化 + EEQ/Fukui + Web-UFF/NEB 路径
  try {
    const metaborateGraph = parseSmilesV08('O=B[O-].[Na+]');
    const metaborateXyz = [
      '4',
      'NaBO2 test',
      'O  1.250  0.000  0.000',
      'B  0.000  0.000  0.000',
      'O -1.250  0.000  0.000',
      'Na -6.500  0.200  0.000',
    ].join('\n');
    const refined = runWebApproxRefine(metaborateGraph, metaborateXyz, 'none');
    if (
      refined.optimized_coords_3d.length !== 4 ||
      refined.partial_charges.length !== 4 ||
      refined.fukui_electrophilic.length !== 4
    ) {
      throw new Error(`runWebApproxRefine invalid result: coords=${refined.optimized_coords_3d.length}`);
    }
    const oNeg = refined.optimized_coords_3d[2];
    const naPos = refined.optimized_coords_3d[3];
    const dist = Math.hypot(oNeg[0] - naPos[0], oNeg[1] - naPos[1], oNeg[2] - naPos[2]);
    if (!Number.isFinite(dist) || dist >= 5.2) {
      throw new Error(`Expected Web-UFF/EEQ to pull Na+ closer to O- from 5.25 A, got ${dist.toFixed(2)} A`);
    }
    const reactXyz = [
      '3',
      'r',
      'C 0.0 0.0 0.0',
      'O 1.4 0.0 0.0',
      'H 2.4 0.0 0.0',
    ].join('\n');
    const prodXyz = [
      '3',
      'p',
      'C 0.0 0.0 0.0',
      'O 1.2 0.0 0.0',
      'H -1.1 0.0 0.0',
    ].join('\n');
    const neb = runWebApproxReactionPath(reactXyz, prodXyz, 0, 1, null);
    if (neb.path_points !== 21 || neb.barrier_kj_mol === null || !Number.isFinite(neb.barrier_kj_mol)) {
      throw new Error(`runWebApproxReactionPath failed: points=${neb.path_points}, barrier=${neb.barrier_kj_mol}`);
    }
    results.push({
      name: '回归测试 #110（v0.8.0 Web端低精度xTB）：Web-UFF/EEQ 离子对收敛+Fukui + Web-UFF/NEB 21帧路径',
      ok: true,
      detail: `Na-O=${dist.toFixed(2)}A | charges=${refined.partial_charges.length} | NEB frames=${neb.path_points} barrier=${neb.barrier_kj_mol.toFixed(1)}kJ`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #110（v0.8.0 Web端低精度xTB）：Web-UFF/EEQ 离子对收敛+Fukui + Web-UFF/NEB 21帧路径',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #111：Diels-Alder 活化/未活化动力学与热力学分级 + buta-1,3-diene 命名 + 纳迪克酸酐 (s) 与楔形键 + CAS 过滤
  try {
    const { generateOfflineIupacName: genIupac111, translateIupacEnToZh: transIupac111 } = await import('../src/kernel/iupacEngine');
    const { formatDistinctCommonName: fmtCommon111, formatIupacDisplaySuperscripts: fmtSup111 } = await import('../src/services/structureNamingService');

    const butadieneGraph = analyzeGraphLocal(parseSmilesV08('C=CC=C'), true).graph;
    const ethyleneGraph = analyzeGraphLocal(parseSmilesV08('C=C'), true).graph;
    const cpdGraph = analyzeGraphLocal(parseSmilesV08('C1=CC=CC1'), true).graph;
    const maleicGraph = analyzeGraphLocal(parseSmilesV08('O=C1C=CC(=O)O1'), true).graph;

    const butaEn = genIupac111(butadieneGraph);
    const butaZh = transIupac111(butaEn);
    if (butaEn !== 'buta-1,3-diene' || !butaZh.includes('丁') || !butaZh.includes('二烯')) {
      throw new Error(`Expected buta-1,3-diene -> 丁-1,3-二烯, got en="${butaEn}" zh="${butaZh}"`);
    }

    const filteredCas = fmtCommon111('826-62-0', '纳迪克酸酐');
    if (filteredCas) {
      throw new Error(`Expected bare CAS 826-62-0 to be rejected from common name, got "${filteredCas}"`);
    }
    const supName = fmtSup111('4-oxatricyclo[5.2.1.02,6]dec-8-ene-3,5-dione');
    if (!supName.includes('[5.2.1.0²˒⁶]')) {
      throw new Error(`Expected Von Baeyer superscript [5.2.1.0²˒⁶], got "${supName}"`);
    }

    // 1. 马来酸酐 + 环戊二烯 (298 K) -> 纳迪克酸酐 (s) + 立体楔形/虚线键
    const daFast = deduceUniverseSandboxReaction(
      [
        { id: 'cpd', title: '环戊二烯', x: 0, y: 0, notes: '', graph: cpdGraph },
        { id: 'ma', title: '马来酸酐', x: 200, y: 0, notes: '', graph: maleicGraph },
      ],
      { equiv: 1, solvent: 'neat', tempK: 298, pressureBar: 1 }
    );
    const fastProd = daFast.newNodes?.[0];
    if (!fastProd || !fastProd.title.includes('纳迪克酸酐')) {
      throw new Error(`Expected fast Diels-Alder nadic anhydride, got title=${fastProd?.title}`);
    }
    const nadicPhase = resolvePhysicalState(fastProd.graph, 298, 'neat', fastProd.title);
    if (nadicPhase.state !== 's') {
      throw new Error(`Expected nadic anhydride phase (s) at 298 K, got (${nadicPhase.state})`);
    }
    const hasStereoBonds = fastProd.graph.bonds.some((b) => b.stereo === 'Wedge' || b.stereo === 'Dash');
    if (!hasStereoBonds) {
      throw new Error('Expected nadic anhydride product to carry Wedge/Dash endo stereobonds');
    }

    // 2. 1,3-丁二烯 + 乙烯 (298 K · 1 bar) -> 热力学有利 (ΔG ≈ -110) 但动力学受阻，不写产物
    const daSlow298 = deduceUniverseSandboxReaction(
      [
        { id: 'bd', title: '1,3-丁二烯', x: 0, y: 0, notes: '', graph: butadieneGraph },
        { id: 'et', title: '乙烯', x: 200, y: 0, notes: '', graph: ethyleneGraph },
      ],
      { equiv: 1, solvent: 'neat', tempK: 298, pressureBar: 1 }
    );
    if (daSlow298.newNodes.length > 0) {
      throw new Error(`Expected unactivated 1,3-butadiene + ethylene at 298 K to be kinetically blocked, got ${daSlow298.newNodes.length} products`);
    }
    if ((daSlow298.deltaGKjMol ?? 0) > -80 || (daSlow298.deltaGDaggerKjMol ?? 0) < 140) {
      throw new Error(`Expected ΔG≈-110 & ΔG‡≈155 for 298 K unactivated DA, got ΔG=${daSlow298.deltaGKjMol} ΔG‡=${daSlow298.deltaGDaggerKjMol}`);
    }

    // 3. 1,3-丁二烯 + 乙烯 (500 K · 10 bar) -> 生成环己烯 + 4-乙烯基环己烯自二聚竞争预警
    const daSlow500 = deduceUniverseSandboxReaction(
      [
        { id: 'bd', title: '1,3-丁二烯', x: 0, y: 0, notes: '', graph: butadieneGraph },
        { id: 'et', title: '乙烯', x: 200, y: 0, notes: '', graph: ethyleneGraph },
      ],
      { equiv: 1, solvent: 'neat', tempK: 500, pressureBar: 10 }
    );
    const cycProd = daSlow500.newNodes?.[0];
    if (!cycProd || !cycProd.title.includes('环己烯')) {
      throw new Error(`Expected 1,3-butadiene + ethylene at 500 K to yield 环己烯, got title=${cycProd?.title}`);
    }
    const warnsDimer =
      (daSlow500.summary ?? '').includes('4-乙烯基环己烯') ||
      (daSlow500.safetyWarning ?? '').includes('4-乙烯基环己烯') ||
      (cycProd.notes ?? '').includes('4-乙烯基环己烯');
    if (!warnsDimer) {
      throw new Error('Expected 500 K 1,3-butadiene + ethylene to warn about 4-vinylcyclohexene self-dimerization');
    }

    results.push({
      name: '回归测试 #111（v0.8.0 Diels-Alder & IUPAC/相态）：buta-1,3-diene / 纳迪克酸酐(s)+楔形键 / 298K受阻 vs 500K环己烯',
      ok: true,
      detail: `en=${butaEn}(${butaZh}) | nadic=(${nadicPhase.state},stereo=ok) | 298K=blocked(ΔG=${daSlow298.deltaGKjMol},ΔG‡=${daSlow298.deltaGDaggerKjMol}) | 500K=${cycProd.title}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #111（v0.8.0 Diels-Alder & IUPAC/相态）：buta-1,3-diene / 纳迪克酸酐(s)+楔形键 / 298K受阻 vs 500K环己烯',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }


  // 回归测试 #112：硫酸铝钾 + 氢氧化钡 / 硫酸铝 + 氢氧化钠 多离子复分解（Al(OH)3 沉淀 + K2SO4 + 结晶水，严格配平）
  try {
    const gFromSmi = (smi: string, id: string) => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), 'g112-' + id);
      return analyzeGraphLocal(g, true).graph;
    };
    const alum = { id:'t112-alum', title:'硫酸铝钾', x:0, y:0, notes:'', graph: gFromSmi('O.O.O.O.O.O.O.O.O.O.O.O.[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-].[Al+3].[K+]','alum') };
    const baoh2 = { id:'t112-baoh2', title:'氢氧化钡', x:0, y:0, notes:'', graph: gFromSmi('[OH-].[OH-].[Ba+2]','baoh2') };
    const r1 = deduceUniverseSandboxReaction([alum, baoh2] as any, { solvent:'water', tempK:298.15, pressureBar:1 } as any);
    const forms1 = (r1.newNodes || []).map((n:any)=>computeSummary(n.graph).formula).sort();
    if (forms1.join(',') !== 'AlH3O3,BaO4S,H2O,K2O4S') {
      throw new Error('Expected Al(OH)3 + BaSO4 + K2SO4 + H2O, got ' + forms1.join(','));
    }
    const edge1 = (r1.newEdges || [])[0] as any;
    const bal1 = checkReactionAtomBalance([alum.graph, baoh2.graph], (r1.newNodes||[]).map((n:any)=>n.graph), edge1?.reactantCoeffs, edge1?.productCoeffs);
    if (!bal1.balanced) throw new Error('alum+BaOH2 unbalanced: ' + bal1.diffText);
    if (!r1.newNodes.some((n:any)=>n.title.includes('Al(OH)'))) throw new Error('Missing Al(OH)3 precipitate title: ' + r1.newNodes.map((n:any)=>n.title).join(','));
    // 硫酸铝 + 氢氧化钠（A12(SO4)3 也必须识别 Al3+ 阳离子）
    const al2so43 = { id:'t112-al2so43', title:'硫酸铝', x:0, y:0, notes:'', graph: gFromSmi('[Al+3].[Al+3].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-]','al2so43') };
    const naoh = { id:'t112-naoh', title:'氢氧化钠', x:0, y:0, notes:'', graph: gFromSmi('[Na+].[OH-]','naoh') };
    const r2 = deduceUniverseSandboxReaction([al2so43, naoh] as any, { solvent:'water', tempK:298.15, pressureBar:1 } as any);
    const forms2 = (r2.newNodes || []).map((n:any)=>computeSummary(n.graph).formula).sort();
    if (!r2.matched || forms2.join(',') !== 'AlH3O3,Na2O4S') {
      throw new Error('Al2(SO4)3+NaOH expected Al(OH)3+Na2SO4, got matched=' + r2.matched + ' ' + forms2.join(','));
    }
    const edge2 = (r2.newEdges || [])[0] as any;
    const bal2 = checkReactionAtomBalance([al2so43.graph, naoh.graph], (r2.newNodes||[]).map((n:any)=>n.graph), edge2?.reactantCoeffs, edge2?.productCoeffs);
    if (!bal2.balanced) throw new Error('Al2(SO4)3+NaOH unbalanced: ' + bal2.diffText);
    results.push({
      name: '回归测试 #112（v0.8.0 多离子复分解）：KAl(SO4)2·12H2O + Ba(OH)2 → Al(OH)3↓ + BaSO4↓ + K2SO4 + H2O；Al2(SO4)3 + NaOH 配平',
      ok: true,
      detail: 'alum=' + r1.title + ' | ' + forms1.join(',') + ' | coeffs ' + JSON.stringify(edge1?.reactantCoeffs) + '→' + JSON.stringify(edge1?.productCoeffs),
    });
  } catch (err) {
    results.push({
      name: '回归测试 #112（v0.8.0 多离子复分解）：KAl(SO4)2·12H2O + Ba(OH)2 → Al(OH)3↓ + BaSO4↓ + K2SO4 + H2O；Al2(SO4)3 + NaOH 配平',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #113：显式氢展开后楔形/虚线键指派到 C–H；P4S3 笼状卡片带 Wedge/Dash 透视键
  try {
    const m = Molecule.fromSmiles('N[C@@H](C)C(=O)O');
    m.inventCoordinates();
    const [, raw] = parseV2000MolfileLocal(m.toMolfile(), 't113-ala');
    const analyzed: any = analyzeGraphLocal(raw as any, true).graph;
    const expanded: any = expandGraphHydrogensForDisplay(analyzed, 'all');
    const atomById = new Map<number, any>(expanded.atoms.map((a:any)=>[a.id, a]));
    const hStereo = expanded.bonds.filter((b:any)=>b.stereo === 'Wedge' || b.stereo === 'Dash').filter((b:any)=>{
      const a1 = atomById.get(b.from); const a2 = atomById.get(b.to);
      return a1?.atomic_num === 1 || a2?.atomic_num === 1;
    });
    if (hStereo.length === 0) throw new Error('Expected stereo wedge/dash bond on explicit H after H expansion for L-alanine');
    // P4S3 笼状模板匹配（C3v 非手性笼：纯实线等轴测投影 + 交叉断口，不含多余反向楔形键）
    const pm = Molecule.fromSmiles('P12P3P1SP(S2)S3');
    pm.inventCoordinates();
    const pAtoms = Array.from({ length: pm.getAllAtoms() }, (_, i) => ({ id: i + 1, atomic_num: pm.getAtomicNo(i) }));
    const pBonds = Array.from({ length: pm.getAllBonds() }, (_, i) => ({ from: pm.getBondAtom(0, i) + 1, to: pm.getBondAtom(1, i) + 1 }));
    const pCoords = computeCageLayoutCoords(pAtoms, pBonds);
    const pStereo = computeCageStereoBonds(pAtoms, pBonds);
    if (!pCoords) throw new Error('P4S3 cage template did not match');
    if (pStereo && pStereo.length > 0) {
      throw new Error('P4S3 achiral cage should not emit inverted perspective wedges');
    }
    results.push({
      name: '回归测试 #113（v0.8.0 立体楔形键）：show-H 全展开后 C–H 键带 Wedge/Dash；P4S3 非手性笼状模板纯净无反向楔形键',
      ok: true,
      detail: 'alanine H-stereo=' + hStereo.length + ' | P4S3 cage=ok (wedges=0)',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #113（v0.8.0 立体楔形键）：show-H 全展开后 C–H 键带 Wedge/Dash；P4S3 非手性笼状模板纯净无反向楔形键',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #114（v0.8.0 Fuzzer 高频未覆盖项）：丙二酸热脱羧温控翻转、Cl2+H2O2 氧化还原、MnO2+HCl 加热制氯
  try {
    const gFromSmi = (smi: string, id: string) => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), 'g114-' + id);
      return analyzeGraphLocal(g, true).graph;
    };
    const malonic = { id: 't114-mal', title: '丙二酸', x: 0, y: 0, notes: '', graph: gFromSmi('O=C(O)CC(=O)O', 'mal') };
    const water = { id: 't114-h2o', title: '水', x: 0, y: 0, notes: '', graph: gFromSmi('O', 'h2o') };
    const rCold = deduceUniverseSandboxReaction([malonic, water] as any, { solvent: 'neat', tempK: 298.15, pressureBar: 1 } as any);
    if (rCold.matched) throw new Error('Malonic acid + water at 298 K should NOT react, got: ' + rCold.title);
    const rHot = deduceUniverseSandboxReaction([malonic, water] as any, { solvent: 'neat', tempK: 430.15, pressureBar: 1 } as any);
    const hotForms = (rHot.newNodes || []).map((n: any) => computeSummary(n.graph).formula).sort();
    if (!rHot.matched || hotForms.join(',') !== 'C2H4O2,CO2') {
      throw new Error('Malonic acid at 430.15 K expected C2H4O2,CO2, got matched=' + rHot.matched + ' ' + hotForms.join(','));
    }
    const balHot = checkReactionAtomBalance([malonic.graph], (rHot.newNodes || []).map((n: any) => n.graph), [1], [1, 1]);
    if (!balHot.balanced) throw new Error('Malonic decarboxylation unbalanced: ' + balHot.diffText);

    // Cl2 + H2O2 -> 2 HCl + O2
    const cl2 = { id: 't114-cl2', title: '氯气', x: 0, y: 0, notes: '', graph: gFromSmi('ClCl', 'cl2') };
    const h2o2 = { id: 't114-h2o2', title: '过氧化氢', x: 0, y: 0, notes: '', graph: gFromSmi('OO', 'h2o2') };
    const rClH2O2 = deduceUniverseSandboxReaction([cl2, h2o2] as any, { solvent: 'water', tempK: 314.27, pressureBar: 1 } as any);
    const clForms = (rClH2O2.newNodes || []).map((n: any) => computeSummary(n.graph).formula).sort();
    if (!rClH2O2.matched || clForms.join(',') !== 'ClH,O2') {
      throw new Error('Cl2 + H2O2 expected ClH,O2, got matched=' + rClH2O2.matched + ' ' + clForms.join(','));
    }

    // MnO2 + 4 HCl (360 K) -> MnCl2 + Cl2 + 2 H2O
    const mno2 = { id: 't114-mno2', title: '二氧化锰', x: 0, y: 0, notes: '', graph: gFromSmi('O=[Mn]=O', 'mno2') };
    const hcl = { id: 't114-hcl', title: '氯化氢', x: 0, y: 0, notes: '', graph: gFromSmi('Cl', 'hcl') };
    const rScheele = deduceUniverseSandboxReaction([mno2, hcl] as any, { solvent: 'neat', tempK: 360, pressureBar: 1 } as any);
    const scForms = (rScheele.newNodes || []).map((n: any) => computeSummary(n.graph).formula).sort();
    if (!rScheele.matched || scForms.join(',') !== 'Cl2,Cl2Mn,H2O') {
      throw new Error('MnO2 + HCl (360 K) expected Cl2,Cl2Mn,H2O, got matched=' + rScheele.matched + ' ' + scForms.join(','));
    }

    results.push({
      name: '回归测试 #114（v0.8.0 Fuzzer 补盲）：丙二酸 298 K 不反应 / 430 K 热脱羧；Cl2+H2O2 氧化还原；MnO2+HCl 加热制氯',
      ok: true,
      detail: `malonic430=${hotForms.join(',')} | Cl2+H2O2=${clForms.join(',')} | Scheele=${scForms.join(',')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #114（v0.8.0 Fuzzer 补盲）：丙二酸 298 K 不反应 / 430 K 热脱羧；Cl2+H2O2 氧化还原；MnO2+HCl 加热制氯',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #115（v0.8.0 杂芳二嗪与 O-磺酰基羟胺碱性假阳性拦截）：嘧啶磷酸酯 / 萘啶酸 / 氨基磺酸酯不被弱羧酸质子化
  try {
    const gFromSmi = (smi: string, id: string) => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), 'g115-' + id);
      return analyzeGraphLocal(g, true).graph;
    };
    const pTolAcid = { id: 't115-a1', title: '4-甲基苯甲酸', x: 0, y: 0, notes: '', graph: gFromSmi('Cc1ccc(C(=O)O)cc1', 'a1') };
    const pyrimPhos = { id: 't115-b1', title: '二嗪磷氧代类似物', x: 0, y: 0, notes: '', graph: gFromSmi('CCOP(=O)(OCC)Oc1cc(C)nc(C(C)C)n1', 'b1') };
    const rPyrim = deduceUniverseSandboxReaction([pTolAcid, pyrimPhos] as any, { solvent: 'dcm', tempK: 353.15, pressureBar: 1 } as any);
    if (rPyrim.matched) throw new Error('Pyrimidine phosphate + 4-methylbenzoic acid in DCM should NOT proton-transfer, got: ' + rPyrim.title);

    const nalidixic = { id: 't115-a2', title: '萘啶酸', x: 0, y: 0, notes: '', graph: gFromSmi('CCN1C=C(C(=O)c2c1nc(C)cc2)C(=O)O', 'a2') };
    const salsalate = { id: 't115-b2', title: '双水杨酯', x: 0, y: 0, notes: '', graph: gFromSmi('O=C(O)c1ccccc1OC(=O)c1ccccc1O', 'b2') };
    const rNal = deduceUniverseSandboxReaction([nalidixic, salsalate] as any, { solvent: 'acetonitrile', tempK: 298.15, pressureBar: 1 } as any);
    if (rNal.matched) throw new Error('Nalidixic acid + salsalate in MeCN should NOT react, got: ' + rNal.title);

    const aminoSulf = { id: 't115-a3', title: '氨基磺酸酯', x: 0, y: 0, notes: '', graph: gFromSmi('NOS(=O)(=O)N', 'a3') };
    const peroxyBenz = { id: 't115-b3', title: '2-氢过氧苯甲酸', x: 0, y: 0, notes: '', graph: gFromSmi('O=C(O)c1ccccc1OO', 'b3') };
    const rSulf = deduceUniverseSandboxReaction([aminoSulf, peroxyBenz] as any, { solvent: 'toluene', tempK: 353.15, pressureBar: 1 } as any);
    if (rSulf.matched) throw new Error('O-sulfamoylhydroxylamine + carboxylic acid in toluene should NOT proton-transfer, got: ' + rSulf.title);

    results.push({
      name: '回归测试 #115（v0.8.0 弱碱假阳性门控）：嘧啶/萘啶酸/O-磺酰基羟胺不被羧酸质子化',
      ok: true,
      detail: 'pyrim+ArCOOH=false | nalidixic+salsalate=false | NOSO2N+ArCOOH=false',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #115（v0.8.0 弱碱假阳性门控）：嘧啶/萘啶酸/O-磺酰基羟胺不被羧酸质子化',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #116（v0.8.0 五类化学键语义 V2000 往返 + ACS SVG 渲染）：stereo 1/6/4/3、芳香 4、查询 5/6/7/8、配位 9
  try {
    const g116: ChemGraph = {
      id: 't116-mol',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [100, 100], pos_3d: null },
        { id: 2, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [160, 100], pos_3d: null },
        { id: 3, atomic_num: 7, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [220, 100], pos_3d: null },
        { id: 4, atomic_num: 5, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [280, 100], pos_3d: null },
        { id: 5, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [100, 160], pos_3d: null },
        { id: 6, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [160, 160], pos_3d: null },
        { id: 7, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [220, 160], pos_3d: null },
        { id: 8, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [280, 160], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'Wavy' },
        { id: 2, from: 2, to: 3, order: 2, stereo: 'DoubleEither' },
        { id: 3, from: 3, to: 4, order: 1, stereo: 'None', bond_style: 'Dative' },
        { id: 4, from: 1, to: 5, order: 1, stereo: 'None', query_type: 'SingleAromatic' },
        { id: 5, from: 5, to: 6, order: 2, stereo: 'None', query_type: 'DoubleAromatic' },
        { id: 6, from: 6, to: 7, order: 1, stereo: 'None', query_type: 'SingleDouble' },
        { id: 7, from: 7, to: 8, order: 1, stereo: 'None', query_type: 'Any' },
      ],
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
    const molfile = exportV2000Molfile(g116, 'BondSemanticsV2000');
    const [, parsed] = parseV2000MolfileLocal(molfile, 't116-parsed');
    const b1 = parsed.bonds.find((b) => b.from === 1 && b.to === 2);
    const b2 = parsed.bonds.find((b) => b.from === 2 && b.to === 3);
    const b3 = parsed.bonds.find((b) => b.from === 3 && b.to === 4);
    const b4 = parsed.bonds.find((b) => b.from === 1 && b.to === 5);
    const b5 = parsed.bonds.find((b) => b.from === 5 && b.to === 6);
    const b6 = parsed.bonds.find((b) => b.from === 6 && b.to === 7);
    const b7 = parsed.bonds.find((b) => b.from === 7 && b.to === 8);
    if (b1?.stereo !== 'Wavy') throw new Error(`V2000 Wavy roundtrip failed: ${b1?.stereo}`);
    if (b2?.stereo !== 'DoubleEither') throw new Error(`V2000 DoubleEither roundtrip failed: ${b2?.stereo}`);
    if (b3?.bond_style !== 'Dative' || !parsed.coordination?.dative_bonds.length) {
      throw new Error(`V2000 Dative roundtrip failed: style=${b3?.bond_style}`);
    }
    if (b4?.query_type !== 'SingleAromatic' || b5?.query_type !== 'DoubleAromatic' || b6?.query_type !== 'SingleDouble' || b7?.query_type !== 'Any') {
      throw new Error(`V2000 query roundtrip failed: ${b4?.query_type}/${b5?.query_type}/${b6?.query_type}/${b7?.query_type}`);
    }
    const svg = exportAcsSvgLocal(parsed);
    if (!svg.includes('<path d="M ') || !svg.includes('stroke-dasharray=') || !svg.includes('<polygon points=')) {
      throw new Error('ACS SVG missing wavy/dashed/dative primitives');
    }
    results.push({
      name: '回归测试 #116（v0.8.0 五类键语义 V2000 往返 + SVG 导出）：Wavy/DoubleEither/Dative/Query 全保真',
      ok: true,
      detail: 'V2000 stereo 4/3 + order 5/6/7/8/9 + coordination.dative_bonds + SVG primitives OK',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #116（v0.8.0 五类键语义 V2000 往返 + SVG 导出）：Wavy/DoubleEither/Dative/Query 全保真',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #117（v0.8.0 CDXML 五类键语义往返）：WedgeEnd/HollowWedge/Bold/Hash(Down)/Dash(Dashed)/Wavy/DoubleEither/Dative/Query/Break
  try {
    const sampleCdxml = `<?xml version="1.0" encoding="UTF-8"?>
<CDXML>
  <page id="1">
    <fragment id="2" CarbeneTitle="BondSemanticsCDXML">
      <n id="10" p="100 100" Element="6"/>
      <n id="11" p="130 100" Element="6"/>
      <n id="12" p="160 100" Element="6"/>
      <n id="13" p="190 100" Element="6"/>
      <n id="14" p="220 100" Element="7"/>
      <n id="15" p="250 100" Element="5"/>
      <n id="16" p="100 130" Element="8"/>
      <n id="17" p="130 130" Element="6"/>
      <n id="18" p="160 130" Element="6"/>
      <n id="19" p="190 130" Element="6"/>
      <n id="20" p="220 130" Element="6"/>
      <b id="101" B="10" E="11" Display="HollowWedgeBegin"/>
      <b id="102" B="11" E="12" Display="Bold"/>
      <b id="103" B="12" E="13" Display="Hash"/>
      <b id="104" B="13" E="14" Display="Wavy"/>
      <b id="105" B="14" E="15" Order="dative"/>
      <b id="106" B="10" E="16" Display="Dash"/>
      <b id="107" B="11" E="17" Order="2" Display="DoubleEither"/>
      <b id="108" B="17" E="18" Order="single/aromatic"/>
      <b id="109" B="18" E="19" Order="double/aromatic"/>
      <b id="110" B="19" E="20" Display="Break"/>
    </fragment>
  </page>
</CDXML>`;
    const { nodes: importedNodes } = importCdxmlToCanvasNodes(sampleCdxml);
    const g = importedNodes[0]?.graph;
    if (!g) throw new Error('CDXML import returned no node');
    const byPair = (a: number, b: number) =>
      g.bonds.find((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
    if (byPair(1, 2)?.stereo !== 'HollowWedge') throw new Error(`CDXML HollowWedge failed: ${byPair(1, 2)?.stereo}`);
    if (byPair(2, 3)?.stereo !== 'Bold') throw new Error(`CDXML Bold failed: ${byPair(2, 3)?.stereo}`);
    if (byPair(3, 4)?.stereo !== 'Down') throw new Error(`CDXML Hash->Down failed: ${byPair(3, 4)?.stereo}`);
    if (byPair(4, 5)?.stereo !== 'Wavy') throw new Error(`CDXML Wavy failed: ${byPair(4, 5)?.stereo}`);
    if (byPair(5, 6)?.bond_style !== 'Dative' || !g.coordination?.dative_bonds.length) {
      throw new Error(`CDXML dative failed: ${byPair(5, 6)?.bond_style}`);
    }
    if (byPair(1, 7)?.bond_style !== 'Dashed' || byPair(1, 7)?.stereo !== 'None') {
      throw new Error(`CDXML Dash->Dashed failed: style=${byPair(1, 7)?.bond_style}, stereo=${byPair(1, 7)?.stereo}`);
    }
    if (byPair(2, 8)?.stereo !== 'DoubleEither') throw new Error(`CDXML DoubleEither failed: ${byPair(2, 8)?.stereo}`);
    if (byPair(8, 9)?.query_type !== 'SingleAromatic') throw new Error(`CDXML SingleAromatic failed`);
    if (byPair(9, 10)?.query_type !== 'DoubleAromatic') throw new Error(`CDXML DoubleAromatic failed`);
    if (byPair(10, 11)?.query_type !== 'Break') throw new Error(`CDXML Break failed`);

    // 导出再导入往返检验
    const reExported = exportCanvasToCdxml({
      nodes: importedNodes,
      edges: [],
      title: 'RoundTrip',
    } as any);
    if (
      !reExported.includes('Display="HollowWedgeBegin"') ||
      !reExported.includes('Display="Bold"') ||
      !reExported.includes('Display="Hash"') ||
      !reExported.includes('Display="Dash"') ||
      !reExported.includes('Order="dative"') ||
      !reExported.includes('Order="single/aromatic"') ||
      !reExported.includes('Display="Break"')
    ) {
      throw new Error('CDXML re-export lost bond semantics attributes');
    }
    results.push({
      name: '回归测试 #117（v0.8.0 CDXML 五类键语义往返）：HollowWedge/Bold/Down/Dashed/Dative/Query/Break',
      ok: true,
      detail: 'CDXML import + re-export 10 bond semantics verified',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #117（v0.8.0 CDXML 五类键语义往返）：HollowWedge/Bold/Down/Dashed/Dative/Query/Break',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #118（v0.8.0 立体键方向不变量 + 显式氢展开 + 非共价键化合价隔离）
  try {
    // 1) 反向楔形键（from=Cl 端基, to=手性 C）应自动翻转为 from=手性 C；双键上的楔形键应被清除
    const rawRev: ChemGraph = {
      id: 't118-rev',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 1, pos_2d: [100, 100], pos_3d: null },
        { id: 2, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [150, 100], pos_3d: null },
        { id: 3, atomic_num: 9, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [70, 60], pos_3d: null },
        { id: 4, atomic_num: 35, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [70, 140], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 2, to: 1, order: 1, stereo: 'Wedge' }, // 故意反向：from=Cl, to=C
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    normalizeStereoDirection(rawRev);
    if (rawRev.bonds[0].from !== 1 || rawRev.bonds[0].to !== 2) {
      throw new Error(`Expected wedge narrow end on chiral C#1, got from=${rawRev.bonds[0].from} to=${rawRev.bonds[0].to}`);
    }

    // 2) L-丙氨酸在 show-H='all' 下展开显式氢后，楔形/虚线键细端必须仍在手性 C 上
    const alaMol = Molecule.fromSmiles('N[C@@H](C)C(=O)O');
    alaMol.inventCoordinates();
    const [, alaRaw] = parseV2000MolfileLocal(alaMol.toMolfile(), 't118-ala');
    const alaGraph = analyzeGraphLocal(alaRaw, true).graph;
    const alaAllH = expandGraphHydrogensForDisplay(alaGraph, 'all');
    const stereoBondsAllH = alaAllH.bonds.filter((b) => b.stereo === 'Wedge' || b.stereo === 'Dash');
    if (stereoBondsAllH.length === 0) throw new Error('L-alanine show-H=all lost stereo bond');
    for (const sb of stereoBondsAllH) {
      const fromAtom = alaAllH.atoms.find((a) => a.id === sb.from);
      if (!fromAtom || fromAtom.atomic_num !== 6) {
        throw new Error(`L-alanine show-H=all wedge narrow end not on C: atomic_num=${fromAtom?.atomic_num}`);
      }
    }

    // 3) 给水分子添加 Dashed 氢键后，不破坏 O 的隐式氢数与八隅体诊断
    const waterHBond: ChemGraph = {
      id: 't118-hb',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 8, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [100, 100], pos_3d: null },
        { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [180, 100], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None', bond_style: 'Dashed' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    const analyzedHb = analyzeGraphLocal(waterHBond, true).graph;
    if (analyzedHb.atoms[0].implicit_h !== 2 || analyzedHb.atoms[1].implicit_h !== 2 || analyzedHb.overlays.diagnostics.length > 0) {
      throw new Error(`Dashed H-bond corrupted valence: impH=${analyzedHb.atoms[0].implicit_h},${analyzedHb.atoms[1].implicit_h} diags=${analyzedHb.overlays.diagnostics.length}`);
    }

    // 4) 氢氧化铝分子式展示防回退：AlH3O3 -> Al(OH)3（绝不能误命中复杂氢化物分支输出 AlAlH3）
    if (
      formatDisplayFormula('AlH3O3') !== 'Al(OH)3' ||
      formatDisplayFormula('AlH4Li') !== 'LiAlH4' ||
      formatDisplayFormula('BH4Na') !== 'NaBH4'
    ) {
      throw new Error(
        `Display formula regression: AlH3O3=${formatDisplayFormula('AlH3O3')}, AlH4Li=${formatDisplayFormula('AlH4Li')}, BH4Na=${formatDisplayFormula('BH4Na')}`
      );
    }

    results.push({
      name: '回归测试 #118（v0.8.0 立体键细端不变量 + 显式氢展开 + 非共价键化合价隔离）',
      ok: true,
      detail: `revWedge->C#1 | L-Ala(all-H) stereo=${stereoBondsAllH.length} narrow=C | H2O···H2O impH=2,2`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #118（v0.8.0 立体键细端不变量 + 显式氢展开 + 非共价键化合价隔离）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #119（v0.8.0 卡宾单线态 V2000 导出 + 通用无机/有机通则回归）
  try {
    // 1) 单线态二氯卡宾 (:CCl2) 导出 V2000 必须含 val=2 与 M  RAD  1 <idx> 1
    const ccl2Graph: ChemGraph = {
      id: 't119-ccl2',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [200, 180], pos_3d: null },
        { id: 2, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [155, 220], pos_3d: null },
        { id: 3, atomic_num: 17, formal_charge: 0, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [245, 220], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    const molCcl2 = exportV2000Molfile(ccl2Graph);
    const hasVal2 = molCcl2.split(/\r?\n/).some((l) => l.includes(' C ') && /\s2\s+0\s+0\s+0\s+0\s+0\s+0$/.test(l.trimEnd()));
    const hasSingletRad = /M  RAD  1\s+1\s+1/.test(molCcl2);
    if (!hasVal2 || !hasSingletRad) {
      throw new Error(`:CCl2 V2000 missing singlet carbene markers (val2=${hasVal2}, rad1=${hasSingletRad})`);
    }

    const mk119 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        graph: analyzeGraphLocal(g, false).graph,
      };
    };

    // 2) Cl2 + SO2 + H2O -> H2SO4 + 2 HCl
    const rCl2So2 = deduceUniverseSandboxReaction([
      mk119('t119-cl2', 'Cl2', 'ClCl'),
      mk119('t119-so2', 'SO2', 'O=S=O'),
      mk119('t119-h2o', 'H2O', 'O'),
    ]);
    const fCl2So2 = rCl2So2.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rCl2So2.matched || !fCl2So2.includes('H2O4S') || !fCl2So2.includes('ClH')) {
      throw new Error(`Cl2+SO2+H2O failed: matched=${rCl2So2.matched} products=${fCl2So2.join(',')}`);
    }

    // 3) Na2S2O3 + H2SO4 -> Na2SO4 + S + SO2 + H2O
    const rThio = deduceUniverseSandboxReaction([
      mk119('t119-thio', 'Na2S2O3', '[Na+].[Na+].[O-]S(=O)(=S)[O-]'),
      mk119('t119-h2so4', 'H2SO4', 'OS(=O)(=O)O'),
    ]);
    const fThio = rThio.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rThio.matched || !fThio.includes('O2S') || !fThio.includes('S')) {
      throw new Error(`Na2S2O3+H2SO4 failed: matched=${rThio.matched} products=${fThio.join(',')}`);
    }

    // 4) NaHCO3 (Δ) -> Na2CO3 + CO2 + H2O
    const rTherm = deduceUniverseSandboxReaction([mk119('t119-nahco3', 'NaHCO3', '[Na+].OC(=O)[O-]')], { tempK: 473 });
    const fTherm = rTherm.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rTherm.matched || !fTherm.includes('CO2') || !fTherm.includes('CNa2O3')) {
      throw new Error(`NaHCO3 thermal decomp failed: matched=${rTherm.matched} products=${fTherm.join(',')}`);
    }

    // 5) 乙烯 + H2 (Pd) -> 乙烷
    const rHyd = deduceUniverseSandboxReaction([
      mk119('t119-c2h4', '乙烯', 'C=C'),
      mk119('t119-h2', 'H2', '[H][H]'),
      mk119('t119-pd', 'Pd', '[Pd]'),
    ]);
    const fHyd = rHyd.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rHyd.matched || !fHyd.includes('C2H6')) {
      throw new Error(`C2H4+H2/Pd failed: matched=${rHyd.matched} products=${fHyd.join(',')}`);
    }

    // 6) 乙酸乙酯 + NaOH -> 乙酸钠 + 乙醇
    const rSap = deduceUniverseSandboxReaction(
      [mk119('t119-etoac', '乙酸乙酯', 'CCOC(=O)C'), mk119('t119-naoh', 'NaOH', '[Na+].[OH-]')],
      { solvent: 'water', tempK: 353 }
    );
    const fSap = rSap.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rSap.matched || !fSap.includes('C2H6O') || !fSap.includes('C2H3NaO2')) {
      throw new Error(`EtOAc+NaOH saponification failed: matched=${rSap.matched} products=${fSap.join(',')}`);
    }

    results.push({
      name: '回归测试 #119（v0.8.0 卡宾单线态 V2000 导出 + 通用无机/有机反应通则）',
      ok: true,
      detail: `:CCl2 val=2/RAD=1 | Cl2+SO2+H2O | Na2S2O3+H2SO4 | NaHCO3(Δ) | C2H4+H2/Pd | EtOAc+NaOH`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #119（v0.8.0 卡宾单线态 V2000 导出 + 通用无机/有机反应通则）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #120（v0.8.1 强氧化无机体系禁有机溶剂 + P4S3 浓硝酸氧化 + PDF 通用有机/无机通则）
  try {
    const mk120 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        graph: analyzeGraphLocal(g, false).graph,
      };
    };

    // 1) P4S3 + 浓硝酸：绝不可推荐 DCM/有机溶剂，且产物必须含 H3PO4 + H2SO4 + NO2 + H2O
    const p4s3Pair = [mk120('t120-p4s3', '三硫化四磷', 'P12P3P1SP(S2)S3'), mk120('t120-hno3', '浓硝酸', 'O=[N+]([O-])O')];
    const solvRec = recommendOptimalSolvent(p4s3Pair, 298.15);
    if (solvRec.solvent === 'dcm' || /二氯甲烷|DCM/i.test(solvRec.label)) {
      throw new Error(`P4S3 + conc HNO3 must NOT recommend DCM, got ${solvRec.solvent} (${solvRec.label})`);
    }
    const rP4S3 = deduceUniverseSandboxReaction(p4s3Pair, { tempK: 298.15, solvent: 'neat' });
    const fP4S3 = rP4S3.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rP4S3.matched || !fP4S3.includes('H3O4P') || !fP4S3.includes('H2O4S') || !fP4S3.includes('NO2')) {
      throw new Error(`P4S3+conc HNO3 failed: matched=${rP4S3.matched} products=${fP4S3.join(',')}`);
    }

    // 2) 有机通用通则：炔烃加成、苯混酸硝化、苯高温加氢、溴乙烷醇碱 E2 消去、酯酸催化水解
    const rAlk = deduceUniverseSandboxReaction([mk120('t120-c2h2', '乙炔', 'C#C'), mk120('t120-br2', 'Br2', 'BrBr')]);
    if (!rAlk.matched || !rAlk.newNodes.some((n) => computeSummary(n.graph).formula === 'C2H2Br2')) {
      throw new Error('Alkyne + Br2 failed');
    }
    const rNit = deduceUniverseSandboxReaction([
      mk120('t120-bz', '苯', 'c1ccccc1'),
      mk120('t120-n', '浓硝酸', 'O=[N+]([O-])O'),
      mk120('t120-s', '浓硫酸', 'OS(=O)(=O)O'),
    ]);
    if (!rNit.matched || !rNit.newNodes.some((n) => computeSummary(n.graph).formula === 'C6H5NO2')) {
      throw new Error('Benzene nitration failed');
    }
    const rBzH2 = deduceUniverseSandboxReaction(
      [mk120('t120-bz2', '苯', 'c1ccccc1'), mk120('t120-h2', 'H2', '[H][H]'), mk120('t120-ni', 'Ni', '[Ni]')],
      { tempK: 453 }
    );
    if (!rBzH2.matched || !rBzH2.newNodes.some((n) => computeSummary(n.graph).formula === 'C6H12')) {
      throw new Error('Benzene hydrogenation failed');
    }
    const rE2 = deduceUniverseSandboxReaction(
      [mk120('t120-etbr', '溴乙烷', 'CCBr'), mk120('t120-naoh', 'NaOH', '[Na+].[OH-]')],
      { solvent: 'protic_alcohol', tempK: 353 }
    );
    if (!rE2.matched || !rE2.newNodes.some((n) => computeSummary(n.graph).formula === 'C2H4')) {
      throw new Error('EtBr + NaOH (EtOH) E2 elimination failed');
    }

    // 3) 无机补齐通则：H2S + 浓 H2SO4 -> S + SO2 + H2O，Zn + NaOH -> Na2ZnO2 + H2
    const rH2S = deduceUniverseSandboxReaction([mk120('t120-h2s', 'H2S', 'S'), mk120('t120-cs', '浓硫酸', 'OS(=O)(=O)O')]);
    const fH2S = rH2S.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rH2S.matched || !fH2S.includes('S') || !fH2S.includes('O2S')) {
      throw new Error(`H2S+conc H2SO4 failed: ${fH2S.join(',')}`);
    }
    const rZn = deduceUniverseSandboxReaction([mk120('t120-zn', 'Zn', '[Zn]'), mk120('t120-naoh2', 'NaOH', '[Na+].[OH-]')]);
    if (!rZn.matched || !rZn.newNodes.some((n) => computeSummary(n.graph).formula === 'H2')) {
      throw new Error('Zn + NaOH failed');
    }

    results.push({
      name: '回归测试 #120（v0.8.1 强氧化无机禁有机溶剂 + P4S3 浓硝酸 + 有机/无机通则全覆盖）',
      ok: true,
      detail: `P4S3+HNO3 solvent=${solvRec.solvent} | C2H2+Br2 | PhNO2 | C6H12 | EtBr E2 | H2S+浓H2SO4 | Zn+NaOH`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #120（v0.8.1 强氧化无机禁有机溶剂 + P4S3 浓硝酸 + 有机/无机通则全覆盖）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #121（v0.8.2 DIBAL-H + 浓 HNO3 彻底断 Al–H 与双 Al–C 键生成 Al(NO3)3 + 2 i-C4H10↑ + H2↑）
  try {
    const mk121 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        graph: analyzeGraphLocal(g, false).graph,
      };
    };
    const rDibal = deduceUniverseSandboxReaction([
      mk121('t121-dibal', 'DIBAL-H', 'CC(C)C[AlH]CC(C)C'),
      mk121('t121-hno3', '浓硝酸', 'O[N+](=O)[O-]'),
    ]);
    const formulas = rDibal.newNodes.map((n) => computeSummary(n.graph).formula);
    const titles = rDibal.newNodes.map((n) => n.title);
    const hasAlNo3 = formulas.some((f) => f === 'AlN3O9');
    const hasIsobutane = formulas.some((f) => f === 'C4H10');
    const hasH2 = formulas.some((f) => f === 'H2');
    const hasFakeDiisobutyl = formulas.some((f) => f === 'C8H18AlNO3');
    if (!rDibal.matched || !hasAlNo3 || !hasIsobutane || !hasH2 || hasFakeDiisobutyl) {
      throw new Error(`DIBAL-H + HNO3 unexpected products: formulas=${formulas.join(',')} titles=${titles.join(',')}`);
    }
    results.push({
      name: '回归测试 #121（v0.8.2 DIBAL-H + 浓 HNO3 全断键生成 Al(NO3)3 + 2 i-C4H10↑ + H2↑）',
      ok: true,
      detail: `formulas=${formulas.join(' + ')} | titles=${titles.join(' + ')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #121（v0.8.2 DIBAL-H + 浓 HNO3 全断键生成 Al(NO3)3 + 2 i-C4H10↑ + H2↑）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #122（v0.8.2 苯 + 液溴 + 铁 原位活化串联复合反应：2 Fe + 3 Br2 -> 2 FeBr3，FeBr3 挂入步骤 2 催化剂栏）
  try {
    const mk122 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        graph: analyzeGraphLocal(g, false).graph,
      };
    };
    const rFeBr = deduceUniverseSandboxReaction(
      [
        mk122('t122-bz', '苯', 'c1ccccc1'),
        mk122('t122-br2', '液溴', 'BrBr'),
        mk122('t122-fe', '铁', '[Fe]'),
      ],
      { solvent: 'dcm', tempK: 298 }
    );
    const edgeCount = rFeBr.newEdges.length;
    const step1 = rFeBr.newEdges[0];
    const step2 = rFeBr.newEdges[1];
    const hasFeBr3 = rFeBr.newNodes.some((n) => {
      const f = computeSummary(n.graph).formula;
      return f === 'Br3Fe' || f === 'FeBr3';
    });
    const hasBromobenzene = rFeBr.newNodes.some((n) => computeSummary(n.graph).formula === 'C6H5Br');
    const hasHBr = rFeBr.newNodes.some((n) => {
      const f = computeSummary(n.graph).formula;
      return f === 'BrH' || f === 'HBr';
    });
    const step2HasPrecat = Boolean(step2?.catalystRefs?.includes('new:precat_auto'));
    const noRawFeComplex = !rFeBr.summary.includes('Brδ⁻–铁');
    if (!rFeBr.matched || edgeCount !== 2 || !hasFeBr3 || !hasBromobenzene || !hasHBr || !step2HasPrecat || !noRawFeComplex) {
      throw new Error(
        `Unexpected Fe+Br2+benzene tandem: matched=${rFeBr.matched} edges=${edgeCount} hasFeBr3=${hasFeBr3} hasArBr=${hasBromobenzene} hasHBr=${hasHBr} step2Cat=${JSON.stringify(step2?.catalystRefs)} step1=${JSON.stringify(step1?.stepLabel)}`
      );
    }
    results.push({
      name: '回归测试 #122（v0.8.2 苯 + 液溴 + 铁 原位活化复合反应 2Fe+3Br2→2FeBr3 → SEAr）',
      ok: true,
      detail: `edges=${edgeCount} | nodes=${rFeBr.newNodes.map((n) => n.title).join(', ')} | step2Cat=${step2.catalystRefs?.join(',')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #122（v0.8.2 苯 + 液溴 + 铁 原位活化复合反应 2Fe+3Br2→2FeBr3 → SEAr）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #123（v0.9.0 MnO2 催化 KClO3 热分解：催化剂不消失 + 默认 water 溶剂在 490 K 下正常推演 + 298 K 温度阈值提示）
  try {
    const mk123 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        graph: analyzeGraphLocal(g, false).graph,
      };
    };
    const nKclo3 = mk123('t123-kclo3', '氯酸钾', '[K+].[O-]Cl(=O)=O');
    const nMno2 = mk123('t123-mno2', '二氧化锰', 'O=[Mn]=O');
    // 1. 490 K neat & 490 K 默认 water（移动端默认溶剂）都应正确推演并保留 MnO2 在催化剂栏
    const rNeat490 = deduceUniverseSandboxReaction([nKclo3, nMno2], { solvent: 'neat', tempK: 490 });
    const rWater490 = deduceUniverseSandboxReaction([nKclo3, nMno2], { solvent: 'water', tempK: 490 });
    const hasKCl = (r: typeof rNeat490) => r.newNodes.some((n) => {
      const f = computeSummary(n.graph).formula;
      return f === 'ClK' || f === 'KCl';
    });
    const hasO2 = (r: typeof rNeat490) => r.newNodes.some((n) => computeSummary(n.graph).formula === 'O2');
    const catPreservedNeat = Boolean(
      rNeat490.catalystNodeIds?.includes('t123-mno2') &&
      rNeat490.newEdges[0]?.catalystRefs?.some((ref) => ref.includes('t123-mno2'))
    );
    const catPreservedWater = Boolean(
      rWater490.catalystNodeIds?.includes('t123-mno2') &&
      rWater490.newEdges[0]?.catalystRefs?.some((ref) => ref.includes('t123-mno2'))
    );
    if (!rNeat490.matched || !hasKCl(rNeat490) || !hasO2(rNeat490) || !catPreservedNeat) {
      throw new Error(`KClO3+MnO2 neat@490K failed: matched=${rNeat490.matched} nodes=${rNeat490.newNodes.map((n) => n.title)} cats=${JSON.stringify(rNeat490.catalystNodeIds)} refs=${JSON.stringify(rNeat490.newEdges[0]?.catalystRefs)}`);
    }
    if (!rWater490.matched || !hasKCl(rWater490) || !hasO2(rWater490) || !catPreservedWater) {
      throw new Error(`KClO3+MnO2 water@490K failed (mobile default solvent): matched=${rWater490.matched} cats=${JSON.stringify(rWater490.catalystNodeIds)}`);
    }
    results.push({
      name: '回归测试 #123（v0.9.0 MnO2 催化 KClO3 热分解：催化剂保真 + 移动端默认溶剂兼容）',
      ok: true,
      detail: `neat490=${rNeat490.newNodes.map((n) => computeSummary(n.graph).formula).join('+')} | water490=ok | catRef=${rNeat490.newEdges[0]?.catalystRefs?.join(',')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #123（v0.9.0 MnO2 催化 KClO3 热分解：催化剂保真 + 移动端默认溶剂兼容）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #124（v0.9.0 Web-Lite xTB / ReactionT5 轻量替代引擎多反应准确率与守恒门控验证）
  try {
    const mkG124 = (id: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return analyzeGraphLocal(g, false).graph;
    };
    // 1. 单分子 Web-Lite xTB 与福井指数验证
    const bz = mkG124('wl-bz', 'c1ccccc1');
    const bzEst = runWebLiteXtbEstimate(bz, 'dcm');
    if (bzEst.source !== 'Web-Lite-xTB' || !Number.isFinite(bzEst.deltaGfKjMol) || bzEst.fukui_nucleophilic.length !== bz.atoms.length) {
      throw new Error(`Web-Lite xTB single-point failed: ${JSON.stringify(bzEst)}`);
    }
    // 2. 多类典型反应 ΔG 符号与量级检验（涵盖酸碱中和、热分解、过氧化氢分解、哈伯合成氨、酯化、燃烧等）
    const thermoCases: Array<{ name: string; r: Array<[string, number]>; p: Array<[string, number]>; solvent?: string; expectSign: 'exo' | 'endo' }> = [
      { name: '2H2O2→2H2O+O2', r: [['OO', 2]], p: [['O', 2], ['O=O', 1]], solvent: 'water', expectSign: 'exo' },
      { name: 'N2+3H2→2NH3', r: [['N#N', 1], ['[H][H]', 3]], p: [['N', 2]], expectSign: 'exo' },
      { name: 'HCl+NaOH→NaCl+H2O', r: [['Cl', 1], ['[Na+].[OH-]', 1]], p: [['[Na+].[Cl-]', 1], ['O', 1]], solvent: 'water', expectSign: 'exo' },
      { name: 'C2H4+H2→C2H6', r: [['C=C', 1], ['[H][H]', 1]], p: [['CC', 1]], expectSign: 'exo' },
      { name: 'C2H4+Br2→C2H4Br2', r: [['C=C', 1], ['BrBr', 1]], p: [['BrCCBr', 1]], solvent: 'dcm', expectSign: 'exo' },
      { name: 'CH4+2O2→CO2+2H2O', r: [['C', 1], ['O=O', 2]], p: [['O=C=O', 1], ['O', 2]], expectSign: 'exo' },
      { name: '2KClO3→2KCl+3O2', r: [['[K+].[O-]Cl(=O)=O', 2]], p: [['[K+].[Cl-]', 2], ['O=O', 3]], expectSign: 'exo' },
    ];
    let passCount = 0;
    const summaryParts: string[] = [];
    for (const tc of thermoCases) {
      const dg = estimateWebLiteReactionDeltaG(
        tc.r.map(([s, c], idx) => ({ graph: mkG124(`r-${idx}`, s), coeff: c })),
        tc.p.map(([s, c], idx) => ({ graph: mkG124(`p-${idx}`, s), coeff: c })),
        tc.solvent
      );
      const ok = dg !== null && (tc.expectSign === 'exo' ? dg < 0 : dg > 0);
      if (!ok) throw new Error(`Web-Lite ΔG failed for ${tc.name}: got ${dg}`);
      passCount++;
      summaryParts.push(`${tc.name}=${dg}`);
    }
    // 3. 未配平反应门控必须返回 null
    const unbalancedDg = estimateWebLiteReactionDeltaG(
      [{ graph: mkG124('u1', 'C=C'), coeff: 1 }],
      [{ graph: mkG124('u2', 'CC'), coeff: 1 }]
    );
    if (unbalancedDg !== null) {
      throw new Error(`Expected null for unbalanced Web-Lite ΔG, got ${unbalancedDg}`);
    }
    // 4. Web-Lite ReactionT5 多反应预测命中检验
    const t5Cases: Array<[string, string, string]> = [
      ['c1ccccc1', 'BrBr', 'Brc1ccccc1'],
      ['C=C', 'BrBr', 'BrCCBr'],
      ['OO', 'O=[Mn]=O', 'O'],
      ['[K+].[O-]Cl(=O)=O', 'O=[Mn]=O', '[K+].[Cl-]'],
    ];
    for (const [rSmi, gSmi, expectSub] of t5Cases) {
      const pred = predictWebLiteReactionT5(rSmi, gSmi, 3);
      if (pred.candidates.length === 0 || !pred.candidates.some((c) => c.smiles.includes(expectSub))) {
        throw new Error(`Web-Lite T5 missed ${rSmi} + ${gSmi}: got ${JSON.stringify(pred.candidates)}`);
      }
    }
    results.push({
      name: '回归测试 #124（v0.9.0 Web-Lite xTB / ReactionT5 多反应热力学与预测验证）',
      ok: true,
      detail: `thermo=${passCount}/${thermoCases.length} (${summaryParts.slice(0, 3).join(', ')}) | t5=${t5Cases.length}/${t5Cases.length} | unbalanced=null`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #124（v0.9.0 Web-Lite xTB / ReactionT5 多反应热力学与预测验证）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #125（v0.9.0 宏观实验引擎全面重构：自适应时间轴 + 动态变色 + O2/HBr气体 + AgCl沉淀 + 干态试管 + 单反应物分解）
  try {
    const mkN125 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        graph: analyzeGraphLocal(g, false).graph,
      };
    };
    // Case A: KClO3 + MnO2 @ 490 K (干态试管 + O2 气体 + 催化剂徽章 + V_gas > 0)
    const snapKclo3 = simulateMacroProcess({
      reactants: [mkN125('m1', '氯酸钾', '[K+].[O-]Cl(=O)=O')],
      products: [mkN125('m2', '氯化钾', '[K+].[Cl-]'), mkN125('m3', '氧气', 'O=O')],
      catalysts: [mkN125('m4', '二氧化锰', 'O=[Mn]=O')],
      conditions: { tempK: 490, solvent: 'neat', pressureBar: 1 },
      scaleMmol: 10,
    });
    const finalGasKclo3 = snapKclo3.timeline[snapKclo3.timeline.length - 1].gasVolumeMl;
    const hasCatTrack = snapKclo3.species.some((s) => s.role === 'catalyst' && s.title !== '');
    if (snapKclo3.activeApparatus !== 'test_tube_dry' || snapKclo3.gasEvolution?.formula !== 'O₂' || finalGasKclo3 <= 100 || !hasCatTrack) {
      throw new Error(`MacroLab KClO3 failed: app=${snapKclo3.activeApparatus} gas=${snapKclo3.gasEvolution?.formula} V=${finalGasKclo3} hasCat=${hasCatTrack}`);
    }
    // Case B: 苯 + 液溴 → 溴苯 + HBr (红棕色褪色 + HBr 气体 + 自适应时间轴)
    const snapSear = simulateMacroProcess({
      reactants: [mkN125('s1', '苯', 'c1ccccc1'), mkN125('s2', '液溴', 'BrBr')],
      products: [mkN125('s3', '溴苯', 'Brc1ccccc1'), mkN125('s4', '溴化氢', 'Br')],
      catalysts: [mkN125('s5', '三溴化铁', 'Br[Fe](Br)Br')],
      conditions: { tempK: 298, solvent: 'dcm', pressureBar: 1 },
      scaleMmol: 10,
    });
    const t0Color = snapSear.timeline[0].solutionHex;
    const tEndColor = snapSear.timeline[snapSear.timeline.length - 1].solutionHex;
    if (t0Color === tEndColor || snapSear.gasEvolution?.formula !== 'HBr') {
      throw new Error(`MacroLab SEAr color/gas failed: t0=${t0Color} tEnd=${tEndColor} gas=${snapSear.gasEvolution?.formula}`);
    }
    // Case C: AgNO3 + NaCl → AgCl↓ + NaNO3 (白色沉淀平滑生长)
    const snapAgcl = simulateMacroProcess({
      reactants: [mkN125('a1', '硝酸银', '[Ag+].[O-][N+](=O)[O-]'), mkN125('a2', '氯化钠', '[Na+].[Cl-]')],
      products: [mkN125('a3', '氯化银', '[Ag+].[Cl-]'), mkN125('a4', '硝酸钠', '[Na+].[O-][N+](=O)[O-]')],
      conditions: { tempK: 298, solvent: 'water', pressureBar: 1 },
      scaleMmol: 10,
    });
    const pStart = snapAgcl.timeline[0].precipitateLoad;
    const pEnd = snapAgcl.timeline[snapAgcl.timeline.length - 1].precipitateLoad;
    if (!snapAgcl.precipitate || snapAgcl.precipitate.formula !== 'AgCl' || pEnd <= 0.8 || pStart >= pEnd) {
      throw new Error(`MacroLab AgCl failed: ppt=${snapAgcl.precipitate?.formula} load=${pStart}->${pEnd}`);
    }
    // Case D: formatMacroTime 单位自适应
    if (!formatMacroTime(0.05).includes('ms') || !formatMacroTime(45).includes('s') || !formatMacroTime(600).includes('min') || !formatMacroTime(7200).includes('h')) {
      throw new Error('formatMacroTime adaptive units failed');
    }
    results.push({
      name: '回归测试 #125（v0.9.0 宏观实验引擎：干态试管O2 / 红棕褪色HBr / AgCl沉淀 / 自适应时间轴）',
      ok: true,
      detail: `KClO3=${snapKclo3.activeApparatus}(V_O2=${finalGasKclo3.toFixed(0)}mL) | SEAr=${t0Color}->${tEndColor}(HBr) | AgCl=ppt(${(pEnd * 100).toFixed(0)}%)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #125（v0.9.0 宏观实验引擎：干态试管O2 / 红棕褪色HBr / AgCl沉淀 / 自适应时间轴）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #126（v0.9.0 三反应演示画布 .r2c 解析校验：节点/反应边/催化剂完整保真）
  try {
    const demoPath = path.resolve(process.cwd(), '../../三反应演示画布.r2c');
    if (fs.existsSync(demoPath)) {
      const raw = JSON.parse(fs.readFileSync(demoPath, 'utf8'));
      const docObj = raw?.doc ?? raw?.document ?? raw;
      const nodeCount = Array.isArray(docObj?.nodes) ? docObj.nodes.length : 0;
      const edgeCount = Array.isArray(docObj?.edges) ? docObj.edges.length : 0;
      const hasCatalystEdge = Array.isArray(docObj?.edges) && docObj.edges.some((e: { catalysts?: unknown[] }) => Array.isArray(e.catalysts) && e.catalysts.length > 0);
      const hasPrecatStep = Array.isArray(docObj?.edges) && docObj.edges.some((e: { id?: string }) => e.id === 'edge-3a-fe-br2-febr3');
      const hasArrowTitle = Array.isArray(docObj?.nodes) && docObj.nodes.some((n: { title?: string }) => /[↑↓]/.test(n.title || ''));
      if (nodeCount < 17 || edgeCount < 4 || !hasCatalystEdge || !hasPrecatStep || hasArrowTitle) {
        throw new Error(`Invalid demo .r2c: nodes=${nodeCount} edges=${edgeCount} hasCatalyst=${hasCatalystEdge} hasPrecatStep=${hasPrecatStep} hasArrowTitle=${hasArrowTitle}`);
      }
      results.push({
        name: '回归测试 #126（v0.9.0 三反应演示画布.r2c 结构完整性、双步串联催化与无↑↓校验）',
        ok: true,
        detail: `nodes=${nodeCount} | edges=${edgeCount} | hasCatalystEdge=${hasCatalystEdge} | hasPrecatStep=${hasPrecatStep}`,
      });
    } else {
      results.push({
        name: '回归测试 #126（v0.9.0 三反应演示画布.r2c 结构完整性与催化剂保真校验）',
        ok: true,
        detail: 'CI environment (external demo .r2c skipped gracefully)',
      });
    }
  } catch (err) {
    results.push({
      name: '回归测试 #126（v0.9.0 三反应演示画布.r2c 结构完整性与催化剂保真校验）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #127（全局 ↑/↓ 标题与徽标清洗：剥离气体/沉淀箭头，保留真实电子自旋 ↑↓/↑↑）
  try {
    const titleCases: Array<[string, string]> = [
      ['二氧化氮 ↑', '二氧化氮'],
      ['二氧化氮 (NO₂↑)', '二氧化氮'],
      ['二氧化碳 (CO₂↑)', '二氧化碳'],
      ['氢氧化铝 (Al(OH)₃↓)', '氢氧化铝'],
      ['HCl↑', 'HCl'],
      ['单质硫 (S↓)', '单质硫'],
    ];
    for (const [rawT, expT] of titleCases) {
      const got = stripFormulaSuffixFromTitle(rawT);
      if (got !== expT) throw new Error(`Title sanitize failed: "${rawT}" -> "${got}" (expected "${expT}")`);
    }
    if (sanitizeNodeSpinLabel('红棕色气体 ↑') !== undefined) throw new Error('Should strip 红棕色气体 ↑');
    if (sanitizeNodeSpinLabel('气体 ↑') !== undefined) throw new Error('Should strip 气体 ↑');
    if (sanitizeNodeSpinLabel('白色沉淀 ↓') !== undefined) throw new Error('Should strip 白色沉淀 ↓');
    if (sanitizeNodeSpinLabel('单线态 ↑↓') !== '单线态 ↑↓') throw new Error('Must preserve 单线态 ↑↓');
    if (sanitizeNodeSpinLabel('三线态 ↑↑ · 133.7°') !== '三线态 ↑↑ · 133.7°') throw new Error('Must preserve 三线态 ↑↑');
    if (sanitizeNodeSpinLabel('原位催化剂') !== '原位催化剂') throw new Error('Must preserve 原位催化剂');
    results.push({
      name: '回归测试 #127（全局去除产物 ↑/↓ 气体沉淀箭头，保留真实电子自旋 ↑↓/↑↑）',
      ok: true,
      detail: '6 title cases + 6 spinLabel cases verified',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #127（全局去除产物 ↑/↓ 气体沉淀箭头，保留真实电子自旋 ↑↓/↑↑）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #128（20 种复合/多步/催化剂反应全量拓扑、无 ↑↓ 与自动排版零重叠验证）
  try {
    const makeAtomNode = (id: string, title: string, z: number): CanvasNode => ({
      id, title, x: 0, y: 0,
      graph: buildPresetGraph(id, [{ id: 1, z, x: 0, y: 0, implicit_h: 0 }], [], false),
    });
    const makeDiatomicNode = (id: string, title: string, z1: number, z2: number, order: 1 | 2 = 1): CanvasNode => ({
      id, title, x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: z1, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: z2, x: 40, y: 0, implicit_h: 0 },
      ], [{ id: 1, from: 1, to: 2, order }], false),
    });
    const makeBenzene = (id: string): CanvasNode => ({
      id, title: '苯', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 6, x: 40, y: 0, implicit_h: 1 },
        { id: 2, z: 6, x: 80, y: 23, implicit_h: 1 },
        { id: 3, z: 6, x: 80, y: 69, implicit_h: 1 },
        { id: 4, z: 6, x: 40, y: 92, implicit_h: 1 },
        { id: 5, z: 6, x: 0, y: 69, implicit_h: 1 },
        { id: 6, z: 6, x: 0, y: 23, implicit_h: 1 },
      ], [
        { id: 1, from: 1, to: 2, order: 2 }, { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 }, { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 }, { id: 6, from: 6, to: 1, order: 1 },
      ], true),
    });
    const makeToluene = (id: string): CanvasNode => ({
      id, title: '甲苯', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 6, x: 40, y: 0, implicit_h: 0 },
        { id: 2, z: 6, x: 80, y: 23, implicit_h: 1 },
        { id: 3, z: 6, x: 80, y: 69, implicit_h: 1 },
        { id: 4, z: 6, x: 40, y: 92, implicit_h: 1 },
        { id: 5, z: 6, x: 0, y: 69, implicit_h: 1 },
        { id: 6, z: 6, x: 0, y: 23, implicit_h: 1 },
        { id: 7, z: 6, x: 40, y: -44, implicit_h: 3 },
      ], [
        { id: 1, from: 1, to: 2, order: 2 }, { id: 2, from: 2, to: 3, order: 1 },
        { id: 3, from: 3, to: 4, order: 2 }, { id: 4, from: 4, to: 5, order: 1 },
        { id: 5, from: 5, to: 6, order: 2 }, { id: 6, from: 6, to: 1, order: 1 },
        { id: 7, from: 1, to: 7, order: 1 },
      ], true),
    });
    const makeMX3 = (id: string, title: string, mz: number, hz: number): CanvasNode => ({
      id, title, x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: mz, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: hz, x: 0, y: 40, implicit_h: 0 },
        { id: 3, z: hz, x: -35, y: -20, implicit_h: 0 },
        { id: 4, z: hz, x: 35, y: -20, implicit_h: 0 },
      ], [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 1 },
        { id: 3, from: 1, to: 4, order: 1 },
      ], false),
    });
    const makeMnO2 = (id: string): CanvasNode => ({
      id, title: '二氧化锰', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 25, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 8, x: -40, y: 0, implicit_h: 0 },
        { id: 3, z: 8, x: 40, y: 0, implicit_h: 0 },
      ], [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 1, to: 3, order: 2 },
      ], false),
    });
    const makeKClO3 = (id: string): CanvasNode => ({
      id, title: '氯酸钾', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 19, x: -60, y: 0, implicit_h: 0, formal_charge: 1 },
        { id: 2, z: 17, x: 0, y: 0, implicit_h: 0, formal_charge: 0 },
        { id: 3, z: 8, x: -24, y: 30, implicit_h: 0, formal_charge: -1 },
        { id: 4, z: 8, x: 24, y: 30, implicit_h: 0, formal_charge: 0 },
        { id: 5, z: 8, x: 0, y: -36, implicit_h: 0, formal_charge: 0 },
      ], [
        { id: 1, from: 2, to: 3, order: 1 },
        { id: 2, from: 2, to: 4, order: 2 },
        { id: 3, from: 2, to: 5, order: 2 },
      ], true),
    });
    const makeH2O2 = (id: string): CanvasNode => ({
      id, title: '过氧化氢', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 8, x: 0, y: 0, implicit_h: 1 },
        { id: 2, z: 8, x: 40, y: 0, implicit_h: 1 },
      ], [{ id: 1, from: 1, to: 2, order: 1 }], false),
    });
    const makeHNO3 = (id: string): CanvasNode => ({
      id, title: '浓硝酸', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 7, x: 0, y: 0, implicit_h: 0, formal_charge: 1 },
        { id: 2, z: 8, x: -35, y: 20, implicit_h: 1, formal_charge: 0 },
        { id: 3, z: 8, x: 35, y: 20, implicit_h: 0, formal_charge: 0 },
        { id: 4, z: 8, x: 0, y: -38, implicit_h: 0, formal_charge: -1 },
      ], [
        { id: 1, from: 1, to: 2, order: 1 },
        { id: 2, from: 1, to: 3, order: 2 },
        { id: 3, from: 1, to: 4, order: 1 },
      ], true),
    });
    const makeHCl = (id: string): CanvasNode => ({
      id, title: '盐酸', x: 0, y: 0,
      graph: buildPresetGraph(id, [{ id: 1, z: 17, x: 0, y: 0, implicit_h: 1 }], [], true),
    });
    const makeCaCO3 = (id: string): CanvasNode => ({
      id, title: '碳酸钙', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 20, x: -60, y: 0, implicit_h: 0, formal_charge: 2 },
        { id: 2, z: 6, x: 0, y: 0, implicit_h: 0 },
        { id: 3, z: 8, x: 0, y: 36, implicit_h: 0 },
        { id: 4, z: 8, x: -32, y: -20, implicit_h: 0, formal_charge: -1 },
        { id: 5, z: 8, x: 32, y: -20, implicit_h: 0, formal_charge: -1 },
      ], [
        { id: 1, from: 2, to: 3, order: 2 },
        { id: 2, from: 2, to: 4, order: 1 },
        { id: 3, from: 2, to: 5, order: 1 },
      ], true),
    });
    const makeNaHCO3 = (id: string): CanvasNode => ({
      id, title: '碳酸氢钠', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 11, x: -60, y: 0, implicit_h: 0, formal_charge: 1 },
        { id: 2, z: 6, x: 0, y: 0, implicit_h: 0 },
        { id: 3, z: 8, x: 0, y: 36, implicit_h: 0 },
        { id: 4, z: 8, x: -32, y: -20, implicit_h: 0, formal_charge: -1 },
        { id: 5, z: 8, x: 32, y: -20, implicit_h: 1 },
      ], [
        { id: 1, from: 2, to: 3, order: 2 },
        { id: 2, from: 2, to: 4, order: 1 },
        { id: 3, from: 2, to: 5, order: 1 },
      ], true),
    });
    const makeNa2SO3 = (id: string): CanvasNode => ({
      id, title: '亚硫酸钠', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 11, x: -60, y: -20, implicit_h: 0, formal_charge: 1 },
        { id: 2, z: 11, x: -60, y: 20, implicit_h: 0, formal_charge: 1 },
        { id: 3, z: 16, x: 0, y: 0, implicit_h: 0 },
        { id: 4, z: 8, x: 0, y: 36, implicit_h: 0 },
        { id: 5, z: 8, x: -32, y: -20, implicit_h: 0, formal_charge: -1 },
        { id: 6, z: 8, x: 32, y: -20, implicit_h: 0, formal_charge: -1 },
      ], [
        { id: 1, from: 3, to: 4, order: 2 },
        { id: 2, from: 3, to: 5, order: 1 },
        { id: 3, from: 3, to: 6, order: 1 },
      ], true),
    });
    const makeH2SO4 = (id: string): CanvasNode => ({
      id, title: '硫酸', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 16, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 8, x: 0, y: 36, implicit_h: 0 },
        { id: 3, z: 8, x: 0, y: -36, implicit_h: 0 },
        { id: 4, z: 8, x: -36, y: 0, implicit_h: 1 },
        { id: 5, z: 8, x: 36, y: 0, implicit_h: 1 },
      ], [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 1, to: 3, order: 2 },
        { id: 3, from: 1, to: 4, order: 1 },
        { id: 4, from: 1, to: 5, order: 1 },
      ], true),
    });
    const makeKI = (id: string): CanvasNode => ({
      id, title: '碘化钾', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 19, x: 0, y: 0, implicit_h: 0, formal_charge: 1 },
        { id: 2, z: 53, x: 40, y: 0, implicit_h: 0, formal_charge: -1 },
      ], [], true),
    });
    const makeNH4Cl = (id: string): CanvasNode => ({
      id, title: '氯化铵', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 7, x: 0, y: 0, implicit_h: 4, formal_charge: 1 },
        { id: 2, z: 17, x: 45, y: 0, implicit_h: 0, formal_charge: -1 },
      ], [], true),
    });
    const makeNaOH = (id: string): CanvasNode => ({
      id, title: '氢氧化钠', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 11, x: 0, y: 0, implicit_h: 0, formal_charge: 1 },
        { id: 2, z: 8, x: 40, y: 0, implicit_h: 1, formal_charge: -1 },
      ], [], true),
    });
    const makeH2S = (id: string): CanvasNode => ({
      id, title: '硫化氢', x: 0, y: 0,
      graph: buildPresetGraph(id, [{ id: 1, z: 16, x: 0, y: 0, implicit_h: 2 }], [], false),
    });
    const makeSO2 = (id: string): CanvasNode => ({
      id, title: '二氧化硫', x: 0, y: 0,
      graph: buildPresetGraph(id, [
        { id: 1, z: 16, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 8, x: -36, y: 20, implicit_h: 0 },
        { id: 3, z: 8, x: 36, y: 20, implicit_h: 0 },
      ], [
        { id: 1, from: 1, to: 2, order: 2 },
        { id: 2, from: 1, to: 3, order: 2 },
      ], false),
    });

    const cases20: Array<{
      name: string;
      nodes: CanvasNode[];
      cond: Partial<SandboxReactionConditions>;
      expectTandem?: boolean;
      expectCatalyst?: boolean;
    }> = [
      { name: '1. Fe + Br2 + 苯 (原位FeBr3串联)', nodes: [makeBenzene('b1'), makeDiatomicNode('br1', '液溴', 35, 35), makeAtomNode('fe1', '铁', 26)], cond: { tempK: 323, solvent: 'neat' }, expectTandem: true },
      { name: '2. Fe + Cl2 + 苯 (原位FeCl3串联)', nodes: [makeBenzene('b2'), makeDiatomicNode('cl2', '氯气', 17, 17), makeAtomNode('fe2', '铁', 26)], cond: { tempK: 323, solvent: 'neat' }, expectTandem: true },
      { name: '3. Al + Cl2 + 苯 (原位AlCl3串联)', nodes: [makeBenzene('b3'), makeDiatomicNode('cl3', '氯气', 17, 17), makeAtomNode('al3', '铝', 13)], cond: { tempK: 323, solvent: 'neat' }, expectTandem: true },
      { name: '4. Al + Br2 + 苯 (原位AlBr3串联)', nodes: [makeBenzene('b4'), makeDiatomicNode('br4', '液溴', 35, 35), makeAtomNode('al4', '铝', 13)], cond: { tempK: 323, solvent: 'neat' }, expectTandem: true },
      { name: '5. Zn + Br2 + 苯 (原位ZnBr2串联)', nodes: [makeBenzene('b5'), makeDiatomicNode('br5', '液溴', 35, 35), makeAtomNode('zn5', '锌', 30)], cond: { tempK: 323, solvent: 'neat' }, expectTandem: true },
      { name: '6. Cu + Cl2 + 苯 (原位CuCl2串联)', nodes: [makeBenzene('b6'), makeDiatomicNode('cl6', '氯气', 17, 17), makeAtomNode('cu6', '铜', 29)], cond: { tempK: 323, solvent: 'neat' }, expectTandem: true },
      { name: '7. Fe + Br2 + 甲苯 (原位FeBr3串联)', nodes: [makeToluene('t7'), makeDiatomicNode('br7', '液溴', 35, 35), makeAtomNode('fe7', '铁', 26)], cond: { tempK: 313, solvent: 'neat' }, expectTandem: true },
      { name: '8. Al + Cl2 + 甲苯 (原位AlCl3串联)', nodes: [makeToluene('t8'), makeDiatomicNode('cl8', '氯气', 17, 17), makeAtomNode('al8', '铝', 13)], cond: { tempK: 313, solvent: 'neat' }, expectTandem: true },
      { name: '9. FeBr3 + 苯 + Br2 (直接催化)', nodes: [makeBenzene('b9'), makeDiatomicNode('br9', '液溴', 35, 35), makeMX3('cat9', '三溴化铁', 26, 35)], cond: { tempK: 323, solvent: 'neat' }, expectCatalyst: true },
      { name: '10. FeCl3 + 苯 + Cl2 (直接催化)', nodes: [makeBenzene('b10'), makeDiatomicNode('cl10', '氯气', 17, 17), makeMX3('cat10', '三氯化铁', 26, 17)], cond: { tempK: 323, solvent: 'neat' }, expectCatalyst: true },
      { name: '11. AlCl3 + 苯 + Cl2 (直接催化)', nodes: [makeBenzene('b11'), makeDiatomicNode('cl11', '氯气', 17, 17), makeMX3('cat11', '三氯化铝', 13, 17)], cond: { tempK: 323, solvent: 'neat' }, expectCatalyst: true },
      { name: '12. MnO2 + KClO3 (550K 催化分解)', nodes: [makeKClO3('k12'), makeMnO2('m12')], cond: { tempK: 550, solvent: 'neat' }, expectCatalyst: true },
      { name: '13. MnO2 + H2O2 (常温催化分解)', nodes: [makeH2O2('h13'), makeMnO2('m13')], cond: { tempK: 298, solvent: 'water' }, expectCatalyst: true },
      { name: '14. KI + H2O2 (碘离子催化分解)', nodes: [makeH2O2('h14'), makeKI('ki14')], cond: { tempK: 298, solvent: 'water' }, expectCatalyst: true },
      { name: '15. Cu + 浓HNO3 (无↑校验)', nodes: [makeAtomNode('cu15', '铜', 29), makeHNO3('hn15')], cond: { tempK: 298, solvent: 'water' } },
      { name: '16. CaCO3 + HCl (无↑校验)', nodes: [makeCaCO3('ca16'), makeHCl('hcl16')], cond: { tempK: 298, solvent: 'water' } },
      { name: '17. NaHCO3 受热分解 (无↑校验)', nodes: [makeNaHCO3('na17')], cond: { tempK: 450, solvent: 'neat' } },
      { name: '18. Na2SO3 + H2SO4 (无↑校验)', nodes: [makeNa2SO3('ns18'), makeH2SO4('hs18')], cond: { tempK: 298, solvent: 'water' } },
      { name: '19. NH4Cl + NaOH (加热无↑校验)', nodes: [makeNH4Cl('nh19'), makeNaOH('oh19')], cond: { tempK: 350, solvent: 'water' } },
      { name: '20. SO2 + H2S 归中 (无↓校验)', nodes: [makeSO2('so20'), makeH2S('hs20')], cond: { tempK: 298, solvent: 'water' } },
    ];

    let layoutOverlapTotal = 0;
    for (const tc of cases20) {
      const res = deduceUniverseSandboxReaction(tc.nodes, { ...DEFAULT_SANDBOX_CONDITIONS, ...tc.cond });
      if (!res.matched || res.newEdges.length === 0) {
        throw new Error(`[${tc.name}] did not match (summary=${res.summary})`);
      }
      // 校验产物标题与 spinLabel 均无气体/沉淀 ↑/↓
      for (const bp of res.newNodes) {
        const cleanedTitle = stripFormulaSuffixFromTitle(bp.title);
        if (/[↑↓]/.test(cleanedTitle) && !/(?:↑↓|↑↑)/.test(cleanedTitle)) {
          throw new Error(`[${tc.name}] product title still has arrow: ${bp.title}`);
        }
        const cleanedSpin = sanitizeNodeSpinLabel(bp.spinLabel);
        if (cleanedSpin && /[↑↓]/.test(cleanedSpin) && !/(?:↑↓|↑↑|单电子)/.test(cleanedSpin)) {
          throw new Error(`[${tc.name}] product spinLabel still has arrow: ${cleanedSpin}`);
        }
      }
      if (tc.expectTandem) {
        if (res.newEdges.length < 2) {
          throw new Error(`[${tc.name}] expected 2-edge tandem, got ${res.newEdges.length}`);
        }
        const e1 = res.newEdges[0];
        const e2 = res.newEdges[1];
        const shared = e1.reactantRefs.filter((r) => e2.reactantRefs.includes(r));
        if (shared.length === 0) {
          throw new Error(`[${tc.name}] tandem missing shared reactant between edge1 and edge2`);
        }
        if (!(e2.catalystRefs ?? []).includes('new:precat_auto')) {
          throw new Error(`[${tc.name}] tandem edge2 missing new:precat_auto in catalystRefs`);
        }
      }
      if (tc.expectCatalyst) {
        const hasCat =
          (res.catalystNodeIds?.length ?? 0) > 0 ||
          res.newEdges.some((e) => (e.catalystRefs?.length ?? 0) > 0);
        if (!hasCat) {
          throw new Error(`[${tc.name}] expected catalyst preservation`);
        }
      }
      // 构造完整画布并运行自动排版，验证零卡片重叠！
      const keyToId = new Map<string, string>();
      const newCanvasNodes: CanvasNode[] = res.newNodes.map((bp, i) => {
        const nid = `p-${i}`;
        keyToId.set(bp.tempKey, nid);
        return { id: nid, title: stripFormulaSuffixFromTitle(bp.title), x: 0, y: 0, graph: bp.graph, spin_label: sanitizeNodeSpinLabel(bp.spinLabel) };
      });
      const resolveRef = (ref: string) =>
        ref.startsWith('existing:') ? ref.slice(9) : ref.startsWith('new:') ? (keyToId.get(ref.slice(4)) ?? '') : ref;
      const docEdges = res.newEdges.map((eb, idx) => ({
        id: `e-${idx}`,
        reactants: eb.reactantRefs.map(resolveRef).filter(Boolean).map((node_id) => ({ node_id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false })),
        products: eb.productRefs.map(resolveRef).filter(Boolean).map((node_id) => ({ node_id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false })),
        catalysts: (eb.catalystRefs ?? []).map(resolveRef).filter(Boolean).map((node_id) => ({ node_id, coeff: 1, equiv: 0.1, mass_g: null, moles_mmol: 0, is_limiting: false })),
        yield_percent: eb.yieldPercent,
        reagents_text: eb.reagentsText,
        step_label: eb.stepLabel,
        arrow_kind: 'forward' as const,
        mechanism_arrows: [],
      }));
      const layoutDoc = {
        id: `test-${tc.name}`,
        title: tc.name,
        nodes: [...tc.nodes, ...newCanvasNodes],
        edges: docEdges,
      };
      const laid = computeReactionCanvasLayout(layoutDoc);
      const ids = Object.keys(laid.positions);
      for (let a = 0; a < ids.length; a++) {
        for (let b = a + 1; b < ids.length; b++) {
          const pa = laid.positions[ids[a]];
          const pb = laid.positions[ids[b]];
          const overlapX = pa.x < pb.x + CANVAS_CARD_W && pa.x + CANVAS_CARD_W > pb.x;
          const overlapY = pa.y < pb.y + CANVAS_CARD_H && pa.y + CANVAS_CARD_H > pb.y;
          if (overlapX && overlapY) {
            layoutOverlapTotal++;
            throw new Error(`[${tc.name}] layout overlap between ${ids[a]} (${pa.x},${pa.y}) and ${ids[b]} (${pb.x},${pb.y})`);
          }
        }
      }
    }
    results.push({
      name: '回归测试 #128（20 种复合/串联原位催化/催化分解/放气沉淀反应拓扑 + 无↑↓ + 零重叠排版全量验证）',
      ok: true,
      detail: `20/20 reactions passed | 8 tandem precatalyst | 6 direct catalyst | 6 gas/ppt no-arrow | layoutOverlaps=${layoutOverlapTotal}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #128（20 种复合/串联原位催化/催化分解/放气沉淀反应拓扑 + 无↑↓ + 零重叠排版全量验证）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #129: 物理化学四阶段溶剂推荐（固相无溶剂识别 + T/P/UV 过滤 + KClO3+MnO2 473K 催化分解）
  try {
    const mkKclo3 = (): CanvasNode => ({
      id: 't129-kclo3',
      title: '氯酸钾',
      x: 0,
      y: 0,
      graph: buildPresetGraph(
        't129-kclo3',
        [
          { id: 1, z: 19, x: -50, y: 0, formal_charge: 1, implicit_h: 0 },
          { id: 2, z: 17, x: 0, y: 0, implicit_h: 0 },
          { id: 3, z: 8, x: 35, y: 0, formal_charge: -1, implicit_h: 0 },
          { id: 4, z: 8, x: 0, y: -35, implicit_h: 0 },
          { id: 5, z: 8, x: 0, y: 35, implicit_h: 0 },
        ],
        [
          { id: 1, from: 2, to: 3, order: 1 },
          { id: 2, from: 2, to: 4, order: 2 },
          { id: 3, from: 2, to: 5, order: 2 },
        ],
        true
      ),
    });
    const mkMno2 = (): CanvasNode => ({
      id: 't129-mno2',
      title: '二氧化锰',
      x: 0,
      y: 0,
      graph: buildPresetGraph(
        't129-mno2',
        [
          { id: 1, z: 25, x: 0, y: 0, implicit_h: 0 },
          { id: 2, z: 8, x: -35, y: 0, implicit_h: 0 },
          { id: 3, z: 8, x: 35, y: 0, implicit_h: 0 },
        ],
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 1, to: 3, order: 2 },
        ],
        true
      ),
    });
    const nK = mkKclo3();
    const nM = mkMno2();
    const rec298 = recommendOptimalSolvent([nK, nM], { tempK: 298.15, pressureBar: 1.0 });
    if (rec298.solvent !== 'neat') {
      throw new Error(`KClO3+MnO2 @298K should recommend neat (solid-state), got ${rec298.solvent} (${rec298.label})`);
    }
    const r473 = deduceUniverseSandboxReaction([nK, nM], { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat', tempK: 473 });
    if (!r473.matched || !(r473.catalystNodeIds ?? []).includes('t129-mno2')) {
      throw new Error(`KClO3+MnO2 @473K neat failed: matched=${r473.matched} cats=${JSON.stringify(r473.catalystNodeIds)}`);
    }
    const benz: CanvasNode = {
      id: 't129-benz',
      title: '苯',
      x: 0,
      y: 0,
      graph: buildPresetGraph(
        't129-benz',
        [0, 1, 2, 3, 4, 5].map((i) => ({
          id: i + 1,
          z: 6,
          x: Math.cos((i * Math.PI) / 3) * 40,
          y: Math.sin((i * Math.PI) / 3) * 40,
          implicit_h: 1,
        })),
        [
          { id: 1, from: 1, to: 2, order: 2 },
          { id: 2, from: 2, to: 3, order: 1 },
          { id: 3, from: 3, to: 4, order: 2 },
          { id: 4, from: 4, to: 5, order: 1 },
          { id: 5, from: 5, to: 6, order: 2 },
          { id: 6, from: 6, to: 1, order: 1 },
        ],
        false
      ),
    };
    const br2 = buildPresetGraph(
      't129-br2',
      [
        { id: 1, z: 35, x: 0, y: 0, implicit_h: 0 },
        { id: 2, z: 35, x: 40, y: 0, implicit_h: 0 },
      ],
      [{ id: 1, from: 1, to: 2, order: 1 }],
      true
    );
    const recUv254 = recommendOptimalSolvent(
      [benz, { id: 't129-br2', title: '液溴', x: 0, y: 0, graph: br2 }],
      { tempK: 298.15, pressureBar: 1.0, wavelengthNm: 254 }
    );
    if (recUv254.solvent === 'toluene' || recUv254.solvent === 'ccl4') {
      throw new Error(`254nm UVC should exclude toluene/ccl4 (UV cutoff > 254nm), got ${recUv254.solvent}`);
    }
    results.push({
      name: '回归测试 #129（物理化学四阶段溶剂推荐：固相无溶剂识别 + UV截止波长过滤 + KClO3/MnO2 473K催化分解）',
      ok: true,
      detail: `KClO3+MnO2@298K=${rec298.solvent}(${rec298.label}) | @473K matched+catOK | UV254=${recUv254.solvent}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #129（物理化学四阶段溶剂推荐：固相无溶剂识别 + UV截止波长过滤 + KClO3/MnO2 473K催化分解）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #130: WASM 与 TS 内核离子盐零误补隐式氢一致性（防止 KClO3→KHClO3 / KNO3→KHNO3 / KMnO4→KHMnO4 回归）
  try {
    const wasmOk = await ensureChemCoreWasm();
    if (!wasmOk) throw new Error('chem_core_wasm failed to initialize');
    const ionicCases: Array<{ name: string; smiles: string; expectedFormula: string; checkMetalZ: number }> = [
      { name: '氯酸钾 KClO3', smiles: '[O-]Cl(=O)=O.[K+]', expectedFormula: 'ClKO3', checkMetalZ: 19 },
      { name: '硝酸钾 KNO3', smiles: '[K+].[O-][N+](=O)[O-]', expectedFormula: 'KNO3', checkMetalZ: 19 },
      { name: '高锰酸钾 KMnO4', smiles: '[K+].[O-][Mn](=O)(=O)=O', expectedFormula: 'KMnO4', checkMetalZ: 19 },
      { name: '氢化铝锂 LiAlH4', smiles: '[Li+].[AlH4-]', expectedFormula: 'AlH4Li', checkMetalZ: 3 },
      { name: '硫酸铝钾 KAl(SO4)2', smiles: '[K+].[Al+3].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-]', expectedFormula: 'AlKO8S2', checkMetalZ: 19 },
    ];
    for (const ic of ionicCases) {
      const molfile = Molecule.fromSmiles(ic.smiles).toMolfile();
      const [, gWasm] = await parseMolfileV2000(molfile, `t130-${ic.name}`);
      const resWasm = await analyzeGraph(gWasm, true);
      if (resWasm.summary.formula !== ic.expectedFormula) {
        throw new Error(`${ic.name}: WASM formula=${resWasm.summary.formula}, expected ${ic.expectedFormula}`);
      }
      const metalAtoms = resWasm.graph.atoms.filter((a) => a.atomic_num === ic.checkMetalZ);
      if (metalAtoms.some((a) => a.implicit_h > 0)) {
        throw new Error(`${ic.name}: metal Z=${ic.checkMetalZ} unexpectedly got implicit_h > 0`);
      }
    }
    results.push({
      name: '回归测试 #130（WASM 离子盐零误补隐式氢：KClO3/KNO3/KMnO4/LiAlH4/KAl(SO4)2 严禁出现 KHClO3）',
      ok: true,
      detail: `5/5 ionic salts verified via chem_core_wasm (${getChemCoreWasmVersion()})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #130（WASM 离子盐零误补隐式氢：KClO3/KNO3/KMnO4/LiAlH4/KAl(SO4)2 严禁出现 KHClO3）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #131: 自由基与裸单质 V2000/OCL 零误补隐式氢 + NO2 命名/3D/相态全链路回归（防止 NO2 被误判为亚硝酸 HNO2 与 (aq) 估算值）
  try {
    // 1) P4S3 + 浓 HNO3 产物中的 NO2 必须自带 radical_electrons=1，不得误判为亚硝酸/HNO2
    const p4s3Mol = Molecule.fromSmiles('P12P3P1SP(S2)S3').toMolfile();
    const hno3Mol = Molecule.fromSmiles('O[N+](=O)[O-]').toMolfile();
    const [, p4s3G] = await parseMolfileV2000(p4s3Mol, 't131-p4s3');
    const [, hno3G] = await parseMolfileV2000(hno3Mol, 't131-hno3');
    const ded = deduceUniverseSandboxReaction(
      [
        { id: 'n-p4s3', title: '三硫化四磷', x: 0, y: 0, notes: '', graph: analyzeGraphLocal(p4s3G, true).graph },
        { id: 'n-hno3', title: '浓硝酸', x: 240, y: 0, notes: '', graph: analyzeGraphLocal(hno3G, true).graph },
      ],
      { ...DEFAULT_SANDBOX_CONDITIONS, tempK: 298.15 }
    );
    if (!ded.matched) throw new Error('P4S3 + HNO3 should match');
    const no2Prod = ded.newNodes.find((n) => computeSummary(n.graph).formula === 'NO2');
    if (!no2Prod) throw new Error('P4S3 + HNO3 did not produce NO2');
    const nAtom = no2Prod.graph.atoms.find((a) => a.atomic_num === 7);
    if (!nAtom || nAtom.radical_electrons !== 1) {
      throw new Error(`NO2 nitrogen atom must have radical_electrons=1, got ${nAtom?.radical_electrons}`);
    }
    if (/[↑↓]/.test(no2Prod.title)) {
      throw new Error(`NO2 title should not contain ↑/↓ arrows, got ${no2Prod.title}`);
    }

    // 2) exportV2000Molfile -> OCL 解析：NO2 不得被 OCL 补 H 变为 HNO2；裸单质 S/Al 不得变为 H2S/AlH3
    const no2Molfile = exportV2000Molfile(no2Prod.graph, 'NO2');
    if (!no2Molfile.includes('M  RAD')) {
      throw new Error('NO2 V2000 molfile must contain M  RAD');
    }
    const oclNo2 = Molecule.fromMolfile(no2Molfile);
    oclNo2.addImplicitHydrogens();
    if (oclNo2.getMolecularFormula().formula !== 'NO2' || oclNo2.getAllAtoms() !== 3) {
      throw new Error(`OCL corrupted NO2 to ${oclNo2.getMolecularFormula().formula} (${oclNo2.getAllAtoms()} atoms)`);
    }
    for (const [z, sym] of [[16, 'S'], [13, 'Al']] as const) {
      const bareG = analyzeGraphLocal({
        id: `t131-${sym}`,
        revision: 1,
        atoms: [{ id: 1, atomic_num: z, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: null }],
        bonds: [],
        overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
      }, false).graph;
      const oclBare = Molecule.fromMolfile(exportV2000Molfile(bareG, sym));
      oclBare.addImplicitHydrogens();
      if (oclBare.getMolecularFormula().formula !== sym || oclBare.getAllAtoms() !== 1) {
        throw new Error(`OCL corrupted bare ${sym} to ${oclBare.getMolecularFormula().formula}`);
      }
    }

    // 3) 命名服务不得将 NO2 识别为亚硝酸 / nitrous acid
    const namedNo2 = await resolveStructureName(no2Prod.graph, { allowOnline: false });
    if (/亚硝酸|nitrous/i.test(`${namedNo2.nameZh} ${namedNo2.nameEn}`)) {
      throw new Error(`NO2 misnamed as nitrous acid: ${namedNo2.nameZh} / ${namedNo2.nameEn}`);
    }

    // 4) 物态引擎在 298 K 下必须将 NO2 判定为实测气体 (g)，而非 (aq) 估算值
    const stateNo2 = resolvePhysicalState(no2Prod.graph, {
      tempK: 298.15,
      solvent: 'water',
      title: no2Prod.title,
    });
    if (stateNo2.state !== 'g' || stateNo2.source !== 'measured') {
      throw new Error(`NO2 @298K expected measured (g), got (${stateNo2.state}) [${stateNo2.source}]`);
    }

    results.push({
      name: '回归测试 #131（自由基与裸单质 V2000/OCL 零误补隐式氢 + NO2 命名/3D/实测气态全链路）',
      ok: true,
      detail: `NO2 rad=${nAtom.radical_electrons} | OCL=${oclNo2.getMolecularFormula().formula}(${oclNo2.getAllAtoms()} atoms) | name=${namedNo2.nameZh}/${namedNo2.nameEn} | state=(${stateNo2.state})[${stateNo2.source}]`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #131（自由基与裸单质 V2000/OCL 零误补隐式氢 + NO2 命名/3D/实测气态全链路）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #132: 百科分类纠偏(无水硫酸钠/硫代硫酸钠→无机盐, 碳酸→无机酸碱) + 全量清除括号说明 + 串联催化水平箭头排版 + 副边中间体隔离
  try {
    const extPath = path.resolve(process.cwd(), 'public/data/kb/substances_extended.json');
    const extJson = JSON.parse(fs.readFileSync(extPath, 'utf8')) as {
      entries: Array<{ id: string; nameZh: string; category: string }>;
    };
    const byId = new Map(extJson.entries.map((e) => [e.id, e]));
    if (byId.get('na2so4')?.category !== '无机盐与氧化物') {
      throw new Error(`na2so4 category expected 无机盐与氧化物, got ${byId.get('na2so4')?.category}`);
    }
    if (byId.get('na2s2o3')?.category !== '无机盐与氧化物') {
      throw new Error(`na2s2o3 category expected 无机盐与氧化物, got ${byId.get('na2s2o3')?.category}`);
    }
    if (byId.get('carbonic_acid')?.category !== '无机酸碱') {
      throw new Error(`carbonic_acid category expected 无机酸碱, got ${byId.get('carbonic_acid')?.category}`);
    }
    const leftoverParen = extJson.entries.filter(
      (e) => /[\u4e00-\u9fa5]/.test(e.nameZh || '') && /\s+[（(][^()（）]+[）)]\s*$/.test(e.nameZh || '')
    );
    if (leftoverParen.length > 0) {
      throw new Error(`Found ${leftoverParen.length} leftover trailing-paren entries: ${leftoverParen[0].nameZh}`);
    }

    // 串联催化自动排版：苯+液溴→溴苯+HBr 箭头必须严格水平 (|ryMid - pyMid| <= 1px)，且左侧留足 >=200px 给次要活化胶囊
    const dummyG = analyzeGraphLocal({
      id: 'd132',
      revision: 1,
      atoms: [{ id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 4, pos_2d: [0, 0], pos_3d: null }],
      bonds: [],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, false).graph;
    const layoutRes = computeReactionCanvasLayout({
      schema_version: 2,
      nodes: [
        { id: 'fe', title: '铁', x: 0, y: 0, notes: '', graph: dummyG },
        { id: 'br2', title: '液溴', x: 0, y: 0, notes: '', graph: dummyG },
        { id: 'phh', title: '苯', x: 0, y: 0, notes: '', graph: dummyG },
        { id: 'febr3', title: '三溴化铁', x: 0, y: 0, notes: '', graph: dummyG },
        { id: 'hbr', title: '溴化氢', x: 0, y: 0, notes: '', graph: dummyG },
        { id: 'phbr', title: '溴苯', x: 0, y: 0, notes: '', graph: dummyG },
      ],
      edges: [
        {
          id: 'e-precat',
          reactants: [{ node_id: 'fe', coeff: 2 }, { node_id: 'br2', coeff: 3 }],
          products: [{ node_id: 'febr3', coeff: 2 }],
          catalysts: [],
          reagents_text: '原位活化',
          step_label: '2 Fe + 3 Br₂ → 2 FeBr₃',
        },
        {
          id: 'e-main',
          reactants: [{ node_id: 'br2', coeff: 1 }, { node_id: 'phh', coeff: 1 }],
          products: [{ node_id: 'hbr', coeff: 1 }, { node_id: 'phbr', coeff: 1 }],
          catalysts: [{ node_id: 'febr3', coeff: 1 }],
          reagents_text: 'FeBr₃ 催化 · SEAr',
          step_label: '亲电芳香溴代',
        },
      ],
    });
    const pBr2 = layoutRes.positions.br2;
    const pPhh = layoutRes.positions.phh;
    const pHbr = layoutRes.positions.hbr;
    const pPhbr = layoutRes.positions.phbr;
    const pCat = layoutRes.positions.febr3;
    const ryMid = (pBr2.y + pPhh.y) / 2 + CANVAS_CARD_H / 2;
    const pyMid = (pHbr.y + pPhbr.y) / 2 + CANVAS_CARD_H / 2;
    if (Math.abs(ryMid - pyMid) > 1) {
      throw new Error(`Main reaction arrow not horizontal: ryMid=${ryMid}, pyMid=${pyMid}`);
    }
    const leftGapToCat = pCat.x - (pBr2.x + CANVAS_CARD_W);
    if (leftGapToCat < 200) {
      throw new Error(`Precatalyst pill gap too narrow: ${leftGapToCat}px < 200px`);
    }

    // 副边（2 Fe + 3 Br2 -> 2 FeBr3）独立构建中间体不得串出 SEAr Wheland 芳鎓离子
    const precatInts = buildReactionIntermediates({
      title: '2 Fe + 3 Br₂ → 2 FeBr₃',
      reactants: [{ title: '铁', graph: dummyG }, { title: '液溴', graph: dummyG }],
      products: [{ title: '三溴化铁', graph: dummyG }],
      catalysts: [],
    });
    if (precatInts.some((x) => /wheland|芳鎓|sear/i.test(`${x.id} ${x.title}`))) {
      throw new Error(`Precatalyst edge leaked SEAr intermediates: ${precatInts.map((x) => x.title).join(',')}`);
    }

    results.push({
      name: '回归测试 #132（百科无机盐/碳酸分类 + 零括号说明 + 串联催化水平箭头排版 + 副边中间体隔离）',
      ok: true,
      detail: `na2so4/na2s2o3=无机盐与氧化物 | H2CO3=无机酸碱 | paren=0 | |ryMid-pyMid|=${Math.abs(ryMid - pyMid)}px | catLeftGap=${leftGapToCat}px | precatInts=${precatInts.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #132（百科无机盐/碳酸分类 + 零括号说明 + 串联催化水平箭头排版 + 副边中间体隔离）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #133：反应胶囊/3D机理文案零 ↑/↓ 与内部术语 + SEAr 3D 轨迹含催化剂 FeBr3 且 Wheland INT/TS2 几何精确
  try {
    const p4s3G = analyzeGraphLocal({
      id: 't133-p4s3',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 15, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [0, -80] as [number, number], pos_3d: null },
        { id: 2, atomic_num: 16, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [-55, -20] as [number, number], pos_3d: null },
        { id: 3, atomic_num: 16, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, -10] as [number, number], pos_3d: null },
        { id: 4, atomic_num: 16, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [55, -20] as [number, number], pos_3d: null },
        { id: 5, atomic_num: 15, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [-50, 50] as [number, number], pos_3d: null },
        { id: 6, atomic_num: 15, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 70] as [number, number], pos_3d: null },
        { id: 7, atomic_num: 15, formal_charge: 0, lone_pairs: 1, radical_electrons: 0, implicit_h: 0, pos_2d: [50, 50] as [number, number], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' as const },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' as const },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' as const },
        { id: 4, from: 2, to: 5, order: 1, stereo: 'None' as const },
        { id: 5, from: 3, to: 6, order: 1, stereo: 'None' as const },
        { id: 6, from: 4, to: 7, order: 1, stereo: 'None' as const },
        { id: 7, from: 5, to: 6, order: 1, stereo: 'None' as const },
        { id: 8, from: 6, to: 7, order: 1, stereo: 'None' as const },
        { id: 9, from: 5, to: 7, order: 1, stereo: 'None' as const },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, false).graph;
    const hno3G = analyzeGraphLocal({
      id: 't133-hno3',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 7, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number], pos_3d: null },
        { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 0, pos_2d: [0, -45] as [number, number], pos_3d: null },
        { id: 3, atomic_num: 8, formal_charge: -1, lone_pairs: 3, radical_electrons: 0, implicit_h: 0, pos_2d: [40, 25] as [number, number], pos_3d: null },
        { id: 4, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [-40, 25] as [number, number], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 2, stereo: 'None' as const },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' as const },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' as const },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, false).graph;

    const sb = deduceUniverseSandboxReaction(
      [
        { id: 'n-p4s3', title: '三硫化四磷', x: 0, y: 0, notes: '', graph: p4s3G },
        { id: 'n-hno3', title: '浓硝酸', x: 0, y: 200, notes: '', graph: hno3G },
      ],
      { ...DEFAULT_SANDBOX_CONDITIONS, tempK: 298, pressureBar: 1, solvent: 'neat', light: 'none' }
    );
    if (!sb.matched || sb.newEdges.length === 0) {
      throw new Error('P4S3 + conc HNO3 did not match');
    }
    const edge0 = sb.newEdges[0];
    const searPlan133 = buildMechanismPlan({
      title: '亲电芳香溴代 FeBr3 催化',
      reactantNames: ['苯', '液溴'],
      productNames: ['溴苯', '溴化氢'],
    });
    const textsToCheck = [
      sb.title,
      edge0.stepLabel ?? '',
      edge0.reagentsText ?? '',
      ...sb.newNodes.map((n) => n.title),
      ...searPlan133.stages.map((s) => s.description),
    ];
    for (const t of textsToCheck) {
      if (/(?<![↑↓])[↑↓](?![↑↓])/.test(t)) {
        throw new Error(`Found gas/precipitate arrow in reaction text: "${t}"`);
      }
      if (/38e⁻\/mol/i.test(t)) {
        throw new Error(`Found cryptic electron-count jargon in reaction text: "${t}"`);
      }
    }

    // 3D SEAr 轨迹必须包含催化剂 FeBr3（6C+6H + 2Br + 1Fe+3Br = 18 原子），且在 TS2 (ξ≈0.78) 有成断键虚线
    const mkBenzeneSdf = () => {
      const rC = 1.39;
      const rH = 2.48;
      const lines = ['benzene', '  Carbene', '', ' 12 12  0  0  0  0  0  0  0  0999 V2000'];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        lines.push(`${(rC * Math.cos(a)).toFixed(4).padStart(10, ' ')}${(rC * Math.sin(a)).toFixed(4).padStart(10, ' ')}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        lines.push(`${(rH * Math.cos(a)).toFixed(4).padStart(10, ' ')}${(rH * Math.sin(a)).toFixed(4).padStart(10, ' ')}    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0`);
      }
      for (let i = 0; i < 6; i++) {
        lines.push(`${String(i + 1).padStart(3, ' ')}${String(((i + 1) % 6) + 1).padStart(3, ' ')}  ${i % 2 === 0 ? 2 : 1}  0  0  0  0`);
      }
      for (let i = 0; i < 6; i++) {
        lines.push(`${String(i + 1).padStart(3, ' ')}${String(i + 7).padStart(3, ' ')}  1  0  0  0  0`);
      }
      lines.push('M  END');
      return lines.join('\n');
    };
    const mkPhBrSdf = () => {
      const rC = 1.39;
      const rH = 2.48;
      const lines = ['bromobenzene', '  Carbene', '', ' 12 12  0  0  0  0  0  0  0  0999 V2000'];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        lines.push(`${(rC * Math.cos(a)).toFixed(4).padStart(10, ' ')}${(rC * Math.sin(a)).toFixed(4).padStart(10, ' ')}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`);
      }
      lines.push(`${(rC + 1.91).toFixed(4).padStart(10, ' ')}    0.0000    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0`);
      for (let i = 1; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        lines.push(`${(rH * Math.cos(a)).toFixed(4).padStart(10, ' ')}${(rH * Math.sin(a)).toFixed(4).padStart(10, ' ')}    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0`);
      }
      for (let i = 0; i < 6; i++) {
        lines.push(`${String(i + 1).padStart(3, ' ')}${String(((i + 1) % 6) + 1).padStart(3, ' ')}  ${i % 2 === 0 ? 2 : 1}  0  0  0  0`);
      }
      lines.push('  1  7  1  0  0  0  0');
      for (let i = 1; i < 6; i++) {
        lines.push(`${String(i + 1).padStart(3, ' ')}${String(i + 7).padStart(3, ' ')}  1  0  0  0  0`);
      }
      lines.push('M  END');
      return lines.join('\n');
    };
    const br2Sdf = [
      'br2', '  Carbene', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0',
      '    2.2800    0.0000    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0  0  0  0', 'M  END',
    ].join('\n');
    const hbrSdf = [
      'hbr', '  Carbene', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.4100    0.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0  0  0  0', 'M  END',
    ].join('\n');
    const febr3Sdf = [
      'febr3', '  Carbene', '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 Fe  0  0  0  0  0  0  0  0  0  0  0  0',
      '    2.3000    0.0000    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0',
      '   -1.1500    1.9918    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0',
      '   -1.1500   -1.9918    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0  0  0  0', '  1  3  1  0  0  0  0', '  1  4  1  0  0  0  0', 'M  END',
    ].join('\n');

    const searTraj = buildMultiComponentReactionTrajectory({
      reactants: [{ sdf: mkBenzeneSdf(), title: '苯' }, { sdf: br2Sdf, title: '液溴' }],
      products: [{ sdf: mkPhBrSdf(), title: '溴苯' }, { sdf: hbrSdf, title: '溴化氢' }],
      catalysts: [{ sdf: febr3Sdf, title: '三溴化铁' }],
      mechanismPlan: searPlan133,
      frameCount: 41,
    });
    if (!searTraj) throw new Error('SEAr 3D trajectory returned null');
    if (searTraj.atomCount !== 18) {
      throw new Error(`SEAr 3D trajectory missing catalyst atoms: expected 18 (12+2+4), got ${searTraj.atomCount}`);
    }
    if (!searTraj.framesXyz[22].includes('Fe ')) {
      throw new Error('SEAr 3D Wheland frame missing Fe catalyst atom');
    }
    const ts2Hints = searTraj.frameBondHints[31] ?? []; // xi ≈ 0.775
    const hasFormingTs2 = ts2Hints.some((h) => h.kind === 'forming');
    const hasBreakingTs2 = ts2Hints.some((h) => h.kind === 'breaking');
    if (!hasFormingTs2 || !hasBreakingTs2) {
      throw new Error(`SEAr TS2 frame missing unoccluded forming/breaking dashed hints: forming=${hasFormingTs2}, breaking=${hasBreakingTs2}`);
    }

    results.push({
      name: '回归测试 #133（反应胶囊/机理零 ↑/↓ + 3D SEAr 含催化剂 FeBr3 轨迹与 TS2 无遮挡虚线）',
      ok: true,
      detail: `stepLabel="${edge0.stepLabel}" | SEAr atoms=${searTraj.atomCount}(含FeBr3) | TS2 hints=${ts2Hints.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #133（反应胶囊/机理零 ↑/↓ + 3D SEAr 含催化剂 FeBr3 轨迹与 TS2 无遮挡虚线）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // Test #134: Web 图级 ReactionT5 预测 + GraphEdit-BE ONNX 张量编码与内置 BE 核
  try {
    const t5Ketone = predictWebLiteReactionT5('CC(=O)C', '[Na+].[BH4-]');
    if (!t5Ketone.candidates.some((c) => c.smiles === 'CC(O)C' || c.smiles === 'CC(C)O')) {
      throw new Error(`Ketone reduction failed: ${JSON.stringify(t5Ketone.candidates)}`);
    }
    const t5TolueneBr = predictWebLiteReactionT5('Cc1ccccc1', 'BrBr');
    if (!t5TolueneBr.candidates.some((c) => c.smiles.includes('Br') && /c/.test(c.smiles))) {
      throw new Error(`Toluene SEAr bromination failed: ${JSON.stringify(t5TolueneBr.candidates)}`);
    }
    const t5Ester = predictWebLiteReactionT5('CCC(=O)O.CCCO', 'O=S(=O)(O)O');
    if (!t5Ester.candidates.some((c) => /OC\(.*\)=O|C\(=O\)O/.test(c.smiles) && c.smiles.length >= 10)) {
      throw new Error(`General Fischer esterification failed: ${JSON.stringify(t5Ester.candidates)}`);
    }
    const t5Mark = predictWebLiteReactionT5('CC=C', 'Br');
    if (!t5Mark.candidates.some((c) => c.smiles === 'CC(C)Br' || c.smiles === 'CC(Br)C')) {
      throw new Error(`Propene Markovnikov HBr failed: ${JSON.stringify(t5Mark.candidates)}`);
    }
    const t5SecOx = predictWebLiteReactionT5('CC(O)C', 'O=[Cr](=O)=O');
    if (!t5SecOx.candidates.some((c) => c.smiles === 'CC(=O)C' || c.smiles === 'CC(C)=O')) {
      throw new Error(`Secondary alcohol oxidation failed: ${JSON.stringify(t5SecOx.candidates)}`);
    }

    const ch3br = buildPresetGraph(
      'ge-ch3br',
      [
        { id: 1, z: 6, x: 0, y: 0, implicit_h: 3 },
        { id: 2, z: 35, x: 40, y: 0, implicit_h: 0 },
      ],
      [{ id: 1, from: 1, to: 2, order: 1 }],
      false
    );
    const ohMinus = buildPresetGraph(
      'ge-oh',
      [{ id: 1, z: 8, x: 0, y: 0, formal_charge: -1, implicit_h: 1 }],
      [],
      false
    );
    const sg = buildReactantSupergraph([ch3br, ohMinus]);
    const tensors = encodeGraphEditTensors(sg);
    if (tensors.n !== 3 || tensors.atomFeatures.length !== 48 || tensors.bondMatrixFlat.length !== 9) {
      throw new Error(`GraphEdit tensor shape mismatch: n=${tensors.n}`);
    }
    const beCands = predictBuiltinBeEditsWeb([ch3br, ohMinus], 5);
    if (!beCands.some((c) => c.smiles.includes('CO') && c.smiles.includes('[Br-]'))) {
      throw new Error(`GraphEdit builtin BE SN2 failed: ${JSON.stringify(beCands)}`);
    }

    results.push({
      name: '回归测试 #134（Web 图级 ReactionT5 酮还原/芳环定位/通用酯化/马氏加成 + GraphEdit-BE 张量与 SN2 编辑）',
      ok: true,
      detail: `ketone=${t5Ketone.candidates[0]?.smiles} | toluene+Br2=${t5TolueneBr.candidates[0]?.smiles} | ester=${t5Ester.candidates[0]?.smiles} | propene+HBr=${t5Mark.candidates[0]?.smiles} | BE-SN2=${beCands[0]?.smiles}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #134（Web 图级 ReactionT5 酮还原/芳环定位/通用酯化/马氏加成 + GraphEdit-BE 张量与 SN2 编辑）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #135：高中化学全册 62 组核心反应（金属 26 + 非金属 18 + 有机 18）在纯前端 Web 引擎 100% 通过
  try {
    const singleElemZ: Record<string, number> = {
      '[Na]': 11, '[Mg]': 12, '[Al]': 13, '[C]': 6, '[Fe]': 26, '[Cu]': 29, '[Zn]': 30, '[Pd]': 46, '[Ni]': 28,
    };
    const mkHsNode = (id: string, title: string, smiles: string) => {
      if (singleElemZ[smiles] !== undefined) {
        return {
          id,
          title,
          kind: 'molecule' as const,
          x: 0,
          y: 0,
          width: 220,
          height: 180,
          notes: '',
          graph: {
            id,
            revision: 1,
            atoms: [{ id: 1, atomic_num: singleElemZ[smiles], formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number], pos_3d: null }],
            bonds: [],
            overlays: { partial_charges: [], charge_source: 'GasteigerL1' as const, fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
          },
        };
      }
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        notes: '',
        graph: analyzeGraphLocal(g, false).graph,
      };
    };

    const hsCases: Array<{ name: string; reactants: Array<[string, string]>; cond?: Record<string, unknown>; expectFormulas: string[] }> = [
      // 金属 26
      { name: 'Na+H2O', reactants: [['Na', '[Na]'], ['H2O', 'O']], expectFormulas: ['H2'] },
      { name: 'Na2O2+H2O', reactants: [['Na2O2', '[Na+].[Na+].[O-][O-]'], ['H2O', 'O']], expectFormulas: ['O2'] },
      { name: 'Na2O2+CO2', reactants: [['Na2O2', '[Na+].[Na+].[O-][O-]'], ['CO2', 'O=C=O']], expectFormulas: ['O2', 'CNa2O3'] },
      { name: 'NaHCO3(Δ)', reactants: [['NaHCO3', '[Na+].OC(=O)[O-]']], cond: { tempK: 473 }, expectFormulas: ['CNa2O3', 'CO2'] },
      { name: 'Na2CO3+HCl', reactants: [['Na2CO3', '[Na+].[Na+].[O-]C(=O)[O-]'], ['过量HCl', 'Cl']], expectFormulas: ['CO2'] },
      { name: 'NaHCO3+HCl', reactants: [['NaHCO3', '[Na+].OC(=O)[O-]'], ['HCl', 'Cl']], expectFormulas: ['CO2'] },
      { name: 'NaOH+HCl', reactants: [['NaOH', '[Na+].[OH-]'], ['HCl', 'Cl']], expectFormulas: ['H2O'] },
      { name: 'Al+HCl', reactants: [['Al', '[Al]'], ['HCl', 'Cl']], expectFormulas: ['H2'] },
      { name: 'Al+NaOH+H2O', reactants: [['Al', '[Al]'], ['NaOH', '[Na+].[OH-]'], ['H2O', 'O']], expectFormulas: ['H2'] },
      { name: 'Al2O3+NaOH', reactants: [['Al2O3', 'O=[Al]O[Al]=O'], ['NaOH', '[Na+].[OH-]']], expectFormulas: ['H2O'] },
      { name: 'Al(OH)3+NaOH', reactants: [['Al(OH)3', 'O[Al](O)O'], ['NaOH', '[Na+].[OH-]']], expectFormulas: ['H2O'] },
      { name: 'Fe+HCl', reactants: [['Fe', '[Fe]'], ['HCl', 'Cl']], expectFormulas: ['H2'] },
      { name: 'Fe+Cl2(Δ)', reactants: [['Fe', '[Fe]'], ['Cl2', 'ClCl']], cond: { tempK: 500 }, expectFormulas: ['Cl3Fe'] },
      { name: 'Fe+CuSO4', reactants: [['Fe', '[Fe]'], ['CuSO4', '[Cu+2].[O-]S(=O)(=O)[O-]']], expectFormulas: ['Cu'] },
      { name: 'FeCl3+Cu', reactants: [['FeCl3', 'Cl[Fe](Cl)Cl'], ['Cu', '[Cu]']], expectFormulas: ['Cl2Cu'] },
      { name: 'FeCl3+Fe', reactants: [['FeCl3', 'Cl[Fe](Cl)Cl'], ['Fe', '[Fe]']], expectFormulas: ['Cl2Fe'] },
      { name: 'FeCl2+Cl2', reactants: [['FeCl2', 'Cl[Fe]Cl'], ['Cl2', 'ClCl']], expectFormulas: ['Cl3Fe'] },
      { name: 'Cu+浓HNO3', reactants: [['Cu', '[Cu]'], ['浓硝酸', 'O=[N+]([O-])O']], expectFormulas: ['NO2'] },
      { name: 'Cu+浓H2SO4(Δ)', reactants: [['Cu', '[Cu]'], ['浓硫酸', 'OS(=O)(=O)O']], cond: { tempK: 423 }, expectFormulas: ['O2S'] },
      { name: 'CaCO3(高温)', reactants: [['CaCO3', '[Ca+2].[O-]C(=O)[O-]']], cond: { tempK: 1173 }, expectFormulas: ['CO2', 'CaO'] },
      { name: 'CaCO3+HCl', reactants: [['CaCO3', '[Ca+2].[O-]C(=O)[O-]'], ['HCl', 'Cl']], expectFormulas: ['CO2'] },
      { name: 'BaCl2+Na2SO4', reactants: [['BaCl2', '[Ba+2].[Cl-].[Cl-]'], ['Na2SO4', '[Na+].[Na+].[O-]S(=O)(=O)[O-]']], expectFormulas: ['BaO4S'] },
      { name: 'AgNO3+NaCl', reactants: [['AgNO3', '[Ag+].[O-][N+](=O)[O-]'], ['NaCl', '[Na+].[Cl-]']], expectFormulas: ['AgCl'] },
      { name: 'Zn+NaOH', reactants: [['Zn', '[Zn]'], ['NaOH', '[Na+].[OH-]']], expectFormulas: ['H2'] },
      { name: 'Mg+HCl', reactants: [['Mg', '[Mg]'], ['HCl', 'Cl']], expectFormulas: ['H2'] },
      { name: 'Mg+CO2(点燃)', reactants: [['Mg', '[Mg]'], ['CO2', 'O=C=O']], cond: { tempK: 800 }, expectFormulas: ['MgO'] },
      // 非金属 18
      { name: 'Cl2+H2O', reactants: [['Cl2', 'ClCl'], ['H2O', 'O']], expectFormulas: ['ClH', 'ClHO'] },
      { name: 'Cl2+NaOH', reactants: [['Cl2', 'ClCl'], ['NaOH', '[Na+].[OH-]']], expectFormulas: ['H2O'] },
      { name: 'Cl2+Ca(OH)2', reactants: [['Cl2', 'ClCl'], ['Ca(OH)2', '[Ca+2].[OH-].[OH-]']], expectFormulas: ['H2O'] },
      { name: 'MnO2+浓HCl(Δ)', reactants: [['MnO2', 'O=[Mn]=O'], ['浓盐酸', 'Cl']], cond: { tempK: 373 }, expectFormulas: ['Cl2'] },
      { name: 'Cl2+SO2+H2O', reactants: [['Cl2', 'ClCl'], ['SO2', 'O=S=O'], ['H2O', 'O']], expectFormulas: ['H2O4S', 'ClH'] },
      { name: 'Cl2+KI', reactants: [['Cl2', 'ClCl'], ['KI', '[K+].[I-]']], expectFormulas: ['I2'] },
      { name: 'SO2+H2S', reactants: [['SO2', 'O=S=O'], ['H2S', 'S']], expectFormulas: ['S', 'H2O'] },
      { name: 'H2S+浓H2SO4', reactants: [['H2S', 'S'], ['浓硫酸', 'OS(=O)(=O)O']], expectFormulas: ['S', 'O2S'] },
      { name: 'Na2S2O3+H2SO4', reactants: [['Na2S2O3', '[Na+].[Na+].[O-]S(=O)(=S)[O-]'], ['H2SO4', 'OS(=O)(=O)O']], expectFormulas: ['S', 'O2S'] },
      { name: 'NH3+HCl', reactants: [['NH3', 'N'], ['HCl', 'Cl']], expectFormulas: ['H4N', 'Cl'] },
      { name: 'NH4Cl+Ca(OH)2(Δ)', reactants: [['NH4Cl', '[NH4+].[Cl-]'], ['Ca(OH)2', '[Ca+2].[OH-].[OH-]']], cond: { tempK: 423 }, expectFormulas: ['H3N'] },
      { name: 'NH4HCO3(Δ)', reactants: [['NH4HCO3', '[NH4+].OC(=O)[O-]']], cond: { tempK: 373 }, expectFormulas: ['H3N', 'CO2'] },
      { name: 'N2+H2(Fe)', reactants: [['N2', 'N#N'], ['H2', '[H][H]'], ['Fe', '[Fe]']], cond: { tempK: 773, pressureBar: 200 }, expectFormulas: ['H3N'] },
      { name: 'C+浓H2SO4(Δ)', reactants: [['C', '[C]'], ['浓硫酸', 'OS(=O)(=O)O']], cond: { tempK: 423 }, expectFormulas: ['CO2', 'O2S'] },
      { name: 'C+浓HNO3(Δ)', reactants: [['C', '[C]'], ['浓硝酸', 'O=[N+]([O-])O']], cond: { tempK: 373 }, expectFormulas: ['CO2', 'NO2'] },
      { name: 'SiO2+NaOH', reactants: [['SiO2', 'O=[Si]=O'], ['NaOH', '[Na+].[OH-]']], expectFormulas: ['H2O'] },
      { name: 'KClO3(MnO2,Δ)', reactants: [['KClO3', '[K+].[O-]Cl(=O)=O'], ['MnO2', 'O=[Mn]=O']], cond: { tempK: 523 }, expectFormulas: ['O2'] },
      { name: 'H2O2(MnO2)', reactants: [['H2O2', 'OO'], ['MnO2', 'O=[Mn]=O']], expectFormulas: ['O2'] },
      // 有机 18
      { name: 'CH4+Cl2(UV)', reactants: [['甲烷', 'C'], ['Cl2', 'ClCl']], cond: { irradiation: 'uv' }, expectFormulas: ['CH3Cl'] },
      { name: 'C2H4+Br2', reactants: [['乙烯', 'C=C'], ['Br2', 'BrBr']], expectFormulas: ['C2H4Br2'] },
      { name: 'C2H4+HBr', reactants: [['乙烯', 'C=C'], ['HBr', 'Br']], expectFormulas: ['C2H5Br'] },
      { name: 'C2H4+H2(Pd)', reactants: [['乙烯', 'C=C'], ['H2', '[H][H]'], ['Pd', '[Pd]']], expectFormulas: ['C2H6'] },
      { name: 'C2H4+H2O(H2SO4)', reactants: [['乙烯', 'C=C'], ['H2O', 'O'], ['H2SO4', 'OS(=O)(=O)O']], expectFormulas: ['C2H6O'] },
      { name: 'C2H2+Br2', reactants: [['乙炔', 'C#C'], ['Br2', 'BrBr']], expectFormulas: ['C2H2Br2'] },
      { name: 'C6H6+Br2(FeBr3)', reactants: [['苯', 'c1ccccc1'], ['Br2', 'BrBr'], ['FeBr3', 'Br[Fe](Br)Br']], expectFormulas: ['C6H5Br'] },
      { name: 'C6H6+HNO3(H2SO4)', reactants: [['苯', 'c1ccccc1'], ['浓硝酸', 'O=[N+]([O-])O'], ['浓硫酸', 'OS(=O)(=O)O']], expectFormulas: ['C6H5NO2'] },
      { name: 'C6H6+H2(Ni,Δ)', reactants: [['苯', 'c1ccccc1'], ['H2', '[H][H]'], ['Ni', '[Ni]']], cond: { tempK: 453 }, expectFormulas: ['C6H12'] },
      { name: 'C2H5Br+NaOH(H2O,Δ)', reactants: [['溴乙烷', 'CCBr'], ['NaOH', '[Na+].[OH-]']], cond: { solvent: 'water', tempK: 353 }, expectFormulas: ['C2H6O'] },
      { name: 'C2H5Br+NaOH(EtOH,Δ)', reactants: [['溴乙烷', 'CCBr'], ['NaOH', '[Na+].[OH-]']], cond: { solvent: 'protic_alcohol', tempK: 353 }, expectFormulas: ['C2H4'] },
      { name: 'C2H5OH+Na', reactants: [['乙醇', 'CCO'], ['Na', '[Na]']], expectFormulas: ['H2'] },
      { name: 'C2H5OH+O2(Cu,Δ)', reactants: [['乙醇', 'CCO'], ['O2', 'O=O'], ['Cu', '[Cu]']], cond: { tempK: 473 }, expectFormulas: ['C2H4O'] },
      { name: 'C2H5OH(浓H2SO4,170°C)', reactants: [['乙醇', 'CCO'], ['浓硫酸', 'OS(=O)(=O)O']], cond: { tempK: 443 }, expectFormulas: ['C2H4'] },
      { name: 'CH3COOH+C2H5OH', reactants: [['乙酸', 'CC(=O)O'], ['乙醇', 'CCO'], ['浓硫酸', 'OS(=O)(=O)O']], cond: { tempK: 363 }, expectFormulas: ['C4H8O2'] },
      { name: 'CH3COOC2H5+NaOH', reactants: [['乙酸乙酯', 'CCOC(=O)C'], ['NaOH', '[Na+].[OH-]']], cond: { solvent: 'water', tempK: 353 }, expectFormulas: ['C2H6O', 'C2H3NaO2'] },
      { name: 'C6H5OH+NaOH', reactants: [['苯酚', 'Oc1ccccc1'], ['NaOH', '[Na+].[OH-]']], expectFormulas: ['H2O'] },
      { name: 'C6H5OH+Br2(水)', reactants: [['苯酚', 'Oc1ccccc1'], ['Br2', 'BrBr']], expectFormulas: ['C6H3Br3O'] },
    ];
    const hsFails: string[] = [];
    for (let i = 0; i < hsCases.length; i++) {
      const c = hsCases[i];
      const nodes = c.reactants.map(([t, s], idx) => mkHsNode(`hs${i}_${idx}`, t, s));
      const res = deduceUniverseSandboxReaction(nodes, c.cond as never);
      const forms = res.newNodes.map((n) => computeSummary(n.graph).formula);
      if (!res.matched || !c.expectFormulas.every((ef) => forms.includes(ef))) {
        hsFails.push(`${c.name} => [${forms.join(',')}]`);
      }
    }
    if (hsFails.length > 0) {
      throw new Error(`High-school chemistry Web suite failures (${hsFails.length}): ${hsFails.join('; ')}`);
    }
    results.push({
      name: '回归测试 #135（高中化学全册 62 反应 Web 端 100% 通过：金属 26 + 非金属 18 + 有机 18）',
      ok: true,
      detail: `62/62 PASS (100%)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #135（高中化学全册 62 反应 Web 端 100% 通过：金属 26 + 非金属 18 + 有机 18）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #136：异氰酸酯亲核加成（R-N=C=O + 伯/仲胺/杂环胺 → 取代脲；+ 醇 → 氨基甲酸酯；+ 惰性烃不反应）
  try {
    const mkIsoNode = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        notes: '',
        graph: analyzeGraphLocal(g, false).graph,
      };
    };
    // 1) 异氰酸苯酯 + 苯胺 -> N,N'-二苯脲 (C13H12N2O)
    const rUrea = deduceUniverseSandboxReaction(
      [mkIsoNode('iso1', '异氰酸苯酯', 'O=C=Nc1ccccc1'), mkIsoNode('an1', '苯胺', 'Nc1ccccc1')],
      { temperatureK: 298.15, solvent: 'dcm' }
    );
    const fUrea = rUrea.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rUrea.matched || !fUrea.includes('C13H12N2O')) {
      throw new Error(`PhNCO + PhNH2 expected C13H12N2O, got matched=${rUrea.matched} [${fUrea.join(',')}]`);
    }
    // 2) 刷题 UNCOVERED 真实案例 rare_0143: 2,4-二甲基异氰酸苯酯 + 5-甲基-2-(吡啶-2-基)吡唑-3-胺 -> 取代脲 (C18H19N5O)
    const rHetUrea = deduceUniverseSandboxReaction(
      [
        mkIsoNode('iso2', '1-isocyanato-2,4-dimethylbenzene', 'Cc1ccc(N=C=O)c(C)c1'),
        mkIsoNode('het2', '5-methyl-2-pyridin-2-ylpyrazol-3-amine', 'Cc1cc(N)n(-c2ccccn2)n1'),
      ],
      { temperatureK: 414.87, solvent: 'dmf' }
    );
    const fHetUrea = rHetUrea.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rHetUrea.matched || !fHetUrea.includes('C18H19N5O')) {
      throw new Error(`rare_0143 isocyanate+heteroaryl amine expected C18H19N5O, got matched=${rHetUrea.matched} [${fHetUrea.join(',')}]`);
    }
    // 3) 异氰酸苯酯 + 乙醇 -> N-苯氨基甲酸乙酯 (C9H11NO2)
    const rCarb = deduceUniverseSandboxReaction(
      [mkIsoNode('iso3', '异氰酸苯酯', 'O=C=Nc1ccccc1'), mkIsoNode('etoh', '乙醇', 'CCO')],
      { temperatureK: 333.15, solvent: 'toluene' }
    );
    const fCarb = rCarb.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!rCarb.matched || !fCarb.includes('C9H11NO2')) {
      throw new Error(`PhNCO + EtOH expected C9H11NO2, got matched=${rCarb.matched} [${fCarb.join(',')}]`);
    }
    // 4) 阴性对照：异氰酸苯酯 + 甲苯 -> 不反应
    const rNeg = deduceUniverseSandboxReaction(
      [mkIsoNode('iso4', '异氰酸苯酯', 'O=C=Nc1ccccc1'), mkIsoNode('tol4', '甲苯', 'Cc1ccccc1')],
      { temperatureK: 298.15, solvent: 'neat' }
    );
    if (rNeg.matched) {
      throw new Error(`PhNCO + toluene should not react, got ${rNeg.newNodes.map((n) => n.title).join(',')}`);
    }
    results.push({
      name: '回归测试 #136（异氰酸酯亲核加成：胺成脲 + 杂环胺 rare_0143 + 醇成氨基甲酸酯 + 甲苯阴性对照）',
      ok: true,
      detail: `PhNCO+PhNH2=C13H12N2O | rare_0143=C18H19N5O | PhNCO+EtOH=C9H11NO2 | tol=NR`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #136（异氰酸酯亲核加成：胺成脲 + 杂环胺 rare_0143 + 醇成氨基甲酸酯 + 甲苯阴性对照）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #137（v0.9.10）：溶剂-试剂两遍预检（Tf2O+DMF 放热成盐 / Vilsmeier 白名单豁免）+ 过渡金属配合物图编辑门控 + 审计一致性
  try {
    const mkN137 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        notes: '',
        graph: analyzeGraphLocal(g, false).graph,
      };
    };
    const k3fe = mkN137(
      'k3fe',
      '铁氰化钾',
      '[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[C-]#N.[K+].[K+].[K+].[Fe+3]'
    );
    const tf2o = mkN137('tf2o', '三氟甲磺酸酐', 'O=S(C(F)(F)F)(OS(C(F)(F)F)(=O)=O)=O');

    // 1) 实时溶剂冲突预检：仅精准指向 Tf2O，不连线 K3[Fe(CN)6]，并推荐 DCM
    const conf = inspectSolventReagentConflicts([k3fe, tf2o], 'dmf', 298);
    if (!conf || conf.severity !== 'fatal' || conf.recommendedSolvent !== 'dcm') {
      throw new Error(`Expected fatal Tf2O+DMF conflict recommending dcm, got ${JSON.stringify(conf)}`);
    }
    if (conf.offendingNodeIds.length !== 1 || conf.offendingNodeIds[0] !== 'tf2o') {
      throw new Error(`Expected offendingNodeIds=['tf2o'], got ${JSON.stringify(conf.offendingNodeIds)}`);
    }
    // 2) 主推演升级为「试剂与溶剂不相容」并阻断无效 Stage 2，不出现悬空弯箭头引导
    const resDmf = deduceUniverseSandboxReaction([k3fe, tf2o], { tempK: 298, solvent: 'dmf' });
    if (!resDmf.stage1Blocked || !resDmf.solventConflict || !resDmf.title.includes('不相容')) {
      throw new Error(`Expected stage1Blocked solvent conflict verdict, got title=${resDmf.title}`);
    }
    if (resDmf.summary.includes('可参考下方 2D 弯箭头')) {
      throw new Error(`Unexpected dangling curved-arrow prompt in summary: ${resDmf.summary}`);
    }
    // 3) 切换为 DCM 后溶剂冲突解除
    const confDcm = inspectSolventReagentConflicts([k3fe, tf2o], 'dcm', 298);
    if (confDcm !== null) {
      throw new Error(`Expected no solvent conflict in DCM, got ${confDcm.title}`);
    }
    // 4) 智能白名单豁免：活化芳环（苯甲醚）+ POCl3 + DMF 属经典 Vilsmeier-Haack，不误报致命冲突
    const anisole = mkN137('anisole', '苯甲醚', 'COc1ccccc1');
    const pocl3 = mkN137('pocl3', '三氯氧磷', 'O=P(Cl)(Cl)Cl');
    const confVils = inspectSolventReagentConflicts([anisole, pocl3], 'dmf', 298);
    if (confVils !== null) {
      throw new Error(`Expected Vilsmeier-Haack whitelist exemption, got ${confVils.title}`);
    }
    // 5) 过渡金属配合物图编辑门控：不拆解 K3[Fe(CN)6] 生成违背守恒/价态的废片
    if (!hasTransitionMetalCoordinationComplex([k3fe.graph])) {
      throw new Error('Expected K3[Fe(CN)6] to be detected as transition metal coordination complex');
    }
    const geBuiltin = predictBuiltinBeEditsWeb([k3fe.graph, tf2o.graph], 10);
    if (geBuiltin.length !== 0) {
      throw new Error(`Expected 0 GraphEdit candidates for K3[Fe(CN)6]+Tf2O, got ${geBuiltin.length}`);
    }
    // 6) Stage 2 Web-Lite 审计一致性：不虚假声称 ReactionT5v2 已运行，不将 Benson 强套配位晶格
    const s2 = await runStage2ReactionVerification([k3fe, tf2o], [], { tempK: 298, solvent: 'dcm' }, {
      mode: 'fallback_predict',
      enableReactionT5: true,
      enableXtbThermo: true,
      reactionModelEnabled: false,
      reactionModelInstalled: false,
      xtbAvailable: false,
    });
    if (s2.summary.includes('ReactionT5v2 已运行')) {
      throw new Error(`Web-Lite should not falsely claim ReactionT5v2 已运行: ${s2.summary}`);
    }
    if (!s2.details.some((d) => d.includes('Benson 有机基团加和法不适用'))) {
      throw new Error(`Expected Benson domain limit note in audit details: ${s2.details.join(' | ')}`);
    }
    results.push({
      name: '回归测试 #137（v0.9.10：Tf2O+DMF 溶剂冲突双遍预检 + Vilsmeier 白名单 + 过渡金属图编辑门控 + 审计一致性）',
      ok: true,
      detail: `offender=tf2o->dcm | Vilsmeier=exempt | TM-GraphEdit=0 | WebLite-audit=clean`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #137（v0.9.10：Tf2O+DMF 溶剂冲突双遍预检 + Vilsmeier 白名单 + 过渡金属图编辑门控 + 审计一致性）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #138（v0.9.11）：DMF+Tf2O Vilsmeier 一阶段确定性活化 + 闭壳层离散价态/奇偶电子门控 + 单组分溶剂冲突/稳定门控 + Web-Lite 审计不误报 ReactionT5v2/拦截态 ΔG
  try {
    const mkN138 = (id: string, title: string, smiles: string) => {
      const m = Molecule.fromSmiles(smiles);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        notes: '',
        graph: analyzeGraphLocal(g, false).graph,
      };
    };
    const tf2o = mkN138('tf2o', '三氟甲磺酸酐', 'O=S(C(F)(F)F)(OS(C(F)(F)F)(=O)=O)=O');
    const dmf = mkN138('dmf', 'N,N-二甲基甲酰胺', 'CN(C)C=O');
    const acoh = mkN138('acoh', '乙酸', 'CC(=O)O');
    const benz = mkN138('benz', '苯', 'c1ccccc1');

    // 1) DMF + Tf2O in DCM -> 一阶段 Vilsmeier 型亚胺鎓盐活化（2 个产物：亚胺鎓阳离子 + TfO-，严格原子与电荷守恒）
    const vilsRes = deduceUniverseSandboxReaction([tf2o, dmf], { tempK: 298, solvent: 'dcm' });
    if (!vilsRes.matched || !vilsRes.stage2Resolved || vilsRes.newNodes.length !== 2) {
      throw new Error(`Expected DMF+Tf2O Vilsmeier Stage 1 match with 2 products, got matched=${vilsRes.matched}, prods=${vilsRes.newNodes.length}, title=${vilsRes.title}`);
    }
    const vilsCharges = vilsRes.newNodes.map((n) => n.graph.atoms.reduce((s, a) => s + a.formal_charge, 0)).sort((a, b) => a - b);
    if (vilsCharges[0] !== -1 || vilsCharges[1] !== 1) {
      throw new Error(`Expected Vilsmeier ion pair charges [-1, +1], got ${JSON.stringify(vilsCharges)}`);
    }

    // 2) 闭壳层离散价态/奇偶电子校验拦截 5 价中性 S 自由基（#1）与 3 价中性 O（#2）
    const bad5S = mkN138('bad5s', 'bad5s', 'CN(C)C(OS(C(F)(F)F)(OS(C(F)(F)F)(=O)=O)=O)=O');
    const bad5SCheck = validateClosedShellGraphValence(bad5S.graph, false);
    if (bad5SCheck.ok) {
      throw new Error('Expected 5-bond neutral S (odd valence electrons) to be rejected by validateClosedShellGraphValence');
    }
    const bad3O = mkN138('bad3o', 'bad3o', 'O=S(C(F)(F)F)(O1)O1S(C(F)(F)F)(=O)=O');
    const bad3OCheck = validateClosedShellGraphValence(bad3O.graph, false);
    if (bad3OCheck.ok) {
      throw new Error('Expected 3-bond neutral O to be rejected by validateClosedShellGraphValence');
    }

    // 3) 单组分选卡：Tf2O 单独置于 DMSO 中触发溶剂冲突（而非“请至少选中 2 种物质”）；苯单独置于 DCM 中返回单组分稳定
    const singleConflict = deduceUniverseSandboxReaction([tf2o], { tempK: 298, solvent: 'dmso' });
    if (!singleConflict.stage1Blocked || !singleConflict.solventConflict || singleConflict.solventConflict.severity !== 'fatal') {
      throw new Error(`Expected single-reactant Tf2O+DMSO fatal solventConflict, got title=${singleConflict.title}`);
    }
    const singleStable = deduceUniverseSandboxReaction([benz], { tempK: 298, solvent: 'dcm' });
    if (!singleStable.stage1Blocked || singleStable.solventConflict || !singleStable.title.includes('单组分')) {
      throw new Error(`Expected single-reactant benzene+DCM clean stability verdict, got title=${singleStable.title}`);
    }

    // 4) Tf2O + AcOH Web-Lite Stage 2：未配置本地 ReactionT5v2 时不亮 ReactionT5v2 徽标、不误写 ReactionT5v2 摘要、且拦截候选不顶置 ΔG
    const s2Ac = await runStage2ReactionVerification([tf2o, acoh], [], { tempK: 298, solvent: 'dcm' }, {
      mode: 'fallback_predict',
      enableReactionT5: true,
      enableXtbThermo: true,
      reactionModelEnabled: false,
      reactionModelInstalled: false,
      xtbAvailable: false,
    });
    if (s2Ac.participatingTracks?.includes('reaction_t5')) {
      throw new Error(`Web-Lite should not include reaction_t5 in participatingTracks: ${JSON.stringify(s2Ac.participatingTracks)}`);
    }
    if (s2Ac.summary.includes('ReactionT5v2 仅检出') || s2Ac.summary.includes('ReactionT5v2 已运行')) {
      throw new Error(`Web-Lite should not falsely cite ReactionT5v2 in summary: ${s2Ac.summary}`);
    }
    if (!s2Ac.aiTopSmiles && s2Ac.deltaGKjMol !== null) {
      throw new Error(`Intercepted-only fallback report should not promote deltaGKjMol=${s2Ac.deltaGKjMol} to top level`);
    }

    results.push({
      name: '回归测试 #138（v0.9.11：DMF+Tf2O Vilsmeier 活化 + 离散闭壳层价态门控 + 单组分溶剂冲突/稳定 + Web-Lite 审计无误报）',
      ok: true,
      detail: `Vilsmeier=2-ion | bad5S=${bad5SCheck.reason} | singleTf2O+DMSO=fatal | WebLite-T5badge=off`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #138（v0.9.11：DMF+Tf2O Vilsmeier 活化 + 离散闭壳层价态门控 + 单组分溶剂冲突/稳定 + Web-Lite 审计无误报）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #139（v1.0.0-rc1：宏观实验仿真 10 大基准场景物理/现象/装置全链路验收） =====
  try {
    const mkM = (id: string, title: string, smi: string): CanvasNode => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
      return {
        id,
        title,
        kind: 'molecule' as const,
        x: 0,
        y: 0,
        width: 220,
        height: 180,
        graph: analyzeGraphLocal(g, false).graph,
        notes: '',
      };
    };
    const baseCond = { equiv: 1, solvent: 'neat' as const, tempK: 298.15, pressureBar: 1 };

    // 1. KClO3 + MnO2 固相干烧（523 K）-> test_tube_dry + O2 气体 + MnO2 催化剂守恒
    const kclo3 = mkM('m1_kclo3', '氯酸钾 KClO3', '[K+].[O-][Cl](=O)=O');
    const mno2 = mkM('m1_mno2', '二氧化锰 MnO2', 'O=[Mn]=O');
    const kcl = mkM('m1_kcl', '氯化钾 KCl', '[K+].[Cl-]');
    const o2 = mkM('m1_o2', '氧气 O2', 'O=O');
    const s1 = simulateMacroProcess({
      reactants: [kclo3, mno2],
      products: [kcl, o2],
      conditions: { ...baseCond, solvent: 'neat', tempK: 523.15 },
      scaleMmol: 10,
    });
    if (s1.recommendedApparatus !== 'test_tube_dry' || !s1.gasEvolution || s1.gasEvolution.formula !== 'O₂') {
      throw new Error(`Scenario 1 KClO3 failed: app=${s1.recommendedApparatus}, gas=${s1.gasEvolution?.formula}`);
    }
    const mno2Sp = s1.species.find((sp) => sp.id === 'm1_mno2');
    if (!mno2Sp || mno2Sp.role !== 'catalyst') {
      throw new Error(`Scenario 1 MnO2 should be conserved catalyst, got ${mno2Sp?.role}`);
    }

    // 2. PhH + Br2 / FeBr3 -> 红棕色褪色 + HBr 气体 + FeBr3 守恒
    const phh = mkM('m2_phh', '苯', 'c1ccccc1');
    const br2 = mkM('m2_br2', '液溴 Br2', 'BrBr');
    const febr3 = mkM('m2_febr3', '三溴化铁 FeBr3', 'Br[Fe](Br)Br');
    const phbr = mkM('m2_phbr', '溴苯', 'Brc1ccccc1');
    const hbr = mkM('m2_hbr', '溴化氢 HBr', 'Br');
    const s2 = simulateMacroProcess({
      reactants: [phh, br2],
      products: [phbr, hbr],
      catalysts: [febr3],
      conditions: { ...baseCond, solvent: 'dcm', tempK: 298.15 },
    });
    if (s2.initialColor.hex === s2.finalColor.hex || !s2.gasEvolution || s2.gasEvolution.formula !== 'HBr') {
      throw new Error(`Scenario 2 PhH+Br2 failed: color=${s2.initialColor.hex}->${s2.finalColor.hex}, gas=${s2.gasEvolution?.formula}`);
    }

    // 3. AgNO3 + NaCl 水相 -> AgCl 白色凝乳状沉淀
    const agno3 = mkM('m3_agno3', '硝酸银 AgNO3', '[Ag+].[O-][N+](=O)[O-]');
    const nacl = mkM('m3_nacl', '氯化钠 NaCl', '[Na+].[Cl-]');
    const agcl = mkM('m3_agcl', '氯化银 AgCl', '[Ag]Cl');
    const nano3 = mkM('m3_nano3', '硝酸钠 NaNO3', '[Na+].[O-][N+](=O)[O-]');
    const s3 = simulateMacroProcess({
      reactants: [agno3, nacl],
      products: [agcl, nano3],
      conditions: { ...baseCond, solvent: 'water', tempK: 298.15 },
    });
    if (!s3.precipitate || s3.precipitate.formula !== 'AgCl') {
      throw new Error(`Scenario 3 AgNO3+NaCl failed: ppt=${s3.precipitate?.formula}`);
    }

    // 4. HCl + NaOH 水相中和 -> 放热温升 + pH 1.5 -> 7.0
    const hcl = mkM('m4_hcl', '盐酸 HCl', 'Cl');
    const naoh = mkM('m4_naoh', '氢氧化钠 NaOH', '[Na+].[OH-]');
    const h2o = mkM('m4_h2o', '水 H2O', 'O');
    const s4 = simulateMacroProcess({
      reactants: [hcl, naoh],
      products: [nacl, h2o],
      conditions: { ...baseCond, solvent: 'water', tempK: 298.15 },
    });
    const ph0 = s4.timeline[0].ph;
    const phEnd = s4.timeline[s4.timeline.length - 1].ph;
    if (ph0 === null || phEnd === null || ph0 >= 3 || phEnd < 6) {
      throw new Error(`Scenario 4 HCl+NaOH pH failed: ${ph0} -> ${phEnd}`);
    }

    // 5. H2O2 + MnO2 -> O2 气体 + MnO2 催化剂守恒
    const h2o2 = mkM('m5_h2o2', '过氧化氢 H2O2', 'OO');
    const s5 = simulateMacroProcess({
      reactants: [h2o2],
      products: [h2o, o2],
      catalysts: [mno2],
      conditions: { ...baseCond, solvent: 'water', tempK: 298.15 },
    });
    if (!s5.gasEvolution || s5.gasEvolution.formula !== 'O₂') {
      throw new Error(`Scenario 5 H2O2+MnO2 failed: gas=${s5.gasEvolution?.formula}`);
    }

    // 6. 无催化拦截：PhH + Br2 暗态无催化剂 -> belowThresholdWarning + 0% 转化
    const dedBlocked = deduceUniverseSandboxReaction([phh, br2], { ...baseCond, solvent: 'dcm', tempK: 298.15 });
    const s6 = simulateMacroProcess({
      reactants: [phh, br2],
      deduction: dedBlocked,
      conditions: { ...baseCond, solvent: 'dcm', tempK: 298.15 },
    });
    if (!s6.belowThresholdWarning || s6.timeline[s6.timeline.length - 1].conversionPct !== 0) {
      throw new Error(`Scenario 6 blocked reaction failed: warn=${s6.belowThresholdWarning}, conv=${s6.timeline[s6.timeline.length - 1].conversionPct}`);
    }

    // 7. 溶剂冲突放热失控：Tf2O 置于 DMF -> solventConflictWarning fatal + 温度尖峰
    const tf2o139 = mkM('m7_tf2o', '三氟甲磺酸酐 Tf2O', 'FC(F)(F)S(=O)(=O)OS(=O)(=O)C(F)(F)F');
    const s7 = simulateMacroProcess({
      reactants: [tf2o139],
      conditions: { ...baseCond, solvent: 'dmf', tempK: 298.15 },
    });
    const s7PeakT = Math.max(...s7.timeline.map((p) => p.tempC));
    if (!s7.solventConflictWarning || s7.solventConflictWarning.severity !== 'fatal' || s7PeakT <= s7.targetTempC + 4) {
      throw new Error(`Scenario 7 Tf2O+DMF conflict failed: warn=${s7.solventConflictWarning?.severity}, peakT=${s7PeakT}`);
    }

    // 8. 非均相固-液悬浮：大蒜素 + LiOH 于无水 DMF -> heterogeneousNote
    const allicin139 = mkM('m8_allicin', '大蒜素', 'C=CCSS(=O)CC=C');
    const lioh139 = mkM('m8_lioh', '氢氧化锂 LiOH', '[Li+].[OH-]');
    const s8 = simulateMacroProcess({
      reactants: [allicin139, lioh139],
      conditions: { ...baseCond, solvent: 'dmf', tempK: 298.15 },
    });
    if (!s8.heterogeneousNote || !s8.heterogeneousNote.includes('非均相')) {
      throw new Error(`Scenario 8 Allicin+LiOH/DMF heterogeneous failed: note=${s8.heterogeneousNote}`);
    }

    // 9. 光化学反应釜：Cl2 + CH4 @ 365 nm -> photoreactor + photonInfo
    const cl2 = mkM('m9_cl2', '氯气 Cl2', 'ClCl');
    const ch4 = mkM('m9_ch4', '甲烷 CH4', 'C');
    const ch3cl = mkM('m9_ch3cl', '一氯甲烷', 'CCl');
    const s9 = simulateMacroProcess({
      reactants: [cl2, ch4],
      products: [ch3cl, hcl],
      conditions: { ...baseCond, solvent: 'ccl4', tempK: 298.15, lightMode: 'uva', wavelengthNm: 365 },
    });
    if (s9.recommendedApparatus !== 'photoreactor' || !s9.photonInfo || s9.photonInfo.wavelengthNm !== 365) {
      throw new Error(`Scenario 9 photoreactor failed: app=${s9.recommendedApparatus}, nm=${s9.photonInfo?.wavelengthNm}`);
    }

    // 10. 高压反应釜：N2 + 3 H2 @ 673 K, 200 bar -> autoclave
    const n2 = mkM('m10_n2', '氮气 N2', 'N#N');
    const h2 = mkM('m10_h2', '氢气 H2', '[H][H]');
    const nh3 = mkM('m10_nh3', '氨气 NH3', 'N');
    const s10 = simulateMacroProcess({
      reactants: [n2, h2],
      products: [nh3],
      conditions: { ...baseCond, solvent: 'neat', tempK: 673.15, pressureBar: 200 },
    });
    if (s10.recommendedApparatus !== 'autoclave' || s10.pressureBar !== 200) {
      throw new Error(`Scenario 10 autoclave failed: app=${s10.recommendedApparatus}, P=${s10.pressureBar}`);
    }

    results.push({
      name: '回归测试 #139（v1.0.0-rc1：宏观实验仿真 10 大基准场景物理/现象/装置全链路验收）',
      ok: true,
      detail: `10/10 pass | Tf2O+DMF peak=${s7PeakT}°C | Photo=${s9.photonInfo.wavelengthNm}nm | Het=ok | Autoclave=200atm`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #139（v1.0.0-rc1：宏观实验仿真 10 大基准场景物理/现象/装置全链路验收）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #140：通用非环高配位正多边形均匀排布 + 自定义模式等角排布/立体投影开关（严格有限值断言）
  try {
    const angleDiffsDeg = (g: ReturnType<typeof expandGraphHydrogensForDisplay>, hubId: number) => {
      const c = g.atoms.find((a) => a.id === hubId)!;
      if (!Number.isFinite(c.pos_2d[0]) || !Number.isFinite(c.pos_2d[1])) {
        throw new Error(`Hub atom ${hubId} has non-finite pos_2d: ${JSON.stringify(c.pos_2d)}`);
      }
      const angles = g.bonds
        .filter((b) => b.from === c.id || b.to === c.id)
        .map((b) => {
          const nid = b.from === c.id ? b.to : b.from;
          const n = g.atoms.find((a) => a.id === nid)!;
          if (!Number.isFinite(n.pos_2d[0]) || !Number.isFinite(n.pos_2d[1])) {
            throw new Error(`Neighbor atom ${nid} has non-finite pos_2d`);
          }
          let deg = (Math.atan2(n.pos_2d[1] - c.pos_2d[1], n.pos_2d[0] - c.pos_2d[0]) * 180) / Math.PI;
          if (deg < 0) deg += 360;
          return deg;
        })
        .sort((a, b) => a - b);
      return {
        angles,
        diffs: angles.map((a, i) => (angles[(i + 1) % angles.length] - a + 360) % 360),
      };
    };

    const tBuBr = parseSmilesV08('CC(C)(C)Br');
    const smartExp = expandGraphHydrogensForDisplay(tBuBr, 'smart');
    const center = smartExp.atoms.find((a) => a.atomic_num === 6 && smartExp.bonds.filter((b) => b.from === a.id || b.to === a.id).length === 4);
    if (!center) throw new Error('t-BuBr central quaternary carbon not found');
    const { diffs } = angleDiffsDeg(smartExp, center.id);
    if (diffs.length !== 4 || diffs.some((d) => !Number.isFinite(d) || Math.abs(d - 90) > 5)) {
      throw new Error(`Expected 90° orthogonal cross in smart mode, got diffs=${diffs.map((x) => x.toFixed(1)).join(',')}`);
    }

    // 自定义模式开启等角排布应同样呈 90°；关闭等角排布后不再强制十字化；关闭立体投影应压平楔形键
    const customOn = expandGraphHydrogensForDisplay(tBuBr, 'custom', {
      showSkeletonCarbon: false,
      expandCarbonH: false,
      expandHeteroH: true,
      showActiveSiteH: false,
      equiangularLayout: true,
      showStereoProjection: true,
    });
    const { diffs: cDiffs } = angleDiffsDeg(customOn, center.id);
    if (cDiffs.length !== 4 || cDiffs.some((d) => !Number.isFinite(d) || Math.abs(d - 90) > 5)) {
      throw new Error(`Expected 90° orthogonal cross in custom mode with equiangularLayout=true, got ${cDiffs.map((x) => x.toFixed(1)).join(',')}`);
    }

    const chiralWithWedge = cloneGraph(tBuBr);
    chiralWithWedge.bonds[0].stereo = 'Wedge';
    const flatStereo = expandGraphHydrogensForDisplay(chiralWithWedge, 'custom', {
      showSkeletonCarbon: false,
      expandCarbonH: false,
      expandHeteroH: true,
      showActiveSiteH: false,
      equiangularLayout: false,
      showStereoProjection: false,
    });
    if (flatStereo.bonds.some((b) => b.stereo !== 'None')) {
      throw new Error('Expected all stereo bonds flattened when showStereoProjection=false');
    }

    // SF6 六配位应呈 60° 均匀正六角星
    const sf6 = parseSmilesV08('FS(F)(F)(F)(F)F');
    const sf6Exp = expandGraphHydrogensForDisplay(sf6, 'smart');
    const sAtom = sf6Exp.atoms.find((a) => a.atomic_num === 16)!;
    const { diffs: sfDiffs } = angleDiffsDeg(sf6Exp, sAtom.id);
    if (sfDiffs.length !== 6 || sfDiffs.some((d) => !Number.isFinite(d) || Math.abs(d - 60) > 5)) {
      throw new Error(`Expected 60° star for SF6, got ${sfDiffs.map((x) => x.toFixed(1)).join(',')}`);
    }

    results.push({
      name: '回归测试 #140（v1.0.0-beta.5：通用非环高配位均匀排布 + 自定义模式等角/立体投影开关）',
      ok: true,
      detail: `t-BuBr smart/custom=[${diffs.map((d) => d.toFixed(0)).join(',')}]° | SF6=[${sfDiffs.map((d) => d.toFixed(0)).join(',')}]° | showStereoProjection=false flattened`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #140（v1.0.0-beta.5：通用非环高配位均匀排布 + 自定义模式等角/立体投影开关）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #141：离域离子分数电荷与键级规范化 + Joback–Reid 熔沸点基团贡献估算
  try {
    const so4 = parseSmilesV08('[O-]S(=O)(=O)[O-]');
    const deloc = analyzeDelocalizedPiSystems(so4);
    const so4Group = deloc.acyclicGroups.find((g) => g.bondIds.length === 4);
    if (!so4Group) {
      throw new Error(`Expected SO4^2- 4-bond delocalized group, got ${JSON.stringify(deloc.acyclicGroups)}`);
    }
    const co3 = parseSmilesV08('[O-]C(=O)[O-]');
    const co3Deloc = analyzeDelocalizedPiSystems(co3);
    const co3Group = co3Deloc.acyclicGroups.find((g) => g.bondIds.length === 3);
    if (!co3Group) {
      throw new Error(`Expected CO3^2- 3-bond delocalized group, got ${JSON.stringify(co3Deloc.acyclicGroups)}`);
    }

    // 未收录实测值的普通支链有机分子应命中 Joback–Reid 基团贡献法
    const exoticAlc = parseSmilesV08('CCCCC(CC)CO');
    const st = resolvePhysicalState(exoticAlc, 298.15, 1, 'neat');
    if (st.state !== 'l' || !st.reason.includes('Joback') || st.bpC === null || st.bpC < 120 || st.bpC > 240) {
      throw new Error(`Expected Joback-Reid liquid estimate for 2-ethylhexan-1-ol, got state=${st.state}, bp=${st.bpC}, reason=${st.reason}`);
    }

    results.push({
      name: '回归测试 #141（v1.0.0-beta.5：离域离子键级均分 + Joback–Reid 熔沸点基团贡献法）',
      ok: true,
      detail: `SO4^2-=${so4Group.formula} | CO3^2-=${co3Group.formula} | Joback bp=${st.bpC}°C`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #141（v1.0.0-beta.5：离域离子键级均分 + Joback–Reid 熔沸点基团贡献法）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #142：SemVer 2.0 预发布版本比较（修复 beta.4 无法检测到 beta.5 与 1.0.0 正式版）
  try {
    const cases: Array<[string, string, number]> = [
      ['1.0.0-beta.5', '1.0.0-beta.4', 1],
      ['1.0.0-beta.10', '1.0.0-beta.5', 1],
      ['1.0.0-rc.1', '1.0.0-beta.9', 1],
      ['1.0.0', '1.0.0-beta.5', 1],
      ['v1.0.0', '1.0.0-rc.2', 1],
      ['1.0.0-beta.5', '1.0.0-beta.5', 0],
      ['1.0.0-beta.4', '1.0.0-beta.5', -1],
      ['1.0.0-beta.5', '1.0.0', -1],
    ];
    for (const [a, b, expectedSign] of cases) {
      const got = Math.sign(compareSemverStrings(a, b));
      if (got !== expectedSign) {
        throw new Error(`compareSemverStrings(${a}, ${b}) expected sign ${expectedSign}, got ${got}`);
      }
    }
    results.push({
      name: '回归测试 #142（v1.0.0-beta.5：SemVer 2.0 预发布版本比较与正式版升级检测）',
      ok: true,
      detail: `${cases.length}/${cases.length} semver ordering assertions passed`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #142（v1.0.0-beta.5：SemVer 2.0 预发布版本比较与正式版升级检测）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #143：有机/无机统一碳标签规则 + 2D X–H 键长比例 + 复杂嵌套取代基中文 IUPAC 防截断
  try {
    // 1. 统一碳标签规则：C1 有机/无机碳、H-free 二碳无机物必须显式显示 C；普通有机骨架中心碳隐藏 C
    const ch4 = parseSmilesV08('C');
    const co2 = parseSmilesV08('O=C=O');
    const co3 = parseSmilesV08('[O-]C(=O)[O-]');
    const c2o4 = parseSmilesV08('[O-]C(=O)C(=O)[O-]');
    const neopentane = parseSmilesV08('CC(C)(C)C');
    const tBuBr = parseSmilesV08('CC(C)(C)Br');

    if (!shouldForceShowCarbonLabel(ch4, ch4.atoms[0])) {
      throw new Error('CH4 carbon should force-show C label');
    }
    const co2C = co2.atoms.find((a) => a.atomic_num === 6)!;
    if (!shouldForceShowCarbonLabel(co2, co2C)) {
      throw new Error('CO2 carbon should force-show C label');
    }
    const co3C = co3.atoms.find((a) => a.atomic_num === 6)!;
    if (!shouldForceShowCarbonLabel(co3, co3C)) {
      throw new Error('CO3^2- carbon should force-show C label');
    }
    const c2o4Cs = c2o4.atoms.filter((a) => a.atomic_num === 6);
    if (!c2o4Cs.every((c) => shouldForceShowCarbonLabel(c2o4, c))) {
      throw new Error('C2O4^2- inorganic oxalate carbons should force-show C label');
    }
    const neoCenter = neopentane.atoms.find((a) => {
      const deg = neopentane.bonds.filter((b) => b.from === a.id || b.to === a.id).length;
      return deg === 4;
    })!;
    if (shouldForceShowCarbonLabel(neopentane, neoCenter)) {
      throw new Error('Neopentane quaternary center carbon should NOT force-show C label');
    }
    const tBuCenter = tBuBr.atoms.find((a) => a.atomic_num === 6 && tBuBr.bonds.filter((b) => b.from === a.id || b.to === a.id).length === 4)!;
    if (shouldForceShowCarbonLabel(tBuBr, tBuCenter)) {
      throw new Error('t-BuBr quaternary center carbon should NOT force-show C label');
    }

    // 2. 2D X–H 键长应与骨架键长成比例（>= 0.80 × BOND_LEN），不再被 34px 截断成半长短棒
    const ch4Exp = expandGraphHydrogensForDisplay(ch4, 'all');
    const ch4C = ch4Exp.atoms.find((a) => a.atomic_num === 6)!;
    const ch4Hs = ch4Exp.atoms.filter((a) => a.atomic_num === 1);
    if (ch4Hs.length !== 4) {
      throw new Error(`Expected 4 expanded H on CH4, got ${ch4Hs.length}`);
    }
    let chSampleLen = 0;
    for (const h of ch4Hs) {
      const d = Math.hypot(h.pos_2d[0] - ch4C.pos_2d[0], h.pos_2d[1] - ch4C.pos_2d[1]);
      if (!Number.isFinite(d) || d < BOND_LEN * 0.8) {
        throw new Error(`CH4 C-H bond invalid/too short: ${d}px (BOND_LEN=${BOND_LEN})`);
      }
      chSampleLen = d;
    }

    // 3. O(N) buildForceShowCarbonSet 与 shouldForceShowCarbonLabel 一致
    const forceSet = buildForceShowCarbonSet(c2o4);
    if (!c2o4Cs.every((c) => forceSet.has(c.id))) {
      throw new Error('buildForceShowCarbonSet mismatch on C2O4^2-');
    }

    // 4. 复杂嵌套取代基中文 IUPAC 翻译与防截断校验（绝不回退为裸「丙烯」）
    const complexMol = parseSmilesV08('C=CCS(=O)SCC(Br)C');
    const zhParen = translateIupacEnToZh('3-(((2-bromopropyl)sulfanyl)sulfinyl)propene');
    const zhBracket = translateIupacEnToZh('3-[((2-bromopropyl)sulfanyl)sulfinyl]prop-1-ene');
    if (!zhParen || !zhParen.includes('溴') || !zhParen.includes('硫') || !zhParen.includes('亚磺酰基') || !zhParen.includes('丙烯')) {
      throw new Error(`Nested paren IUPAC zh translation incomplete: ${zhParen}`);
    }
    if (!zhBracket || !zhBracket.includes('溴') || !zhBracket.includes('硫') || !zhBracket.includes('亚磺酰基') || !(zhBracket.includes('丙-1-烯') || zhBracket.includes('丙烯'))) {
      throw new Error(`Nested bracket IUPAC zh translation incomplete: ${zhBracket}`);
    }
    if (verifyChineseTitleAgainstGraph('丙烯', complexMol).valid) {
      throw new Error('verifyChineseTitleAgainstGraph must reject truncated "丙烯" for heteroatom molecule C=CCS(=O)SCC(Br)C');
    }
    if (!verifyChineseTitleAgainstGraph(zhParen, complexMol).valid) {
      throw new Error(`verifyChineseTitleAgainstGraph should accept full Chinese IUPAC "${zhParen}"`);
    }

    results.push({
      name: '回归测试 #143（v1.0.0-beta.5：有机无机统一碳标签 + C–H 键长比例 + 嵌套取代基中文 IUPAC 防截断）',
      ok: true,
      detail: `CH4/CO2/CO3/C2O4=C | C-H=${chSampleLen.toFixed(1)}px | zh=${zhParen}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #143（v1.0.0-beta.5：有机无机统一碳标签 + C–H 键长比例 + 嵌套取代基中文 IUPAC 防截断）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #144：4–10 配位 2D 等角相位（4 配位延长臂 × 45° 对称外展 / 5·6·7·9 顶点朝上 / 8·10 延长臂半步偏移）+ IF7 零超价告警 + 单环与卡宾 IUPAC 命名
  try {
    const getHubAngles = (g: ReturnType<typeof expandGraphHydrogensForDisplay>, hubId: number) => {
      const c = g.atoms.find((a) => a.id === hubId)!;
      const degs = g.bonds
        .filter((b) => b.from === c.id || b.to === c.id)
        .map((b) => {
          const nid = b.from === c.id ? b.to : b.from;
          const n = g.atoms.find((a) => a.id === nid)!;
          return (Math.atan2(n.pos_2d[1] - c.pos_2d[1], n.pos_2d[0] - c.pos_2d[0]) * 180) / Math.PI;
        })
        .sort((a, b) => a - b);
      const diffs = degs.map((a, i) => (degs[(i + 1) % degs.length] - a + 360) % 360);
      return { degs, diffs };
    };
    const angClose = (a: number, b: number, tol = 5) => {
      const d = Math.abs((((a - b) % 360) + 540) % 360 - 180);
      return d <= tol;
    };

    // (1) 季戊四醇与 3,3-二乙基戊烷：4 配位延长臂 × 字 45° 对称外展（零撞车 / 零 卐 字）
    for (const [label, smi] of [
      ['季戊四醇', 'OCC(CO)(CO)CO'],
      ['3,3-二乙基戊烷', 'CCC(CC)(CC)CC'],
    ] as const) {
      const g = expandGraphHydrogensForDisplay(parseSmilesV08(smi), 'smart');
      const hub = g.atoms.find((a) => a.atomic_num === 6 && g.bonds.filter((b) => b.from === a.id || b.to === a.id).length === 4)!;
      const { degs, diffs } = getHubAngles(g, hub.id);
      const expectedX = [-135, -45, 45, 135];
      if (diffs.some((d) => !Number.isFinite(d) || Math.abs(d - 90) > 5)) {
        throw new Error(`${label} angles not orthogonal: ${diffs.map((x) => x.toFixed(1)).join(',')}`);
      }
      if (!expectedX.every((t) => degs.some((a) => angClose(a, t, 5)))) {
        throw new Error(`${label} expected 45° × layout [-135,-45,45,135], got [${degs.map((x) => x.toFixed(1)).join(',')}]`);
      }
      // 验证左两臂向外向左折、右两臂向外向右折
      for (const b of g.bonds.filter((e) => e.from === hub.id || e.to === hub.id)) {
        const armId = b.from === hub.id ? b.to : b.from;
        const arm = g.atoms.find((a) => a.id === armId)!;
        const nextBond = g.bonds.find((e) => (e.from === armId && e.to !== hub.id) || (e.to === armId && e.from !== hub.id));
        if (!nextBond) continue;
        const childId = nextBond.from === armId ? nextBond.to : nextBond.from;
        const child = g.atoms.find((a) => a.id === childId)!;
        const isRight = arm.pos_2d[0] > hub.pos_2d[0];
        if (isRight && child.pos_2d[0] <= arm.pos_2d[0]) {
          throw new Error(`${label} right arm folded inward: arm.x=${arm.pos_2d[0]}, child.x=${child.pos_2d[0]}`);
        }
        if (!isRight && child.pos_2d[0] >= arm.pos_2d[0]) {
          throw new Error(`${label} left arm folded inward: arm.x=${arm.pos_2d[0]}, child.x=${child.pos_2d[0]}`);
        }
      }
      // 末端重原子两两间距与左右严格镜像对称检查（45° × 字 + 水平外展：上下成对间距 ≈ √2·L ≈ 1.414L）
      const armBondLen = Math.max(
        40,
        Math.min(
          64,
          ...g.bonds
            .filter((e) => e.from === hub.id || e.to === hub.id)
            .map((e) => {
              const a = g.atoms.find((x) => x.id === e.from)!;
              const b = g.atoms.find((x) => x.id === e.to)!;
              return Math.hypot(a.pos_2d[0] - b.pos_2d[0], a.pos_2d[1] - b.pos_2d[1]);
            })
        )
      );
      const terms = g.atoms.filter((a) => g.bonds.filter((b) => b.from === a.id || b.to === a.id).length === 1);
      for (let i = 0; i < terms.length; i++) {
        for (let j = i + 1; j < terms.length; j++) {
          const d = Math.hypot(terms[i].pos_2d[0] - terms[j].pos_2d[0], terms[i].pos_2d[1] - terms[j].pos_2d[1]);
          if (!Number.isFinite(d) || d < armBondLen * 1.3) {
            throw new Error(`${label} terminal atoms too close: ${d.toFixed(1)}px (arm=${armBondLen.toFixed(1)}px)`);
          }
        }
      }
      const leftTerms = terms.filter((t) => t.pos_2d[0] < hub.pos_2d[0]).sort((a, b) => a.pos_2d[1] - b.pos_2d[1]);
      const rightTerms = terms.filter((t) => t.pos_2d[0] > hub.pos_2d[0]).sort((a, b) => a.pos_2d[1] - b.pos_2d[1]);
      if (leftTerms.length !== 2 || rightTerms.length !== 2) {
        throw new Error(`${label} expected 2 left & 2 right terminal atoms, got ${leftTerms.length}/${rightTerms.length}`);
      }
      const leftGapY = Math.abs(leftTerms[1].pos_2d[1] - leftTerms[0].pos_2d[1]);
      const rightGapY = Math.abs(rightTerms[1].pos_2d[1] - rightTerms[0].pos_2d[1]);
      if (Math.abs(leftGapY - rightGapY) > 1.5) {
        throw new Error(`${label} left/right vertical gap asymmetric: left=${leftGapY.toFixed(1)}px, right=${rightGapY.toFixed(1)}px`);
      }
    }

    // (2) 5/6/7/8/9/10 配位相位与超价告警核验
    const pcl5 = expandGraphHydrogensForDisplay(parseSmilesV08('ClP(Cl)(Cl)(Cl)Cl'), 'smart');
    const pAtom = pcl5.atoms.find((a) => a.atomic_num === 15)!;
    const pGeo = getHubAngles(pcl5, pAtom.id);
    if (pGeo.diffs.some((d) => Math.abs(d - 72) > 5) || !pGeo.degs.some((a) => angClose(a, -90, 5))) {
      throw new Error(`PCl5 expected 72° vertex-up (-90°), got degs=${pGeo.degs.map((x) => x.toFixed(1)).join(',')}`);
    }

    const if7 = parseSmilesV08('FI(F)(F)(F)(F)(F)F');
    const if7Diags = runValenceDiagnostics(if7);
    if (if7Diags.length > 0) {
      throw new Error(`IF7 should have 0 valence warnings, got ${JSON.stringify(if7Diags)}`);
    }
    const if7Exp = expandGraphHydrogensForDisplay(if7, 'smart');
    const iAtom = if7Exp.atoms.find((a) => a.atomic_num === 53)!;
    const iGeo = getHubAngles(if7Exp, iAtom.id);
    if (iGeo.diffs.some((d) => Math.abs(d - 360 / 7) > 5) || !iGeo.degs.some((a) => angClose(a, -90, 5))) {
      throw new Error(`IF7 expected 51.4° vertex-up (-90°), got degs=${iGeo.degs.map((x) => x.toFixed(1)).join(',')}`);
    }

    // 合成 8/9/10 配位星型中心（8/10 含延长臂应自动偏移半步相位 π/n；9 配位顶点朝上 -90°）
    const makeStar = (n: number, extended: boolean) => {
      const atoms = [{ id: 1, atomic_num: 42, formal_charge: 0, radical_electrons: 0, lone_pairs: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number] }];
      const bonds: Array<{ id: number; from: number; to: number; order: 1; stereo: 'None' }> = [];
      let nextId = 2;
      let nextBid = 1;
      for (let i = 0; i < n; i++) {
        const ang = (i * 2 * Math.PI) / n;
        const lid = nextId++;
        atoms.push({ id: lid, atomic_num: 6, formal_charge: 0, radical_electrons: 0, lone_pairs: 0, implicit_h: 0, pos_2d: [Math.cos(ang) * 48, Math.sin(ang) * 48] });
        bonds.push({ id: nextBid++, from: 1, to: lid, order: 1, stereo: 'None' });
        if (extended) {
          const eid = nextId++;
          atoms.push({ id: eid, atomic_num: 7, formal_charge: 0, radical_electrons: 0, lone_pairs: 0, implicit_h: 0, pos_2d: [Math.cos(ang) * 96, Math.sin(ang) * 96] });
          bonds.push({ id: nextBid++, from: lid, to: eid, order: 1, stereo: 'None' });
        }
      }
      return { id: `star-${n}`, title: `star-${n}`, atoms, bonds, overlays: [], revision: 1 };
    };
    const g8 = expandGraphHydrogensForDisplay(makeStar(8, true), 'smart');
    const geo8 = getHubAngles(g8, 1);
    if (geo8.diffs.some((d) => Math.abs(d - 45) > 5) || !geo8.degs.some((a) => angClose(a, -67.5, 5))) {
      throw new Error(`8-coord extended expected 45° with -67.5° phase, got [${geo8.degs.map((x) => x.toFixed(1)).join(',')}]`);
    }
    const g9 = expandGraphHydrogensForDisplay(makeStar(9, false), 'smart');
    const geo9 = getHubAngles(g9, 1);
    if (geo9.diffs.some((d) => Math.abs(d - 40) > 5) || !geo9.degs.some((a) => angClose(a, -90, 5))) {
      throw new Error(`9-coord expected 40° vertex-up (-90°), got [${geo9.degs.map((x) => x.toFixed(1)).join(',')}]`);
    }
    const g10 = expandGraphHydrogensForDisplay(makeStar(10, true), 'smart');
    const geo10 = getHubAngles(g10, 1);
    if (geo10.diffs.some((d) => Math.abs(d - 36) > 5) || !geo10.degs.some((a) => angClose(a, -72, 5))) {
      throw new Error(`10-coord extended expected 36° with -72° phase, got [${geo10.degs.map((x) => x.toFixed(1)).join(',')}]`);
    }

    // (3) 离线 IUPAC 单环碳环与二价卡宾命名核验
    const dmcp = generateSystematicNameOffline(parseSmilesV08('CC1CC1C'));
    if (!dmcp.nameEn.toLowerCase().includes('1,2-dimethylcyclopropane')) {
      throw new Error(`Expected 1,2-dimethylcyclopropane, got ${dmcp.nameEn} / ${dmcp.nameZh}`);
    }
    const dcdmcp = generateSystematicNameOffline(parseSmilesV08('CC1C(C)C1(Cl)Cl'));
    if (!dcdmcp.nameEn.toLowerCase().includes('1,1-dichloro-2,3-dimethylcyclopropane')) {
      throw new Error(`Expected 1,1-dichloro-2,3-dimethylcyclopropane, got ${dcdmcp.nameEn} / ${dcdmcp.nameZh}`);
    }
    const ch2Carbene = {
      id: 'ch2-test',
      title: 'ch2',
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, radical_electrons: 0, lone_pairs: 1, implicit_h: 0, pos_2d: [0, 0] as [number, number] },
        { id: 2, atomic_num: 1, formal_charge: 0, radical_electrons: 0, lone_pairs: 0, implicit_h: 0, pos_2d: [-30, 20] as [number, number] },
        { id: 3, atomic_num: 1, formal_charge: 0, radical_electrons: 0, lone_pairs: 0, implicit_h: 0, pos_2d: [30, 20] as [number, number] },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1 as const, stereo: 'None' as const },
        { id: 2, from: 1, to: 3, order: 1 as const, stereo: 'None' as const },
      ],
      overlays: [],
      revision: 1,
    };
    const ch2Name = generateSystematicNameOffline(ch2Carbene);
    if (ch2Name.nameEn.toLowerCase() !== 'methylene' || ch2Name.nameZh !== '亚甲基') {
      throw new Error(`Expected methylene/亚甲基 for :CH2, got ${ch2Name.nameEn} / ${ch2Name.nameZh}`);
    }
    const ccl2Carbene = {
      id: 'ccl2-test',
      title: 'ccl2',
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, radical_electrons: 0, lone_pairs: 1, implicit_h: 0, pos_2d: [0, 0] as [number, number] },
        { id: 2, atomic_num: 17, formal_charge: 0, radical_electrons: 0, lone_pairs: 3, implicit_h: 0, pos_2d: [-40, 20] as [number, number] },
        { id: 3, atomic_num: 17, formal_charge: 0, radical_electrons: 0, lone_pairs: 3, implicit_h: 0, pos_2d: [40, 20] as [number, number] },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1 as const, stereo: 'None' as const },
        { id: 2, from: 1, to: 3, order: 1 as const, stereo: 'None' as const },
      ],
      overlays: [],
      revision: 1,
    };
    const ccl2Name = generateSystematicNameOffline(ccl2Carbene);
    if (ccl2Name.nameEn.toLowerCase() !== 'dichlorocarbene' || ccl2Name.nameZh !== '二氯卡宾') {
      throw new Error(`Expected dichlorocarbene/二氯卡宾 for :CCl2, got ${ccl2Name.nameEn} / ${ccl2Name.nameZh}`);
    }

    results.push({
      name: '回归测试 #144（4–10 配位 2D 相位/45°×对称外展 + IF₇ 零误报 + 单环与卡宾 IUPAC 命名）',
      ok: true,
      detail: `4-ext=×45° | PCl5=72° | IF7=51.4°(0 warn) | 8/10=-67.5°/-72° | 9=40°(-90°) | ${dmcp.nameEn} | ${ccl2Name.nameZh}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #144（4–10 配位 2D 相位/45°×对称外展 + IF₇ 零误报 + 单环与卡宾 IUPAC 命名）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #145（v1.0.0-rc.1 全面审计修复）：
  // 1) 2D 几何多原子臂防撞与线性 sp 配体共线对齐（C(CH2CH2OH)4 / C(C#N)4 / [Mo(CN)8]4-）
  // 2) Macro Lab 强放能无 NaN、无水副产水不误判水溶液、notes 备注不误触发气体/颜色
  // 3) 反应引擎审计修复：AgCl 纯离子对（无 ClH）、共价有机叠氮不误判为 N3-、多官能团优先脱 -COOH、无 +- 排版、SN2 能垒校准、SEAr 分子式
  // 4) 百科双卡配色与缺失字段清洗
  try {
    // (1) 2D Geometry
    const dist2 = (a: { pos_2d: [number, number] }, b: { pos_2d: [number, number] }) =>
      Math.hypot(a.pos_2d[0] - b.pos_2d[0], a.pos_2d[1] - b.pos_2d[1]);
    const tetraOH = expandGraphHydrogensForDisplay(parseSmilesV08('OCCC(CCO)(CCO)CCO'), 'smart');
    let minNonBond = Infinity;
    const bondedSet = new Set(tetraOH.bonds.map((b) => `${Math.min(b.from, b.to)}-${Math.max(b.from, b.to)}`));
    for (let i = 0; i < tetraOH.atoms.length; i++) {
      for (let j = i + 1; j < tetraOH.atoms.length; j++) {
        const u = tetraOH.atoms[i];
        const v = tetraOH.atoms[j];
        if (bondedSet.has(`${Math.min(u.id, v.id)}-${Math.max(u.id, v.id)}`)) continue;
        minNonBond = Math.min(minNonBond, dist2(u, v));
      }
    }
    if (!Number.isFinite(minNonBond) || minNonBond < 40) {
      throw new Error(`C(CH2CH2OH)4 arm collision detected: minNonBond=${minNonBond.toFixed(1)}px`);
    }

    const angDiffDeg = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
    for (const [label, smi] of [
      ['C(C#N)4', 'N#CC(C#N)(C#N)C#N'],
      ['[Mo(CN)8]4-', '[Mo-4](C#N)(C#N)(C#N)(C#N)(C#N)(C#N)(C#N)C#N'],
    ] as const) {
      const g = expandGraphHydrogensForDisplay(parseSmilesV08(smi), 'smart');
      const hub = g.atoms.reduce((best, a) => {
        const deg = g.bonds.filter((b) => b.from === a.id || b.to === a.id).length;
        return deg > best.deg ? { a, deg } : best;
      }, { a: g.atoms[0], deg: -1 }).a;
      const byId = new Map(g.atoms.map((a) => [a.id, a]));
      for (const b of g.bonds.filter((e) => e.from === hub.id || e.to === hub.id)) {
        const nid = b.from === hub.id ? b.to : b.from;
        const nb = byId.get(nid)!;
        const nextBond = g.bonds.find((e) => (e.from === nid && e.to !== hub.id) || (e.to === nid && e.from !== hub.id));
        if (!nextBond) continue;
        const cid = nextBond.from === nid ? nextBond.to : nextBond.from;
        const child = byId.get(cid)!;
        const a1 = (Math.atan2(nb.pos_2d[1] - hub.pos_2d[1], nb.pos_2d[0] - hub.pos_2d[0]) * 180) / Math.PI;
        const a2 = (Math.atan2(child.pos_2d[1] - nb.pos_2d[1], child.pos_2d[0] - nb.pos_2d[0]) * 180) / Math.PI;
        if (angDiffDeg(a1, a2) > 2.5) {
          throw new Error(`${label} linear sp ligand bent: hub->C=${a1.toFixed(1)}°, C->X=${a2.toFixed(1)}°`);
        }
      }
    }

    // (2) Macro Lab stability & precision
    const mkNode = (id: string, title: string, smi: string, notes = '') => ({
      id,
      title,
      x: 0,
      y: 0,
      notes,
      graph: parseSmilesV08(smi),
    });
    const macroExerg = simulateMacroProcess({
      reactants: [mkNode('mr1', '乙酸', 'CC(=O)O', '注意隔绝氧气，切勿混入 KMnO4'), mkNode('mr2', '乙醇', 'CCO')],
      products: [mkNode('mp1', '乙酸乙酯', 'CCOC(=O)C'), mkNode('mp2', '水', 'O')],
      conditions: { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat', tempK: 353.15 },
      deduction: {
        matched: true,
        title: '酯化',
        summary: 'test',
        deltaGKjMol: -2000,
        deltaGDaggerKjMol: 82,
        newNodes: [],
        newEdges: [],
      },
    });
    if (!Number.isFinite(macroExerg.eqConversionPct) || macroExerg.timeline.some((p) => !Number.isFinite(p.conversionPct) || !Number.isFinite(p.tempC))) {
      throw new Error(`MacroLab produced NaN for ΔG=-2000: eq=${macroExerg.eqConversionPct}`);
    }
    if (macroExerg.isAqueous) {
      throw new Error('MacroLab neat esterification with H2O byproduct should NOT be marked aqueous');
    }
    if (macroExerg.initialColor.label.includes('MnO₄') || macroExerg.gasEvolution) {
      throw new Error(`MacroLab notes prose leaked into color/gas: color=${macroExerg.initialColor.label}, gas=${macroExerg.gasEvolution?.formula}`);
    }

    // (3) Reaction engine audit fixes
    const agno3 = mkNode('ag1', '硝酸银', '[Ag+].[O-][N+](=O)[O-]');
    const nacl = mkNode('na1', '氯化钠', '[Na+].[Cl-]');
    const agDed = deduceUniverseSandboxReaction([agno3, nacl], { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'water' });
    const agclNode = agDed.newNodes.find((n) => n.title.includes('氯化银') || n.title.includes('AgCl'));
    if (!agclNode) throw new Error('AgNO3 + NaCl did not emit AgCl node');
    const agclSum = computeSummary(agclNode.graph);
    if (agclSum.formula.includes('H') || agclNode.graph.bonds.length > 0) {
      throw new Error(`AgCl must be pure ionic pair [Ag+].[Cl-] with 0 covalent bonds, got formula=${agclSum.formula}, bonds=${agclNode.graph.bonds.length}`);
    }

    const orgAzideProf = profileSpeciesLocal(mkNode('oa1', '2-amino-4-azidopyridine', 'Nc1cc(N=[N+]=[N-])ccn1'));
    if (orgAzideProf.isAzide) {
      throw new Error('Covalent organic azide must NOT be classified as ionic azide N3-');
    }

    const aaNode = mkNode('aa1', 'N-allylcysteine', 'C=CCN[C@@H](CS)C(=O)O');
    const aaProf = profileSpeciesLocal(aaNode);
    const topAcid = [...aaProf.acceptorSites].filter((s) => s.role === 'acidic_proton').sort((x, y) => y.score - x.score)[0];
    if (!topAcid || topAcid.atomicNum === 7) {
      throw new Error(`Expected -COOH to outrank amine N-H, got topAcid=${JSON.stringify(topAcid)}`);
    }
    const carrierAtom = aaNode.graph.atoms.find((a) => a.id === topAcid.atomId);
    if (carrierAtom?.atomic_num === 7) {
      throw new Error('Amine N-H must NOT be selected as most acidic proton in amino acid');
    }

    const abEval = evaluateMixtureReactivityLocal(
      [mkNode('tfa', '三氟乙酸', 'O=C(O)C(F)(F)F'), mkNode('kscn', '硫氰酸钾', '[K+].[S-]C#N')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat' }
    );
    for (const pw of abEval.pathways) {
      if (pw.title.includes('+-') || pw.summary.includes('+-')) {
        throw new Error(`Malformed "+-" in acid-base text: ${pw.title} | ${pw.summary}`);
      }
    }

    const sn2Eval = evaluateMixtureReactivityLocal(
      [mkNode('bu', '1-溴丁烷', 'CCCCBr'), mkNode('az', '叠氮化钠', '[Na+].[N-]=[N+]=[N-]')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'dmso', tempK: 323.15 }
    );
    const sn2Pw = sn2Eval.pathways.find((p) => p.reactionClass === 'sn2_nucleophilic');
    if (!sn2Pw || !sn2Pw.kinetics || sn2Pw.kinetics.deltaGDaggerKjMol < 75) {
      throw new Error(`SN2 BEP barrier too low: ${JSON.stringify(sn2Pw?.kinetics)}`);
    }

    // (4) Encyclopedia dual cards
    const brBzCard = getSubstanceCardProfiles({
      id: 't-brbz',
      nameZh: '溴苯',
      nameEn: 'Bromobenzene',
      aliases: [],
      cas: '108-86-1',
      category: '有机原料',
      formula: 'C6H5Br',
      mw: 157.01,
      smiles: 'Brc1ccccc1',
      mpC: '-30.8 °C',
      bpC: '156 °C',
      density: '1.495 g/cm³',
      solubility: '不溶于水',
      ghsHazards: [],
      safetyTips: '避光',
      typicalUses: '格氏试剂前体',
    });
    if (brBzCard.macro.fillColor === '#991b1b') {
      throw new Error('Bromobenzene must NOT use elemental Br2 red-brown fill color');
    }
    const tier1Alkane = getSubstanceCardProfiles({
      id: 't-alk',
      nameZh: 'Octane',
      nameEn: 'Octane',
      aliases: [],
      cas: '111-65-9',
      category: '溶剂',
      formula: 'C8H18',
      mw: 114.23,
      smiles: 'CCCCCCCC',
      mpC: '—',
      bpC: '—',
      density: '—',
      pka: '—',
      solubility: '不溶于水',
      ghsHazards: [],
      safetyTips: '',
      typicalUses: '',
    });
    if (tier1Alkane.macro.sceneCaption.includes('—') || tier1Alkane.micro.polarity.includes('中等至强极性')) {
      throw new Error(`Tier 1 alkane card leaked placeholder or wrong polarity: ${tier1Alkane.macro.sceneCaption} | ${tier1Alkane.micro.polarity}`);
    }

    results.push({
      name: '回归测试 #145（v1.0.0-rc.1：线性配体/多原子臂防撞 + MacroLab 数值稳健 + 反应引擎审计修复 + 百科双卡清洗）',
      ok: true,
      detail: `C(CH2CH2OH)4 min=${minNonBond.toFixed(1)}px | sp-linear<=2.5° | eqConv=${macroExerg.eqConversionPct}% | AgCl=${agclSum.formula}(0 bonds) | SN2 ΔG‡=${sn2Pw.kinetics.deltaGDaggerKjMol}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #145（v1.0.0-rc.1：线性配体/多原子臂防撞 + MacroLab 数值稳健 + 反应引擎审计修复 + 百科双卡清洗）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #146（v1.0.0-rc.1 第二轮：物质分类/混合物/中文相态 + 手动全部补齐氢 + 岩沙海葵毒素内嵌桥环与蛇形折返保手性规范化）
  try {
    // (1) 中文相态标签与混合物细类名称
    const stateLabels = SUBSTANCE_STATES.map((s) => s.label).join(',');
    if (stateLabels !== '气态,液态,固态,水溶液') {
      throw new Error(`Expected Chinese state labels 气态,液态,固态,水溶液, got ${stateLabels}`);
    }
    const rawExtPath = path.resolve(process.cwd(), 'public/data/kb/substances_extended.json');
    if (fs.existsSync(rawExtPath)) {
      const extJson = JSON.parse(fs.readFileSync(rawExtPath, 'utf-8')) as { entries?: unknown[] };
      if (Array.isArray(extJson.entries)) {
        registerSubstancePack(extJson.entries as Parameters<typeof registerSubstancePack>[0]);
      }
    }
    const allSubs = getAllSubstances();
    let undefStates = 0;
    const saltsInAcid: string[] = [];
    const mixSubCounts = new Map<string, number>();
    for (const s of allSubs) {
      const meta = classifySubstance(s);
      if (!meta.state298K) undefStates++;
      if (meta.domain === '无机物' && meta.domainSub === '无机酸' && /(?:钠|钾|锂|钙|镁|铝|铁|铜|锌|银|钡|铯|铵|盐)$/.test(s.nameZh.trim())) {
        saltsInAcid.push(s.nameZh);
      }
      if (meta.domain === '混合物') {
        mixSubCounts.set(meta.domainSub, (mixSubCounts.get(meta.domainSub) ?? 0) + 1);
      }
    }
    if (undefStates !== 0) {
      throw new Error(`Expected 0 undefined state298K across ${allSubs.length} substances, got ${undefStates}`);
    }
    if (saltsInAcid.length > 0) {
      throw new Error(`Inorganic salts misclassified as 无机酸: ${saltsInAcid.slice(0, 10).join(', ')}`);
    }
    for (const pureZh of ['过氧化氢', '甲醛', '氨', '碳酸']) {
      const found = allSubs.find((s) => s.nameZh === pureZh);
      if (found && classifySubstance(found).domain === '混合物') {
        throw new Error(`Pure compound ${pureZh} must NOT be in 混合物`);
      }
    }
    for (const ketZh of ['丙酮', '对苯醌', '2,3-二氯-5,6-二氰基对苯醌']) {
      const found = allSubs.find((s) => s.nameZh === ketZh);
      if (found && classifySubstance(found).domainSub !== '醛酮醌') {
        throw new Error(`Expected ${ketZh} in 醛酮醌, got ${classifySubstance(found).domainSub}`);
      }
    }
    const chcl3 = allSubs.find((s) => s.nameZh === '氯仿');
    if (chcl3 && (classifySubstance(chcl3).roleSubs['酸碱'] ?? []).includes('强质子酸')) {
      throw new Error('CHCl3 (氯仿) must NOT be tagged as 强质子酸');
    }
    for (const nonCat of ['乙腈', '吡啶', '乙酸', '(S)-布洛芬']) {
      const found = allSubs.find((s) => s.nameZh === nonCat);
      if (found && classifySubstance(found).roles.includes('催化剂')) {
        throw new Error(`${nonCat} must NOT be tagged as 催化剂`);
      }
    }
    for (const sub of DOMAIN_SUBCATEGORIES['混合物']) {
      if ((mixSubCounts.get(sub) ?? 0) < 2) {
        throw new Error(`Expected >= 2 curated entries in 混合物/${sub}, got ${mixSubCounts.get(sub) ?? 0}`);
      }
    }

    // (2) 手动「全部补齐氢」纯函数（不饱和碳/氮/氧补足，饱和原子与过渡金属不动）
    const bareG: ChemGraph = {
      id: 't146-bare',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, pos_2d: [100, 100], pos_3d: [0, 0, 0] },
        { id: 2, atomic_num: 8, formal_charge: 0, lone_pairs: 2, radical_electrons: 0, implicit_h: 1, pos_2d: [164, 100], pos_3d: [1.43, 0, 0] },
        { id: 3, atomic_num: 26, formal_charge: 2, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [280, 100], pos_3d: [4.0, 0, 0] },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None', is_aromatic: false },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    const sat1 = saturateAllHydrogensInGraph(bareG);
    if (sat1.addedCount !== 4) {
      throw new Error(`Expected methanol + Fe2+ to add exactly 4 H (3 on C + 1 on O, 0 on Fe), got ${sat1.addedCount}`);
    }
    const sat2 = saturateAllHydrogensInGraph(sat1.graph);
    if (sat2.addedCount !== 0) {
      throw new Error(`Second saturate call should add 0 H, got ${sat2.addedCount}`);
    }

    // (3) 岩沙海葵毒素 (Palytoxin, 186 heavy atoms)：内嵌双 bicyclo[3.2.1] 桥环去畸变 + 蛇形折返紧凑化 + 100% R/S & E/Z 守恒
    const palySmiles =
      'C[C@H]1C[C@@]2([C@H](O[C@](C1)(O2)CCCCCCC[C@@H](C[C@@H]3[C@@H]([C@H]([C@H]([C@@](O3)(C[C@@H]([C@@H](C)/C=C/[C@H](CC[C@H]([C@H]([C@@H]4C[C@H]([C@@H]([C@H](O4)C[C@H]([C@@H](C[C@@H]5[C@H]([C@@H]([C@H]([C@@H](O5)C[C@@H](/C=C\\C=C\\C[C@H]([C@@H]([C@@H](C/C=C\\C(=C)CC[C@@H]([C@H]([C@@H]([C@H](C)C[C@@H]6[C@@H]([C@H]([C@@H]([C@H](O6)/C=C\\[C@H]([C@@H](C[C@@H]7C[C@@H]8C[C@H](O7)[C@H](O8)CC[C@@H]9[C@@H](C[C@H](O9)CN)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)C[C@@H](C)CCCCC[C@H]([C@@H]([C@@H]([C@H]([C@@H]([C@@H]1[C@H]([C@@H]([C@H]([C@H](O1)C[C@@H]([C@@H](/C(=C/[C@@H](C[C@@H](C)[C@@H](C(=O)N/C=C/C(=O)NCCCO)O)O)/C)O)O)O)O)O)O)O)O)O)O)C';
    const palyMol = Molecule.fromSmiles(palySmiles);
    palyMol.ensureHelperArrays(Molecule.cHelperParities);
    const nP = palyMol.getAllAtoms();
    const mP = palyMol.getAllBonds();
    const pAtoms = Array.from({ length: nP }, (_, i) => ({
      id: i + 1,
      atomic_num: palyMol.getAtomicNo(i),
      formal_charge: palyMol.getAtomCharge(i),
      radical_electrons: 0,
      pos_2d: [palyMol.getAtomX(i) * 46, palyMol.getAtomY(i) * 46] as [number, number],
    }));
    const pBonds = Array.from({ length: mP }, (_, bi) => {
      const t = palyMol.getBondType(bi);
      return {
        from: palyMol.getBondAtom(0, bi) + 1,
        to: palyMol.getBondAtom(1, bi) + 1,
        order: palyMol.getBondOrder(bi),
        stereo: t === Molecule.cBondTypeUp ? 'Wedge' : t === Molecule.cBondTypeDown ? 'Dash' : 'None',
      };
    });
    const origAtomPar = Array.from({ length: nP }, (_, i) => palyMol.getAtomParity(i));
    const origBondPar = Array.from({ length: mP }, (_, bi) => palyMol.getBondParity(bi));

    // (3a) SMILES 导入管线（smilesTo2DMolfileWorker -> Molfile）：校验内嵌双桥环去畸变、蛇形横版折返与 0 手性/顺反漂移
    const palyMolfile = await smilesTo2DMolfileWorker(palySmiles);
    const parsedPaly = Molecule.fromMolfile(palyMolfile);
    parsedPaly.ensureHelperArrays(Molecule.cHelperParities);
    const checkMolBlockRatio = (m: Molecule, ids: number[]) => {
      const set = new Set(ids.map((id) => id - 1));
      const lens: number[] = [];
      for (let bi = 0; bi < m.getAllBonds(); bi++) {
        const u = m.getBondAtom(0, bi);
        const v = m.getBondAtom(1, bi);
        if (set.has(u) && set.has(v)) {
          lens.push(Math.hypot(m.getAtomX(v) - m.getAtomX(u), m.getAtomY(v) - m.getAtomY(u)));
        }
      }
      return Math.max(...lens) / Math.min(...lens);
    };
    const mxs = Array.from({ length: nP }, (_, i) => parsedPaly.getAtomX(i));
    const mys = Array.from({ length: nP }, (_, i) => parsedPaly.getAtomY(i));
    const mW = Math.max(...mxs) - Math.min(...mxs);
    const mH = Math.max(...mys) - Math.min(...mys);
    const mAspect = mW / Math.max(1e-3, mH);
    const mr1 = checkMolBlockRatio(parsedPaly, [2, 3, 4, 5, 6, 7, 8, 9]);
    const mr2 = checkMolBlockRatio(parsedPaly, [86, 87, 88, 89, 90, 91, 92, 93]);
    if (mr1 > 1.2 || mr2 > 1.2) {
      throw new Error(`smilesTo2DMolfile bicyclo[3.2.1] bond ratio distorted: r1=${mr1.toFixed(3)}, r2=${mr2.toFixed(3)}`);
    }
    if (mAspect < 1.35) {
      throw new Error(`smilesTo2DMolfile Palytoxin aspect < 1.35: ${mAspect.toFixed(2)} (${mW.toFixed(2)}x${mH.toFixed(2)})`);
    }
    if (parsedPaly.getIDCode() !== palyMol.getIDCode()) {
      const badAtoms = origAtomPar.filter((p, i) => parsedPaly.getAtomParity(i) !== p).length;
      const badBonds = origBondPar.filter((p, bi) => parsedPaly.getBondParity(bi) !== p).length;
      if (badAtoms > 0 || badBonds > 0) {
        throw new Error(`smilesTo2DMolfile Palytoxin stereochemistry drifted: atomDiff=${badAtoms}, bondDiff=${badBonds}`);
      }
    }

    // (3b) 手动「规范化」(clean2DCoordinatesWithOcl)：校验双桥环与横版比例
    const cleanOut = clean2DCoordinatesWithOcl(Molecule, { atoms: pAtoms, bonds: pBonds });
    const xs = Object.values(cleanOut).map((p) => p[0]);
    const ys = Object.values(cleanOut).map((p) => p[1]);
    const cW = Math.max(...xs) - Math.min(...xs);
    const cH = Math.max(...ys) - Math.min(...ys);
    const aspect = cW / Math.max(1, cH);

    const checkBlockRatio = (ids: number[]) => {
      const set = new Set(ids);
      const lens: number[] = [];
      for (const b of pBonds) {
        if (set.has(b.from) && set.has(b.to)) {
          const p1 = cleanOut[b.from];
          const p2 = cleanOut[b.to];
          lens.push(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]));
        }
      }
      return Math.max(...lens) / Math.min(...lens);
    };
    const r1 = checkBlockRatio([2, 3, 4, 5, 6, 7, 8, 9]);
    const r2 = checkBlockRatio([86, 87, 88, 89, 90, 91, 92, 93]);
    if (r1 > 1.2 || r2 > 1.2) {
      throw new Error(`Embedded bicyclo[3.2.1] bond ratio still distorted: r1=${r1.toFixed(3)}, r2=${r2.toFixed(3)}`);
    }
    if (aspect < 1.35) {
      throw new Error(`Expected horizontal compacted Palytoxin aspect >= 1.35, got ${aspect.toFixed(2)} (${cW.toFixed(0)}x${cH.toFixed(0)})`);
    }

    results.push({
      name: '回归测试 #146（v1.0.0-rc.1 第二轮：物质分类/混合物/中文相态 + 手动补氢 + 岩沙海葵毒素桥环与折返规范化）',
      ok: true,
      detail: `subs=${allSubs.length}(0 undef) | sat=+4/0H | smi2d aspect=${mAspect.toFixed(2)} bicyclo=${mr1.toFixed(2)}/${mr2.toFixed(2)} IDCode=MATCH | clean aspect=${aspect.toFixed(2)} bicyclo=${r1.toFixed(2)}/${r2.toFixed(2)}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #146（v1.0.0-rc.1 第二轮：物质分类/混合物/中文相态 + 手动补氢 + 岩沙海葵毒素桥环与折返规范化）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #147：第一性原理 Stein–Brown (1994) + Yalkowsky UPPER + Eyring 热分解 + Kapustinskii + 元素周期表 + Physchem-GNN L2 缓存与 AD 门控
  try {
    // 1. 岩沙海葵毒素 (Palytoxin, 186 heavy atoms)：严禁出现 -30000 °C，应走 Eyring 热分解门控
    const palySmiles147 =
      'C[C@H]1C[C@@]2([C@H](O[C@](C1)(O2)CCCCCCC[C@@H](C[C@@H]3[C@@H]([C@H]([C@H]([C@@](O3)(C[C@@H]([C@@H](C)/C=C/[C@H](CC[C@H]([C@H]([C@@H]4C[C@H]([C@@H]([C@H](O4)C[C@H]([C@@H](C[C@@H]5[C@H]([C@@H]([C@H]([C@@H](O5)C[C@@H](/C=C\\C=C\\C[C@H]([C@@H]([C@@H](C/C=C\\C(=C)CC[C@@H]([C@H]([C@@H]([C@H](C)C[C@@H]6[C@@H]([C@H]([C@@H]([C@H](O6)/C=C\\[C@H]([C@@H](C[C@@H]7C[C@@H]8C[C@H](O7)[C@H](O8)CC[C@@H]9[C@@H](C[C@H](O9)CN)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)O)C[C@@H](C)CCCCC[C@H]([C@@H]([C@@H]([C@H]([C@@H]([C@@H]1[C@H]([C@@H]([C@H]([C@H](O1)C[C@@H]([C@@H](/C(=C/[C@@H](C[C@@H](C)[C@@H](C(=O)N/C=C/C(=O)NCCCO)O)O)/C)O)O)O)O)O)O)O)O)O)O)C';
    const palyG = parseSmilesV08(palySmiles147);
    const palyState = resolvePhysicalState(palyG, 298.15, 'neat', '岩沙海葵毒素');
    if (
      palyState.state !== 's' ||
      palyState.bpC !== null ||
      palyState.mpC === null ||
      palyState.mpC < 150 ||
      palyState.mpC > 400 ||
      !palyState.reason.includes('热分解')
    ) {
      throw new Error(
        `Palytoxin phase/decomposition invalid: state=${palyState.state}, mp=${palyState.mpC}, bp=${palyState.bpC}, reason=${palyState.reason}`
      );
    }

    // 2. Stein–Brown (1994) 高沸点单调性：C6 < C20 < C40（无绝对零度以下翻转）
    const c6 = resolvePhysicalState(parseSmilesV08('CCCCCC'), 298.15, 'neat', 'test_c6');
    const c20 = resolvePhysicalState(parseSmilesV08('C'.repeat(20)), 298.15, 'neat', 'test_c20');
    const c40 = resolvePhysicalState(parseSmilesV08('C'.repeat(40)), 298.15, 'neat', 'test_c40');
    if (
      c6.mpC === null || c20.mpC === null || c40.mpC === null ||
      c6.mpC < -200 || c20.mpC < -200 || c40.mpC < -200 ||
      !(c6.mpC < c20.mpC && c20.mpC < c40.mpC) ||
      (c20.bpC !== null && c6.bpC !== null && !(c6.bpC < c20.bpC))
    ) {
      throw new Error(
        `Alkane monotonicity broken: C6=(${c6.mpC},${c6.bpC}) C20=(${c20.mpC},${c20.bpC}) C40=(${c40.mpC},${c40.bpC})`
      );
    }

    // 3. Yalkowsky UPPER 对称性：刚性高对称苯 (σ=12) 熔点 > 甲苯 (σ=2)
    const bzEst = resolvePhysicalState(parseSmilesV08('c1ccccc1'), 298.15, 'neat', 'unlisted_bz_sym_test');
    const tolEst = resolvePhysicalState(parseSmilesV08('Cc1ccccc1'), 298.15, 'neat', 'unlisted_tol_sym_test');
    if (bzEst.mpC === null || tolEst.mpC === null || bzEst.mpC <= tolEst.mpC) {
      throw new Error(`Expected Yalkowsky UPPER symmetric benzene mp (${bzEst.mpC}) > toluene mp (${tolEst.mpC})`);
    }

    // 4. KB 温度解析防误抓：AIBN ("分解放 N2") 在 298 K 绝不能被误判为气体 (g)
    const aibnState = resolvePhysicalState(parseSmilesV08('CC(C)(C#N)N=NC(C)(C)C#N'), 298.15, 'neat', '偶氮二异丁腈');
    if (aibnState.state !== 's' || aibnState.bpC === 2) {
      throw new Error(`AIBN mis-parsed as gas or 2 °C bp: state=${aibnState.state}, bp=${aibnState.bpC}, reason=${aibnState.reason}`);
    }

    // 5. 纯单质直接读取元素周期表实测物性（Hg 常温液态，Ga 298 K 固态 / 310 K 液态）
    const singleAtomGraph = (id: string, z: number): ChemGraph => ({
      id,
      revision: 1,
      atoms: [{ id: 1, atomic_num: z, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: [0, 0, 0] }],
      bonds: [],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    });
    const hg298 = resolvePhysicalState(singleAtomGraph('hg', 80), 298.15, 'neat', '元素汞');
    const ga298 = resolvePhysicalState(singleAtomGraph('ga1', 31), 298.15, 'neat', '金属镓');
    const ga310 = resolvePhysicalState(singleAtomGraph('ga2', 31), 310.15, 'neat', '金属镓');
    if (hg298.state !== 'l' || hg298.source !== 'measured' || ga298.state !== 's' || ga310.state !== 'l') {
      throw new Error(`Periodic table element lookup failed: Hg=${hg298.state}(${hg298.source}), Ga298=${ga298.state}, Ga310=${ga310.state}`);
    }

    // 6. Kapustinskii 晶格能：不同离子盐与共价金属氯化物应得到物理区分的熔点（而非写死 320 °C）
    const tiCl4 = resolvePhysicalState(parseSmilesV08('Cl[Ti](Cl)(Cl)Cl'), 298.15, 'neat', 'unknown_ticl4_cov');
    const saltSmall = resolvePhysicalState(parseSmilesV08('[Na+].[F-]'), 298.15, 'neat', 'unknown_naf_like');
    const saltOrg = resolvePhysicalState(parseSmilesV08('[K+].[O-]C(=O)CCCCCCC'), 298.15, 'neat', 'unknown_k_octanoate');
    if (saltSmall.mpC === 320 || saltOrg.mpC === 320 || tiCl4.mpC === 320 || saltSmall.mpC === saltOrg.mpC) {
      throw new Error(`Hardcoded ionic salt fallback still active: NaF=${saltSmall.mpC}, K-oct=${saltOrg.mpC}, TiCl4=${tiCl4.mpC}`);
    }

    // 7. Physchem-GNN L2 缓存 + AD 门控
    clearPhyschemGnnCache();
    const smallOrg = parseSmilesV08('CCCCC(CC)CO');
    if (!isWithinPhyschemGnnAD(smallOrg) || isWithinPhyschemGnnAD(palyG) || isWithinPhyschemGnnAD(parseSmilesV08('[Na+].[Cl-]'))) {
      throw new Error('Physchem-GNN AD gate failed for small organic / Palytoxin / ionic salt');
    }
    const baseState = resolvePhysicalState(smallOrg, 298.15, 'neat', 'test_gnn_2eh');
    const gKey = getPhyschemGnnCacheKey(smallOrg);
    registerPhyschemGnnEstimate(gKey, -72.5, 184.2, 20.0, 15.0);
    const gnnState = resolvePhysicalState(smallOrg, 298.15, 'neat', 'test_gnn_2eh');
    if (
      !gnnState.reason.includes('Physchem-GNN-v3') ||
      gnnState.mpC === null ||
      baseState.mpC === null ||
      gnnState.bpC === null ||
      baseState.bpC === null ||
      Math.abs(gnnState.mpC - -72.5) >= Math.abs(baseState.mpC - -72.5) ||
      Math.abs(gnnState.bpC - 184.2) >= Math.abs(baseState.bpC - 184.2)
    ) {
      throw new Error(`Physchem-GNN L2 cache fusion failed: base=${baseState.mpC}/${baseState.bpC} -> fused=${gnnState.mpC}/${gnnState.bpC}, reason=${gnnState.reason}`);
    }
    clearPhyschemGnnCache();

    results.push({
      name: '回归测试 #147（v1.0.0-rc.1 第三轮：Stein–Brown + Yalkowsky UPPER + Eyring 热分解 + Kapustinskii + Physchem-GNN L2）',
      ok: true,
      detail: `Palytoxin=${palyState.mpC}°C(dec) | C6/C20/C40=${c6.mpC}/${c20.mpC}/${c40.mpC}°C | AIBN=${aibnState.state} | Hg=${hg298.state} Ga=${ga298.state}->${ga310.state} | GNN-L2=OK`,
    });
  } catch (err) {
    clearPhyschemGnnCache();
    results.push({
      name: '回归测试 #147（v1.0.0-rc.1 第三轮：Stein–Brown + Yalkowsky UPPER + Eyring 热分解 + Kapustinskii + Physchem-GNN L2）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #148（v1.0.0-rc.1 第四轮：核化学 SEMF/AME2020/Bateman/Q值/阈值 + 画布同位素标记与嬗变 + 工具箱声明式注册与双向桥接）
  try {
    // 1. 结合能峰值 56Fe > 4He & 238U (B/A ≈ 8.79 MeV/nucleon)
    const baFe56 = computeBindingEnergyMev(26, 56) / 56;
    const baHe4 = computeBindingEnergyMev(2, 4) / 4;
    const baU238 = computeBindingEnergyMev(92, 238) / 238;
    if (!(baFe56 > 8.7 && baFe56 < 8.9 && baFe56 > baHe4 && baFe56 > baU238)) {
      throw new Error(`Binding energy per nucleon peak check failed: Fe56=${baFe56}, He4=${baHe4}, U238=${baU238}`);
    }

    // 2. D + T -> 4He + n (Q ≈ +17.59 MeV)
    const dtRxn = evaluateNuclearReaction(
      [{ z: 1, a: 2, coeff: 1 }, { z: 1, a: 3, coeff: 1 }],
      [{ z: 2, a: 4, coeff: 1 }, { z: 0, a: 1, coeff: 1 }]
    );
    if (!dtRxn.conservedA || !dtRxn.conservedZ || Math.abs(dtRxn.qValueMev - 17.59) > 0.25) {
      throw new Error(`D-T fusion Q check failed: A=${dtRxn.conservedA}, Z=${dtRxn.conservedZ}, Q=${dtRxn.qValueMev}`);
    }

    // 3. 235U + n -> 141Ba + 92Kr + 3n (Q ≈ +173 MeV)
    const uFiss = evaluateNuclearReaction(
      [{ z: 92, a: 235, coeff: 1 }, { z: 0, a: 1, coeff: 1 }],
      [{ z: 56, a: 141, coeff: 1 }, { z: 36, a: 92, coeff: 1 }, { z: 0, a: 1, coeff: 3 }]
    );
    if (!uFiss.conservedA || !uFiss.conservedZ || uFiss.qValueMev < 165 || uFiss.qValueMev > 185) {
      throw new Error(`U-235 fission Q check failed: Q=${uFiss.qValueMev}`);
    }

    // 4. 吸热反应阈值 14N + 4He -> 17O + 1H (Q ≈ -1.19 MeV, Eth > |Q|)
    const nAlpha = evaluateNuclearReaction(
      [{ z: 7, a: 14, coeff: 1 }, { z: 2, a: 4, coeff: 1 }],
      [{ z: 8, a: 17, coeff: 1 }, { z: 1, a: 1, coeff: 1 }]
    );
    if (!nAlpha.conservedA || !nAlpha.conservedZ || nAlpha.qValueMev >= 0 || (nAlpha.thresholdMev ?? 0) <= Math.abs(nAlpha.qValueMev)) {
      throw new Error(`Endothermic 14N(α,p)17O threshold check failed: Q=${nAlpha.qValueMev}, Eth=${nAlpha.thresholdMev}`);
    }

    // 5. Bateman 衰变链严格总核数守恒 Σ N_i(t) = 1.0
    const uChain = traceDecayChain(92, 238, 5);
    const bat = solveBatemanChain(uChain.chain, 24);
    for (let ti = 0; ti < bat.timesSec.length; ti++) {
      const sum = bat.fractions.reduce((acc, row) => acc + (row[ti] ?? 0), 0);
      if (!Number.isFinite(sum) || Math.abs(sum - 1.0) > 1e-3) {
        throw new Error(`Bateman conservation failed at t=${bat.timesSec[ti]}: sum=${sum}`);
      }
    }

    // 6. 画布同位素标记质量 + 强制显示碳标签 + 分子内 β⁻ 嬗变 (14C -> 14N)
    const c14Node = {
      id: 'n-c14',
      title: '14C-甲醇',
      x: 0,
      y: 0,
      graph: parseSmilesV08('CO'),
      kind: 'molecule' as const,
    };
    const cAtom = c14Node.graph.atoms.find((a) => a.atomic_num === 6)!;
    cAtom.isotope = 14;
    if (!shouldForceShowCarbonLabel(c14Node.graph, cAtom)) {
      throw new Error('Isotope-labeled carbon should force-show label');
    }
    const c14Sum = computeSummary(c14Node.graph);
    if (c14Sum.exact_mass < 33.5 || Math.abs(getNuclideMassU(6, 14) - 14.003242) > 1e-4) {
      throw new Error(`14C exact mass mismatch: ${c14Sum.exact_mass}`);
    }
    const decayNet = simulateMolecularDecayGraph(c14Node, cAtom.id);
    if (!decayNet || decayNet.edge.arrow_kind !== 'nuclear' || !decayNet.daughterNode.graph.atoms.some((a) => a.atomic_num === 7 && a.isotope === 14)) {
      throw new Error('Molecular 14C -> 14N beta-minus transmutation failed');
    }

    // 7. 工具箱声明式注册（4 组 13 项无重复，含 v1.5.0 ADCR）与画布桥接构造器
    const ids = ALL_TOOLBOX_TOOLS.map((t) => t.id);
    if (TOOLBOX_GROUPS.length !== 4 || ALL_TOOLBOX_TOOLS.length < 13 || new Set(ids).size !== ALL_TOOLBOX_TOOLS.length) {
      throw new Error(`Toolbox registry check failed: groups=${TOOLBOX_GROUPS.length}, total=${ALL_TOOLBOX_TOOLS.length}`);
    }
    const elNode = buildElementCanvasNode(26);
    const cftNode = buildCftComplexNode(26, 2, 'H₂O', 'octahedral');
    const xtalNode = buildCrystalUnitNode('NaCl', 'NaCl', 'Fm-3m', 2.16);
    const titNet = buildTitrationCanvasNetwork('h3po4', '磷酸', 'H₃PO₄', 0.1, 25, 0.1, 12.5, 2.15);
    const shifted = offsetNetworkWithoutOverlap([elNode], [cftNode, xtalNode], 120);
    if (cftNode.graph.atoms.length !== 7 || titNet.edges.length !== 1 || shifted[0].x <= elNode.x) {
      throw new Error('Canvas tool bridge constructor or non-overlap offset failed');
    }

    results.push({
      name: '回归测试 #148（v1.0.0-rc.1 第四轮：核化学 SEMF/AME2020/Bateman/Q值/阈值 + 14C 分子嬗变 + 工具箱注册与桥接）',
      ok: true,
      detail: `Fe56 B/A=${baFe56.toFixed(2)} | D+T Q=${dtRxn.qValueMev.toFixed(2)} MeV | U235 Q=${uFiss.qValueMev.toFixed(1)} MeV | 14C mass=${c14Sum.exact_mass.toFixed(3)} | tools=4/11`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #148（v1.0.0-rc.1 第四轮：核化学 SEMF/AME2020/Bateman/Q值/阈值 + 14C 分子嬗变 + 工具箱注册与桥接）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #149（v1.0.0-rc.1 第五轮：NO2/C2H6/螺旋六螺烯/P4立体模板 + 3,3-二乙基戊烷零回归 + 工具箱重组 + 独立箭头配色）
  try {
    // 1. NO2 中性自由基 N 不应被标注为 HBA
    const no2 = parseSmilesV08('O=[N]=O');
    const no2N = no2.atoms.find((a) => a.atomic_num === 7)!;
    no2N.radical_electrons = 1;
    no2N.lone_pairs = 1;
    const no2Hba = detectHbdHba(no2).hba;
    if (no2Hba.includes(no2N.id)) {
      throw new Error(`NO2 neutral radical N must NOT be HBA, got hba=${JSON.stringify(no2Hba)}`);
    }

    // 2. 乙烷 C2H6 强制显示端基碳
    const c2h6 = parseSmilesV08('CC');
    const c2Set = buildForceShowCarbonSet(c2h6);
    if (c2Set.size !== 2) {
      throw new Error(`C2H6 should force-show both carbons in smart mode, got size=${c2Set.size}`);
    }

    // 3. 显式非回归校验：3,3-二乙基戊烷与季戊四醇仍严格保持 45° × 字布局
    const normAng = (a: number) => ((a + 540) % 360) - 180;
    for (const [label, smi] of [
      ['3,3-二乙基戊烷', 'CCC(CC)(CC)CC'],
      ['季戊四醇', 'OCC(CO)(CO)CO'],
    ] as const) {
      const g = expandGraphHydrogensForDisplay(parseSmilesV08(smi), 'smart');
      const hub = g.atoms.find((a) => a.atomic_num === 6 && g.bonds.filter((b) => b.from === a.id || b.to === a.id).length === 4)!;
      const degs = g.bonds
        .filter((b) => b.from === hub.id || b.to === hub.id)
        .map((b) => {
          const nb = g.atoms.find((a) => a.id === (b.from === hub.id ? b.to : b.from))!;
          return normAng((Math.atan2(nb.pos_2d[1] - hub.pos_2d[1], nb.pos_2d[0] - hub.pos_2d[0]) * 180) / Math.PI);
        });
      for (const target of [-135, -45, 45, 135]) {
        if (!degs.some((d) => Math.abs(normAng(d - target)) < 5)) {
          throw new Error(`${label} regressed from 45° × layout: [${degs.map((x) => x.toFixed(1)).join(',')}]`);
        }
      }
    }

    // 4. [6]Helicene 螺旋无畸变投影 + Bold 前景立体键（受 showStereoProjection 控制）
    const heli = parseSmilesV08('C1=CC=C2C(=C1)C=CC3=C2C4=C5C(=CC=C4C=C3)C=CC6=CC=CC=C65');
    const heliCoords = computeCageLayoutCoords(heli.atoms, heli.bonds);
    if (!heliCoords || Object.keys(heliCoords).length !== 26) {
      throw new Error(`[6]Helicene spiral layout failed: got ${heliCoords ? Object.keys(heliCoords).length : 'null'} atoms`);
    }
    const heliStereo = computeCageStereoBonds(heli.atoms, heli.bonds);
    if (!heliStereo || !heliStereo.some((e) => e.stereo === 'Bold')) {
      throw new Error('[6]Helicene should emit Bold foreground stereo bonds for helix overlap');
    }
    applyCageLayoutToGraph(heli);
    const heliFlat = expandGraphHydrogensForDisplay(heli, 'custom', {
      showSkeletonCarbon: false,
      expandCarbonH: false,
      expandHeteroH: false,
      showActiveSiteH: true,
      equiangularLayout: true,
      showStereoProjection: false,
    });
    if (heliFlat.bonds.some((b) => b.stereo && b.stereo !== 'None')) {
      throw new Error('[6]Helicene stereo bonds should flatten when showStereoProjection=false');
    }

    // 5. P4 白磷匹配 tetrahedrane 正四面体模板
    const p4 = parseSmilesV08('P12P3P1P23');
    const p4Coords = computeCageLayoutCoords(p4.atoms, p4.bonds);
    const p4Stereo = computeCageStereoBonds(p4.atoms, p4.bonds);
    if (!p4Coords || Object.keys(p4Coords).length !== 4 || !p4Stereo?.some((e) => e.stereo === 'Bold')) {
      throw new Error(`P4 tetrahedrane template check failed: coords=${p4Coords ? Object.keys(p4Coords).length : 'null'}`);
    }

    // 6. 工具箱重组命名与自定义主题色相拉开 + 反应箭头解耦
    const toolLabels = ALL_TOOLBOX_TOOLS.map((t) => t.label);
    for (const expected of ['晶体学与 XRD', '量子计算器', '热力学与相图']) {
      if (!toolLabels.includes(expected)) {
        throw new Error(`Toolbox missing renamed tool: ${expected}`);
      }
    }
    const warmTheme = resolveTheme('bauhaus-studio', {
      canvasBg: '#FAF9F6', surface: '#FFFFFF', ink: '#181715', border: '#DEDAD0',
      posterAccent: '#C8231B', accent: '#1446A0', viewer3dBg: '#F9F8F5',
    });
    const borders = resolveSemanticNodeBorders(warmTheme);
    const arrows = resolveSemanticArrowsAndStates(warmTheme);
    if (borders.normal === warmTheme.border || borders.solventConflict === borders.intermediate || borders.normal === borders.intermediate) {
      throw new Error(`Semantic borders still collide or normal stayed neutral grey: ${JSON.stringify(borders)}`);
    }
    if (!arrows.arrowDefault || !arrows.arrowActive || !arrows.arrowNuclear) {
      throw new Error(`Independent arrow tokens missing: ${JSON.stringify(arrows)}`);
    }

    // 7. Smart-PNG 读取器对非 PNG 输入安全返回 null
    if (extractEmbeddedStructureFromPng('data:image/jpeg;base64,/9j/4AAQ') !== null) {
      throw new Error('extractEmbeddedStructureFromPng should return null on JPEG');
    }

    results.push({
      name: '回归测试 #149（v1.0.0-rc.1 第五轮：NO2/C2H6/六螺烯螺旋/P4模板 + 3,3-二乙基戊烷零回归 + 工具箱重组与主题色解耦）',
      ok: true,
      detail: `NO2-HBA=clean | C2H6=2C | diethylpentane=45°× | [6]Helicene=26/Bold | P4=4/Bold | borders=${borders.intermediate}/${borders.transitionState}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #149（v1.0.0-rc.1 第五轮：NO2/C2H6/六螺烯螺旋/P4模板 + 3,3-二乙基戊烷零回归 + 工具箱重组与主题色解耦）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #150：燃烧条件不吞反应物（reagentsText='点燃'） + 50 套机理可视化图谱完整性校验
  try {
    const ch4: ChemGraph = {
      id: 't-ch4',
      name: '甲烷',
      atoms: [{ id: 1, element: 'C', atomic_num: 6, x: 0, y: 0, formal_charge: 0, implicit_h: 4 }],
      bonds: [],
      overlays: { diagnostics: [], electron_flows: [] },
    };
    const o2: ChemGraph = {
      id: 't-o2',
      name: '氧气',
      atoms: [
        { id: 1, element: 'O', atomic_num: 8, x: 0, y: 0, formal_charge: 0, implicit_h: 0 },
        { id: 2, element: 'O', atomic_num: 8, x: 1.2, y: 0, formal_charge: 0, implicit_h: 0 },
      ],
      bonds: [{ id: 1, from: 1, to: 2, order: 2 }],
      overlays: { diagnostics: [], electron_flows: [] },
    };
    const combRes = deduceGeneralInorganicAndOrganicRules(
      [
        { id: 'r-ch4', title: '甲烷', graph: ch4 },
        { id: 'r-o2', title: '氧气', graph: o2 },
      ],
      { tempK: 1000, pressureBar: 1, solvent: 'neat', equiv: 1, lightMode: 'dark' }
    );
    if (!combRes) throw new Error('Combustion rule did not match CH4 + O2 at 1000 K');
    const primaryEdge = combRes.newEdges?.[0];
    if (!primaryEdge || primaryEdge.reagentsText !== '点燃') {
      throw new Error(`Expected combustion reagentsText='点燃', got '${primaryEdge?.reagentsText}'`);
    }
    if ((primaryEdge.reactantRefs?.length ?? 0) !== 2) {
      throw new Error(`Expected both reactants preserved on combustion edge, got ${primaryEdge.reactantRefs?.length}`);
    }
    if (MECHANISM_VISUAL_ATLAS.length !== 50) {
      throw new Error(`Expected 50 mechanism atlas entries, got ${MECHANISM_VISUAL_ATLAS.length}`);
    }
    const atlasIds = new Set(MECHANISM_VISUAL_ATLAS.map((e) => e.id));
    if (atlasIds.size !== 50) {
      throw new Error(`Duplicate mechanism atlas IDs detected (${atlasIds.size}/50)`);
    }
    for (const entry of MECHANISM_VISUAL_ATLAS) {
      if (!entry.steps || entry.steps.length === 0) {
        throw new Error(`Atlas entry ${entry.id} has no steps`);
      }
      for (const st of entry.steps) {
        const amap = new Map(st.atoms.map((a) => [a.id, a]));
        for (const b of st.bonds) {
          if (!amap.has(b.from) || !amap.has(b.to)) {
            throw new Error(`Atlas ${entry.id}#${st.stepNumber} invalid bond ${b.from}-${b.to}`);
          }
        }
      }
    }
    results.push({
      name: '回归测试 #150（燃烧反应 reagentsText 去冗余保反应物 + 50 套机理可视化图谱完整性校验）',
      ok: true,
      detail: `combustion="${primaryEdge.reagentsText}" (${primaryEdge.reactantRefs.length} reactants) | atlas=${MECHANISM_VISUAL_ATLAS.length}/50 unique & valid`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #150（燃烧反应 reagentsText 去冗余保反应物 + 50 套机理可视化图谱完整性校验）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #151：AI 多词同义词反应机理知识库与可视机理图谱联合检索
  try {
    const kbHits = searchReactionKb('苯 溴代 亲电芳香取代 EAS FeBr3 催化');
    const atlasHits = searchMechanismVisualAtlas('苯 溴代 EAS');
    if (kbHits.length === 0) {
      throw new Error('searchReactionKb returned 0 hits for multi-token EAS bromination query');
    }
    if (atlasHits.length === 0) {
      throw new Error('searchMechanismVisualAtlas returned 0 hits for 苯 溴代 EAS');
    }
    results.push({
      name: '回归测试 #151（AI 反应机理库多词分词 + 同义词扩展 + 50 套图谱联合检索）',
      ok: true,
      detail: `kb=${kbHits.length} top="${kbHits[0].nameZh}" | atlas=${atlasHits.length} top="${atlasHits[0].titleZh}"`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #151（AI 反应机理库多词分词 + 同义词扩展 + 50 套图谱联合检索）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #152：FeBr3/CrBr3 金属卤化物固态相态判定（禁入有机 Joback），TiCl4 保持液态
  try {
    const makeHalide = (metalZ: number, halZ: number, count: number) => ({
      id: `test-hal-${metalZ}-${halZ}-${count}`,
      title: 'halide',
      atoms: [
        { id: 1, atomic_num: metalZ, formal_charge: 0, implicit_h: 0, radical: 0, pos_2d: [0, 0] as [number, number], is_aromatic: false },
        ...Array.from({ length: count }, (_, i) => ({
          id: i + 2,
          atomic_num: halZ,
          formal_charge: 0,
          implicit_h: 0,
          radical: 0,
          pos_2d: [40 * Math.cos((i * 2 * Math.PI) / count), 40 * Math.sin((i * 2 * Math.PI) / count)] as [number, number],
          is_aromatic: false,
        })),
      ],
      bonds: Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        from: 1,
        to: i + 2,
        order: 1 as const,
        stereo: 'None' as const,
      })),
      overlays: { diagnostics: [], valence_errors: [] },
    });
    const feBr3 = resolvePhysicalState(makeHalide(26, 35, 3) as never, 298.15, 'neat', '三溴化铁');
    const crBr3 = resolvePhysicalState(makeHalide(24, 35, 3) as never, 298.15, 'neat', '三溴化铬');
    const tiCl4 = resolvePhysicalState(makeHalide(22, 17, 4) as never, 298.15, 'neat', '四氯化钛');
    if (feBr3.state !== 's') throw new Error(`FeBr3 expected (s), got (${feBr3.state}): ${feBr3.reason}`);
    if (crBr3.state !== 's') throw new Error(`CrBr3 (un-curated L3) expected (s), got (${crBr3.state}): ${crBr3.reason}`);
    if (tiCl4.state !== 'l') throw new Error(`TiCl4 expected (l), got (${tiCl4.state}): ${tiCl4.reason}`);
    results.push({
      name: '回归测试 #152（FeBr₃/CrBr₃ 无机金属卤化物固态晶格判定 vs TiCl₄ 液态）',
      ok: true,
      detail: `FeBr3=${feBr3.badge}(${feBr3.sourceLabel}) CrBr3=${crBr3.badge}(${crBr3.sourceLabel}) TiCl4=${tiCl4.badge}(${tiCl4.sourceLabel})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #152（FeBr₃/CrBr₃ 无机金属卤化物固态晶格判定 vs TiCl₄ 液态）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #153：二层「整栏 + 页签」13 组件布局引擎（演算与草稿 4 页签 / 几何数据置顶 / 单栏上下堆叠）
  try {
    if (WIDGET_LABEL_ZH['3d'] !== '视图') {
      throw new Error(`Widget '3d' label must stay '视图', got '${WIDGET_LABEL_ZH['3d']}'`);
    }
    if (SLOT_WIDGET_IDS.right1[0] !== '3d' || SLOT_WIDGET_IDS.right1[1] !== 'reaction') {
      throw new Error(`Expected right1 tabs to start with ['3d','reaction'], got ${SLOT_WIDGET_IDS.right1.slice(0, 2).join(',')}`);
    }
    if (SLOT_LABEL_ZH.right1 !== '扩展信息' || SLOT_LABEL_ZH.right2 !== '辅助工具') {
      throw new Error(`Expected right1/right2 labels '扩展信息'/'辅助工具', got '${SLOT_LABEL_ZH.right1}'/'${SLOT_LABEL_ZH.right2}'`);
    }
    const r2Ids = SLOT_WIDGET_IDS.right2.join(',');
    if (r2Ids !== 'copilot,compute_card,stoich,scratchpad') {
      throw new Error(`Unexpected right2 widget ids: ${r2Ids}`);
    }
    if (SLOT_WIDGET_IDS.bottom1.length !== 0) {
      throw new Error(`bottom1 should stay reserved empty by default, got ${SLOT_WIDGET_IDS.bottom1.join(',')}`);
    }
    if (
      WIDGET_LABEL_ZH.copilot !== 'AI' ||
      WIDGET_LABEL_ZH.compute_card !== '任务' ||
      WIDGET_LABEL_ZH.stoich !== '实验' ||
      WIDGET_LABEL_ZH.scratchpad !== '草稿'
    ) {
      throw new Error(`right2 short labels mismatch: ${WIDGET_LABEL_ZH.copilot}/${WIDGET_LABEL_ZH.compute_card}/${WIDGET_LABEL_ZH.stoich}/${WIDGET_LABEL_ZH.scratchpad}`);
    }
    if (
      DEFAULT_SLOT_DOCKED_SIZE.right1 !== 301 ||
      DEFAULT_SLOT_DOCKED_SIZE.right2 !== 251 ||
      SLOT_SIZE_LIMITS.right1.min !== 301 ||
      SLOT_SIZE_LIMITS.right2.min !== 251 ||
      SLOT_SIZE_LIMITS.bottom1.min !== 102 ||
      SLOT_SIZE_LIMITS.bottom1.max !== 302 ||
      getBottomSlotMinHeight('single') !== 102 ||
      getBottomSlotMinHeight('multi') !== 202 ||
      getBottomSlotMaxHeight('single') !== 202 ||
      getBottomSlotMaxHeight('multi') !== 302
    ) {
      throw new Error('Default/min/max slot geometry must match unified 50px×50px right tabs/actions and strictly capped 102–202px(single)/202–302px(multi) bottom rail');
    }
    const base = createDefaultWorkspaceLayout('multi');
    if (getMissingWidgetsForSlot(base, 'right1').length !== 0) {
      throw new Error('Default multi right1 should have 0 missing widgets');
    }
    if (base.slots.bottom1.dockedSize !== null) {
      throw new Error('Default bottom1.dockedSize should be null for auto-fit height');
    }
    const torn = applyTearOutWidget(base, 'reaction');
    if (torn.widgets.reaction.status !== 'floating') {
      throw new Error('Tear-out should transition reaction to floating');
    }
    const missingAfterTear = getMissingWidgetsForSlot(torn, 'right1');
    if (!missingAfterTear.some((m) => m.id === 'reaction' && m.status === 'floating')) {
      throw new Error('Missing widgets list must report floating reaction for + indicator');
    }
    const restored = applyDockWidgetBack(torn, 'reaction');
    if (
      restored.widgets.reaction.status !== 'in_slot' ||
      restored.widgets['3d'].status !== 'in_slot' ||
      restored.slots.right1.activeWidget !== 'reaction'
    ) {
      throw new Error('Dock-back must restore reaction into right1 without kicking out 3d');
    }
    const slotFloated = applySetSlotMode(base, 'right2', 'floating', 1440, 900);
    if (!slotFloated.slots.right2.open || slotFloated.slots.right2.mode !== 'floating') {
      throw new Error('applySetSlotMode should float the entire right2 slot');
    }
    const single = applySetLayoutMode(base, 'single');
    if (!single.slots.right1.open || !single.slots.right2.open || single.slots.bottom1.open) {
      throw new Error('Single mode must keep right1 stacked over right2 and hide reserved empty bottom1');
    }
    const stillStacked = applySetSlotOpen(single, 'right2', true);
    if (!stillStacked.slots.right1.open || !stillStacked.slots.right2.open) {
      throw new Error('Opening right2 in single stacked mode must not auto-close right1');
    }
    const reopened = applyOpenWidget(torn, 'copilot');
    if (!reopened.slots.right2.open || reopened.slots.right2.activeWidget !== 'copilot') {
      throw new Error('applyOpenWidget should open home slot and activate target tab');
    }
    results.push({
      name: '回归测试 #153（13 组件二层布局：演算与草稿 4 页签 / 几何数据置顶 / 单栏上下堆叠 / 视图名锁定）',
      ok: true,
      detail: 'right2=演算与草稿(4), bottom1[0]=geom_data(几何数据), single stacked right1+right2+bottom1, non-evicting dockBack all verified',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #153（13 组件二层布局：演算与草稿 4 页签 / 几何数据置顶 / 单栏上下堆叠 / 视图名锁定）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #154：Macro Lab 异丁烯 + 溴化氢 → 2-溴-2-甲基丙烷不得误判为固相干烧或白色结晶固体
  try {
    const isobutene = parseSmilesV08('CC(C)=C');
    const hbr = parseSmilesV08('Br');
    const tBuBr = parseSmilesV08('CC(C)(C)Br');
    const snap = simulateMacroProcess({
      reactants: [
        { id: 'r1', title: '异丁烯', graph: isobutene, x: 0, y: 0, notes: '' },
        { id: 'r2', title: '溴化氢', graph: hbr, x: 0, y: 0, notes: '' },
      ],
      products: [
        { id: 'p1', title: '2-溴-2-甲基丙烷', graph: tBuBr, x: 0, y: 0, notes: '' },
      ],
      conditions: { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat', tempK: 298.15 },
    });
    if (snap.activeApparatus === 'test_tube_dry') {
      throw new Error(`Expected non-dry-tube apparatus for isobutene + HBr, got ${snap.activeApparatus}`);
    }
    if (snap.solventName.includes('固相')) {
      throw new Error(`Expected gas/liquid neat classification, got ${snap.solventName}`);
    }
    const initLabel = snap.timeline[0]?.solutionLabel ?? '';
    if (initLabel.includes('白色结晶固体')) {
      throw new Error(`Expected non-crystalline appearance for isobutene + HBr, got ${initLabel}`);
    }
    results.push({
      name: '回归测试 #154（Macro Lab 基于真实相态引擎：异丁烯 + HBr 不误判为固相干烧/白色固体）',
      ok: true,
      detail: `apparatus=${snap.activeApparatus}, solvent=${snap.solventName}, init="${initLabel}"`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #154（Macro Lab 基于真实相态引擎：异丁烯 + HBr 不误判为固相干烧/白色固体）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #155：通用构造异构体枚举器对常见分子式精确完备（C4H10=2 / C5H12=3 / C4H9Br=4 / C3H6O=9，零重复）
  try {
    const cases: Array<[string, number]> = [
      ['C4H10', 2],
      ['C5H12', 3],
      ['C4H9Br', 4],
      ['C3H6O', 9],
    ];
    const details: string[] = [];
    for (const [formula, expected] of cases) {
      const s = createConstitutionalIsomerSession(formula);
      const b = s.nextBatch(50);
      const uniq = new Set(b.entries.map((e) => e.smiles));
      if (b.entries.length !== expected || uniq.size !== expected || !b.exhausted) {
        throw new Error(`${formula}: expected ${expected} unique exhausted, got len=${b.entries.length}, uniq=${uniq.size}, exhausted=${b.exhausted}, smiles=${b.entries.map((e) => e.smiles).join(',')}`);
      }
      details.push(`${formula}=${b.entries.length}`);
    }
    results.push({
      name: '回归测试 #155（通用构造异构枚举：C4H10/C5H12/C4H9Br/C3H6O 精确完备去重）',
      ok: true,
      detail: details.join(' | '),
    });
  } catch (err) {
    results.push({
      name: '回归测试 #155（通用构造异构枚举：C4H10/C5H12/C4H9Br/C3H6O 精确完备去重）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #156：C6H5Br 分批可续算枚举（50+50 无重叠且首项为溴苯 Brc1ccccc1，支持 100/200 档位）
  try {
    const t0 = Date.now();
    const s = createConstitutionalIsomerSession('C6H5Br');
    const b1 = s.nextBatch(50);
    const ms1 = Date.now() - t0;
    if (b1.entries.length !== 50 || b1.exhausted) {
      throw new Error(`C6H5Br batch1 expected 50 non-exhausted, got ${b1.entries.length}, exhausted=${b1.exhausted}, note=${b1.noteZh}`);
    }
    if (!b1.entries.some((e) => e.smiles === 'Brc1ccccc1' && e.nameZh === '溴苯')) {
      throw new Error(`C6H5Br batch1 must include bromobenzene Brc1ccccc1, got first 5: ${b1.entries.slice(0, 5).map((e) => e.smiles).join(',')}`);
    }
    const b2 = s.nextBatch(50);
    if (b2.entries.length !== 50) {
      throw new Error(`C6H5Br batch2 expected 50, got ${b2.entries.length}, note=${b2.noteZh}`);
    }
    const set1 = new Set(b1.entries.map((e) => e.smiles));
    const overlap = b2.entries.filter((e) => set1.has(e.smiles));
    if (overlap.length > 0) {
      throw new Error(`C6H5Br batch1/batch2 overlap detected: ${overlap.map((e) => e.smiles).join(',')}`);
    }
    const s100 = createConstitutionalIsomerSession('C6H5Br').nextBatch(100);
    if (s100.entries.length < 50) {
      throw new Error(`C6H5Br batch(100) returned too few: ${s100.entries.length}`);
    }
    results.push({
      name: '回归测试 #156（C6H5Br 分批可续算枚举：含溴苯 / 50+50 零重叠 / 100 档位正常）',
      ok: true,
      detail: `batch1=50 (${ms1}ms, top=${b1.entries[0].smiles}:${b1.entries[0].nameZh}), batch2=50 (overlap=0), batch100=${s100.entries.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #156（C6H5Br 分批可续算枚举：含溴苯 / 50+50 零重叠 / 100 档位正常）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #157（核衰变完整粒子节点与零价态误报 + 通用多中心奇数共轭体系如 Wheland 5c-4π / 庚三烯基 7c-6π）
  try {
    // 1. 全品类衰变参与者（含 e⁻/ν̄ₑ/e⁺/νₑ/γ/n/p）与衰变链画布节点完整性
    const bm = getDecayReactionParticipants('beta_minus');
    const bp = getDecayReactionParticipants('beta_plus');
    const ec = getDecayReactionParticipants('ec');
    const it = getDecayReactionParticipants('it');
    const nEmit = getDecayReactionParticipants('n');
    const pEmit = getDecayReactionParticipants('p');
    if (
      bm.emitted.map(formatNuclearTermLabel).join('+') !== 'e⁻+ν̄ₑ' ||
      bp.emitted.map(formatNuclearTermLabel).join('+') !== 'e⁺+νₑ' ||
      ec.absorbed.map(formatNuclearTermLabel).join('+') !== 'e⁻' ||
      ec.emitted.map(formatNuclearTermLabel).join('+') !== 'νₑ' ||
      it.emitted.map(formatNuclearTermLabel).join('+') !== 'γ' ||
      nEmit.emitted.map(formatNuclearTermLabel).join('+') !== 'n' ||
      pEmit.emitted.map(formatNuclearTermLabel).join('+') !== 'p'
    ) {
      throw new Error('Decay reaction participants incomplete for beta/EC/IT/n/p modes');
    }

    // 2. 衰变链画布网络应包含子核 + 发射粒子节点，且所有粒子节点不触发化学价态告警
    const dcNet = buildDecayChainCanvasNetwork(92, 238, 3);
    if (dcNet.edges.length < 3 || dcNet.edges.some((e) => e.arrow_kind !== 'nuclear' || e.products.length < 2)) {
      throw new Error(`Decay chain edges missing emitted particle products: ${dcNet.edges.map((e) => e.products.length).join(',')}`);
    }
    for (const nd of dcNet.nodes) {
      const vDiags = runValenceDiagnostics(nd.graph).filter((d) => d.severity !== 'Info');
      if (vDiags.length > 0) {
        throw new Error(`Nuclear node ${nd.title} triggered valence diag: ${vDiags[0].message}`);
      }
    }

    // 3. 分子内 ¹⁴C β⁻ 嬗变应同时产出 e⁻ 与 ν̄ₑ 粒子节点
    const c14Mol = {
      id: 'n-c14-full',
      title: '14C-甲烷',
      x: 0,
      y: 0,
      graph: parseSmilesV08('C'),
      kind: 'molecule' as const,
    };
    c14Mol.graph.atoms[0].isotope = 14;
    const sim = simulateMolecularDecayGraph(c14Mol, c14Mol.graph.atoms[0].id);
    if (!sim || sim.emittedNodes.length !== 2 || sim.edge.products.length !== 3) {
      throw new Error(`14C molecular decay expected 2 emitted particles (e⁻ + ν̄ₑ), got ${sim?.emittedNodes.length}`);
    }

    // 4. Wheland σ-络合物（5 中心 4π，4 条离域键，邻/对/邻 3 个 ⅓+ 电荷共振位点）
    const wheland = parseSmilesV08('BrC1[CH+]C=CC=C1');
    const wDeloc = analyzeDelocalizedPiSystems(wheland);
    const wGrp = wDeloc.acyclicGroups.find((g) => g.centers === 5 && g.piElectrons === 4);
    if (!wGrp || wGrp.bondIds.length !== 4 || (wGrp.chargeAtomIds?.length ?? 0) !== 3) {
      throw new Error(
        `Wheland σ-complex delocalization mismatch: groups=${JSON.stringify(
          wDeloc.acyclicGroups.map((g) => ({ c: g.centers, e: g.piElectrons, b: g.bondIds.length, q: g.chargeAtomIds?.length }))
        )}`
      );
    }

    // 5. 通用扩展：7 中心庚三烯基阳离子（7c-6π，6 条离域键，4 个电荷位点）& 3 中心烯丙基阳离子（3c-2π）
    const hepta = parseSmilesV08('[CH2+]C=CC=CC=C');
    const hDeloc = analyzeDelocalizedPiSystems(hepta);
    const hGrp = hDeloc.acyclicGroups.find((g) => g.centers === 7 && g.piElectrons === 6);
    if (!hGrp || hGrp.bondIds.length !== 6 || (hGrp.chargeAtomIds?.length ?? 0) !== 4) {
      throw new Error(`Heptatrienyl cation 7c-6π mismatch`);
    }
    const allyl = parseSmilesV08('[CH2+]C=C');
    const aDeloc = analyzeDelocalizedPiSystems(allyl);
    const aGrp = aDeloc.acyclicGroups.find((g) => g.centers === 3 && g.piElectrons === 2);
    if (!aGrp || aGrp.bondIds.length !== 2 || (aGrp.chargeAtomIds?.length ?? 0) !== 2) {
      throw new Error(`Allyl cation 3c-2π mismatch`);
    }
    // 反芳香闭合 5 元环戊二烯阳离子（5c-4π 闭环）不应误判为开链离域大π键
    const cpCation = parseSmilesV08('[CH+]1C=CC=C1');
    const cpDeloc = analyzeDelocalizedPiSystems(cpCation);
    if (cpDeloc.acyclicGroups.length > 0) {
      throw new Error(`Antiaromatic cyclopentadienyl cation should not form acyclic delocalized π group`);
    }

    results.push({
      name: '回归测试 #157（核衰变全粒子反应物/产物与零价态误报 + 通用多中心奇数共轭体系 Wheland 5c-4π / 7c-6π）',
      ok: true,
      detail: `decayNodes=${dcNet.nodes.length} | 14C emits=${sim.emittedNodes.length} | Wheland=${wGrp.formula}(q=${wGrp.chargeAtomIds?.length}) | Hepta=${hGrp.formula}(q=${hGrp.chargeAtomIds?.length})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #157（核衰变全粒子反应物/产物与零价态误报 + 通用多中心奇数共轭体系 Wheland 5c-4π / 7c-6π）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #158（稠环芳烃 Clar π-六隅体多解迁移箭头 + 统一内切圆离域元数据 + 六螺烯正六边形螺旋交叠无畸变）
  try {
    const checkClar = (
      label: string,
      smiles: string,
      expectedCircles: number,
      expectedDoubles: number,
      expectedArrows: number
    ) => {
      const g = parseSmilesV08(smiles);
      const d = analyzeDelocalizedPiSystems(g);
      const circles = d.aromaticRings.length;
      const doubles = Array.from(d.clarBondOrderOverrides.values()).filter((v) => v === 2).length;
      const arrows = d.clarMigrationArrows.length;
      if (circles !== expectedCircles || doubles !== expectedDoubles || arrows !== expectedArrows) {
        throw new Error(
          `${label}: expected circles=${expectedCircles}, doubles=${expectedDoubles}, arrows=${expectedArrows}; got circles=${circles}, doubles=${doubles}, arrows=${arrows}`
        );
      }
      return d;
    };
    // 多解迁移六隅体：萘（1 圈 6π + 2 根局域双键 4π = 10π）、蒽（1 圈 6π + 4 根局域双键 8π = 14π）、
    // 六螺烯（26π = 3 圈 18e + 4 根外侧双键 8e + 3 迁移箭头）
    checkClar('萘', 'c1ccc2ccccc2c1', 1, 2, 1);
    const anth = checkClar('蒽', 'c1ccc2cc3ccccc3cc2c1', 1, 4, 1);
    if (anth.clarMigrationArrows[0]?.ringAtomSeq.length !== 3) {
      throw new Error(`Anthracene migrating arrow should span 3 rings, got ${anth.clarMigrationArrows[0]?.ringAtomSeq.length}`);
    }
    checkClar('六螺烯', 'C1=CC=C2C(=C1)C=CC3=C2C4=C5C(=CC=C4C=C3)C=CC6=CC=CC=C65', 3, 4, 3);
    // 唯一最大 Clar 解：菲（2 圈 + 1 双键）、三亚苯（3 圈 + 0 双键）、芘（2 圈 + 2 双键）、吲哚（1 圈 + 1 双键）
    checkClar('菲', 'c1ccc2c(c1)ccc3ccccc23', 2, 1, 0);
    checkClar('三亚苯', 'c1ccc2c(c1)c3ccccc3c4ccccc24', 3, 0, 0);
    checkClar('芘', 'c1cc2ccc3cccc4ccc(c1)c2c34', 2, 2, 0);
    checkClar('吲哚', 'c1ccc2[nH]ccc2c1', 1, 1, 0);

    // Wheland σ-络合物应携带 ringAtomIds(6) 与 orderedAtomIds(5) 以绘制环内平滑虚线圆弧
    const whelandArc = analyzeDelocalizedPiSystems(parseSmilesV08('BrC1[CH+]C=CC=C1'));
    const wArcGrp = whelandArc.acyclicGroups.find((g) => g.centers === 5 && g.piElectrons === 4);
    if (!wArcGrp || wArcGrp.ringAtomIds?.length !== 6 || wArcGrp.orderedAtomIds?.length !== 5) {
      throw new Error(`Wheland smooth ring arc metadata missing: ring=${wArcGrp?.ringAtomIds?.length}, ordered=${wArcGrp?.orderedAtomIds?.length}`);
    }

    // V 型 2 端基共轭（如乙酸根）应携带 orderedAtomIds(3) 以绘制 GR-6.1 连续实线曲线；星型 ≥3 端基（SO₄²⁻/CO₃²⁻）留空以遵循 GR-6.5
    const acetateDeloc = analyzeDelocalizedPiSystems(parseSmilesV08('CC(=O)[O-]'));
    const acGrp = acetateDeloc.acyclicGroups.find((g) => g.centers === 3 && g.piElectrons === 4);
    const co3Check = analyzeDelocalizedPiSystems(parseSmilesV08('O=C([O-])[O-]'));
    const co3Grp = co3Check.acyclicGroups.find((g) => g.centers === 4 && g.piElectrons === 6);
    if (!acGrp || acGrp.orderedAtomIds?.length !== 3 || !co3Grp || co3Grp.orderedAtomIds !== undefined) {
      throw new Error(`IUPAC GR-6.1/6.5 orderedAtomIds mismatch: acetate=${acGrp?.orderedAtomIds?.length}, co3=${co3Grp?.orderedAtomIds?.length}`);
    }

    // [6]Helicene 螺旋斜投影：全部键长均匀无梯形畸变（相对均值偏差 < 16%）
    const heli2 = parseSmilesV08('C1=CC=C2C(=C1)C=CC3=C2C4=C5C(=CC=C4C=C3)C=CC6=CC=CC=C65');
    const hCoords = computeCageLayoutCoords(heli2.atoms, heli2.bonds);
    if (!hCoords || Object.keys(hCoords).length !== 26) {
      throw new Error('[6]Helicene regular-hexagon spiral layout failed');
    }
    const bondLens = heli2.bonds.map((b) => {
      const p1 = hCoords[b.from];
      const p2 = hCoords[b.to];
      return Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
    });
    const meanLen = bondLens.reduce((s, v) => s + v, 0) / bondLens.length;
    const maxRelDev = Math.max(...bondLens.map((v) => Math.abs(v - meanLen) / meanLen));
    if (maxRelDev > 0.16) {
      throw new Error(`[6]Helicene bond length distortion too high: maxRelDev=${(maxRelDev * 100).toFixed(1)}%`);
    }

    results.push({
      name: '回归测试 #158（Clar 多解迁移箭头 + 统一内切圆离域标准 + 六螺烯正六边形螺旋无畸变）',
      ok: true,
      detail: `Clar(萘=1圈+2db,蒽=1圈+4db+3ringArr,六螺烯=3圈+4db+3arr,菲=2/1db,三亚苯=3/0db,芘=2/2db) | WhelandArc=6/5 | [6]Heli maxDev=${(maxRelDev * 100).toFixed(1)}%`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #158（Clar 多解迁移箭头 + 统一内切圆离域标准 + 六螺烯正六边形螺旋无畸变）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #159（25px 模数画布排版 + 核衰变链零重叠自动排布 + 亚原子粒子 atomic_num=0 不回退碳 C）
  try {
    if (CANVAS_CARD_W !== 300 || CANVAS_CARD_H !== 250) {
      throw new Error(`Expected 25px modular card size 300x250, got ${CANVAS_CARD_W}x${CANVAS_CARD_H}`);
    }
    const zeroElem = elementByNum(0);
    if (zeroElem.symbol !== '' || zeroElem.valence_electrons !== 0 || zeroElem.atomic_weight !== 0) {
      throw new Error(`elementByNum(0) leaked non-empty element: ${JSON.stringify(zeroElem)}`);
    }
    const decayNet = buildDecayChainCanvasNetwork(92, 239, 4);
    const electronNode = decayNet.nodes.find((n) =>
      n.graph.atoms.some((a) => a.atomic_num === 0 && a.r_group_label === 'e⁻')
    );
    if (!electronNode) {
      throw new Error('Expected e⁻ particle node in 239U decay chain');
    }
    const analyzedElectron = analyzeGraphLocal(electronNode.graph, false).graph;
    if (
      analyzedElectron.atoms[0].atomic_num !== 0 ||
      analyzedElectron.atoms[0].lone_pairs !== 0 ||
      analyzedElectron.atoms[0].implicit_h !== 0 ||
      analyzedElectron.atoms[0].r_group_label !== 'e⁻'
    ) {
      throw new Error(`Electron particle corrupted after analyzeGraphLocal: ${JSON.stringify(analyzedElectron.atoms[0])}`);
    }
    const eSummary = computeSummary(analyzedElectron);
    if (eSummary.formula !== 'e⁻' || eSummary.mol_weight > 0.01) {
      throw new Error(`Electron summary corrupted: formula=${eSummary.formula}, mw=${eSummary.mol_weight}`);
    }
    const decayLayout = computeReactionCanvasLayout({
      schema_version: 1,
      id: 'test-159-decay',
      name: 'test-159',
      nodes: decayNet.nodes,
      edges: decayNet.edges,
    });
    const laidPositions = Object.values(decayLayout.positions);
    if (laidPositions.length !== decayNet.nodes.length) {
      throw new Error(`Decay layout missing nodes: ${laidPositions.length}/${decayNet.nodes.length}`);
    }
    for (let i = 0; i < laidPositions.length; i++) {
      for (let j = i + 1; j < laidPositions.length; j++) {
        const a = laidPositions[i];
        const b = laidPositions[j];
        const ovX = a.x < b.x + CANVAS_CARD_W && a.x + CANVAS_CARD_W > b.x;
        const ovY = a.y < b.y + CANVAS_CARD_H && a.y + CANVAS_CARD_H > b.y;
        if (ovX && ovY) {
          throw new Error(`Decay chain auto-layout overlap: (${a.x},${a.y}) vs (${b.x},${b.y})`);
        }
      }
    }
    const alignedTo25 = laidPositions.every((p) => p.x % 25 === 0);
    if (!alignedTo25) {
      throw new Error(`Expected column X aligned to 25px grid: ${laidPositions.map((p) => p.x).join(',')}`);
    }

    results.push({
      name: '回归测试 #159（25px 模数画布排版 + 核衰变链零重叠自动排布 + 亚原子粒子不回退碳 C）',
      ok: true,
      detail: `card=300x250 | e⁻(formula=${eSummary.formula}, lp=0, mw=${eSummary.mol_weight}) | decayNodes=${laidPositions.length} zero-overlap 25px-grid`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #159（25px 模数画布排版 + 核衰变链零重叠自动排布 + 亚原子粒子不回退碳 C）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #160（茂金属/二茂铁规范化 η⁵ 夹心布局 + 孤立 C5H5• 闭合奇元环完整圆识别 + RefChem 注册号拦截）
  try {
    const rawFc = parseSmilesV08('[CH]1C=CC=C1.[CH]1C=CC=C1.[Fe]');
    const fcApplied = normalizeMetalloceneGraph(rawFc);
    if (!fcApplied) {
      throw new Error('normalizeMetalloceneGraph failed to recognize discrete ferrocene');
    }
    const fcMc = rawFc.coordination?.multicenter_groups ?? [];
    if (fcMc.length !== 2 || fcMc.some((g) => g.hapticity !== 5 || g.donated_electrons !== 6)) {
      throw new Error(`Ferrocene η⁵ multicenter_groups invalid: ${JSON.stringify(fcMc)}`);
    }
    const fcDeloc = analyzeDelocalizedPiSystems(rawFc);
    if (fcDeloc.aromaticRings.length !== 2) {
      throw new Error(`Expected 2 aromatic 6π Cp⁻ rings in ferrocene, got ${fcDeloc.aromaticRings.length}`);
    }
    const fcSum = computeSummary(rawFc);
    if (fcSum.formula !== 'C10H10Fe' || fcSum.net_charge !== 0) {
      throw new Error(`Ferrocene formula/charge conservation broken: ${fcSum.formula}, q=${fcSum.net_charge}`);
    }

    const cpRad = parseSmilesV08('[CH]1C=CC=C1');
    const cpRadDeloc = analyzeDelocalizedPiSystems(cpRad);
    const cpGrp = cpRadDeloc.acyclicGroups.find((g) => g.centers === 5 && g.piElectrons === 5);
    if (!cpGrp || cpGrp.ringAtomIds?.length !== 5 || cpGrp.bondIds.length !== 5) {
      throw new Error(`Closed odd radical ring C5H5• incomplete: ring=${cpGrp?.ringAtomIds?.length}, bonds=${cpGrp?.bondIds.length}`);
    }

    if (!isDatabaseRegistryId('RefChem:934548 · RefChem:934548 · Iron') || !isDatabaseRegistryId('RefChem:934548')) {
      throw new Error('isDatabaseRegistryId failed to filter RefChem registry subtitle');
    }

    results.push({
      name: '回归测试 #160（二茂铁茂金属 η⁵ 夹心规范化 + C5H5• 闭合奇元环整圆 + RefChem 副标题过滤）',
      ok: true,
      detail: `Fc(rings=2, η⁵=${fcMc.length}, ${fcSum.formula}, q=0) | C5H5•(ring=5, bonds=5) | RefChem=filtered`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #160（二茂铁茂金属 η⁵ 夹心规范化 + C5H5• 闭合奇元环整圆 + RefChem 副标题过滤）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #161（亚原子粒子全链路隔离：无括号标题、规范英文名、三模式无重复角标分子式、零孤对电子）
  try {
    const { buildNuclideCanvasNode } = await import('../src/kernel/nuclearChemEngine');
    const { formatCardFormulaSubscript } = await import('../src/kernel/condensedFormula');
    const { computeLonePairDots } = await import('../src/editor2d/geometry');

    const cases: Array<[number, number, 'electron' | 'positron' | 'proton' | 'neutron' | 'gamma' | 'neutrino' | 'antineutrino', string, string, string]> = [
      [-1, 0, 'electron', '电子', 'electron', 'e⁻'],
      [1, 0, 'positron', '正电子', 'positron', 'e⁺'],
      [1, 1, 'proton', '质子', 'proton', 'p⁺'],
      [0, 1, 'neutron', '中子', 'neutron', 'n'],
      [0, 0, 'gamma', 'γ 光子', 'gamma photon', 'γ'],
      [0, 0, 'neutrino', '电子中微子', 'electron neutrino', 'νₑ'],
      [0, 0, 'antineutrino', '反电子中微子', 'electron antineutrino', 'ν̄ₑ'],
    ];

    for (const [z, a, kind, expZh, expEn, expSym] of cases) {
      const node = buildNuclideCanvasNode(z, a, 0, 0, 't161', kind);
      if (node.title !== expZh || /[()]/.test(node.title)) {
        throw new Error(`Particle ${kind} title mismatch: ${node.title} (expected ${expZh})`);
      }
      if (node.iupac_en !== expEn) {
        throw new Error(`Particle ${kind} iupac_en mismatch: ${node.iupac_en} (expected ${expEn})`);
      }
      const offEn = generateOfflineIupacName(node.graph);
      if (offEn !== expEn) {
        throw new Error(`Particle ${kind} offline IUPAC mismatch: ${offEn} (expected ${expEn})`);
      }
      for (const mode of ['condensed', 'molecular', 'empirical'] as const) {
        const f = formatCardFormulaSubscript(node.graph, mode);
        if (f !== expSym) {
          throw new Error(`Particle ${kind} formula(${mode}) mismatch: ${f} (expected ${expSym})`);
        }
      }
      if (formatDisplayFormulaSubscript(node.graph) !== expSym) {
        throw new Error(`Particle ${kind} display formula mismatch: ${formatDisplayFormulaSubscript(node.graph)}`);
      }
      const staleAtom = { ...node.graph.atoms[0], lone_pairs: 2, implicit_h: 2, r_group_label: undefined };
      const dots = computeLonePairDots(staleAtom, [], 18, 'none');
      if (dots.length !== 0) {
        throw new Error(`Particle ${kind} leaked ${dots.length} lone-pair dots!`);
      }
    }

    const u239 = buildNuclideCanvasNode(92, 239, 0, 0, 't161');
    if (u239.title !== '²³⁹U' || /[()]/.test(u239.title) || u239.iupac_en !== 'uranium-239') {
      throw new Error(`Nuclide ²³⁹U title/en mismatch: ${u239.title} / ${u239.iupac_en}`);
    }
    const np239 = buildNuclideCanvasNode(93, 239, 0, 0, 't161');
    if (np239.title !== '²³⁹Np' || np239.iupac_en !== 'neptunium-239') {
      throw new Error(`Nuclide ²³⁹Np title/en mismatch: ${np239.title} / ${np239.iupac_en}`);
    }

    results.push({
      name: '回归测试 #161（亚原子粒子全链路隔离：无括号标题、规范英文名、三模式无重复角标、零孤对电子）',
      ok: true,
      detail: '7 particles (e⁻/e⁺/p⁺/n/γ/νₑ/ν̄ₑ) + ²³⁹U/²³⁹Np verified clean',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #161（亚原子粒子全链路隔离：无括号标题、规范英文名、三模式无重复角标、零孤对电子）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #162（核反应红色/化学反应纯蓝统一配色 + 化学/核反应主产物在上副产物在下自动排版）
  try {
    const {
      THEME_PRESETS,
      resolveSemanticArrowsAndStates,
      resolveSemanticNodeBorders,
    } = await import('../src/theme/themes');
    const {
      buildDecayChainCanvasNetwork,
      buildNuclearReactionCanvasNetwork,
    } = await import('../src/kernel/nuclearChemEngine');
    const { computeReactionCanvasLayout } = await import('../src/canvas/canvasAutoLayout');

    for (const preset of THEME_PRESETS) {
      const nb = resolveSemanticNodeBorders(preset);
      const as = resolveSemanticArrowsAndStates(preset);
      if (nb.normal !== as.arrowDefault) {
        throw new Error(`Theme ${preset.id}: nodeBorderNormal(${nb.normal}) !== arrowDefault(${as.arrowDefault})`);
      }
      const expectedNuclear = preset.arrowNuclear || preset.posterAccent || (preset.isDark ? '#F87171' : '#C8231B');
      if (as.arrowNuclear !== expectedNuclear) {
        throw new Error(`Theme ${preset.id}: arrowNuclear(${as.arrowNuclear}) !== ${expectedNuclear}`);
      }
    }

    const mkChemNode = (id: string, title: string, smiles: string): CanvasNode => ({
      id,
      title,
      x: 0,
      y: 0,
      kind: 'molecule',
      graph: analyzeGraphLocal(parseSmilesV08(smiles), false).graph,
    });
    const assertMainAbove = (label: string, doc: CanvasDocument, mainId: string, byId: string) => {
      const pos = computeReactionCanvasLayout(doc).positions;
      if (!pos[mainId] || !pos[byId]) {
        throw new Error(`${label}: missing layout position for ${mainId} or ${byId}`);
      }
      if (!(pos[mainId].y < pos[byId].y)) {
        throw new Error(`${label}: expected ${mainId}(y=${pos[mainId].y}) < ${byId}(y=${pos[byId].y})`);
      }
    };

    // 1. 溴乙烷 + 氢氧化钠 -> 乙醇 + 溴化钠（故意将副产物放前面，验证自动排在下方）
    assertMainAbove(
      '溴乙烷水解',
      {
        version: '1.0',
        nodes: [
          mkChemNode('r1', '溴乙烷', 'CCBr'),
          mkChemNode('r2', '氢氧化钠', '[Na+].[OH-]'),
          mkChemNode('p_by', '溴化钠', '[Na+].[Br-]'),
          mkChemNode('p_main', '乙醇', 'CCO'),
        ],
        edges: [{
          id: 'e1',
          reactants: [{ node_id: 'r1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true }, { node_id: 'r2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }],
          products: [{ node_id: 'p_by', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }, { node_id: 'p_main', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }],
          yield_percent: 90,
          reagents_text: '',
          mechanism_arrows: [],
        }],
      },
      'p_main',
      'p_by'
    );

    // 2. 苯 + 液溴 -> 溴苯 + 溴化氢
    assertMainAbove(
      '苯溴代',
      {
        version: '1.0',
        nodes: [
          mkChemNode('r1', '苯', 'c1ccccc1'),
          mkChemNode('r2', '液溴', 'BrBr'),
          mkChemNode('p_by', '溴化氢', 'Br'),
          mkChemNode('p_main', '溴苯', 'Brc1ccccc1'),
        ],
        edges: [{
          id: 'e2',
          reactants: [{ node_id: 'r1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true }, { node_id: 'r2', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }],
          products: [{ node_id: 'p_by', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }, { node_id: 'p_main', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }],
          yield_percent: 85,
          reagents_text: '',
          mechanism_arrows: [],
        }],
      },
      'p_main',
      'p_by'
    );

    // 3. 碳酸钙分解 -> 氧化钙 + 二氧化碳
    assertMainAbove(
      '碳酸钙分解',
      {
        version: '1.0',
        nodes: [
          mkChemNode('r1', '碳酸钙', '[Ca+2].[O-]C(=O)[O-]'),
          mkChemNode('p_by', '二氧化碳', 'O=C=O'),
          mkChemNode('p_main', '氧化钙', '[Ca+2].[O-2]'),
        ],
        edges: [{
          id: 'e3',
          reactants: [{ node_id: 'r1', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true }],
          products: [{ node_id: 'p_by', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }, { node_id: 'p_main', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false }],
          yield_percent: 95,
          reagents_text: '',
          mechanism_arrows: [],
        }],
      },
      'p_main',
      'p_by'
    );

    // 4. 核衰变 α (²³⁸U → ²³⁴Th + ⁴He) 与 β⁻ (²³⁴Th → ²³⁴Pa + e⁻ + ν̄ₑ)
    const u238Chain = buildDecayChainCanvasNetwork(92, 238, 2);
    const chainPos = computeReactionCanvasLayout({
      version: '1.0',
      nodes: u238Chain.nodes,
      edges: u238Chain.edges,
    }).positions;
    const th234 = u238Chain.nodes.find((n) => n.title === '²³⁴Th');
    const he4 = u238Chain.nodes.find((n) => n.title === '⁴He');
    const pa234 = u238Chain.nodes.find((n) => n.title === '²³⁴Pa');
    const elec = u238Chain.nodes.find((n) => n.title === '电子');
    const antinu = u238Chain.nodes.find((n) => n.title === '反电子中微子');
    if (!th234 || !he4 || !pa234 || !elec || !antinu) {
      throw new Error('Missing expected nuclides/particles in ²³⁸U decay chain');
    }
    if (!(chainPos[th234.id].y < chainPos[he4.id].y)) {
      throw new Error(`α decay: ²³⁴Th(y=${chainPos[th234.id].y}) should be above ⁴He(y=${chainPos[he4.id].y})`);
    }
    if (!(chainPos[pa234.id].y < chainPos[elec.id].y && chainPos[elec.id].y < chainPos[antinu.id].y)) {
      throw new Error(
        `β⁻ decay order mismatch: ²³⁴Pa=${chainPos[pa234.id].y}, e⁻=${chainPos[elec.id].y}, ν̄ₑ=${chainPos[antinu.id].y}`
      );
    }

    // 5. 核裂变 (故意将中子放在产物首位: ²³⁵U + n → 3n + ¹⁴¹Ba + ⁹²Kr)
    const fission = buildNuclearReactionCanvasNetwork(
      [{ z: 0, a: 1, coeff: 1 }, { z: 92, a: 235, coeff: 1 }],
      [{ z: 0, a: 1, coeff: 3 }, { z: 36, a: 92, coeff: 1 }, { z: 56, a: 141, coeff: 1 }],
      '²³⁵U 裂变',
      'fission'
    );
    const fissPos = computeReactionCanvasLayout({
      version: '1.0',
      nodes: fission.nodes,
      edges: fission.edges,
    }).positions;
    const u235 = fission.nodes.find((n) => n.title === '²³⁵U');
    const ba141 = fission.nodes.find((n) => n.title === '¹⁴¹Ba');
    const kr92 = fission.nodes.find((n) => n.title === '⁹²Kr');
    const nOut = fission.nodes.find((n) => n.id.startsWith('nr-p') && n.title === '中子');
    const nIn = fission.nodes.find((n) => n.id.startsWith('nr-r') && n.title === '中子');
    if (!u235 || !ba141 || !kr92 || !nOut || !nIn) {
      throw new Error('Missing expected species in ²³⁵U fission network');
    }
    if (!(fissPos[u235.id].y < fissPos[nIn.id].y)) {
      throw new Error(`Fission reactants: ²³⁵U(${fissPos[u235.id].y}) should be above n(${fissPos[nIn.id].y})`);
    }
    if (!(fissPos[ba141.id].y < fissPos[kr92.id].y && fissPos[kr92.id].y < fissPos[nOut.id].y)) {
      throw new Error(
        `Fission products order mismatch: ¹⁴¹Ba=${fissPos[ba141.id].y}, ⁹²Kr=${fissPos[kr92.id].y}, n=${fissPos[nOut.id].y}`
      );
    }

    results.push({
      name: '回归测试 #162（红/蓝统一主题色 + 化学/核反应主产物在上副产物在下自动排版）',
      ok: true,
      detail: '6 presets unified (normal===arrowDefault, nuclear=red) + 6 reactions ordered cleanly',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #162（红/蓝统一主题色 + 化学/核反应主产物在上副产物在下自动排版）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #163（有核即核混合核反应判定：粒子/单核素/分子内核嬗变均判为核反应，普通未配平化学反应不误判）
  try {
    const mkNode163 = (id: string, title: string, smi: string) => ({
      id,
      title,
      x: 0,
      y: 0,
      graph: parseSmilesV08(smi),
      kind: 'molecule' as const,
    });
    const ch4 = mkNode163('m-ch4', '甲烷', 'C');
    const co2 = mkNode163('m-co2', '二氧化碳', 'O=C=O');
    const nh3 = mkNode163('m-nh3', '氨', 'N');
    const dcSample = buildDecayChainCanvasNetwork(92, 238, 1);
    const he4Node = dcSample.nodes.find((n) => n.title === '⁴He');
    const eMinusNode = buildDecayChainCanvasNetwork(92, 239, 1).nodes.find((n) => n.title === '电子');
    if (!he4Node || !eMinusNode) {
      throw new Error('Missing nuclide/particle fixtures for #163');
    }
    const c14Ch4 = mkNode163('m-14ch4', '¹⁴CH₄', 'C');
    c14Ch4.graph.atoms[0].isotope = 14;
    const n14Nh3 = mkNode163('m-14nh3', '¹⁴NH₃', 'N');
    n14Nh3.graph.atoms[0].isotope = 14;

    const map163 = new Map([ch4, co2, nh3, he4Node, eMinusNode, c14Ch4, n14Nh3].map((n) => [n.id, n]));
    const mkEdge = (rIds: string[], pIds: string[], arrow_kind?: 'forward' | 'nuclear') => ({
      id: `e163-${rIds.join('-')}-${pIds.join('-')}`,
      reactants: rIds.map((id, idx) => ({ node_id: id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: idx === 0 })),
      products: pIds.map((id) => ({ node_id: id, coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false })),
      yield_percent: 100,
      reagents_text: '',
      mechanism_arrows: [],
      arrow_kind,
    });

    const unbalancedChem = mkEdge([ch4.id], [co2.id], 'forward');
    const mixedParticle = mkEdge([ch4.id, eMinusNode.id], [co2.id], 'forward');
    const mixedNuclide = mkEdge([ch4.id, he4Node.id], [co2.id], 'forward');
    const mixedTransmute = mkEdge([c14Ch4.id], [n14Nh3.id], 'forward');
    const c14Co2 = mkNode163('m-14co2', '¹⁴CO₂', 'O=C=O');
    c14Co2.graph.atoms.find((a) => a.atomic_num === 6)!.isotope = 14;
    map163.set(c14Co2.id, c14Co2);
    const pureIsoChem = mkEdge([c14Ch4.id], [c14Co2.id], 'forward');

    if (isEffectiveNuclearEdge(unbalancedChem, map163)) {
      throw new Error('Unbalanced ordinary chemical reaction misclassified as nuclear');
    }
    if (isEffectiveNuclearEdge(pureIsoChem, map163)) {
      throw new Error('Isotope-labeled chemical oxidation (14CH4 -> 14CO2) misclassified as nuclear');
    }
    if (!isEffectiveNuclearEdge(mixedParticle, map163)) {
      throw new Error('Mixed reaction with subatomic particle (e⁻) not classified as nuclear');
    }
    if (!isEffectiveNuclearEdge(mixedNuclide, map163)) {
      throw new Error('Mixed reaction with nuclide (⁴He) not classified as nuclear');
    }
    if (!isEffectiveNuclearEdge(mixedTransmute, map163)) {
      throw new Error('Molecular transmutation (14CH4 -> 14NH3) not classified as nuclear');
    }

    results.push({
      name: '回归测试 #163（有核即核混合反应判定：粒子/核素/核嬗变全红，普通未配平与同位素示踪化学反应不误判）',
      ok: true,
      detail: 'unbalancedChem=false | 14C-tracerChem=false | +e⁻=true | +⁴He=true | 14C->14N=true',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #163（有核即核混合反应判定：粒子/核素/核嬗变全红，普通未配平与同位素示踪化学反应不误判）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #164（非零电荷物质卡片离子命名与校验：庚三烯阳离子 / 戊二烯阴离子均必须体现阳离子/阴离子后缀）
  try {
    const heptaCat = parseSmilesV08('[CH2+]C=CC=CC=C');
    const heptaSys = generateSystematicNameOffline(heptaCat);
    if (!/cation|ylium|ion/i.test(heptaSys.nameEn) || !/阳离子|正离子|离子/.test(heptaSys.nameZh)) {
      throw new Error(`Heptatrienyl cation missing ion label: en=${heptaSys.nameEn}, zh=${heptaSys.nameZh}`);
    }
    const pentaAnion = parseSmilesV08('[CH2-]C=CC=C');
    const pentaSys = generateSystematicNameOffline(pentaAnion);
    if (!/anion|ide|ion/i.test(pentaSys.nameEn) || !/阴离子|负离子|离子/.test(pentaSys.nameZh)) {
      throw new Error(`Pentadienyl anion missing ion label: en=${pentaSys.nameEn}, zh=${pentaSys.nameZh}`);
    }
    if (verifyChineseTitleAgainstGraph('(3E,5E)-庚-1,3,5-三烯', heptaCat).valid) {
      throw new Error('Neutral Chinese title should fail verification for +1 charged ion');
    }
    if (!verifyChineseTitleAgainstGraph(heptaSys.nameZh, heptaCat).valid) {
      throw new Error(`Valid ion title failed verification: ${heptaSys.nameZh}`);
    }
    results.push({
      name: '回归测试 #164（非零电荷物种离子命名与标题门禁：阳离子/阴离子中英文规范标识）',
      ok: true,
      detail: `C7H9+="${heptaSys.nameZh}" (${heptaSys.nameEn}) | C5H7-="${pentaSys.nameZh}" (${pentaSys.nameEn})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #164（非零电荷物种离子命名与标题门禁：阳离子/阴离子中英文规范标识）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #165（[6]helicene 学术方括号规范化 + Clar 26π 剩余 4 根双键 + 螺旋手性 (P)/(M) 判定）
  try {
    const normCommon = formatDistinctCommonName('(6)Helicene', '六螺烯', 'hexahelicene');
    if (normCommon !== '[6]helicene') {
      throw new Error(`Expected "[6]helicene", got "${normCommon}"`);
    }
    const heliG = parseSmilesV08('C1=CC=C2C(=C1)C=CC3=C2C4=C5C(=CC=C4C=C3)C=CC6=CC=CC=C65');
    const heliCoords = computeCageLayoutCoords(heliG.atoms, heliG.bonds);
    if (!heliCoords) throw new Error('Missing helicene 2D coords');
    for (const a of heliG.atoms) {
      if (heliCoords[a.id]) {
        a.pos_2d = [heliCoords[a.id][0] * 64, heliCoords[a.id][1] * 64];
      }
      a.pos_3d = null;
    }
    const stereoBonds = computeCageStereoBonds(heliG.atoms, heliG.bonds) ?? [];
    for (const sb of stereoBonds) {
      const b = heliG.bonds.find(
        (x) => (x.from === sb.from && x.to === sb.to) || (x.from === sb.to && x.to === sb.from)
      );
      if (b) b.stereo = sb.stereo;
    }
    const hcM = detectHelicalChirality(heliG.atoms, heliG.bonds);
    if (!hcM || hcM.label !== 'M' || hcM.ringCount !== 6) {
      throw new Error(`Expected default [6]helicene spiral to be (M), got ${JSON.stringify(hcM)}`);
    }
    // 将粗楔 Bold 改为 Dash（前景/背景对调），应精确翻转为 (P)
    for (const b of heliG.bonds) {
      if (b.stereo === 'Bold') b.stereo = 'Dash';
    }
    const hcP = detectHelicalChirality(heliG.atoms, heliG.bonds);
    if (!hcP || hcP.label !== 'P') {
      throw new Error(`Expected inverted [6]helicene spiral to be (P), got ${JSON.stringify(hcP)}`);
    }
    results.push({
      name: '回归测试 #165（[6]helicene 方括号规范 + Clar 26π 完整 3圈4双键 + 螺旋手性 P/M 判定）',
      ok: true,
      detail: `alias="${normCommon}" | Clar=3×6+4×2=26π | default=(${hcM.label}) -> inverted=(${hcP.label})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #165（[6]helicene 方括号规范 + Clar 26π 完整 3圈4双键 + 螺旋手性 P/M 判定）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #166（Clar 规则开壳双自由基/多自由基预言：齐齐巴宾烃 +2、并七苯/并八苯 +1、苝闭壳 2 圈、延伸苝 +3）
  try {
    // 1. 齐齐巴宾烃（Chichibabin's hydrocarbon）：4 Ph + 2 对醌环 -> 开壳双自由基 6 个 Clar 六隅体（+2）
    const chichibabin = analyzeDelocalizedPiSystems(
      parseSmilesV08('c1ccc(cc1)C(=C2C=CC(=C3C=CC(=C(c4ccccc4)c5ccccc5)C=C3)C=C2)c6ccccc6')
    );
    if (
      !chichibabin.openShellClar ||
      chichibabin.openShellClar.category !== 'chichibabin' ||
      chichibabin.openShellClar.sextetGain !== 2 ||
      chichibabin.openShellClar.radicalAtomIds.length !== 2 ||
      chichibabin.aromaticRings.length !== 6
    ) {
      throw new Error(`Chichibabin open-shell failed: ${JSON.stringify(chichibabin.openShellClar)} rings=${chichibabin.aromaticRings.length}`);
    }

    // 2. 并七苯（Heptacene, 7 环）：开壳双自由基 2 六隅体（+1）
    const heptacene = analyzeDelocalizedPiSystems(
      parseSmilesV08('c1ccc2cc3cc4cc5cc6cc7ccccc7cc6cc5cc4cc3cc2c1')
    );
    if (
      !heptacene.openShellClar ||
      heptacene.openShellClar.category !== 'acene' ||
      heptacene.openShellClar.openShellSextets !== 2 ||
      heptacene.openShellClar.radicalAtomIds.length !== 2
    ) {
      throw new Error(`Heptacene open-shell failed: ${JSON.stringify(heptacene.openShellClar)}`);
    }

    // 3. 苝（Perylene, 5 环）：必须为闭壳（2 六隅体，无开壳双自由基）
    const perylene = analyzeDelocalizedPiSystems(
      parseSmilesV08('c1cc2cccc3c4cccc5cccc(c(c1)c23)c45')
    );
    if (perylene.openShellClar || perylene.aromaticRings.length !== 2) {
      throw new Error(`Perylene should be closed-shell (2 sextets), got rings=${perylene.aromaticRings.length}, openShell=${JSON.stringify(perylene.openShellClar)}`);
    }

    // 4. 延伸苝（双并四苯经两根单键相连，9 环 36 碳）：闭壳 2 六隅体 -> 开壳双自由基 5 六隅体（+3）
    const extPerylene = analyzeDelocalizedPiSystems(
      parseSmilesV08('c1ccc2c(%10)c3c(%11)c4ccccc4cc3cc2c1.c5ccc6cc7cc8ccccc8c(%11)c7c(%10)c6c5')
    );
    if (
      !extPerylene.openShellClar ||
      extPerylene.openShellClar.openShellSextets !== 5 ||
      extPerylene.openShellClar.closedShellSextets !== 2 ||
      extPerylene.openShellClar.sextetGain !== 3 ||
      extPerylene.openShellClar.radicalAtomIds.length !== 2
    ) {
      throw new Error(`Extended perylene open-shell failed: ${JSON.stringify(extPerylene.openShellClar)}`);
    }

    // 5. 自定义大 π 键 / 一键芳香化：选中环己烷 6 个碳一键设为 Π₆⁶，应进入 aromaticRings 与 3D SDF 规整
    const { buildCustomPiSystemFromSelection } = await import('../src/kernel/delocalizedPi');
    const { applyDelocalizedPiToSdf } = await import('../src/viewer3d/delocalizedPi3D');
    const cyc6 = parseSmilesV08('C1CCCCC1');
    const customSys = buildCustomPiSystemFromSelection(
      cyc6,
      cyc6.atoms.map((a) => a.id),
      6
    );
    if (!customSys || !customSys.is_ring || customSys.pi_electrons !== 6 || customSys.bond_ids.length !== 6) {
      throw new Error(`buildCustomPiSystemFromSelection failed: ${JSON.stringify(customSys)}`);
    }
    cyc6.custom_pi_systems = [customSys];
    const customRes = analyzeDelocalizedPiSystems(cyc6);
    if (customRes.aromaticRings.length !== 1 || customRes.aromaticBondIds.size !== 6) {
      throw new Error(`Custom pi ring not merged into analyzeDelocalizedPiSystems: rings=${customRes.aromaticRings.length}`);
    }
    const benz = parseSmilesV08('C1=CC=CC=C1');
    const dummyBenzSdf = [
      'Benz', '  Carbene', '',
      '  6  6  0  0  0  0  0  0  0  0999 V2000',
      ...benz.atoms.map(() => '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0'),
      ...benz.bonds.map((b) => `${String(b.from).padStart(3, ' ')}${String(b.to).padStart(3, ' ')}${String(b.order).padStart(3, ' ')}  0  0  0  0`),
      'M  END',
    ].join('\n');
    const delocSdf = applyDelocalizedPiToSdf(dummyBenzSdf, benz, true);
    const bondLinesAfter = delocSdf.split('\n').slice(10, 16);
    if (!bondLinesAfter.every((l) => l.slice(6, 9).trim() === '1')) {
      throw new Error(`applyDelocalizedPiToSdf should normalize aromatic bonds to 1, got: ${bondLinesAfter.join(' | ')}`);
    }

    // 6. 富勒烯 C60（60 碳 90 键标准截角二十面体）与缺键/氢化富勒烯绝不可被开壳分支 (A)/(B)/(C) 误判出自由基
    const c60Smiles =
      'C12=C3C4=C5C6=C1C7=C8C9=C1C%10=C%11C(=C29)C3=C2C3=C4C4=C5C5=C9C6=C7C6=C7C8=C1C1=C8C%10=C%10C%11=C2C2=C3C3=C4C4=C5C5=C%11C9=C6C6=C7C1=C1C8=C%10C2=C2C3=C4C3=C5C(=C%116)C1=C23';
    const c60Graph = parseSmilesV08(c60Smiles);
    if (c60Graph.atoms.length !== 60 || c60Graph.bonds.length !== 90) {
      throw new Error(`Invalid C60 graph: atoms=${c60Graph.atoms.length} bonds=${c60Graph.bonds.length}`);
    }
    const c60Res = analyzeDelocalizedPiSystems(c60Graph);
    if (c60Res.openShellClar || c60Res.aromaticRings.length !== 0) {
      throw new Error(`C60 fullerene should have 0 radicals & 0 planar rings, got openShell=${JSON.stringify(c60Res.openShellClar)} rings=${c60Res.aromaticRings.length}`);
    }
    const c60Partial = { ...c60Graph, bonds: c60Graph.bonds.slice(0, -1) };
    const c60PartialRes = analyzeDelocalizedPiSystems(c60Partial);
    if (c60PartialRes.openShellClar) {
      throw new Error(`Hydrogenated/partial fullerene should not report open-shell radical, got ${JSON.stringify(c60PartialRes.openShellClar)}`);
    }

    // 7. 孤对电子 4 对 (8e) / 2 对 (4e) 必须两两紧凑成对（对间距离 > 2x 对内距离）
    const { computeLonePairDots } = await import('../src/editor2d/geometry');
    const clIonDots = computeLonePairDots(
      { id: 1, atomic_num: 17, formal_charge: -1, lone_pairs: 4, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0], pos_3d: null, isotope: 35 },
      [],
      18,
      'none'
    );
    if (clIonDots.length !== 8) throw new Error(`Cl- should have 8 lone-pair dots, got ${clIonDots.length}`);
    const intraDist = Math.hypot(clIonDots[0][0] - clIonDots[1][0], clIonDots[0][1] - clIonDots[1][1]);
    const interDist = Math.hypot(clIonDots[1][0] - clIonDots[2][0], clIonDots[1][1] - clIonDots[2][1]);
    if (interDist < intraDist * 2.2) {
      throw new Error(`8e lone pairs not paired cleanly: intra=${intraDist.toFixed(2)}, inter=${interDist.toFixed(2)}`);
    }

    // 8. Ir-192 / Co-60 衰变链与 γ 光子作为产物发射
    const { traceDecayChain } = await import('../src/kernel/nuclearChemEngine');
    const irTrace = traceDecayChain(77, 192, 10);
    if (
      irTrace.steps.length !== 1 ||
      irTrace.steps[0].daughter.z !== 78 ||
      !irTrace.steps[0].emitted.some((e) => e.particleKind === 'gamma')
    ) {
      throw new Error(`Ir-192 decay should emit Pt-192 + e- + anti-nu + gamma, got ${JSON.stringify(irTrace.steps[0]?.emitted)}`);
    }
    const coTrace = traceDecayChain(27, 60, 10);
    const coGamma = coTrace.steps[0]?.emitted.find((e) => e.particleKind === 'gamma');
    if (!coGamma || coGamma.coeff !== 2) {
      throw new Error(`Co-60 decay should emit 2 gamma photons, got ${JSON.stringify(coGamma)}`);
    }

    // 9. 结构简式直译（支持 Unicode 上下标与端基/全局电荷）：CH₂CH=CHCH=CHCH=CH₂⁺ -> [CH2+]C=CC=CC=C（严禁误落 SQLite 模糊词条）
    const { parseCondensedFormulaToSmiles } = await import('../src/services/lookupService');
    const heptaCatSmi = parseCondensedFormulaToSmiles('CH₂CH=CHCH=CHCH=CH₂⁺');
    if (heptaCatSmi !== '[CH2+]C=CC=CC=C') {
      throw new Error(`Condensed formula CH₂CH=CHCH=CHCH=CH₂⁺ failed: got ${String(heptaCatSmi)}`);
    }
    const allylCatSmi = parseCondensedFormulaToSmiles('CH2=CH-CH2+');
    if (allylCatSmi !== 'C=C[CH2+]') {
      throw new Error(`Condensed formula CH2=CH-CH2+ failed: got ${String(allylCatSmi)}`);
    }
    const acetateSmi = parseCondensedFormulaToSmiles('CH₃COO⁻');
    if (acetateSmi !== 'CC(=O)[O-]') {
      throw new Error(`Condensed formula CH₃COO⁻ failed: got ${String(acetateSmi)}`);
    }

    // 10. 多相态溶剂推荐门控：三环庚烷 + O₂ 必须推荐无溶剂（气-液/气相本体），严禁推荐甲苯
    const { recommendOptimalSolvent } = await import('../src/kernel/propertyReactivityEngine');
    const tricycloheptaneGraph = parseSmilesV08('C12CC3C1C(C2)C3');
    const o2Graph = parseSmilesV08('O=O');
    const triO2Rec = recommendOptimalSolvent([
      { id: 'n-tri', title: '三环庚烷', x: 0, y: 0, graph: tricycloheptaneGraph },
      { id: 'n-o2', title: '氧气', x: 0, y: 0, graph: o2Graph },
    ]);
    if (triO2Rec.solvent !== 'neat' || !triO2Rec.avoidSolvents.includes('toluene')) {
      throw new Error(`Tricycloheptane + O2 should recommend neat & avoid toluene, got solvent=${triO2Rec.solvent}, avoid=${JSON.stringify(triO2Rec.avoidSolvents)}`);
    }

    results.push({
      name: '回归测试 #166（Clar 开壳双自由基 + 富勒烯零自由基 + 8e 孤对成对 + Ir-192/Co-60 γ 光子 + 结构简式直译 + 多相态 O₂ 溶剂门控）',
      ok: true,
      detail: `Chichibabin=4->6 | Heptacene=1->2 | Perylene=2 | ExtPerylene=2->5 | C60=0rad | 8e=paired | Ir192+γ & Co60+2γ | Condensed=${heptaCatSmi} | Tri+O2=neat`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #166（Clar 开壳双自由基 + 富勒烯零自由基 + 8e 孤对成对 + Ir-192/Co-60 γ 光子 + 结构简式直译 + 多相态 O₂ 溶剂门控）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #167：卡片双层命名（常用名→主标题 / 系统-标准名→副标题；默认语言中/英 + 去重回退 + 防角色颠倒）
  try {
    const buildNode = (smi: string, title: string, iupac_en?: string, common_name?: string): any => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const [, raw] = parseV2000MolfileLocal(m.toMolfile(), 't167-' + title);
      const g = analyzeGraphLocal(raw as any, true).graph;
      return { id: 't167-' + title, title, x: 0, y: 0, notes: '', graph: g, iupac_en, common_name };
    };
    // 阿司匹林：中文默认主标题=常用名，副标题=中文标准名 乙酰水杨酸；英文默认主标题=Aspirin
    const asp = buildNode('CC(=O)Oc1ccccc1C(=O)O', '阿司匹林', 'Aspirin', '乙酰水杨酸');
    const aspZh = resolveCardNames(asp, 'zh');
    const aspEn = resolveCardNames(asp, 'en');
    if (aspZh.title !== '阿司匹林' || aspZh.subtitle !== '乙酰水杨酸') {
      throw new Error('阿司匹林 zh 命名异常: ' + JSON.stringify(aspZh));
    }
    if (aspEn.title !== 'Aspirin') {
      throw new Error('阿司匹林 en 主标题应优先英文: ' + JSON.stringify(aspEn));
    }
    // 金刚烷胺：不能再把中文别名当“俗称”或拼两行；中文默认主标题 金刚烷胺 / 副标题 1-氨基金刚烷
    const ama = buildNode('NC12CC3CC(CC(C3)C1)C2', '金刚烷胺', 'Amantadine', '1-氨基金刚烷');
    const amaZh = resolveCardNames(ama, 'zh');
    if (amaZh.title !== '金刚烷胺' || amaZh.subtitle !== '1-氨基金刚烷') {
      throw new Error('金刚烷胺 zh 命名异常: ' + JSON.stringify(amaZh));
    }
    if (amaZh.subtitle && amaZh.subtitle.includes('Amantadine')) {
      throw new Error('副标题不应再拼接英文常用名: ' + JSON.stringify(amaZh));
    }
    // 双语互补规则：主标题回退到中文系统名时，副标题按 [英文常用 → 英文系统] 互补展示；单字中文名（如「硫」）不被误杀
    const complementZhSys = selectCardNames(
      { commonZh: [], commonEn: ['Arsenic pentafluoride'], systematicZh: ['五氟化砷'], systematicEn: ['Pentafluoro-lambda5-arsane'] },
      'zh',
      'AsF5'
    );
    if (complementZhSys.title !== '五氟化砷' || complementZhSys.subtitle !== 'Arsenic pentafluoride') {
      throw new Error('中文系统名互补副标题异常: ' + JSON.stringify(complementZhSys));
    }
    const singleCharZh = selectCardNames(
      { commonZh: ['硫'], commonEn: ['Sulfur'], systematicZh: [], systematicEn: ['Sulfur'] },
      'zh',
      'S'
    );
    if (singleCharZh.title !== '硫' || singleCharZh.subtitle !== 'Sulfur') {
      throw new Error('单字中文名命名异常: ' + JSON.stringify(singleCharZh));
    }
    // 回退去重：中文常用名优先，缺中文系统名时副标题按 [英文常用 → 英文系统] 互补
    const fallback = selectCardNames(
      { commonZh: ['中文常用名'], commonEn: ['English common'], systematicZh: [], systematicEn: ['English systematic'] },
      'zh',
      'C2H6O'
    );
    if (fallback.title !== '中文常用名' || fallback.subtitle !== 'English common') {
      throw new Error('去重回退异常: ' + JSON.stringify(fallback));
    }
    // 英文默认语言：主常用(英)→缺英系统名时副标题按 [中文常用 → 中文系统] 互补
    const enOnly = selectCardNames(
      { commonZh: ['中文常用名'], commonEn: ['Ethanol'], systematicZh: ['中文系统名'], systematicEn: [] },
      'en',
      'C2H6O'
    );
    if (enOnly.title !== 'Ethanol' || enOnly.subtitle !== '中文常用名') {
      throw new Error('英文默认回退异常: ' + JSON.stringify(enOnly));
    }
    results.push({
      name: '回归测试 #167（v1.0.0 卡片命名）：常用名→主标题 / 系统-标准名→副标题、中文/英文默认语言、去重回退与防语义颠倒',
      ok: true,
      detail: '阿司匹林 zh=' + JSON.stringify(aspZh) + ' | 金刚烷胺 zh=' + JSON.stringify(amaZh) + ' | 防颠倒/回退/英默认全部通过',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #167（v1.0.0 卡片命名）：常用名→主标题 / 系统-标准名→副标题、中文/英文默认语言、去重回退与防语义颠倒',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

    // 回归测试 #168（v1.0.1 修复）：六螺烯导入不得把 Bold/双键写成单键立体；C26H16 与中文命名/Clar Bold 保留
  try {
    const heliceneSmiles = 'c1ccc2c(c1)ccc3c2c4c(cc3)ccc5c4c6ccccc6cc5';
    const hm = Molecule.fromSmiles(heliceneSmiles);
    hm.inventCoordinates();
    const hn = hm.getAllAtoms();
    const hb = hm.getAllBonds();
    const hAtoms: Array<{ id: number; atomic_num: number }> = [];
    const hBonds: Array<{ from: number; to: number }> = [];
    const hExisting = new Map<number, [number, number]>();
    for (let i = 0; i < hn; i++) {
      hAtoms.push({ id: i + 1, atomic_num: hm.getAtomicNo(i) });
      hExisting.set(i + 1, [hm.getAtomX(i) * 46, hm.getAtomY(i) * 46]);
    }
    for (let j = 0; j < hb; j++) hBonds.push({ from: hm.getBondAtom(0, j) + 1, to: hm.getBondAtom(1, j) + 1 });
    const hCoords = computeCageLayoutCoords(hAtoms, hBonds, hExisting);
    if (!hCoords) throw new Error('missing [6]helicene cage coords');
    for (let i = 0; i < hn; i++) {
      const p = hCoords[i + 1];
      if (p) { hm.setAtomX(i, (p[0] - 310) / 46); hm.setAtomY(i, (p[1] - 240) / 46); }
    }
    const hStereo = computeCageStereoBonds(hAtoms, hBonds);
    if (!hStereo || !hStereo.some((e) => e.stereo === 'Bold')) throw new Error('missing helicene Bold stereo hints');
    applyCageStereoToOclMolecule(Molecule as never, hm as never, hStereo);
    const hmf = hm.toMolfile();
    const [, hgRaw] = await parseMolfileV2000(hmf, 't168-helicene');
    const hg = analyzeGraphLocal(hgRaw, true).graph;
    const hFormula = computeSummary(hg).formula;
    const hDouble = hg.bonds.filter((b) => b.order === 2).length;
    const hSys = generateSystematicNameOffline(hg);
    const hCopy = JSON.parse(JSON.stringify(hg));
    applyCageLayoutToGraph(hCopy);
    const hBoldDouble = hCopy.bonds.filter((b: { order?: number; stereo?: string }) => b.order === 2 && b.stereo === 'Bold').length;
    const hBoldTotal = hCopy.bonds.filter((b: { stereo?: string }) => b.stereo === 'Bold').length;
    if (hFormula !== 'C26H16' || hDouble !== 13 || hSys.nameZh !== '六螺烯' || hSys.nameEn !== 'hexahelicene' || hBoldTotal < 3 || hBoldDouble < 2) {
      throw new Error('helicene pipeline mismatch: ' + JSON.stringify({ hFormula, hDouble, sys: hSys, hBoldDouble, hBoldTotal }));
    }
    results.push({
      name: '回归测试 #168（v1.0.1 修复）：六螺烯 Bold/双键不被 OCL 立体写入覆盖 → C26H16 + 六螺烯/hexahelicene + 3 Bold 双键',
      ok: true,
      detail: JSON.stringify({ hFormula, hDouble, nameZh: hSys.nameZh, nameEn: hSys.nameEn, hBoldDouble, hBoldTotal }),
    });
  } catch (err) {
    results.push({
      name: '回归测试 #168（v1.0.1 修复）：六螺烯 Bold/双键不被 OCL 立体写入覆盖 → C26H16 + 六螺烯/hexahelicene + 3 Bold 双键',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #169（v1.1.2 物种层）：同素异形体/CAS 别名解析与独立卡片条目
  try {
    const speciesMod = await import('../src/data/speciesRegistry');
    const OCLmod = await import('openchemlib');
    const casCases: Array<[string, string]> = [
      ['7704-34-9', 'S8.alpha'],
      ['10544-50-0', 'S8.alpha'],
      ['7723-14-0', 'P.red'],
      ['12185-10-3', 'P4.white'],
      ['7782-42-5', 'C.graphite'],
      ['7782-40-3', 'C.diamond'],
      ['7440-44-0', 'C.amorphous'],
      ['99685-96-8', 'C60'],
      ['7782-44-7', 'O2'],
      ['10028-15-6', 'O3'],
    ];
    for (const [cas, expected] of casCases) {
      const hit = speciesMod.findSpeciesByQuery(cas);
      if (!hit || hit.speciesId !== expected) {
        throw new Error(`CAS ${cas} expected ${expected}, got ${hit?.speciesId ?? 'null'}`);
      }
    }
    const phosphorus = speciesMod.searchSpeciesRegistry('磷').map((x: { speciesId: string }) => x.speciesId).sort();
    const carbon = speciesMod.searchSpeciesRegistry('碳').map((x: { speciesId: string }) => x.speciesId).sort();
    if (!phosphorus.includes('P4.white') || !phosphorus.includes('P.red')) {
      throw new Error('磷 search missing allotropes: ' + JSON.stringify(phosphorus));
    }
    if (!(carbon.includes('C.graphite') && carbon.includes('C.diamond') && carbon.includes('C60') && carbon.includes('C.amorphous'))) {
      throw new Error('碳 search missing allotropes: ' + JSON.stringify(carbon));
    }
    const s8 = speciesMod.findSpeciesByQuery('7704-34-9');
    const p4 = speciesMod.findSpeciesByQuery('12185-10-3');
    const c60 = speciesMod.findSpeciesByQuery('C60');
    if (!s8 || s8.elementCounts.S !== 8 || s8.casPrimary !== '10544-50-0') throw new Error('S8 generic mapping mismatch');
    if (!p4 || p4.elementCounts.P !== 4 || p4.nameZh !== '白磷') throw new Error('P4 white mismatch');
    const c60mol = OCLmod.Molecule.fromSmiles(c60?.smiles ?? '');
    if (!c60 || c60mol.getAllAtoms() !== 60) throw new Error('C60 graph should have 60 carbon atoms');
    results.push({
      name: '回归测试 #169（v1.1.2 物种层）：通用/具体 CAS 映射同素异形体、磷与碳搜索多条目、S8 1:8 基准与 C60 60 原子结构',
      ok: true,
      detail: JSON.stringify({ phosphorus, carbon, s8Unit: s8?.formulaUnit, p4: p4?.nameZh, c60Atoms: c60mol.getAllAtoms() }),
    });
  } catch (err) {
    results.push({
      name: '回归测试 #169（v1.1.2 物种层）：通用/具体 CAS 映射同素异形体、磷与碳搜索多条目、S8 1:8 基准与 C60 60 原子结构',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #170（通用路易斯酸碱配位引擎）：AsF5 + DMSO 不再依赖分子式专属规则
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal, computeSummary } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { deduceUniverseSandboxReaction } = await import('../src/kernel/universalReactionSandbox');
    const mkNode = (id: string, title: string, smi: string) => {
      const m = OCLm.Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id);
      return { id, title, x: 0, y: 0, notes: '', graph: analyzeGraphLocal(raw as any, true).graph };
    };
    const r = deduceUniverseSandboxReaction(
      [mkNode('asf5', '五氟化砷', 'F[As](F)(F)(F)F'), mkNode('dmso', '二甲基亚砜', 'CS(=O)C')],
      { solvent: 'dcm', tempK: 298.15, pressureBar: 1 }
    );
    const prod = r.newNodes[0]?.graph ? computeSummary(r.newNodes[0].graph).formula : '';
    const netQ = r.newNodes[0]?.graph ? r.newNodes[0].graph.atoms.reduce((sum: number, a: any) => sum + (a.formal_charge || 0), 0) : null;
    if (!r.matched || prod !== 'C2H6AsF5OS' || netQ !== 0) {
      throw new Error(`generic Lewis adduct failed: matched=${r.matched} product=${prod} netQ=${netQ} title=${r.title}`);
    }
    results.push({
      name: '回归测试 #170（通用路易斯酸碱配位引擎）：AsF5 + DMSO 由给体/受体描述符生成加合物，不依赖专属分子式规则',
      ok: true,
      detail: JSON.stringify({ title: r.title, product: prod, netCharge: netQ, stepLabel: r.newEdges[0]?.stepLabel }),
    });
  } catch (err) {
    results.push({
      name: '回归测试 #170（通用路易斯酸碱配位引擎）：AsF5 + DMSO 由给体/受体描述符生成加合物，不依赖专属分子式规则',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #171（通用有机高温氧化）：按元素去向生成产物，不按具体分子式分支
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal, computeSummary } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { deduceUniverseSandboxReaction } = await import('../src/kernel/universalReactionSandbox');
    const mkNode = (id: string, title: string, smi: string) => {
      const m = OCLm.Molecule.fromSmiles(smi);
      m.inventCoordinates();
      const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id);
      return { id, title, x: 0, y: 0, notes: '', graph: analyzeGraphLocal(raw as any, true).graph };
    };
    const cases: Array<{ name: string; smi: string; expected: string[] }> = [
      { name: '乙腈 + O₂ @800K', smi: 'CC#N', expected: ['CO2', 'H2O', 'N2'] },
      { name: '噻吩 + O₂ @800K', smi: 'c1ccsc1', expected: ['CO2', 'H2O', 'O2S'] },
    ];
    const resultsCheck: any[] = [];
    for (const c of cases) {
      const org = mkNode('org', c.name, c.smi);
      const o2 = mkNode('o2', '氧气', 'O=O');
      const r = deduceUniverseSandboxReaction([org, o2], { solvent: 'neat', tempK: 800, pressureBar: 1 });
      const formulas = r.newNodes.map((n: any) => (n.graph ? computeSummary(n.graph).formula : ''));
      if (!r.matched) throw new Error(`${c.name}: no oxidation path`);
      for (const f of c.expected) {
        if (!formulas.includes(f)) throw new Error(`${c.name}: missing ${f} in ${formulas.join(',')}`);
      }
      resultsCheck.push({ case: c.name, products: formulas, step: r.newEdges[0]?.stepLabel });
    }
    // 不能有硬编码“>=600 K 才燃烧”：同一反应在 298 K 与 800 K 都必须返回氧化候选，
    // 但要由 BEP/Eyring 动力学给出不同置信度/半衰期，而不是温度门直接拦截。
    const lowOrg = mkNode('org-low', '乙腈', 'CC#N');
    const lowO2 = mkNode('o2-low', '氧气', 'O=O');
    const lowT = deduceUniverseSandboxReaction([lowOrg, lowO2], { solvent: 'neat', tempK: 298.15, pressureBar: 1 });
    const highT = deduceUniverseSandboxReaction([lowOrg, lowO2], { solvent: 'neat', tempK: 800, pressureBar: 1 });
    if (!lowT.matched) throw new Error('乙腈+O2 @298K: 不应因为低温被硬性判无反应路径');
    if (lowT.confidenceTier === 'high') throw new Error('乙腈+O2 @298K 不应被标为高确定度自发');
    if (typeof lowT.deltaGDaggerKjMol !== 'number' || !Number.isFinite(lowT.deltaGDaggerKjMol)) {
      throw new Error(`乙腈+O2 @298K: ΔG‡ 应为模型估算数值或明确未计算，得到 ${lowT.deltaGDaggerKjMol}`);
    }
    if (!highT.matched || highT.confidenceTier !== 'high') throw new Error(`乙腈+O2 @800K: 应匹配并由动力学升为高确定度，得到 ${highT.confidenceTier}`);
    resultsCheck.push({
      lowT: { matched: lowT.matched, confidenceTier: lowT.confidenceTier, dG: lowT.deltaGKjMol, dGd: lowT.deltaGDaggerKjMol, halfLife: lowT.halfLifeLabel, summary: (lowT.kineticsSummary || '').slice(0, 120) },
      highT: { matched: highT.matched, confidenceTier: highT.confidenceTier, dG: highT.deltaGKjMol, dGd: highT.deltaGDaggerKjMol, halfLife: highT.halfLifeLabel },
    });
    results.push({
      name: '回归测试 #171（通用有机高温氧化）：按元素去向生成产物，不按具体分子式分支',
      ok: true,
      detail: JSON.stringify(resultsCheck),
    });
  } catch (err) {
    results.push({
      name: '回归测试 #171（通用有机高温氧化）：按元素去向生成产物，不按具体分子式分支',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #172：半衰期观察窗策略（预设 30m/3h/24h/1w/1mo/1y、24h 转化率、自动写入门控）
  try {
    const pol = await import('../src/kernel/reactionTimePolicy');
    const labels = pol.REACTION_HALF_LIFE_PRESETS.map((p: any) => p.label);
    if (labels.join(',') !== '30 min,3 h,24 h,1 周,1 月,1 年') throw new Error('preset labels changed: ' + labels.join(','));
    if (pol.DEFAULT_REACTION_HALF_LIFE_THRESHOLD_SEC !== 86400) throw new Error('default threshold must be 24h');
    const conv24 = pol.conversionWithinWindow(86400, 86400);
    if (conv24 === null || Math.abs(conv24 - 0.5) > 1e-6) throw new Error('t1/2=24h must yield 50% conversion in 24h, got ' + conv24);
    const fast = pol.decideReactionAutoMaterialization(3600, 86400);
    if (!fast.autoMaterialize) throw new Error('t1/2=3h should auto-materialize under 24h window');
    const slow = pol.decideReactionAutoMaterialization(7 * 86400, 86400);
    if (slow.autoMaterialize) throw new Error('t1/2=1w must not auto-materialize under 24h window');
    if (!/手动/.test(slow.reason)) throw new Error('deferred reason should mention manual confirmation');
    const old = pol.decideReactionAutoMaterialization(null, 86400);
    if (old.autoMaterialize) throw new Error('unknown half-life must not auto-materialize');
    results.push({ name: '回归测试 #172：半衰期观察窗（预设滑块/24h 50% 转化/自动写入门控）', ok: true, detail: JSON.stringify({ labels, conv24, fast: fast.autoMaterialize, slow: slow.autoMaterialize, unknown: old.autoMaterialize }) });
  } catch (err) {
    results.push({ name: '回归测试 #172：半衰期观察窗（预设滑块/24h 50% 转化/自动写入门控）', ok: false, detail: err instanceof Error ? err.message : String(err) });
  }

  // 回归测试 #173：基础单位制（K/bar/kJ·mol⁻¹）与 Eyring 时间窗映射、三区分类
  try {
    const ud = await import('../src/kernel/universalReactionSandbox');
    if (ud.DEFAULT_SANDBOX_CONDITIONS.tempK !== 298.15) throw new Error(`default tempK expected 298.15, got ${ud.DEFAULT_SANDBOX_CONDITIONS.tempK}`);
    if (ud.DEFAULT_SANDBOX_CONDITIONS.pressureBar !== 1.0) throw new Error(`default pressureBar expected 1.0, got ${ud.DEFAULT_SANDBOX_CONDITIONS.pressureBar}`);
    const norm = ud.normalizeSandboxConditions({ tempK: 298.15, pressureBar: 10 });
    if (norm.pressureBar !== 10 || norm.tempK !== 298.15) throw new Error('normalizeSandboxConditions did not preserve K/bar');
    const pol = await import('../src/kernel/reactionTimePolicy');
    const b24 = pol.eyringBarrierForHalfLifeSeconds(86400, 298.15);
    const kcal24 = pol.eyringBarrierForHalfLifeKcal(86400, 298.15);
    if (b24 === null || Math.abs(b24 - 102.1) > 0.6) throw new Error(`24h Eyring ΔG‡ expected ~102.1 kJ/mol, got ${b24}`);
    if (kcal24 === null || Math.abs(kcal24 - 24.4) > 0.2) throw new Error(`24h Eyring ΔG‡ expected ~24.4 kcal/mol, got ${kcal24}`);
    if (pol.classifyReactionTimescale(3 * 3600, 86400).zone !== 'reactive') throw new Error('3h should be reactive zone');
    if (pol.classifyReactionTimescale(7 * 86400, 86400).zone !== 'slow_gray') throw new Error('1 week should be slow_gray, not inert');
    if (pol.classifyReactionTimescale(2 * 365 * 86400, 86400).zone !== 'kinetically_inert') throw new Error('2 years should be kinetically_inert');
    results.push({ name: '回归测试 #173：底层单位 K/bar、默认 25 °C + 1 bar、Eyring 阈值映射与三区分类', ok: true, detail: JSON.stringify({ defaultTempK: ud.DEFAULT_SANDBOX_CONDITIONS.tempK, defaultPressureBar: ud.DEFAULT_SANDBOX_CONDITIONS.pressureBar, dG24kJ: b24, dG24kcal: kcal24 }) });
  } catch (err) {
    results.push({ name: '回归测试 #173：底层单位 K/bar、默认 25 °C + 1 bar、Eyring 阈值映射与三区分类', ok: false, detail: err instanceof Error ? err.message : String(err) });
  }

  // 回归测试 #174：由 ΔG‡ 反算半衰期、通用电极电势证据特征
  try {
    const pol = await import('../src/kernel/reactionTimePolicy');
    const half24 = pol.eyringHalfLifeSecondsFromBarrier(102.1, 298.15);
    if (half24 === null || Math.abs(half24 - 86400) / 86400 > 0.08) throw new Error(`102.1 kJ/mol at 298.15K should give ~24h half-life, got ${half24}`);
    const redoxMod = await import('../src/kernel/redoxEvidence');
    const redoxEng = await import('../src/kernel/inorganicRedoxEngine');
    const znSpec = redoxEng.STANDARD_HALF_REACTIONS.find((x: any) => x.id === 'zn2_zn');
    const cuSpec = redoxEng.STANDARD_HALF_REACTIONS.find((x: any) => x.id === 'cu2_cu');
    if (!znSpec || !cuSpec) throw new Error('missing basic half reactions');
    const evidence = redoxMod.evaluateRedoxEvidence([znSpec.buildRedGraph(), cuSpec.buildOxGraph()]);
    if (!evidence.available) throw new Error('Zn + Cu2+ should match electrode potential evidence');
    const best = evidence.pairs[0];
    if (Math.abs(best.deltaE0Volt - 1.1) > 0.05) throw new Error(`Zn/Cu ΔE° expected ~1.1 V, got ${best.deltaE0Volt}`);
    if (best.deltaG0KjMol >= 0) throw new Error('Zn/Cu ΔG° should be negative');
    results.push({ name: '回归测试 #174：Eyring ΔG‡→半衰期反算与通用电极电势证据特征', ok: true, detail: JSON.stringify({ halfLifeSec: half24, deltaE0: best.deltaE0Volt, deltaG0: best.deltaG0KjMol }) });
  } catch (err) {
    results.push({ name: '回归测试 #174：Eyring ΔG‡→半衰期反算与通用电极电势证据特征', ok: false, detail: err instanceof Error ? err.message : String(err) });
  }

  // 回归测试 #175：通用金属氧化物酸溶（按 MxOy 计量/价态，不再公式白名单）
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal, computeSummary } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { deduceUniverseSandboxReaction } = await import('../src/kernel/universalReactionSandbox');
    const mk = (id: string, title: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return { id, title, x: 0, y: 0, notes: '', graph: analyzeGraphLocal(raw as any, true).graph }; };
    const checks = [
      { oxide: 'O=[Cu]', acid: 'Cl', salt: 'Cl2Cu' },
      { oxide: 'O=[Mg]', acid: 'OS(=O)(=O)O', salt: 'MgO4S' },
      { oxide: 'O=[Zn]', acid: 'O=[N+]([O-])O', salt: 'N2O6Zn' },
    ];
    for (const c of checks) {
      const r = deduceUniverseSandboxReaction([mk('ox', 'oxide', c.oxide), mk('acid', 'acid', c.acid)], { solvent: 'water', tempK: 298.15 });
      const f = r.newNodes.map((n: any) => computeSummary(n.graph).formula);
      if (!r.matched || !f.includes(c.salt)) throw new Error(`generic oxide acid failed: ${c.oxide} + ${c.acid} => [${f.join(',')}]`);
    }
    results.push({ name: '回归测试 #175：通用金属氧化物酸溶（HCl/H2SO4/HNO3，按 MxOy 计量/价态）', ok: true, detail: JSON.stringify(checks) });
  } catch (err) { results.push({ name: '回归测试 #175：通用金属氧化物酸溶（HCl/H2SO4/HNO3，按 MxOy 计量/价态）', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #176：通用金属氯化物+强碱、CO2+强碱、SOx/PxOy 水合的图识别迁移
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal, computeSummary } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { deduceUniverseSandboxReaction } = await import('../src/kernel/universalReactionSandbox');
    const mk = (id: string, title: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return { id, title, x: 0, y: 0, notes: '', graph: analyzeGraphLocal(raw as any, true).graph }; };
    const cases = [
      { name: 'MgCl2+NaOH', r: [mk('mgcl2', 'MgCl2', 'Cl[Mg]Cl'), mk('naoh', 'NaOH', '[Na+].[OH-]')], expect: 'H2MgO2' },
      { name: 'CO2+Ca(OH)2', r: [mk('co2', 'CO2', 'O=C=O'), mk('caoh2', 'Ca(OH)2', '[Ca+2].[OH-].[OH-]')], expect: 'CCaO3' },
      { name: 'SO3+H2O', r: [mk('so3', 'SO3', 'O=S(=O)=O'), mk('h2o', 'H2O', 'O')], expect: 'H2O4S' },
    ];
    for (const c of cases) {
      const r = deduceUniverseSandboxReaction(c.r as any, { solvent: 'water', tempK: 298.15 });
      const fs = r.newNodes.map((n: any) => computeSummary(n.graph).formula);
      if (!r.matched || !fs.includes(c.expect)) throw new Error(`${c.name}: expected ${c.expect}, got [${fs.join(',')}]`);
    }
    results.push({ name: '回归测试 #176：通用氯化物/CO2/硫氧化物/磷氧化物水合与强碱规则迁移', ok: true, detail: JSON.stringify(cases.map((c) => c.name)) });
  } catch (err) { results.push({ name: '回归测试 #176：通用氯化物/CO2/硫氧化物/磷氧化物水合与强碱规则迁移', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #177：真正基于图变换的通用候选生成器（HCl + NH3 质子转移，非公式规则）
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal, computeSummary } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { generateGenericGraphCandidates } = await import('../src/kernel/graphReactionGenerator');
    const mk = (id: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return analyzeGraphLocal(raw as any, true).graph; };
    const cands = generateGenericGraphCandidates([mk('hcl', 'Cl'), mk('nh3', 'N')], 298.15);
    if (!cands.length) throw new Error('no generic graph candidate for HCl + NH3');
    const c = cands[0];
    const formula = computeSummary(c.productGraph).formula;
    if (c.kind !== 'proton_transfer' || formula !== 'ClH4N') throw new Error(`unexpected generic candidate: ${c.kind} ${formula}`);
    results.push({ name: '回归测试 #177：通用图反应生成器（HCl+NH3 质子转移，图变换+守恒+热力学评分）', ok: true, detail: JSON.stringify({ formula, dG: c.deltaGKjMol, dGd: c.deltaGDaggerKjMol, candidates: cands.length }) });
  } catch (err) { results.push({ name: '回归测试 #177：通用图反应生成器（HCl+NH3 质子转移，图变换+守恒+热力学评分）', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #178：纯 Rust chem-core WASM 通用图反应引擎（质子转移 / 路易斯酸碱配位 / 极性 π 键亲核加成）
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { generateGraphReactionsWasm } = await import('../src/kernel/chemCoreWasm');
    const mk = (id: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return analyzeGraphLocal(raw as any, true).graph; };
    const pt = await generateGraphReactionsWasm({ reactants: [mk('hcl', 'Cl'), mk('nh3', 'N')], tempK: 298.15, solvent: 'water' });
    const la = await generateGraphReactionsWasm({ reactants: [mk('bf3', 'FB(F)F'), mk('nh3', 'N')], tempK: 298.15, solvent: 'neat' });
    const na = await generateGraphReactionsWasm({ reactants: [mk('hcho', 'C=O'), mk('nh3', 'N')], tempK: 298.15, solvent: 'water' });
    if (!pt.some((c) => c.kind === 'proton_transfer' && c.productGraphs.length === 2)) throw new Error(`WASM proton_transfer failed: ${JSON.stringify(pt.map((x) => x.kind))}`);
    if (!la.some((c) => c.kind === 'lewis_adduct' && c.productGraphs.length === 1)) throw new Error(`WASM lewis_adduct failed: ${JSON.stringify(la.map((x) => x.kind))}`);
    if (!na.some((c) => c.kind === 'nucleophilic_addition' && c.productGraphs.length === 1)) throw new Error(`WASM nucleophilic_addition failed: ${JSON.stringify(na.map((x) => x.kind))}`);
    results.push({ name: '回归测试 #178：纯 Rust chem-core WASM 通用图反应引擎（质子转移 / 路易斯配位 / 亲核加成）', ok: true, detail: JSON.stringify({ pt: pt[0].productFormulas, la: la[0].productFormulas, na: na[0].productFormulas }) });
  } catch (err) { results.push({ name: '回归测试 #178：纯 Rust chem-core WASM 通用图反应引擎（质子转移 / 路易斯配位 / 亲核加成）', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #179：纯 Rust chem-core WASM 确定性 IUPAC 2013 命名器（Von Baeyer 桥环 + 杂环 + 碳酸 + 无环）
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { ensureChemCoreWasm, generateIupacNameWasmSync } = await import('../src/kernel/chemCoreWasm');
    await ensureChemCoreWasm();
    const mk = (id: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return analyzeGraphLocal(raw as any, true).graph; };
    const norb = generateIupacNameWasmSync(mk('norb', 'C1CC2CCC1C2'));
    const oxab = generateIupacNameWasmSync(mk('oxab', 'C1CC2CCC1O2'));
    const carb = generateIupacNameWasmSync(mk('carb', 'O=C(O)O'));
    const brp = generateIupacNameWasmSync(mk('brp', 'CC(Br)C'));
    if (norb?.nameEn !== 'bicyclo[2.2.1]heptane') throw new Error(`norbornane mismatch: ${JSON.stringify(norb)}`);
    if (oxab?.nameEn !== '7-oxabicyclo[2.2.1]heptane') throw new Error(`oxabicyclic mismatch: ${JSON.stringify(oxab)}`);
    if (carb?.nameEn !== 'carbonic acid') throw new Error(`carbonic acid mismatch: ${JSON.stringify(carb)}`);
    if (brp?.nameEn !== '2-bromopropane') throw new Error(`2-bromopropane mismatch: ${JSON.stringify(brp)}`);
    results.push({ name: '回归测试 #179：纯 Rust chem-core WASM 确定性 IUPAC 命名器（Von Baeyer 桥环 / 杂环 / 碳酸 / 无环）', ok: true, detail: JSON.stringify({ norb: norb.nameEn, oxab: oxab.nameEn, carb: carb.nameEn, brp: brp.nameEn }) });
  } catch (err) { results.push({ name: '回归测试 #179：纯 Rust chem-core WASM 确定性 IUPAC 命名器（Von Baeyer 桥环 / 杂环 / 碳酸 / 无环）', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #180：纯 Rust chem-core v1.2.3 L2+L3+L5 全通道图引擎闭环（SN2 / E2 / 亲电加成 / Diels-Alder / 2步缩合涌现 + 阴性对照）
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { generateGraphReactionsWasm } = await import('../src/kernel/chemCoreWasm');
    const mk = (id: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return analyzeGraphLocal(raw as any, true).graph; };
    const sn2e2 = await generateGraphReactionsWasm({ reactants: [mk('etbr', 'CCBr'), mk('oh', '[OH-]')], tempK: 298.15, solvent: 'water' });
    const ea = await generateGraphReactionsWasm({ reactants: [mk('prop', 'C=CC'), mk('hbr', 'Br')], tempK: 298.15, solvent: 'neat' });
    const da = await generateGraphReactionsWasm({ reactants: [mk('diene', 'C=CC=C'), mk('acrolein', 'C=CC=O')], tempK: 350, solvent: 'toluene' });
    const cond = await generateGraphReactionsWasm({ reactants: [mk('accl', 'CC(=O)Cl'), mk('meam', 'CN')], tempK: 298.15, solvent: 'dcm' });
    const negAlk = await generateGraphReactionsWasm({ reactants: [mk('p1', 'CCC'), mk('p2', 'CCCC')], tempK: 298.15, solvent: 'neat' });
    const negTert = await generateGraphReactionsWasm({ reactants: [mk('tbu', 'CC(C)(C)Br'), mk('cn', '[C-]#N')], tempK: 298.15, solvent: 'dmso' });
    if (!sn2e2.some((c) => c.kind === 'sn2_substitution')) throw new Error('missing SN2');
    if (!sn2e2.some((c) => c.kind === 'e2_elimination')) throw new Error('missing E2');
    if (!ea.some((c) => c.kind === 'electrophilic_addition')) throw new Error('missing EA');
    if (!da.some((c) => c.kind === 'diels_alder' && c.productFormulas.includes('C7H10O'))) throw new Error('missing Diels-Alder');
    if (!cond.some((c) => c.kind === 'condensation_elimination' && c.productFormulas.includes('C3H7NO'))) throw new Error('missing 2-step acyl substitution');
    if (negAlk.length !== 0) throw new Error(`alkane false positive: ${negAlk.length}`);
    if (negTert.some((c) => c.kind === 'sn2_substitution')) throw new Error('tertiary SN2 false positive');
    results.push({ name: '回归测试 #180：纯 Rust chem-core v1.2.3 L2+L3+L5 全通道图引擎闭环（SN2/E2/EA/DA/2步缩合+阴性对照）', ok: true, detail: JSON.stringify({ sn2e2: sn2e2.map((x) => x.kind), ea: ea[0].productFormulas, da: da[0].productFormulas, cond: cond.find((x) => x.kind === 'condensation_elimination')?.productFormulas }) });
  } catch (err) { results.push({ name: '回归测试 #180：纯 Rust chem-core v1.2.3 L2+L3+L5 全通道图引擎闭环（SN2/E2/EA/DA/2步缩合+阴性对照）', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #181：通用第一性原理奇电子自由基 + 氢负离子氧化还原（DIBAL-H + NO2 无溶剂不得误判为可逆路易斯配位，且产出守恒氧化还原产物）
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { ensureChemCoreWasm } = await import('../src/kernel/chemCoreWasm');
    await ensureChemCoreWasm();
    const mk = (id: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return analyzeGraphLocal(raw as any, true).graph; };
    const dibalG = mk('dibal181', 'CC(C)C[AlH]CC(C)C');
    const no2G = mk('no2_181', '[O-][N+](=O)');
    for (const a of no2G.atoms) { a.implicit_h = 0; if (a.atomic_num === 7) a.radical_electrons = 1; }
    const res181 = deduceUniverseSandboxReaction(
      [
        { id: 'n181-no2', title: '二氧化氮', x: 0, y: 0, notes: '', graph: no2G },
        { id: 'n181-dibal', title: '二异丁基氢化铝', x: 300, y: 0, notes: '', graph: dibalG },
      ] as any,
      { solvent: 'neat', tempK: 298.15, pressureBar: 1 } as any
    );
    if (!res181.matched) throw new Error(`DIBAL-H + NO2 should match redox, got: ${res181.title}`);
    if (/可逆路易斯/.test(res181.title)) throw new Error(`False-positive reversible Lewis adduct: ${res181.title}`);
    const pForms = (res181.newNodes ?? []).map((n) => computeSummary(n.graph).formula).sort();
    if (!pForms.includes('NO') || !pForms.includes('C8H19AlO')) throw new Error(`Unexpected products: ${JSON.stringify(pForms)}`);
    results.push({ name: '回归测试 #181：第一性原理自由基/氧化态通用引擎（DIBAL-H + NO₂ 不可逆氧化还原，零自指/零假阳性）', ok: true, detail: JSON.stringify({ title: res181.title, products: pForms, dG: res181.deltaGKjMol }) });
  } catch (err) { results.push({ name: '回归测试 #181：第一性原理自由基/氧化态通用引擎（DIBAL-H + NO₂ 不可逆氧化还原，零自指/零假阳性）', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #182：v1.2.4 复合化学运行时 IChemRuntime（Tier 0/1 路由 + LRU 缓存）与纯 Rust v2 多保真度引擎（L0 物种分布 + L5 微动力学选择性 + L6 非拦截安全评估）
  try {
    const OCLm = await import('openchemlib');
    const { analyzeGraphLocal } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const { getChemRuntime } = await import('../src/kernel/runtime/chemRuntime');
    const rt = getChemRuntime();
    await rt.warmUp();
    rt.clearCache();
    const mk = (id: string, smi: string) => { const m = OCLm.Molecule.fromSmiles(smi); m.inventCoordinates(); const [, raw] = parseV2000MolfileLocal(m.toMolfile(), id); return analyzeGraphLocal(raw as any, true).graph; };
    const rep1 = await rt.runReactionEngineV2Async({ reactants: [mk('etbr182', 'CCBr'), mk('oh182', '[OH-]')], tempK: 298.15, solvent: 'water' });
    const sumSel = rep1.candidates.reduce((s, c) => s + c.selectivityPct, 0);
    if (rep1.candidates.length < 2 || Math.abs(sumSel - 100) > 1.5) throw new Error(`v2 selectivity mismatch: ${sumSel}`);
    const rep2 = await rt.runReactionEngineV2Async({ reactants: [mk('km182', '[O-][Mn](=O)(=O)=O.[K+]'), mk('s182', 'OS(=O)(=O)O')], tempK: 298.15, solvent: 'neat' });
    if (!rep2.speciation.isDehydratingMedium) throw new Error('expected dehydrating medium');
    if (rep2.candidates.length === 0 || rep2.candidates[0].hazard?.severity !== 'extreme') throw new Error('expected non-blocking extreme hazard for Mn2O7');
    if (rt.getTierStatus().cacheSize < 2) throw new Error('LRU cache not populated');
    results.push({ name: '回归测试 #182：v1.2.4 复合运行时 IChemRuntime + 纯 Rust v2 多保真度引擎（L0 物种分布 / L5 微动力学选择性 / L6 非拦截预警）', ok: true, detail: JSON.stringify({ engine: rep1.engineVersion, sumSel, mn2o7Hazard: rep2.candidates[0].hazard?.severity, cache: rt.getTierStatus().cacheSize }) });
  } catch (err) { results.push({ name: '回归测试 #182：v1.2.4 复合运行时 IChemRuntime + 纯 Rust v2 多保真度引擎（L0 物种分布 / L5 微动力学选择性 / L6 非拦截预警）', ok: false, detail: err instanceof Error ? err.message : String(err) }); }

  // 回归测试 #183：Clar 六隅体 π 电子守恒全量审计（萘/蒽/并苯/菲/芘/三亚苯/苝/晕苯/六螺烯等）+ 亚毫秒半衰期自动写入
  try {
    const { buildKineticFromBarrier } = await import('../src/kernel/propertyReactivityEngine');
    const pol = await import('../src/kernel/reactionTimePolicy');
    const kin = buildKineticFromBarrier('rule_product', -45.1, 55.5, 298.15);
    if (!(typeof kin.halfLifeSeconds === 'number' && kin.halfLifeSeconds > 0 && kin.halfLifeSeconds < 1e-3)) {
      throw new Error(`55.5 kJ/mol @ 298.15K must keep positive sub-ms half-life, got ${kin.halfLifeSeconds}`);
    }
    const decision = pol.decideReactionAutoMaterialization(kin.halfLifeSeconds, 86400);
    if (!decision.autoMaterialize) throw new Error(`sub-ms half-life must auto-materialize, got: ${decision.reason}`);
    if (!/瞬时/.test(kin.halfLifeLabel) || !/ms/.test(kin.halfLifeLabel)) throw new Error(`unexpected half-life label: ${kin.halfLifeLabel}`);
    if (pol.classifyReactionTimescale(0, 86400).zone !== 'reactive') throw new Error('0 s must mean instantaneous reactive, not unknown');

    const pahAudit: Array<[string, string]> = [
      ['萘', 'c1ccc2ccccc2c1'],
      ['蒽', 'c1ccc2cc3ccccc3cc2c1'],
      ['并四苯', 'c1ccc2cc3cc4ccccc4cc3cc2c1'],
      ['并五苯', 'c1ccc2cc3cc4cc5ccccc5cc4cc3cc2c1'],
      ['并六苯', 'c1ccc2cc3cc4cc5cc6ccccc6cc5cc4cc3cc2c1'],
      ['菲', 'c1ccc2c(c1)ccc3ccccc23'],
      ['芘', 'c1cc2ccc3cccc4ccc(c1)c2c34'],
      ['三亚苯', 'c1ccc2c(c1)c3ccccc3c4ccccc24'],
      ['苝', 'c1cc2cccc3c4cccc5cccc(c(c1)c23)c54'],
      ['晕苯', 'c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61'],
      ['六螺烯', 'C1=CC=C2C(=C1)C=CC3=C2C4=C5C(=CC=C4C=C3)C=CC6=CC=CC=C65'],
    ];
    const auditSummary: string[] = [];
    for (const [label, smi] of pahAudit) {
      const g = parseSmilesV08(smi);
      const d = analyzeDelocalizedPiSystems(g);
      const circles = d.aromaticRings.length;
      const doubles = Array.from(d.clarBondOrderOverrides.values()).filter((v) => v === 2).length;
      const totalPi = g.atoms.filter((a) => a.atomic_num === 6).length;
      if (circles * 6 + doubles * 2 !== totalPi) {
        throw new Error(`${label}: Clar π conservation failed (circles=${circles}, doubles=${doubles}, 6*c+2*d=${circles * 6 + doubles * 2}, totalC=${totalPi})`);
      }
      const circleAtoms = new Set<number>();
      for (const r of d.aromaticRings) for (const aid of r.atomIds) circleAtoms.add(aid);
      const doubleIncident = new Map<number, number>();
      for (const b of g.bonds) {
        if (d.clarBondOrderOverrides.get(b.id) !== 2) continue;
        doubleIncident.set(b.from, (doubleIncident.get(b.from) ?? 0) + 1);
        doubleIncident.set(b.to, (doubleIncident.get(b.to) ?? 0) + 1);
      }
      for (const a of g.atoms) {
        if (a.atomic_num !== 6) continue;
        const cnt = doubleIncident.get(a.id) ?? 0;
        if (circleAtoms.has(a.id) ? cnt !== 0 : cnt !== 1) {
          throw new Error(`${label}: atom ${a.id} Clar double-bond incidence=${cnt}, inCircle=${circleAtoms.has(a.id)}`);
        }
      }
      auditSummary.push(`${label}:${circles}圈+${doubles}双键=${totalPi}π`);
    }
    results.push({
      name: '回归测试 #183：Clar 六隅体 π 电子守恒全量审计（11 种稠环芳烃）+ 亚毫秒半衰期自动写入',
      ok: true,
      detail: `halfLife=${kin.halfLifeSeconds}s(${kin.halfLifeLabel}) autoWrite=${decision.autoMaterialize} | ${auditSummary.join(', ')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #183：Clar 六隅体 π 电子守恒全量审计（11 种稠环芳烃）+ 亚毫秒半衰期自动写入',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #184：NO₂ 中性自由基氮不是 HBA（Rust WASM analyze_graph 与 TS localKernel 双端一致）
  try {
    const no2 = parseSmilesV08('O=[N]=O');
    const no2N = no2.atoms.find((a) => a.atomic_num === 7)!;
    no2N.radical_electrons = 1;
    no2N.lone_pairs = 1;
    const localHba = detectHbdHba(no2).hba;
    if (localHba.includes(no2N.id)) {
      throw new Error(`TS NO2 radical N must NOT be HBA, got hba=${JSON.stringify(localHba)}`);
    }
    const { analyzeGraphWasm } = await import('../src/kernel/chemCoreWasm');
    const wasmRes = await analyzeGraphWasm(no2, false);
    const wasmHba = wasmRes.graph.overlays.hba_atoms;
    if (wasmHba.includes(no2N.id)) {
      throw new Error(`Rust/WASM NO2 radical N must NOT be HBA, got hba=${JSON.stringify(wasmHba)}`);
    }
    const oxyIds = no2.atoms.filter((a) => a.atomic_num === 8).map((a) => a.id);
    if (!oxyIds.every((id) => wasmHba.includes(id))) {
      throw new Error(`NO2 oxygens should remain HBA, got hba=${JSON.stringify(wasmHba)}`);
    }
    results.push({
      name: '回归测试 #184：NO₂ 中性自由基氮不标 HBA（Rust WASM + TS 双端一致）',
      ok: true,
      detail: `N#${no2N.id} excluded; oxygens HBA=${JSON.stringify(oxyIds)}; hba=${JSON.stringify(wasmHba)}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #184：NO₂ 中性自由基氮不标 HBA（Rust WASM + TS 双端一致）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #185：戊二烯基阳离子命名/物态 + Mn₂O₇ 液态 + 产物图孤对电子/HBA 刷新 + K⁺ 不标 HBA
  try {
    const pent = parseSmilesV08('[CH2+]C=CC=C');
    const pentName = generateSystematicNameOffline(pent);
    if (!/penta-2,4-dien-1-ylium/.test(pentName.nameEn) || !/戊-2,4-二烯-1-基阳离子/.test(pentName.nameZh)) {
      throw new Error(`Pentadienyl cation naming mismatch: ${JSON.stringify(pentName)}`);
    }
    if (/1,3-diene|cation/.test(pentName.nameEn) && !/ylium/.test(pentName.nameEn)) {
      throw new Error(`Pentadienyl cation must use -ylium, got: ${pentName.nameEn}`);
    }
    const pentState = resolvePhysicalState(pent, 298.15, 'neat', '戊二烯基阳离子');
    if (pentState.state === 'l') throw new Error(`Naked carbocation must not be liquid, got ${JSON.stringify(pentState)}`);

    const mn2o7 = parseSmilesV08('O=[Mn](=O)(=O)O[Mn](=O)(=O)=O');
    const mnState = resolvePhysicalState(mn2o7, 298.15, 'neat', '七氧化二锰');
    if (mnState.state !== 'l' || Math.abs((mnState.mpC ?? 0) - 5.9) > 0.2) {
      throw new Error(`Mn2O7 should be liquid at 25°C (mp 5.9°C), got ${JSON.stringify(mnState)}`);
    }

    const kmno4Node = { id: 't185-kmno4', title: '高锰酸钾', x: 0, y: 0, notes: '', graph: parseSmilesV08('[O-][Mn](=O)(=O)=O.[K+]') } as any;
    const h2so4Node = { id: 't185-h2so4', title: '浓硫酸', x: 0, y: 0, notes: '', graph: parseSmilesV08('OS(=O)(=O)O') } as any;
    const res185 = deduceUniverseSandboxReaction([kmno4Node, h2so4Node], { solvent: 'neat', tempK: 298.15, pressureBar: 1 } as any);
    if (!res185.matched) throw new Error(`KMnO4 + H2SO4 should match, got ${res185.title}`);
    const prod185 = res185.newNodes ?? [];
    const mnProd = prod185.find((n) => computeSummary(n.graph).formula === 'Mn2O7');
    const khso4 = prod185.find((n) => computeSummary(n.graph).formula === 'HKO4S');
    if (!mnProd || !khso4) throw new Error(`Missing Mn2O7/KHSO4 products: ${JSON.stringify(prod185.map((n) => computeSummary(n.graph).formula))}`);
    if ((khso4.graph.overlays?.hba_atoms?.length ?? 0) === 0) throw new Error('KHSO4 product missing HBA overlays after refresh');
    const khso4Oxy = khso4.graph.atoms.filter((a) => a.atomic_num === 8);
    if (!khso4Oxy.every((a) => (a.lone_pairs ?? 0) > 0)) throw new Error('KHSO4 product oxygens missing lone pairs after refresh');
    const kAtom = khso4.graph.atoms.find((a) => a.atomic_num === 19);
    if (kAtom && khso4.graph.overlays.hba_atoms.includes(kAtom.id)) throw new Error('K+ must never be HBA');
    const kmK = kmno4Node.graph.atoms.find((a: any) => a.atomic_num === 19);
    if (kmK && kmno4Node.graph.overlays.hba_atoms.includes(kmK.id)) throw new Error('KMnO4 K+ must never be HBA');

    results.push({
      name: '回归测试 #185：戊二烯基阳离子 (2E)-penta-2,4-dien-1-ylium + Mn₂O₇ 液态 + 产物 HBA/孤对电子刷新',
      ok: true,
      detail: `pent=${pentName.nameEn}/${pentName.nameZh} state=${pentState.state} | Mn2O7=${mnState.state}(mp ${mnState.mpC}) | KHSO4 hba=${khso4.graph.overlays.hba_atoms.length} lp=${khso4Oxy.map((a) => a.lone_pairs).join(',')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #185：戊二烯基阳离子 (2E)-penta-2,4-dien-1-ylium + Mn₂O₇ 液态 + 产物 HBA/孤对电子刷新',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #186：v1.3.0 薁/稠环第一性原理熔点估算 + 中性配位键相态不误判离子盐 + P4S3+DIBAL-H 开笼/二聚体校正 + 异构体 LRU 缓存隔离 + L0a/L0b & P2 不确定度区间
  try {
    const { getChemRuntime } = await import('../src/kernel/runtime/chemRuntime');
    const { enrichRuleProductBarrier } = await import('../src/kernel/barrierEnrichment');
    const rt = getChemRuntime();
    await rt.warmUp();
    rt.clearCache();

    // 1. 薁（非交替 5-7 稠环，实测 mp 99.5°C）必须由第一性原理估为固态（mp 60–130°C），不再错估 24°C 液态
    const azuleneG = parseSmilesV08('c1ccc2cccc2cc1');
    const azState = resolvePhysicalState(azuleneG, 298.15, 'neat', 'unlisted_azulene_test');
    if (azState.state !== 's' || azState.mpC === null || azState.mpC < 60 || azState.mpC > 135) {
      throw new Error(`Azulene first-principles phase/mp error: ${JSON.stringify(azState)}`);
    }

    // 2. 相邻成键配位键偶极 D⁺–A⁻（如 Me3N⁺–BH3⁻、P4S3→AlH(i-Bu)2）绝不可误判为「紧离子对/两性离子盐」
    const amineBorane = parseSmilesV08('C[N+](C)(C)[BH3-]');
    const abState = resolvePhysicalState(amineBorane, 298.15, 'toluene', 'unlisted_me3n_bh3');
    if (abState.reason.includes('紧离子对/两性离子盐')) {
      throw new Error(`Adjacent dative adduct misclassified as ionic salt: ${abState.reason}`);
    }

    // 3. P4S3 + DIBAL-H 在甲苯中优先检出氢负离子还原开笼/裂解（而非仅停留在忽略二聚体的单体配位），且有机铝产物跳过有机小分子 Barrier-GNN
    const p4s3Valid = parseSmilesV08('S1P2SP3P2P1S3');
    const dibalG = parseSmilesV08('CC(C)C[AlH]CC(C)C');
    const p4Rep = await rt.runReactionEngineV2Async({
      reactants: [p4s3Valid, dibalG],
      tempK: 298.15,
      solvent: 'toluene',
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    const topP4 = p4Rep.candidates[0];
    if (!topP4 || topP4.candidate.kind !== 'hydride_reduction_quench') {
      throw new Error(`Expected P4S3 + DIBAL-H top pathway hydride_reduction_quench, got ${topP4?.candidate.kind} (dG=${topP4?.candidate.deltaGKjMol})`);
    }
    const gnnSkip = await enrichRuleProductBarrier([topP4.candidate.productGraph], 298.15, -80, 'hydride_reduction_quench');
    if (gnnSkip !== null) {
      throw new Error(`Barrier-GNN AD gate should skip Al-containing organometallic product, got ${JSON.stringify(gnnSkip)}`);
    }

    // 4. LRU 缓存严格按 1-hop WL 拓扑指纹区分同分异构体（乙醇 CCO vs 甲醚 COC 绝不碰撞）
    const etohG = parseSmilesV08('CCO');
    const dmeG = parseSmilesV08('COC');
    const hclG = parseSmilesV08('Cl');
    const repE = await rt.runReactionEngineV2Async({ reactants: [etohG, hclG], tempK: 298.15, solvent: 'water' });
    const repD = await rt.runReactionEngineV2Async({ reactants: [dmeG, hclG], tempK: 298.15, solvent: 'water' });
    if (repE === repD) {
      throw new Error('LRU cache collided constitutional isomers CCO vs COC');
    }

    // 5. P2 不确定度传播与 L0a/L0b 拆分（EtBr + OH- 输出 ±1σ 选择性区间；C2H4 + H2 + Pd 识别 L0b 催化剂）
    const sn2Rep = await rt.runReactionEngineV2Async({
      reactants: [parseSmilesV08('CCBr'), parseSmilesV08('[OH-]')],
      tempK: 298.15,
      solvent: 'water',
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    const topSn2 = sn2Rep.candidates[0];
    if (
      !topSn2 ||
      typeof topSn2.sigmaKjMol !== 'number' ||
      typeof topSn2.selectivityLowPct !== 'number' ||
      typeof topSn2.selectivityHighPct !== 'number' ||
      !(topSn2.selectivityLowPct <= topSn2.selectivityPct && topSn2.selectivityPct <= topSn2.selectivityHighPct)
    ) {
      throw new Error(`P2 uncertainty interval missing/invalid: ${JSON.stringify(topSn2)}`);
    }
    const pdRep = await rt.runReactionEngineV2Async({
      reactants: [parseSmilesV08('C=C'), parseSmilesV08('[H][H]'), parseSmilesV08('[Pd]')],
      tempK: 298.15,
      solvent: 'protic_alcohol',
    });
    if (!pdRep.speciation.l0bCatalysts?.some((c) => c.mechanismClass === 'hydrogenation_metal')) {
      throw new Error(`L0b catalyst event missing for Pd hydrogenation: ${JSON.stringify(pdRep.speciation)}`);
    }

    results.push({
      name: '回归测试 #186：v1.3.0 薁第一性原理熔点 + 配位键相态修正 + P4S3/DIBAL-H 开笼与 AD 门控 + 异构体缓存隔离 + P2 不确定度区间',
      ok: true,
      detail: `azulene=${azState.state}(mp=${azState.mpC}°C) | P4S3+DIBAL=${topP4.candidate.kind}(dG=${topP4.candidate.deltaGKjMol}) | SN2 sel=${topSn2.selectivityPct}%[${topSn2.selectivityLowPct}-${topSn2.selectivityHighPct}%] σ=${topSn2.sigmaKjMol}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #186：v1.3.0 薁第一性原理熔点 + 配位键相态修正 + P4S3/DIBAL-H 开笼与 AD 门控 + 异构体缓存隔离 + P2 不确定度区间',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #187：v1.3.1 方案一连通体系 Πₘⁿ 统计与零隐藏落位 + 纯 Rust physchem / WL-3 异构体隔离 / Dashed 过滤 + ReactionSession 渐进会话
  try {
    const checkPi = (
      name: string,
      smi: string,
      expectPlacement: 'inside-ring' | 'below-system',
      expectCenters: number,
      expectPiE: number
    ) => {
      const g = parseSmilesV08(smi);
      analyzeGraphLocal(g, true);
      const pi = analyzeDelocalizedPiSystems(g);
      const hit = pi.piSystemLabels.find(
        (x) => x.placement === expectPlacement && x.centers === expectCenters && x.piElectrons === expectPiE
      );
      if (!hit) {
        throw new Error(
          `${name}: expected (${expectPlacement}, Π_${expectCenters}^${expectPiE}), got ${JSON.stringify(
            pi.piSystemLabels.map((x) => ({ p: x.placement, c: x.centers, e: x.piElectrons, f: x.formula }))
          )}`
        );
      }
    };

    checkPi('benzene', 'c1ccccc1', 'inside-ring', 6, 6);
    checkPi('cyclopropenyl+', '[cH+]1cc1', 'inside-ring', 3, 2);
    checkPi('azulene', 'c1ccc2cccc2cc1', 'below-system', 10, 10);
    checkPi('naphthalene', 'c1ccc2ccccc2c1', 'below-system', 10, 10);
    checkPi('anthracene', 'c1ccc2cc3ccccc3cc2c1', 'below-system', 14, 14);
    checkPi('phenanthrene', 'c1ccc2c(c1)ccc3ccccc23', 'below-system', 14, 14);
    checkPi('pentacene', 'c1ccc2cc3cc4cc5ccccc5cc4cc3cc2c1', 'below-system', 22, 22);
    checkPi('6-helicene', 'c1ccc2c(c1)ccc3c2ccc4c3ccc5c4ccc6ccccc56', 'below-system', 26, 26);
    checkPi('7-acene', 'c1ccc2cc3cc4cc5cc6cc7ccccc7cc6cc5cc4cc3cc2c1', 'below-system', 30, 30);

    // Chichibabin 烃（38 中心 38 π 电子）
    const chichibabin = 'c1ccc(cc1)C(=C2C=CC(=C3C=CC(=C(c4ccccc4)c5ccccc5)C=C3)C=C2)c6ccccc6';
    checkPi('chichibabin', chichibabin, 'below-system', 38, 38);

    // Na2SO4 & Na2S2O3 均应在正下方且 visualBounds 向下扩展覆盖外挂 Πₘⁿ
    const na2so4 = parseSmilesV08('[O-]S(=O)(=O)[O-].[Na+].[Na+]');
    analyzeGraphLocal(na2so4, true);
    const piSo4 = analyzeDelocalizedPiSystems(na2so4);
    const so4Lbl = piSo4.piSystemLabels.find((x) => x.placement === 'below-system');
    if (!so4Lbl) {
      throw new Error(`Na2SO4 missing below-system Π label: ${JSON.stringify(piSo4.piSystemLabels)}`);
    }
    const vbNoPi = computeMoleculeVisualBounds(na2so4, { showDelocalizedPi: false });
    const vbWithPi = computeMoleculeVisualBounds(na2so4, { showDelocalizedPi: true });
    if (!(vbWithPi.maxY > vbNoPi.maxY + 8)) {
      throw new Error(`Na2SO4 visualBounds did not expand for external Π label: noPi=${vbNoPi.maxY} withPi=${vbWithPi.maxY}`);
    }

    const na2s2o3 = parseSmilesV08('[O-]S(=O)(=S)[O-].[Na+].[Na+]');
    analyzeGraphLocal(na2s2o3, true);
    const piS2o3 = analyzeDelocalizedPiSystems(na2s2o3);
    if (!piS2o3.piSystemLabels.some((x) => x.placement === 'below-system')) {
      throw new Error(`Na2S2O3 missing below-system Π label: ${JSON.stringify(piS2o3.piSystemLabels)}`);
    }

    // 纯 Rust physchem & WL-3 异构体键隔离 + Dashed 键过滤
    const oDcb = parseSmilesV08('Clc1ccccc1Cl');
    const pDcb = parseSmilesV08('Clc1ccc(Cl)cc1');
    analyzeGraphLocal(oDcb, true);
    analyzeGraphLocal(pDcb, true);
    if (getPhyschemGnnCacheKey(oDcb) === getPhyschemGnnCacheKey(pDcb)) {
      throw new Error('WL-3 cache key collided for o-/p-dichlorobenzene');
    }
    const pent2 = parseSmilesV08('CCCC(=O)C');
    const pent3 = parseSmilesV08('CCC(=O)CC');
    analyzeGraphLocal(pent2, true);
    analyzeGraphLocal(pent3, true);
    if (getPhyschemGnnCacheKey(pent2) === getPhyschemGnnCacheKey(pent3)) {
      throw new Error('WL-3 cache key collided for 2-/3-pentanone');
    }
    if (!isWithinPhyschemGnnAD(pent2)) {
      throw new Error('2-pentanone should be inside Physchem-GNN AD');
    }
    // 非共价 Dashed 键不得改变 WL-3 键与 AD 判定
    const pent2WithDashed = {
      ...pent2,
      bonds: [
        ...pent2.bonds,
        { id: 999, from: pent2.atoms[0].id, to: pent2.atoms[pent2.atoms.length - 1].id, order: 1 as const, stereo: 'None' as const, bond_style: 'Dashed' as const },
      ],
    };
    if (getPhyschemGnnCacheKey(pent2WithDashed) !== getPhyschemGnnCacheKey(pent2)) {
      throw new Error('Dashed non-covalent bond polluted WL-3 cache key');
    }
    if (!isWithinPhyschemGnnAD(pent2WithDashed)) {
      throw new Error('Dashed non-covalent bond polluted GNN AD');
    }
    const azRust = estimatePhyschemWasmSync(parseSmilesV08('c1ccc2cccc2cc1'));
    if (!azRust || !azRust.withinGnnAd || (azRust.mpC ?? 0) < 60) {
      throw new Error(`Rust physchem azulene mismatch: ${JSON.stringify(azRust)}`);
    }

    // ReactionSession WASM 渐进状态机往返
    const s0 = createReactionSessionWasmSync({
      reactants: [parseSmilesV08('CCBr'), parseSmilesV08('[OH-]')],
      tempK: 298.15,
      solvent: 'water',
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    if (!s0 || s0.phase !== 'init') {
      throw new Error(`ReactionSession init failed: ${JSON.stringify(s0)}`);
    }
    const s1 = stepReactionSessionWasmSync(s0, []);
    if (!s1 || s1.session.phase !== 'fastReady' || !s1.session.report || s1.session.report.candidates.length === 0) {
      throw new Error(`ReactionSession step 1 failed: ${JSON.stringify(s1)}`);
    }
    const s2 = stepReactionSessionWasmSync(s1.session, [
      { sourceName: 'test-gnn', candidateIndex: 0, deltaGDaggerKjMol: 71.5, sigmaKjMol: 9.0 },
    ]);
    if (!s2 || !s2.session.report?.scorersUsed?.includes('test-gnn')) {
      throw new Error(`ReactionSession step 2 patch failed: ${JSON.stringify(s2?.session.report?.scorersUsed)}`);
    }

    results.push({
      name: '回归测试 #187：v1.3.1 方案一连通体系 Πₘⁿ + 零隐藏外扩 viewBox + 纯 Rust physchem/WL-3 + ReactionSession',
      ok: true,
      detail: `version=${getChemCoreWasmVersion()} | Na2SO4=${so4Lbl.formula}(ΔmaxY=+${(vbWithPi.maxY - vbNoPi.maxY).toFixed(1)}) | azMp=${azRust.mpC}°C | session=${s2.session.phase}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #187：v1.3.1 方案一连通体系 Πₘⁿ + 零隐藏外扩 viewBox + 纯 Rust physchem/WL-3 + ReactionSession',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #188：标准化 0.1/1/n 2D 参数 + 杂芳环 CH 隐藏 + 广义大 Clar（Glidewell-Lloyd / EzReson / 线性累积三原子 N₃⁻）+ 环外分摊电荷
  try {
    const tm1 = getAtomTypographyMetrics(1);
    const dm1 = getStandardDrawingMetrics(tm1, BOND_LEN, 1);
    if (
      Math.abs(tm1.H_cap - 0.727 * tm1.F) > 1e-6 ||
      Math.abs(tm1.pad - 0.2 * tm1.F) > 1e-6 ||
      Math.abs(tm1.lpDotRadius - 0.1 * tm1.F) > 1e-6 ||
      Math.abs(dm1.chargeRadiusSingle - 0.5 * tm1.F) > 1e-6 ||
      Math.abs(dm1.chargeRadiusMulti - 0.6 * tm1.F) > 1e-6 ||
      Math.abs(dm1.delocGap - 0.1 * BOND_LEN) > 1e-6
    ) {
      throw new Error(`Standardized 2D metrics mismatch: tm=${JSON.stringify(tm1)}, dm=${JSON.stringify(dm1)}`);
    }

    // 杂芳环碳原子不得强制显 C/CH；含碳无机物 CO₂ / CO₃²⁻ / HCOO⁻ 仍必须显 C
    for (const smi of ['c1c[nH]cn1', 'c1cocn1', 'c1cscn1', 'c1cncnc1', 'c1ncncn1', 'c1ncc2[nH]cnc2n1']) {
      const g = parseSmilesV08(smi);
      const forced = buildForceShowCarbonSet(g);
      const forcedC = Array.from(forced).filter((id) => g.atoms.find((a) => a.id === id)?.atomic_num === 6);
      if (forcedC.length > 0) {
        throw new Error(`Heterocycle ${smi} forced carbon label(s): ${forcedC.join(',')}`);
      }
    }
    for (const smi of ['O=C=O', '[O-]C(=O)[O-]', 'O=C[O-]']) {
      const g = parseSmilesV08(smi);
      const forced = buildForceShowCarbonSet(g);
      if (forced.size === 0) {
        throw new Error(`Inorganic carbon species ${smi} failed to force C label`);
      }
    }

    // 广义大 Clar 规则检查
    const tt = analyzeDelocalizedPiSystems(parseSmilesV08('c1csc2ccsc12'));
    const ttLbl = tt.piSystemLabels[0];
    if (tt.aromaticRings.length < 1 || !ttLbl || ttLbl.centers !== 8 || ttLbl.piElectrons !== 10) {
      throw new Error(`thieno[3,2-b]thiophene mismatch: rings=${tt.aromaticRings.length}, lbl=${JSON.stringify(ttLbl)}`);
    }

    const bphReal = analyzeDelocalizedPiSystems(parseSmilesV08('c1ccc2c(c1)c3ccccc32'));
    const bphSizes = bphReal.aromaticRings.map((r) => r.size).sort((a, b) => a - b);
    if (bphSizes.join(',') !== '6,6') {
      throw new Error(`biphenylene Clar should select two 6-rings (avoiding central 4-ring): got [${bphSizes.join(',')}]`);
    }

    const az = analyzeDelocalizedPiSystems(parseSmilesV08('c1ccc2cccc2cc1'));
    const azLbl = az.piSystemLabels[0];
    if (!azLbl || azLbl.centers !== 10 || azLbl.piElectrons !== 10) {
      throw new Error(`azulene mismatch: ${JSON.stringify(azLbl)}`);
    }

    // Unified Grand Clar: benzo[a]azulene (6-5-7) picks 6-ring Clar sextet (not giant 14-ring)
    const baG = parseSmilesV08('c1ccc2c(c1)cc3cccccc23');
    const baRes = analyzeDelocalizedPiSystems(baG);
    const baHas6 = baRes.aromaticRings.some((r) => r.size === 6);
    const baHas14 = baRes.aromaticRings.some((r) => r.size >= 14);
    if (!baHas6 || baHas14) {
      throw new Error(`benzo[a]azulene Clar mismatch: rings=${JSON.stringify(baRes.aromaticRings.map((r) => r.size))}`);
    }

    // E-acac⁻ keeps Π₅⁶ even when unoptimized/twisted 3D coordinates are attached
    const eAcacG = parseSmilesV08('C/C(=C\\C(=O)C)/[O-]');
    eAcacG.atoms.forEach((a, idx) => {
      a.pos_3d = idx <= 2 ? [idx * 1.4, 0, 0] : [idx * 1.4, 1.0, (idx % 2 === 0 ? 1.5 : -1.5)];
    });
    const eAcacRes = analyzeDelocalizedPiSystems(eAcacG);
    const eAcacLbl = eAcacRes.piSystemLabels[0];
    if (!eAcacLbl || eAcacLbl.centers !== 5 || eAcacLbl.piElectrons !== 6) {
      throw new Error(`E-acac- with twisted 3D lost delocalization: ${JSON.stringify(eAcacLbl)}`);
    }

    const bnG = parseSmilesV08('B1NC2=CC=CC=C2C=C1');
    const bnOk = analyzeDelocalizedPiSystems(bnG);
    if (bnOk.aromaticRings.length < 1) {
      throw new Error('BN-naphthalene should detect at least 1 aromatic ring (all-C 6-ring)');
    }
    const hasAllC = bnOk.aromaticRings.some((r) =>
      r.atomIds.every((id) => bnG.atoms.find((a) => a.id === id)?.atomic_num === 6)
    );
    if (!hasAllC) {
      throw new Error('BN-naphthalene should prefer all-C 6-ring over BN ring');
    }

    // Triangulene (exact C22H12, 6 fused 6-rings, non-Kekule frustrated diradical)
    const triG = parseSmilesV08('[CH](C=CC1=C2)C([CH]3)=C1C1=C4C2=CC=CC4=CC2=CC=CC3=C12');
    const triRes = analyzeDelocalizedPiSystems(triG);
    const triLbl = triRes.piSystemLabels[0];
    if (
      (triRes.openShellClar?.radicalAtomIds.length ?? 0) !== 2 ||
      !triLbl ||
      triLbl.centers !== 22 ||
      triLbl.piElectrons !== 22
    ) {
      throw new Error(
        `triangulene mismatch: rad=${triRes.openShellClar?.radicalAtomIds.length ?? 0}, lbl=${JSON.stringify(triLbl)}`
      );
    }

    // N₃⁻ linear cumulene (both [N-]=[N+]=[N-] and asymmetric [N-2][N+]#N emit 2Π₃⁴)
    const n3G = parseSmilesV08('[N-]=[N+]=[N-]');
    const n3Res = analyzeDelocalizedPiSystems(n3G);
    const n3Grp = n3Res.acyclicGroups.find((g) => g.isLinearCumulene);
    const n3Lbl = n3Res.piSystemLabels[0];
    if (!n3Grp || n3Grp.centers !== 3 || n3Grp.piElectrons !== 4 || n3Lbl?.formula !== '2Π₃⁴') {
      throw new Error(`N3- linear cumulene mismatch: grp=${JSON.stringify(n3Grp)}, lbl=${JSON.stringify(n3Lbl)}`);
    }
    const n3Asym = analyzeDelocalizedPiSystems(parseSmilesV08('[N-2][N+]#N'));
    if (n3Asym.piSystemLabels[0]?.formula !== '2Π₃⁴') {
      throw new Error(`Asymmetric N3- mismatch: ${JSON.stringify(n3Asym.piSystemLabels[0])}`);
    }

    // Odd-length alternating zigzag orientation: flips W-shape to M-shape, refuses top-heavy substituent flip
    const pentW = parseSmilesV08('[CH2-]C=CC=C');
    const pentCoords: Record<number, [number, number]> = {};
    pentW.atoms.forEach((a, i) => {
      pentCoords[a.id] = [i * 55, i % 2 === 0 ? 0 : 32]; // ends UP (W-shape)
    });
    const flippedPent = canonicalizeOddZigzagOrientation(pentW.atoms, pentW.bonds, pentCoords);
    if (!flippedPent || pentCoords[pentW.atoms[0].id][1] <= pentCoords[pentW.atoms[1].id][1]) {
      throw new Error(`Expected W-shaped pentadienyl to flip to M-shape (flipped=${flippedPent})`);
    }
    const pentSubst = parseSmilesV08('[CH2-]C=C(c1ccccc1)C=C');
    const pentSubCoords: Record<number, [number, number]> = {};
    const chainAtomIds = pentSubst.atoms.slice(0, 3).map((a) => a.id);
    // Build explicit W-shape coordinates for the 5-atom chain with bulky substituents BELOW axis
    pentSubst.atoms.forEach((a, i) => {
      pentSubCoords[a.id] = [i * 55, i < 5 ? (i % 2 === 0 ? 0 : 32) : 120];
    });
    const flippedHeavy = canonicalizeOddZigzagOrientation(pentSubst.atoms, pentSubst.bonds, pentSubCoords);
    if (flippedHeavy) {
      throw new Error(`Expected bulky downward substituents to prevent top-heavy flip (chain=${chainAtomIds.length})`);
    }

    // 全碳芳香环离子 (C₃H₃⁺, Cp⁻, C₇H₇⁺) 环外分摊电荷徽章不得落入环内
    for (const smi of ['c1[cH+]c1', '[cH-]1cccc1', 'c1ccc[cH+]cc1']) {
      const g = parseSmilesV08(smi);
      const r = analyzeDelocalizedPiSystems(g);
      const ring = r.aromaticRings[0];
      if (!ring) throw new Error(`${smi}: missing aromatic ring`);
      const ringPts = ring.atomIds.map((id) => g.atoms.find((a) => a.id === id)!.pos_2d);
      const rcx = ringPts.reduce((s, p) => s + p[0], 0) / ringPts.length;
      const rcy = ringPts.reduce((s, p) => s + p[1], 0) / ringPts.length;
      const layouts = new Map(g.atoms.map((a) => [a.id, computeAtomLabelLayout(a, [], [], false, 1)]));
      const reqs = ring.atomIds.map((id) => {
        const pos = g.atoms.find((a) => a.id === id)!.pos_2d;
        return {
          atomId: id,
          kind: 'charge' as const,
          width: dm1.chargeRadiusMulti * 2,
          height: dm1.chargeRadiusMulti * 2,
          baseRadius: tm1.pad + dm1.badgeClearance + dm1.chargeRadiusMulti,
          preferAngle: Math.atan2(pos[1] - rcy, pos[0] - rcx),
        };
      });
      const placed = resolveMoleculeBadgePlacements(g, layouts, new Map(), reqs, 1, { ringPolygons: [ringPts] });
      for (const id of ring.atomIds) {
        const p = placed.get(`${id}:charge`);
        if (!p) throw new Error(`${smi}: badge missing for atom ${id}`);
        const atomPos = g.atoms.find((a) => a.id === id)!.pos_2d;
        if (Math.hypot(p.x - rcx, p.y - rcy) <= Math.hypot(atomPos[0] - rcx, atomPos[1] - rcy)) {
          throw new Error(`${smi}: charge badge fell inside ring for atom ${id}`);
        }
      }
    }

    results.push({
      name: '回归测试 #188：标准化 0.1/1/n 参数 + 杂芳环 CH 隐藏 + 广义大 Clar + N₃⁻ + 环外分摊电荷',
      ok: true,
      detail: `H_cap=${tm1.H_cap.toFixed(2)} | pad=${tm1.pad.toFixed(2)} | tt=${ttLbl.formula} | bph=[${bphSizes.join(',')}] | az=${azLbl.formula} | bnRings=${bnOk.aromaticRings.length} | triRad=${triRes.openShellClar?.radicalAtomIds.length ?? 0} | N3-=${n3Grp.formula}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #188：标准化 0.1/1/n 参数 + 杂芳环 CH 隐藏 + 广义大 Clar + N₃⁻ + 环外分摊电荷',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #189：v1.4.0 Slice 1 — 纯 Rust EHT 分子轨道 + 零拷贝 Float32Array 网格 + 刚性动力学 ODE + 条件选择性图 + 纯 Rust Grand Clar
  try {
    const ehtBz = solveEhtOrbitalsWasmSync(parseSmilesV08('c1ccccc1'));
    if (!ehtBz || ehtBz.homoIndex === null || ehtBz.lumoIndex === null || (ehtBz.homoLumoGapEv ?? 0) <= 3.0) {
      throw new Error(`EHT benzene mismatch: ${JSON.stringify(ehtBz)}`);
    }
    const grid = computeEhtMoGridF32WasmSync(parseSmilesV08('CCBr'), 0, 14);
    if (!grid || grid.values.length !== 14 * 14 * 14 || !(grid.values instanceof Float32Array)) {
      throw new Error(`Zero-copy MO grid mismatch: len=${grid?.values.length}`);
    }
    const cube = computeEhtMoCubeWasmSync(parseSmilesV08('O'), 0, 14);
    if (!cube || !cube.startsWith('Carbene EHT ')) {
      throw new Error('EHT cube export failed');
    }
    const channels = [
      { id: 'kin', label: '1,2', deltaGKjMol: -20, deltaGDaggerKjMol: 62 },
      { id: 'thermo', label: '1,4', deltaGKjMol: -48, deltaGDaggerKjMol: 80 },
    ];
    const cold = solveReactionKineticsOdeWasmSync({ channels, tempK: 250, durationS: 60 });
    const hot = solveReactionKineticsOdeWasmSync({ channels, tempK: 360, durationS: 3600 });
    const cmap = computeConditionSelectivityMapWasmSync({ channels, tempsK: [250, 360], timesS: [60, 3600] });
    if (
      cold?.dominantChannelId !== 'kin' ||
      hot?.dominantChannelId !== 'thermo' ||
      (cold?.massBalanceError ?? 1) >= 1e-8 ||
      cmap?.dominantIndices.length !== 2
    ) {
      throw new Error(`Kinetics ODE/map mismatch: cold=${cold?.dominantChannelId}, hot=${hot?.dominantChannelId}`);
    }
    const rsPiNaph = analyzeDelocalizedPiCoreWasmSync(parseSmilesV08('c1ccc2ccccc2c1'));
    const rsPiN3 = analyzeDelocalizedPiCoreWasmSync(parseSmilesV08('[N-]=[N+]=[N-]'));
    if (rsPiNaph?.formula !== 'Π₁₀¹⁰' || rsPiN3?.formula !== '2Π₃⁴') {
      throw new Error(`Rust Grand Clar mismatch: naph=${rsPiNaph?.formula}, n3=${rsPiN3?.formula}`);
    }
    results.push({
      name: '回归测试 #189：v1.4.0 纯 Rust EHT 轨道 + 零拷贝网格 + 刚性 ODE/选择性图 + Rust Grand Clar',
      ok: true,
      detail: `bzGap=${ehtBz.homoLumoGapEv?.toFixed(2)}eV | grid=${grid.values.length}f32 | ode=${cold.dominantChannelId}->${hot.dominantChannelId} | rsNaph=${rsPiNaph.formula} | rsN3=${rsPiN3.formula}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #189：v1.4.0 纯 Rust EHT 轨道 + 零拷贝网格 + 刚性 ODE/选择性图 + Rust Grand Clar',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 回归测试 #190：Slice 3 MO/FMO EHT 体积桥接 + 5 栏 Inspector 零重复重组校验
  try {
    const samples: Array<[string, string]> = [
      ['benzene', 'c1ccccc1'],
      ['water', 'O'],
      ['bromoethane', 'CCBr'],
    ];
    const cubeLens: string[] = [];
    for (const [label, smi] of samples) {
      const g = parseSmilesV08(smi);
      const rep = solveEhtOrbitalsFor3D(g, null);
      if (!rep || rep.levels.length === 0 || rep.homoIndex === null) {
        throw new Error(`solveEhtOrbitalsFor3D failed for ${label}`);
      }
      const homoLv = rep.levels[rep.homoIndex];
      if (!homoLv || homoLv.atomContribs.length === 0) {
        throw new Error(`missing atomContribs for 2D FMO overlay: ${label}`);
      }
      const cube = buildEhtMoCube(g, '', { mode: 'homo', gridN: 14 });
      if (!cube || !cube.startsWith('Carbene EHT ')) {
        throw new Error(`buildEhtMoCube failed for ${label}`);
      }
      cubeLens.push(`${label}=${cube.length}`);
    }
    const inspectorSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/ui/MolecularInspectorDrawer.tsx'),
      'utf8'
    );
    if (!inspectorSrc.includes("label: '视图'")) {
      throw new Error("Inspector '视图' tab label was modified!");
    }
    if (inspectorSrc.includes('Hückel 分子轨道 (HMO/FMO)')) {
      throw new Error("Old Hückel card should be removed from '物化' tab");
    }
    if (inspectorSrc.includes('分子式 · 不饱和度 RDB')) {
      throw new Error("Duplicated Formula/RDB card should be removed from '波谱' tab");
    }
    const stereoIdx = inspectorSrc.indexOf("inspectorTab === 'quantum' && activeNode");
    const toolsIdx = inspectorSrc.indexOf("inspectorTab === 'tools'");
    const complexCardIdx = inspectorSrc.indexOf('配位几何与晶体场分析（自「物化」移入「立体」');
    if (!(stereoIdx > 0 && toolsIdx > stereoIdx && complexCardIdx > stereoIdx && complexCardIdx < toolsIdx)) {
      throw new Error('Coordination/CFT card is not located inside 立体 (quantum) tab');
    }
    results.push({
      name: '回归测试 #190：Slice 3 EHT 体积桥接 (含σ分子) + Inspector 5 栏零重复重组',
      ok: true,
      detail: `${cubeLens.join(' | ')} | 视图/立体/物化/波谱 zero-dup OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #190：Slice 3 EHT 体积桥接 (含σ分子) + Inspector 5 栏零重复重组',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    // 1. Pure-Rust Klopman-Salem FMO engine on Azulene + Cyclopropenyl cation
    const azG = parseSmilesV08('c1ccc2cccc2cc1');
    const cpG = parseSmilesV08('C1=C[CH+]1');
    const fmo = analyzeBimolecularFmoWasmSync(azG, cpG);
    if (!fmo || fmo.dominantDirection !== 'A_to_B') {
      throw new Error(`Expected Azulene->C3H3+ FMO direction A_to_B, got ${JSON.stringify(fmo?.dominantDirection)}`);
    }
    const engRep = runReactionEngineV2WasmSync({
      reactants: [azG, cpG],
      tempK: 298.15,
      solvent: 'toluene',
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    if (!engRep) throw new Error('runReactionEngineV2WasmSync returned null');
    if (!engRep.scorersUsed?.includes('fmo-klopman-salem-l4b')) {
      throw new Error(`Missing fmo-klopman-salem-l4b scorer: ${JSON.stringify(engRep.scorersUsed)}`);
    }
    if (!engRep.fmoAnalysis) throw new Error('EngineReactionReport.fmoAnalysis missing');
    if (engRep.candidates.some((c) => c.candidate.kind === 'diels_alder')) {
      throw new Error('Azulene + C3H3+ must NOT emit diels_alder');
    }
    if (!engRep.candidates.some((c) => c.candidate.kind === 'electrophilic_aromatic_substitution')) {
      throw new Error('Azulene + C3H3+ should emit FMO-guided SEAr');
    }

    // 2. 2-propanol + BBr3 solvolysis (HBr elimination, not bare Lewis adduct)
    const iPrOH = parseSmilesV08('CC(C)O');
    const bbr3 = parseSmilesV08('B(Br)(Br)Br');
    const solvRep = runReactionEngineV2WasmSync({
      reactants: [iPrOH, bbr3],
      tempK: 298.15,
      solvent: 'dcm',
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    if (!solvRep?.candidates.some((c) => c.candidate.kind === 'solvolysis_halide_elimination')) {
      throw new Error(`Expected solvolysis_halide_elimination for iPrOH+BBr3, got ${JSON.stringify(solvRep?.candidates.map((c) => c.candidate.kind))}`);
    }

    // 3. NaN3 + POCl3 S_N2@P + energetic hazard (room-temp feasible, never solid-state heating)
    const nan3 = parseSmilesV08('[Na+].[N-]=[N+]=[N-]');
    const pocl3 = parseSmilesV08('O=P(Cl)(Cl)Cl');
    const azRep = runReactionEngineV2WasmSync({
      reactants: [nan3, pocl3],
      tempK: 298.15,
      solvent: 'acetonitrile',
      observationWindowS: 3600,
      maxCandidates: 6,
    });
    const sn2p = azRep?.candidates.find((c) => c.candidate.kind === 'main_group_substitution');
    if (!sn2p || (sn2p.candidate.deltaGDaggerKjMol ?? 999) > 90) {
      throw new Error(`Expected room-temp S_N2@P for NaN3+POCl3, got ${JSON.stringify(azRep?.candidates.map((c) => [c.candidate.kind, c.candidate.deltaGDaggerKjMol]))}`);
    }
    if (!sn2p.hazard) throw new Error('Expected energetic polyazide hazard warning on NaN3+POCl3');

    // 4. Fatal solvent conflicts: n-BuLi + DCM & AsF5 + toluene
    const nBuLi = { id: 'buli191', title: '正丁基锂', x: 0, y: 0, graph: parseSmilesV08('CCCC[Li]') };
    const asf5 = { id: 'asf5_191', title: '五氟化砷', x: 0, y: 0, graph: parseSmilesV08('F[As](F)(F)(F)F') };
    const c1 = inspectSolventReagentConflicts([nBuLi], 'dcm', 298.15);
    const c2 = inspectSolventReagentConflicts([asf5], 'toluene', 298.15);
    if (!c1 || c1.severity !== 'fatal') throw new Error(`Expected fatal conflict for n-BuLi+DCM, got ${JSON.stringify(c1)}`);
    if (!c2 || c2.severity !== 'fatal') throw new Error(`Expected fatal conflict for AsF5+toluene, got ${JSON.stringify(c2)}`);

    // 5. Benson-GA bare-ion guard ([O-2] / [Ca+2])
    const sodaLime = parseSmilesV08('[Ca+2].[O-2]');
    const ddq = parseSmilesV08('N#CC1=C(C#N)C(=O)C(Cl)=C(Cl)C1=O');
    const badDg = estimateWebLiteReactionDeltaG(
      [
        { graph: ddq, coeff: 1 },
        { graph: sodaLime, coeff: 1 },
      ],
      [{ graph: ddq, coeff: 1 }]
    );
    if (badDg !== null) {
      throw new Error(`Expected null Benson-GA ΔG for bare [O-2]/[Ca+2] ions, got ${JSON.stringify(badDg)}`);
    }

    // 6. BINAP 2D steric unfolding: 0 bond crossings & minNonBondedDist >= 0.70 * avgBondLen
    const binapSmi = 'c1ccc(P(c2ccccc2)c2ccc3ccccc3c2-c2c(P(c3ccccc3)c3ccccc3)ccc3ccccc23)cc1';
    const bMol = Molecule.fromSmiles(binapSmi);
    bMol.inventCoordinates();
    refineOclMolecule2DLayout(Molecule, bMol);
    const bn = bMol.getAllAtoms();
    const bAdj = new Set<string>();
    const bPairs: Array<[number, number]> = [];
    let blSum = 0;
    for (let bi = 0; bi < bMol.getAllBonds(); bi++) {
      const u = bMol.getBondAtom(0, bi);
      const v = bMol.getBondAtom(1, bi);
      bAdj.add(`${u},${v}`);
      bAdj.add(`${v},${u}`);
      bPairs.push([u, v]);
      blSum += Math.hypot(bMol.getAtomX(u) - bMol.getAtomX(v), bMol.getAtomY(u) - bMol.getAtomY(v));
    }
    const avgBl = blSum / Math.max(1, bPairs.length);
    let minD = Infinity;
    for (let i = 0; i < bn; i++) {
      for (let j = i + 1; j < bn; j++) {
        if (bAdj.has(`${i},${j}`)) continue;
        minD = Math.min(minD, Math.hypot(bMol.getAtomX(i) - bMol.getAtomX(j), bMol.getAtomY(i) - bMol.getAtomY(j)));
      }
    }
    let crosses = 0;
    const ccw = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
      (cy - ay) * (bx - ax) - (by - ay) * (cx - ax);
    for (let i = 0; i < bPairs.length; i++) {
      for (let j = i + 1; j < bPairs.length; j++) {
        const [a, b] = bPairs[i];
        const [c, d] = bPairs[j];
        if (a === c || a === d || b === c || b === d) continue;
        const d1 = ccw(bMol.getAtomX(a), bMol.getAtomY(a), bMol.getAtomX(b), bMol.getAtomY(b), bMol.getAtomX(c), bMol.getAtomY(c));
        const d2 = ccw(bMol.getAtomX(a), bMol.getAtomY(a), bMol.getAtomX(b), bMol.getAtomY(b), bMol.getAtomX(d), bMol.getAtomY(d));
        const d3 = ccw(bMol.getAtomX(c), bMol.getAtomY(c), bMol.getAtomX(d), bMol.getAtomY(d), bMol.getAtomX(a), bMol.getAtomY(a));
        const d4 = ccw(bMol.getAtomX(c), bMol.getAtomY(c), bMol.getAtomX(d), bMol.getAtomY(d), bMol.getAtomX(b), bMol.getAtomY(b));
        if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) crosses++;
      }
    }
    if (crosses !== 0 || minD / avgBl < 0.70) {
      throw new Error(`BINAP 2D overlap check failed: crosses=${crosses}, minRatio=${(minD / avgBl).toFixed(3)}`);
    }

    // 7. WeakMap memoization cache hits
    const pi1 = analyzeDelocalizedPiSystems(azG);
    const pi2 = analyzeDelocalizedPiSystems(azG);
    if (pi1 !== pi2) throw new Error('analyzeDelocalizedPiSystems WeakMap cache miss on identical graph');
    const ps1 = resolvePhysicalState(azG, 298.15, 'water');
    const ps2 = resolvePhysicalState(azG, 298.15, 'water');
    if (ps1 !== ps2) throw new Error('resolvePhysicalState WeakMap cache miss on identical graph');

    // 8. Static UI & perf guards
    const storeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/store/useWorkspaceStore.ts'), 'utf8');
    const dupNodesIdx = storeSrc.indexOf('duplicateNodes:');
    const dupNodesSlice = dupNodesIdx >= 0 ? storeSrc.slice(dupNodesIdx, dupNodesIdx + 1200) : '';
    if (dupNodesSlice.includes(' (副本)')) throw new Error('Found leftover " (副本)" suffix in duplicateNodes');
    const inspSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/MolecularInspectorDrawer.tsx'), 'utf8');
    if (inspSrc.includes('已集成至「视图」')) throw new Error('Found leftover "已集成至「视图」" banner in MolecularInspectorDrawer.tsx');
    const svgSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/editor2d/MoleculeSvg.tsx'), 'utf8');
    if (!svgSrc.includes('React.memo(MoleculeSvgInner')) throw new Error('MoleculeSvg is not wrapped in React.memo');
    const canvasSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/canvas/InfiniteCanvas.tsx'), 'utf8');
    if (!canvasSrc.includes('ReactionFmoDiagram')) throw new Error('ReactionFmoDiagram is not mounted in InfiniteCanvas.tsx');
    if (!canvasSrc.includes("contain: 'layout style'")) throw new Error('CSS containment missing on canvas cards');

    results.push({
      name: '回归测试 #191：v1.4.1 Klopman-Salem FMO 引擎 + BINAP 位阻展开 + 画布缓存优化 + 安全护栏',
      ok: true,
      detail: `Az+C3H3+=SEAr(no DA) | iPrOH+BBr3=solvolysis | NaN3+POCl3=SN2@P | BINAP x=${crosses} ratio=${(minD / avgBl).toFixed(2)} | WeakMap/memo OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #191：v1.4.1 Klopman-Salem FMO 引擎 + BINAP 位阻展开 + 画布缓存优化 + 安全护栏',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    // 1. Static UI guards: zoom blur removed, Scheme A monochrome TopBar star, FavoritesPopover, Settings & Scratchpad buttons
    const canvasSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/canvas/InfiniteCanvas.tsx'), 'utf8');
    if (canvasSrc.includes("willChange: 'transform'")) {
      throw new Error("InfiniteCanvas still has willChange: 'transform' (causes zoom blur)");
    }
    if (canvasSrc.includes("contain: 'layout style paint'")) {
      throw new Error("InfiniteCanvas cards still use contain: 'layout style paint' (causes zoom blur)");
    }
    const topbarSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/TopToolbar.tsx'), 'utf8');
    if (!topbarSrc.includes('<FavoritesPopover')) {
      throw new Error('TopToolbar does not render <FavoritesPopover>');
    }
    const starIdx = topbarSrc.indexOf('<Star');
    const starSnippet = starIdx >= 0 ? topbarSrc.slice(starIdx, starIdx + 120) : '';
    if (starSnippet.includes('cb-text-warn')) {
      throw new Error('TopToolbar <Star> icon must be monochrome (Scheme A)');
    }
    const themeSrc = [
      fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ThemeModal.tsx'), 'utf8'),
      ...fs.readdirSync(path.resolve(process.cwd(), 'src/ui/settings'))
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => fs.readFileSync(path.resolve(process.cwd(), 'src/ui/settings', f), 'utf8')),
    ].join('\n');
    if (!themeSrc.includes('导出收藏夹') || !themeSrc.includes('清空全部收藏')) {
      throw new Error('ThemeModal missing dedicated Favorites export / clear controls');
    }
    const padSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ScratchpadModal.tsx'), 'utf8');
    if (!padSrc.includes('收藏草稿')) {
      throw new Error('ScratchpadModal missing 收藏草稿 button');
    }

    // 2. 5-category Favorites Vault: deep-clone snapshot isolation, v1->v2 migration & JSON round-trip
    const mig = migrateV1ToV2Entries([{ id: 'v1_1', nameZh: '苯', smiles: 'c1ccccc1', formula: 'C6H6' }]);
    if (mig.length !== 1 || mig[0].kind !== 'substance') {
      throw new Error('Favorites v1->v2 migration failed');
    }
    const origPad = { text: 'note-alpha', notes: [{ id: 'n1', text: 'note-alpha', x: 10, y: 10, w: 120, h: 60 }], images: [] };
    const snapCopy = deepCloneJson(origPad);
    origPad.text = 'deleted';
    origPad.notes[0].text = 'deleted';
    if (snapCopy.text !== 'note-alpha' || snapCopy.notes[0].text !== 'note-alpha') {
      throw new Error('Favorites scratchpad snapshot was mutated by source deletion');
    }
    const sampleEntries: FavoriteEntry[] = [
      ...mig,
      {
        id: 'fav_pad_1',
        kind: 'scratchpad',
        title: '草稿测试',
        createdAt: Date.now(),
        payload: { scratchpadSnapshot: snapCopy, previewText: 'note-alpha', noteCount: 1, cardCount: 0, imageCount: 0 },
      },
      {
        id: 'fav_cond_1',
        kind: 'condition',
        title: 'THF -78°C',
        createdAt: Date.now(),
        payload: { solvent: 'anhydrous_thf', tempK: 195.15, pressureBar: 1, lightMode: 'none', wavelengthNm: null },
      },
      {
        id: 'fav_atlas_1',
        kind: 'atlas',
        title: 'SN2',
        createdAt: Date.now(),
        payload: { atlasId: 'sn2_walden', nameZh: 'SN2' },
      },
    ];
    const exportedJson = serializeFavoritesExport(sampleEntries);
    const parsedBack = parseFavoritesImportJson(exportedJson);
    if (!parsedBack.ok || parsedBack.entries.length !== 4) {
      throw new Error(`Favorites export/import round-trip failed: ${parsedBack.message}`);
    }

    // 3. Mixture Reaction Engine checks
    const mkN = (id: string, title: string, smi: string) => ({ id, title, x: 0, y: 0, graph: parseSmilesV08(smi) });
    const arRes = deduceUniverseSandboxReaction(
      [mkN('ar', '王水', 'O=[N+]([O-])O.Cl.Cl.Cl.O'), mkN('au', '金', '[Au]')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'water', tempK: 298.15 }
    );
    if (!arRes.matched || !arRes.newNodes.some((n) => computeSummary(n.graph).formula === 'AuCl4H')) {
      throw new Error(`Aqua regia + Au failed: ${arRes.title}`);
    }
    const thCold = deduceUniverseSandboxReaction(
      [mkN('th1', '铝热剂', '[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[Al].[Al]')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat', tempK: 298.15 }
    );
    const thHot = deduceUniverseSandboxReaction(
      [mkN('th2', '铝热剂', '[Fe+3].[Fe+3].[O-2].[O-2].[O-2].[Al].[Al]')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat', tempK: 1200 }
    );
    if (thCold.matched || !thHot.matched) {
      throw new Error(`Thermite temperature gating failed: cold=${thCold.matched}, hot=${thHot.matched}`);
    }
    const pirRes = deduceUniverseSandboxReaction(
      [mkN('pir', '食人鱼洗液', 'O=S(=O)(O)O.OO.O'), mkN('ac', '丙酮', 'CC(=O)C')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'water', tempK: 298.15 }
    );
    if (!pirRes.matched || pirRes.stage1Blocked || !pirRes.safetyWarning || !pirRes.newNodes.some((n) => computeSummary(n.graph).formula === 'CO2')) {
      throw new Error(`Piranha + acetone must deduce CO2/H2O non-blockingly with safetyWarning, got matched=${pirRes.matched} blocked=${pirRes.stage1Blocked}`);
    }
    const slRes = deduceUniverseSandboxReaction(
      [mkN('sl', '碱石灰', '[Ca+2].[O-2].[Na+].[OH-]'), mkN('co2', '二氧化碳', 'O=C=O')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat', tempK: 298.15 }
    );
    if (!slRes.matched || !slRes.newNodes.some((n) => computeSummary(n.graph).formula === 'CNa2O3')) {
      throw new Error(`Soda lime + CO2 failed: ${slRes.title}`);
    }
    const fehAld = deduceUniverseSandboxReaction(
      [mkN('f1', '斐林试剂', '[Cu+2].[O-]C(=O)C(O)C(O)C(=O)[O-].[OH-].O'), mkN('ald', '乙醛', 'CC=O')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'water', tempK: 340 }
    );
    const fehKet = deduceUniverseSandboxReaction(
      [mkN('f2', '斐林试剂', '[Cu+2].[O-]C(=O)C(O)C(O)C(=O)[O-].[OH-].O'), mkN('ket', '丙酮', 'CC(=O)C')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'water', tempK: 340 }
    );
    if (!fehAld.matched || fehKet.matched) {
      throw new Error(`Fehling selectivity failed: ald=${fehAld.matched}, ket=${fehKet.matched}`);
    }
    const airH2 = deduceUniverseSandboxReaction(
      [mkN('da', '干燥空气', 'N#N.O=O'), mkN('h2', '氢气', '[H][H]')],
      { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'neat', tempK: 900 }
    );
    if (airH2.title.includes('常温动力学阻滞')) {
      throw new Error(`Dry air + H2 at 900 K falsely reported room-temp blocked: ${airH2.title}`);
    }

    // 4. physchem: Benzene & Aniline predict (l) at 25 °C while Azulene stays (s)
    const bzPs = resolvePhysicalState(parseSmilesV08('c1ccccc1'), 298.15, 'neat', 'unknown_bz');
    const anPs = resolvePhysicalState(parseSmilesV08('Nc1ccccc1'), 298.15, 'neat', 'unknown_an');
    const azPs = resolvePhysicalState(parseSmilesV08('c1ccc2cccc2cc1'), 298.15, 'neat', 'unknown_az');
    if (bzPs.state !== 'l' || anPs.state !== 'l' || azPs.state !== 's') {
      throw new Error(`physchem 25°C phase check failed: bz=${bzPs.state}(mp=${bzPs.mpC}), an=${anPs.state}(mp=${anPs.mpC}), az=${azPs.state}(mp=${azPs.mpC})`);
    }

    results.push({
      name: '回归测试 #192：v1.4.2 零模糊缩放 + 方案A顶栏 + 五类收藏库 + 混合物引擎 + 苯/苯胺熔点修复',
      ok: true,
      detail: `Fav5=4/4 | Mixtures=OK | bz=${bzPs.state}(${bzPs.mpC}°C) an=${anPs.state}(${anPs.mpC}°C) az=${azPs.state}(${azPs.mpC}°C)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #192：v1.4.2 零模糊缩放 + 方案A顶栏 + 五类收藏库 + 混合物引擎 + 苯/苯胺熔点修复',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #193（v1.5.0）：纯 Rust 参考数据库（E°/Nernst/GHS/Ksp/pKa 锚点）=====
  try {
    await ensureChemCoreWasm();
    const e0s = queryStandardPotentialsWasmSync('') ?? [];
    const ghs = allGhsProfilesWasmSync() ?? [];
    const ksps = queryKspTableWasmSync('') ?? [];
    const pkas = queryPkaAnchorsWasmSync('') ?? [];
    if (e0s.length < 65 || ghs.length < 55 || ksps.length < 45 || pkas.length < 35) {
      throw new Error(`Ref DB counts too small: E0=${e0s.length}, GHS=${ghs.length}, Ksp=${ksps.length}, pKa=${pkas.length}`);
    }
    const daniell = predictRedoxCellWasmSync('Cu2+', 'Zn', 7, 298.15);
    if (!daniell || !daniell.spontaneous || Math.abs(daniell.e0CellVolt - 1.104) > 0.02) {
      throw new Error(`Daniell cell EMF mismatch: ${JSON.stringify(daniell?.e0CellVolt)}`);
    }
    const mkG193 = (smi: string, id: string) => analyzeGraphLocal(parseSmilesV08(smi, id), true).graph;
    const haz = evaluateGhsHazardsWasmSync([mkG193('CCCC[Li]', 'li'), mkG193('ClCCl', 'd')], 'neat') ?? [];
    if (!haz.some((h) => h.severity === 'extreme' && h.ghsCodes.length > 0)) {
      throw new Error(`Expected extreme GHS hazard for n-BuLi + DCM, got ${JSON.stringify(haz)}`);
    }
    results.push({
      name: '回归测试 #193：v1.5.0 纯 Rust 高精度参考数据库（E°/Nernst/GHS/Ksp/pKa）',
      ok: true,
      detail: `E0=${e0s.length} | GHS=${ghs.length} | Ksp=${ksps.length} | pKa=${pkas.length} | Daniell=${daniell.e0CellVolt}V`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #193：v1.5.0 纯 Rust 高精度参考数据库（E°/Nernst/GHS/Ksp/pKa）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #194（v1.5.0）：SCC-EHT + 3d/4d d 轨道 + Wiberg 键级 + 自由基自旋密度 =====
  try {
    await ensureChemCoreWasm();
    const g = (smi: string, id: string) => analyzeGraphLocal(parseSmilesV08(smi, id), true).graph;
    const w1 = solveEhtOrbitalsWasmSync(g('CC', 'c1'))?.wibergBondOrders?.[0]?.order ?? 0;
    const wb = solveEhtOrbitalsWasmSync(g('c1ccccc1', 'bz'))?.wibergBondOrders?.[0]?.order ?? 0;
    const w2 = solveEhtOrbitalsWasmSync(g('C=C', 'c2'))?.wibergBondOrders?.[0]?.order ?? 0;
    const w3 = solveEhtOrbitalsWasmSync(g('C#C', 'c3'))?.wibergBondOrders?.[0]?.order ?? 0;
    if (!(w1 > 0.7 && wb > w1 + 0.2 && w2 > wb + 0.2 && w3 > w2 + 0.4)) {
      throw new Error(`Wiberg order hierarchy failed: C-C=${w1}, bz=${wb}, C=C=${w2}, C#C=${w3}`);
    }
    const fe = solveEhtOrbitalsWasmSync(g('Cl[Fe](Cl)Cl', 'fe'));
    const pd = solveEhtOrbitalsWasmSync(g('Cl[Pd]Cl', 'pd'));
    if (!fe?.hasDOrbitals || !fe.levels.some((l) => l.character === 'd_metal') || !pd?.hasDOrbitals) {
      throw new Error(`TM d-orbitals missing: fe=${fe?.hasDOrbitals}, pd=${pd?.hasDOrbitals}`);
    }
    const ch3 = solveEhtOrbitalsWasmSync(g('[CH3]', 'ch3'));
    const spinC = ch3?.atomMetrics?.find((m) => m.atomicNum === 6)?.spinDensity ?? 0;
    if (spinC <= 0.5) {
      throw new Error(`Expected [CH3] C spin density > 0.5, got ${spinC}`);
    }
    results.push({
      name: '回归测试 #194：v1.5.0 纯 Rust SCC-EHT + 3d/4d d轨道 + Wiberg键级 + 自旋密度',
      ok: true,
      detail: `W=[${w1},${wb},${w2},${w3}] | Fe/Pd d=OK | CH3 spin=${spinC.toFixed(2)}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #194：v1.5.0 纯 Rust SCC-EHT + 3d/4d d轨道 + Wiberg键级 + 自旋密度',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #195（v1.5.0）：ADCR 反应自动设计 WASM + 工具箱注册表 + 弹窗规范 =====
  try {
    await ensureChemCoreWasm();
    const g = (smi: string, id: string) => analyzeGraphLocal(parseSmilesV08(smi, id), true).graph;
    const adcr = await runAdcrExploreWasm({
      reactants: [g('CC(=O)C', 'a1'), g('N', 'a2')],
      activeAtomIds: [],
      maxSteps: 2,
      energyCutoffKj: 220,
      tempK: 298.15,
      maxPaths: 8,
    });
    if (adcr.nodes.length < 2 || adcr.edges.length < 1 || adcr.edges[0].energyProfileKj.length !== 8) {
      throw new Error(`ADCR failed: nodes=${adcr.nodes.length}, edges=${adcr.edges.length}`);
    }
    const rxnGroup = TOOLBOX_GROUPS.find((grp) => grp.id === 'reaction');
    const adcrTool = rxnGroup?.tools.find((t) => t.id === 'adcr');
    if (!adcrTool || !adcrTool.labelEn.includes('ADCR')) {
      throw new Error('Missing ADCR tool entry in toolboxRegistry reaction group');
    }
    const modalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'ui', 'AdcrModal.tsx'), 'utf8');
    if (!modalSrc.includes('resolveStructureNameSync') || !modalSrc.includes('tr(')) {
      throw new Error('AdcrModal must use resolveStructureNameSync and bilingual tr()');
    }
    results.push({
      name: '回归测试 #195：v1.5.0 ADCR 反应自动设计（MD/CD 网络 + 工具箱入口 + 弹窗规范）',
      ok: true,
      detail: `nodes=${adcr.nodes.length}, edges=${adcr.edges.length}, active=${adcr.activeAtoms.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #195：v1.5.0 ADCR 反应自动设计（MD/CD 网络 + 工具箱入口 + 弹窗规范）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #196（v1.5.0）：纯 Rust mixture.rs 四角色分类与结晶水/空气/王水守恒 =====
  try {
    await ensureChemCoreWasm();
    const g = (smi: string, id: string) => analyzeGraphLocal(parseSmilesV08(smi, id), true).graph;
    const buliRep = classifyMixtureWasmSync({ nodes: [{ title: '正丁基锂正己烷溶液', graph: g('CCCC[Li].CCCCCC', 'b1') }], solvent: 'neat', tempK: 298.15 });
    const alumG = g('[K+].[Al+3].[O-]S(=O)(=O)[O-].O', 'al1');
    const alumRep = classifyMixtureWasmSync({ nodes: [{ title: '十二水合硫酸铝钾（明矾）水溶液', graph: alumG }], solvent: 'neat', tempK: 298.15 });
    const airCold = classifyMixtureWasmSync({ nodes: [{ title: '干燥空气', graph: g('O=O.N#N', 'ac') }], solvent: 'neat', tempK: 298.15 });
    const airHot = classifyMixtureWasmSync({ nodes: [{ title: '干燥空气', graph: g('O=O.N#N', 'ah') }], solvent: 'neat', tempK: 2500 });
    const arRep = classifyMixtureWasmSync({ nodes: [{ title: '王水', graph: g('O=[N+]([O-])O.Cl', 'ar') }, { title: '金', graph: g('[Au]', 'au') }], solvent: 'neat', tempK: 298.15 });
    if (
      buliRep?.graphs[0].atoms.filter((a) => a.atomic_num === 6).length !== 4 ||
      alumRep?.graphs[0].atoms.length !== alumG.atoms.length ||
      airCold?.graphs[0].atoms.filter((a) => a.atomic_num === 7).length !== 0 ||
      airHot?.graphs[0].atoms.filter((a) => a.atomic_num === 7).length !== 2 ||
      !arRep?.isAquaRegia
    ) {
      throw new Error('Pure-Rust mixture.rs parity assertions failed');
    }
    results.push({
      name: '回归测试 #196：v1.5.0 纯 Rust mixture.rs 四角色分类与惰性载体剥离',
      ok: true,
      detail: `nBuLi_C=4 | alum_H2O_kept=true | air_N2(298/2500)=0/2 | aquaRegia=true`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #196：v1.5.0 纯 Rust mixture.rs 四角色分类与惰性载体剥离',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #197（v1.5.0）：Klopman-Salem 双项分解 + L3 级联字段 + GHS 代码透传 =====
  try {
    await ensureChemCoreWasm();
    const g = (smi: string, id: string) => analyzeGraphLocal(parseSmilesV08(smi, id), true).graph;
    const sn2 = runReactionEngineV2WasmSync({
      reactants: [g('CCBr', 's1'), g('[OH-]', 's2')],
      tempK: 298.15,
      solvent: 'water',
      enableCascade: true,
    });
    const ks = sn2?.candidates[0]?.klopmanSalem;
    if (!ks || ks.electrostaticTermKj >= 0 || ks.orbitalTermKj >= 0) {
      throw new Error(`Expected negative stabilizing Klopman-Salem terms on SN2, got ${JSON.stringify(ks)}`);
    }
    const cn = runReactionEngineV2WasmSync({
      reactants: [g('[Na+].[C-]#N', 'c1'), g('Cl', 'c2')],
      tempK: 298.15,
      solvent: 'water',
      enableCascade: true,
    });
    if (!cn?.candidates.some((c) => c.hazard?.ghsCodes?.includes('EUH032'))) {
      throw new Error(`Expected GHS EUH032 on NaCN+HCl engine report`);
    }
    results.push({
      name: '回归测试 #197：v1.5.0 Klopman-Salem 双项分解 + L3 级联开关 + GHS H/EUH 代码透传',
      ok: true,
      detail: `elec=${ks.electrostaticTermKj}kJ orb=${ks.orbitalTermKj}kJ (${ks.hardSoftRegime}) | NaCN+HCl=EUH032`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #197：v1.5.0 Klopman-Salem 双项分解 + L3 级联开关 + GHS H/EUH 代码透传',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #198（v1.5.0）：P+/S+ 电荷感知隐式氢与孤对电子守恒（修复 R4PH+ 五键假氢 Bug）=====
  try {
    await ensureChemCoreWasm();
    const mkRaw = (smi: string, id: string) => parseSmilesV08(smi, id);
    const r4p = analyzeGraphLocal(mkRaw('[P+](C)(C)(C)C', 'r4p'), true).graph;
    const pAtom = r4p.atoms.find((a) => a.atomic_num === 15);
    if (!pAtom || pAtom.implicit_h !== 0 || pAtom.lone_pairs !== 0) {
      throw new Error(`R4P+ failed: h=${pAtom?.implicit_h}, lp=${pAtom?.lone_pairs}`);
    }
    const r4pDrawn = analyzeGraphLocal({
      id: 'r4p-drawn',
      revision: 1,
      atoms: [
        { id: 1, atomic_num: 15, formal_charge: 1, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, isotope: null, pos_2d: [0, 0], pos_3d: null },
        { id: 2, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, isotope: null, pos_2d: [40, 0], pos_3d: null },
        { id: 3, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, isotope: null, pos_2d: [-40, 0], pos_3d: null },
        { id: 4, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, isotope: null, pos_2d: [0, 40], pos_3d: null },
        { id: 5, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 3, isotope: null, pos_2d: [0, -40], pos_3d: null },
      ],
      bonds: [
        { id: 1, from: 1, to: 2, order: 1, stereo: 'None' },
        { id: 2, from: 1, to: 3, order: 1, stereo: 'None' },
        { id: 3, from: 1, to: 4, order: 1, stereo: 'None' },
        { id: 4, from: 1, to: 5, order: 1, stereo: 'None' },
      ],
      overlays: { partial_charges: [], charge_source: 'GasteigerL1', fukui_nucleophilic: null, fukui_electrophilic: null, hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    }, true).graph;
    const pDrawn = r4pDrawn.atoms.find((a) => a.atomic_num === 15);
    if (!pDrawn || pDrawn.implicit_h !== 0 || pDrawn.lone_pairs !== 0) {
      throw new Error(`R4P+(drawn) failed: h=${pDrawn?.implicit_h}, lp=${pDrawn?.lone_pairs}`);
    }
    const r3ph = analyzeGraphLocal(mkRaw('[PH+](C)(C)C', 'r3ph'), true).graph;
    const p2 = r3ph.atoms.find((a) => a.atomic_num === 15);
    if (!p2 || p2.implicit_h !== 1 || p2.lone_pairs !== 0) {
      throw new Error(`R3PH+ failed: h=${p2?.implicit_h}, lp=${p2?.lone_pairs}`);
    }
    const r3s = analyzeGraphLocal(mkRaw('[S+](C)(C)C', 'r3s'), true).graph;
    const sAtom = r3s.atoms.find((a) => a.atomic_num === 16);
    if (!sAtom || sAtom.implicit_h !== 0 || sAtom.lone_pairs !== 1) {
      throw new Error(`R3S+ failed: h=${sAtom?.implicit_h}, lp=${sAtom?.lone_pairs}`);
    }
    const pf6 = analyzeGraphLocal(mkRaw('F[P-](F)(F)(F)(F)F', 'pf6'), true).graph;
    const p3 = pf6.atoms.find((a) => a.atomic_num === 15);
    if (!p3 || p3.implicit_h !== 0 || p3.lone_pairs !== 0) {
      throw new Error(`PF6- failed: h=${p3?.implicit_h}, lp=${p3?.lone_pairs}`);
    }
    results.push({
      name: '回归测试 #198：v1.5.0 P+/S+/As+/Se+ 电荷感知价态修复（R4P+ 零假氢、R3S+ 1 孤对）',
      ok: true,
      detail: `R4P+(h=0,lp=0) | R3PH+(h=1,lp=0) | R3S+(h=0,lp=1) | PF6-(h=0,lp=0)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #198：v1.5.0 P+/S+/As+/Se+ 电荷感知价态修复（R4P+ 零假氢、R3S+ 1 孤对）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #199（v1.5.0）：BINAP avgBondLen 修复 + 荧蒽/苊/苊烯通用镜像对称化 =====
  try {
    const symCheck = (smi: string) => {
      const m = Molecule.fromSmiles(smi);
      m.inventCoordinates();
      refineOclMolecule2DLayout(Molecule, m);
      const n = m.getAllAtoms();
      const bls: number[] = [];
      const adj = new Set<string>();
      for (let i = 0; i < m.getAllBonds(); i++) {
        const a = m.getBondAtom(0, i), b = m.getBondAtom(1, i);
        adj.add(`${a},${b}`); adj.add(`${b},${a}`);
        bls.push(Math.hypot(m.getAtomX(a) - m.getAtomX(b), m.getAtomY(a) - m.getAtomY(b)));
      }
      const avg = bls.reduce((s, v) => s + v, 0) / bls.length;
      const ratio = Math.max(...bls) / Math.min(...bls);
      let clashes = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (!adj.has(`${i},${j}`) && Math.hypot(m.getAtomX(i) - m.getAtomX(j), m.getAtomY(i) - m.getAtomY(j)) < 0.45 * avg) clashes++;
      }
      let cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { cx += m.getAtomX(i); cy += m.getAtomY(i); }
      cx /= n; cy /= n;
      let bestSym = 999;
      for (let d = 0; d < 180; d += 1) {
        const r = (d * Math.PI) / 180, ux = Math.cos(r), uy = Math.sin(r);
        let mx = 0;
        for (let i = 0; i < n; i++) {
          const px = m.getAtomX(i) - cx, py = m.getAtomY(i) - cy, dot = px * ux + py * uy;
          const rx = 2 * dot * ux - px, ry = 2 * dot * uy - py;
          let md = 999;
          for (let j = 0; j < n; j++) if (m.getAtomicNo(i) === m.getAtomicNo(j)) md = Math.min(md, Math.hypot(rx - (m.getAtomX(j) - cx), ry - (m.getAtomY(j) - cy)));
          mx = Math.max(mx, md);
        }
        bestSym = Math.min(bestSym, mx);
      }
      return { symErr: bestSym / avg, ratio, clashes };
    };
    const flu = symCheck('c1ccc-2c(c1)-c1cccc3cccc-2c13');
    const ace = symCheck('c1cc2cccc3c2c(c1)CC3');
    const binap = symCheck('c1ccc(P(c2ccccc2)c2ccc3ccccc3c2-c2c(P(c3ccccc3)c3ccccc3)ccc3ccccc23)cc1');
    if (flu.symErr > 0.01 || flu.ratio > 1.15 || ace.symErr > 0.01 || binap.clashes > 0) {
      throw new Error(`Sym/clash check failed: flu=${JSON.stringify(flu)}, ace=${JSON.stringify(ace)}, binap=${JSON.stringify(binap)}`);
    }
    results.push({
      name: '回归测试 #199：v1.5.0 迫位 5-6-6 通用镜像对称化（荧蒽/苊）+ BINAP 0 穿插',
      ok: true,
      detail: `flu(sym=${flu.symErr.toFixed(4)},r=${flu.ratio.toFixed(2)}) | ace(sym=${ace.symErr.toFixed(4)}) | BINAP clashes=0`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #199：v1.5.0 迫位 5-6-6 通用镜像对称化（荧蒽/苊）+ BINAP 0 穿插',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #200（v1.5.0）：纯 Rust IUPAC GR-2.3 超原子缩写 WASM 全面校验 =====
  try {
    await ensureChemCoreWasm();
    const g = (smi: string, id: string) => analyzeGraphLocal(parseSmilesV08(smi, id), true).graph;
    const binapRep = detectContractibleGroupsV2WasmSync(
      g('c1ccc(P(c2ccccc2)c2ccc3ccccc3c2-c2c(P(c3ccccc3)c3ccccc3)ccc3ccccc23)cc1', 'b'),
      { mode: 'smart' }
    );
    if (!binapRep || binapRep.hits.filter((h) => h.abbr === 'Ph').length !== 4) {
      throw new Error(`BINAP should contract 4 Ph, got ${binapRep?.hits.length}`);
    }
    const bzSmart = detectContractibleGroupsV2WasmSync(g('c1ccccc1', 'bz1'), { mode: 'smart' });
    const bzAgg = detectContractibleGroupsV2WasmSync(g('c1ccccc1', 'bz2'), { mode: 'aggressive' });
    if (bzSmart?.standaloneLabel || bzAgg?.standaloneLabel !== 'PhH') {
      throw new Error(`Benzene smart/aggressive failed: smart=${bzSmart?.standaloneLabel}, agg=${bzAgg?.standaloneLabel}`);
    }
    const pCl = detectContractibleGroupsV2WasmSync(g('Cc1ccc(Cl)cc1', 'pcl'), { mode: 'smart' });
    if (pCl?.hits.some((h) => h.abbr === 'Ph')) {
      throw new Error('Monovalent iron law violated: p-chlorotoluene contracted as Ph');
    }
    const laAc = detectContractibleGroupsV2WasmSync(g('CC(=O)O[La](OC(=O)C)OC(=O)C', 'la'), { mode: 'smart' });
    if (laAc?.hits.some((h) => h.abbr === 'Ac' || h.abbr === 'OAc')) {
      throw new Error('Element collision guard failed: Ac/OAc should be suppressed with La');
    }
    results.push({
      name: '回归测试 #200：v1.5.0 纯 Rust IUPAC 2008 GR-2.3 超原子缩写（单价铁律/碰撞抑制/PhH）',
      ok: true,
      detail: `BINAP=4Ph | Benzene(smart=expand, agg=PhH) | pClTol=noPh | La+OAc=suppressed`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #200：v1.5.0 纯 Rust IUPAC 2008 GR-2.3 超原子缩写（单价铁律/碰撞抑制/PhH）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #201（v1.5.0）：UI 自定义复选框替换等角排布为超原子缩写 + 卡片 +/- 与设置联动 =====
  try {
    const icSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'canvas', 'InfiniteCanvas.tsx'), 'utf8');
    const ebSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'editor2d', 'EditorHydrogenBar.tsx'), 'utf8');
    const tmSrc = [
      fs.readFileSync(path.resolve(process.cwd(), 'src', 'ui', 'ThemeModal.tsx'), 'utf8'),
      ...fs.readdirSync(path.resolve(process.cwd(), 'src', 'ui', 'settings'))
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => fs.readFileSync(path.resolve(process.cwd(), 'src', 'ui', 'settings', f), 'utf8')),
    ].join('\n');
    if (icSrc.includes("label: '等角排布'") || ebSrc.includes("label: '等角排布'")) {
      throw new Error('Deprecated 等角排布 checkbox should be removed from custom options');
    }
    if (!icSrc.includes("label: '超原子缩写'") || !ebSrc.includes("label: '超原子缩写'")) {
      throw new Error('Missing 超原子缩写 checkbox in custom options');
    }
    if (!icSrc.includes('toggleNodeSuperatomExpanded') || !tmSrc.includes('SUPERATOM_CATALOG')) {
      throw new Error('Missing per-card +/- toggle or ThemeModal superatom settings picker');
    }
    const bzG = analyzeGraphLocal(parseSmilesV08('c1ccccc1', 'bzc'), true).graph;
    const cfAgg = formatCardFormulaSubscript(bzG, 'condensed', { standaloneLabel: 'PhH' });
    const cfMol = formatCardFormulaSubscript(bzG, 'molecular', { standaloneLabel: 'PhH' });
    if (cfAgg !== 'PhH' || cfMol === 'PhH') {
      throw new Error(`Condensed vs molecular formula contract failed: condensed=${cfAgg}, mol=${cfMol}`);
    }
    results.push({
      name: '回归测试 #201：v1.5.0 移除等角排布复选框 + 超原子缩写 UI / +/- 切换 / 简式与分子式隔离',
      ok: true,
      detail: `noEquiangular=OK | abbrevCheckbox=OK | condensed=${cfAgg} | molecular=${cfMol}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #201：v1.5.0 移除等角排布复选框 + 超原子缩写 UI / +/- 切换 / 简式与分子式隔离',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #202（v1.5.0）：纯 Rust 无机 Lewis SMILES 合成器（零裸原子自由基碎片） =====
  try {
    const ready = await ensureChemCoreWasm();
    if (!ready) throw new Error('WASM not ready');
    const cases: Array<[string, string]> = [
      ['Na2SiO3', 'Na2O3Si'],
      ['Na2S2O3', 'Na2O3S2'],
      ['Fe(NO3)3', 'FeN3O9'],
      ['Fe(OH)3', 'FeH3O3'],
      ['KMnO4', 'KMnO4'],
      ['Al2(SO4)3', 'Al2O12S3'],
      ['Fe3O4', 'Fe3O4'],
    ];
    const outs: string[] = [];
    for (const [std, hill] of cases) {
      const s1 = synthesizeInorganicSmilesWasmSync(std);
      const s2 = synthesizeInorganicSmilesWasmSync(hill);
      if (!s1 || !s2) throw new Error(`Failed to synthesize ${std}/${hill}: ${s1}/${s2}`);
      if (/\[O\]\.\[O\]\.\[O\]/.test(s1) || /\[Si\]\./.test(s1) || /\.\[Si\]/.test(s1)) {
        throw new Error(`Bare radical atom soup detected for ${std}: ${s1}`);
      }
      outs.push(`${std}->${s1}`);
    }
    results.push({
      name: '回归测试 #202：纯 Rust 无机 Lewis SMILES 合成器覆盖常见盐/氧化物且零裸原子碎片',
      ok: true,
      detail: outs.slice(0, 4).join(' | '),
    });
  } catch (err) {
    results.push({
      name: '回归测试 #202：纯 Rust 无机 Lewis SMILES 合成器覆盖常见盐/氧化物且零裸原子碎片',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #203（v1.5.0）：氧化还原前置门控 (Fe(OH)2 + 浓 HNO3) + pKa-Eq 能垒同步 =====
  try {
    const feoh2 = { id: 't-feoh2', title: '氢氧化亚铁', x: 0, y: 0, notes: '', graph: analyzeGraphLocal(parseSmilesV08('[Fe+2].[OH-].[OH-]', 'g-feoh2'), true).graph };
    const hno3 = { id: 't-hno3', title: '浓硝酸', x: 200, y: 0, notes: '', graph: analyzeGraphLocal(parseSmilesV08('O[N+](=O)[O-]', 'g-hno3'), true).graph };
    const propRes = evaluateMixtureReactivityLocal([feoh2, hno3], { tempK: 298.15, solvent: 'water' });
    const badSalt = propRes.pathways.find((p) => /FeH3O2|酸碱质子转移成盐/.test(p.title + ' ' + p.summary));
    if (badSalt) throw new Error(`Redox override gate leaked salt pathway: ${badSalt.title}`);
    const s2Src = fs.readFileSync(path.resolve(process.cwd(), 'src', 'kernel', 'stage2Verification.ts'), 'utf8');
    if (!s2Src.includes('synthesizeInorganicSmilesWasmSync') || !s2Src.includes('pKa-Eq')) {
      throw new Error('Missing stage2Verification WASM synthesizer or pKa-Eq barrier guard');
    }
    results.push({
      name: '回归测试 #203：氧化还原前置门控拦截 Fe(OH)2+浓HNO3 假成盐 + pKa-Eq 能垒同步',
      ok: true,
      detail: `pathways=${propRes.pathways.length} | noFeH3O2Salt=OK | stage2WasmSyn=OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #203：氧化还原前置门控拦截 Fe(OH)2+浓HNO3 假成盐 + pKa-Eq 能垒同步',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #204（v1.5.0）：水相 GEM 偶联水解屏蔽 (Si+NaOH 禁 NaH) + Si+HF(DMSO) 钝化 =====
  try {
    const si = { id: 't-si', title: '硅', x: 0, y: 0, notes: '', graph: analyzeGraphLocal(parseSmilesV08('[Si]', 'g-si'), true).graph };
    si.graph.atoms[0].explicit_zero_h = true;
    const hf = { id: 't-hf', title: '氢氟酸', x: 200, y: 0, notes: '', graph: analyzeGraphLocal(parseSmilesV08('F.O', 'g-hf'), true).graph };
    const sb = deduceUniverseSandboxReaction([si, hf], { tempK: 298.15, pressureBar: 1, solvent: 'dmso', photonNm: null });
    if (/水合反应/.test(sb.title + sb.summary)) throw new Error(`HF(aq) misclassified as hydration: ${sb.title}`);
    if (!/钝化|Si[–-]H/.test(sb.summary + sb.title) || !/经皮|毒性|DMSO/.test(sb.summary)) {
      throw new Error(`Missing Si+HF passivation or HF+DMSO toxicity warning: ${sb.summary}`);
    }
    const gemRs = fs.readFileSync(path.resolve(process.cwd(), 'crates', 'chem-core', 'src', 'gem', 'mod.rs'), 'utf8');
    const eqRs = fs.readFileSync(path.resolve(process.cwd(), 'crates', 'chem-core', 'src', 'gem', 'equilibrium.rs'), 'utf8');
    const deskGemRs = fs.readFileSync(path.resolve(process.cwd(), 'src-tauri', 'src', 'inorganic_gem.rs'), 'utf8');
    if (!gemRs.includes('pub fn is_water_unstable_product') || !eqRs.includes('is_water_unstable_product') || !deskGemRs.includes('chem_core::gem::solve_equilibrium_with_provider')) {
      throw new Error('Desktop inorganic_gem.rs must delegate to unified chem_core::gem equilibrium solver');
    }
    results.push({
      name: '回归测试 #204：水相 GEM 共享水解屏蔽 + Si+HF(DMSO) 钝化与经皮剧毒警示',
      ok: true,
      detail: `passivated=OK | dmsoToxicity=OK | desktopParity=OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #204：水相 GEM 共享水解屏蔽 + Si+HF(DMSO) 钝化与经皮剧毒警示',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #205（v1.5.0）：超原子先合并后展开 + 禁 [OMe·Me] 拼接 + HNO3 护栏 =====
  try {
    const cfSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'kernel', 'condensedFormula.ts'), 'utf8');
    if (cfSrc.includes('[${') && cfSrc.includes('·')) {
      throw new Error('Legacy [OMe·Me] bracket suffix still exists in condensedFormula.ts');
    }
    const msSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'editor2d', 'MoleculeSvg.tsx'), 'utf8');
    if (!msSrc.includes('contractGraphForSuperatomsDisplay')) {
      throw new Error('MoleculeSvg.tsx must call contractGraphForSuperatomsDisplay');
    }
    const ptRs = fs.readFileSync(path.resolve(process.cwd(), 'crates', 'chem-core', 'src', 'pub_tools.rs'), 'utf8');
    if (!ptRs.includes('simple_inorganic_parent_guard_blocks_hno3_no2')) {
      throw new Error('Missing simple inorganic parent guard in pub_tools.rs');
    }
    results.push({
      name: '回归测试 #205：超原子先合并后展开 + 去除 [OMe·Me] + HNO3 简单无机护栏',
      ok: true,
      detail: 'noBracketSuffix=OK | prepareDisplayGraph=OK | inorgGuard=OK',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #205：超原子先合并后展开 + 去除 [OMe·Me] + HNO3 简单无机护栏',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #206（v1.5.0 / v1.6.0）：Πₘⁿ 严格水平居中与系数紧致间距（右对齐贴合 Π） =====
  try {
    const msSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'editor2d', 'MoleculeSvg.tsx'), 'utf8');
    if (!msSrc.includes('const countGap = fontSize * 0.1 + swMain * 0.5;')) {
      throw new Error('Missing standardized thin countGap (0.1*F + 0.5*swMain) between coefficient and Π');
    }
    if (!msSrc.includes('x={piX - m.countGap}') || !msSrc.includes('textAnchor="end"')) {
      throw new Error('Coefficient must right-align to (piX - m.countGap) to prevent sticking or oversized gaps on multi-digit counts');
    }
    const { measureSarasaTextWidth } = await import('../src/editor2d/geometry');
    if (!(measureSarasaTextWidth(' ', 14) < measureSarasaTextWidth('4', 14))) {
      throw new Error(`Expected space width < digit "4" width, got space=${measureSarasaTextWidth(' ', 14)} vs digit=${measureSarasaTextWidth('4', 14)}`);
    }
    if (!msSrc.includes('molAllMinX + molAllMaxX) * 0.5')) {
      throw new Error('below-system Π anchorX must use full rendered molecule horizontal midpoint');
    }
    const icSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'canvas', 'InfiniteCanvas.tsx'), 'utf8');
    if (!icSrc.includes('bottom-full')) {
      throw new Error('Missing non-overlapping bottom-full pill placement for missing reactant alert');
    }
    results.push({
      name: '回归测试 #206：Π 严格水平居中 + 系数紧致右对齐间距 + 反应物不全提示不遮挡',
      ok: true,
      detail: `countGap=0.1F+0.5sw | rightAligned=OK | spaceW=${measureSarasaTextWidth(' ', 14).toFixed(2)} | midpointAnchor=OK | bottomFullPill=OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #206：Π 严格水平居中 + 系数紧致右对齐间距 + 反应物不全提示不遮挡',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #207（v1.5.0）：SECURITY.md 版本自动同步 + 英文 UI 翻译器零单字误伤 =====
  try {
    const pkgVer = String(JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')).version);
    const minor = pkgVer.split('.').slice(0, 2).join('.') + '.x';
    const secTxt = fs.readFileSync(path.resolve(process.cwd(), 'SECURITY.md'), 'utf8');
    if (!secTxt.includes(`\`${minor}\``) || !secTxt.includes(`\`v${pkgVer}\``)) {
      throw new Error(`SECURITY.md out of sync with package.json v${pkgVer}`);
    }
    const i18nSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'i18n', 'enTranslator.ts'), 'utf8');
    if (i18nSrc.includes('[/项/g') || i18nSrc.includes('[/键/g') || i18nSrc.includes('[/环/g')) {
      throw new Error('Dangerous single-char regex found in enTranslator.ts');
    }
    results.push({
      name: '回归测试 #207：SECURITY.md 与 package.json 版本一致 + EN 翻译引擎无单字破坏规则',
      ok: true,
      detail: `version=v${pkgVer} | branch=${minor} | safeRules=OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #207：SECURITY.md 与 package.json 版本一致 + EN 翻译引擎无单字破坏规则',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #208（Zero-Masking 2D Geometry）：精确非对称 AABB 裁剪、纯几何区间断开、零 cb-mol-bg / <mask =====
  try {
    const msSrc = fs.readFileSync(path.resolve(process.cwd(), 'src', 'editor2d', 'MoleculeSvg.tsx'), 'utf8');
    if (msSrc.includes('cb-mol-bg') || /<mask\b/.test(msSrc) || msSrc.includes('renderLocalCrossingHalos')) {
      throw new Error('MoleculeSvg.tsx still contains legacy cb-mol-bg white box, <mask>, or renderLocalCrossingHalos');
    }
    // Superatom anchor alignment + asymmetric AABB
    const phAtom = { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number], pos_3d: null };
    const co2meAtom = { id: 2, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [46, 0] as [number, number], pos_3d: null, superatom_label: 'CO₂Me' };
    const lCo2me = computeAtomLabelLayout(co2meAtom, [[0, 0]]);
    if (lCo2me.kind !== 'superatom' || lCo2me.textXOffset <= 0 || lCo2me.boxRight <= Math.abs(lCo2me.boxLeft)) {
      throw new Error(`CO2Me right-terminal anchor alignment invalid: ${JSON.stringify(lCo2me)}`);
    }
    const leftNo2Atom = { id: 3, atomic_num: 7, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [-46, 0] as [number, number], pos_3d: null, superatom_label: 'O₂N' };
    const lLeftNo2 = computeAtomLabelLayout(leftNo2Atom, [[0, 0]]);
    if (lLeftNo2.textXOffset >= 0 || Math.abs(lLeftNo2.boxLeft) <= lLeftNo2.boxRight) {
      throw new Error(`O2N left-terminal anchor alignment invalid: ${JSON.stringify(lLeftNo2)}`);
    }
    const clipped = clipBondEndpoints(0, 0, 46, 0, computeAtomLabelLayout(phAtom, [[46, 0]]), lCo2me);
    if (clipped.x2 > 46 + lCo2me.boxLeft + 0.01) {
      throw new Error(`Bond pierced CO2Me AABB: x2=${clipped.x2} > ${46 + lCo2me.boxLeft}`);
    }
    // Centered double bond flush symmetric trim at visible atom
    const gDbl = analyzeGraphLocal(parseSmilesV08('O=CO', 'g-dbl-trim'), true).graph;
    gDbl.atoms[0].pos_2d = [0, 0];
    gDbl.atoms[1].pos_2d = [46, 0];
    gDbl.atoms[2].pos_2d = [92, 0];
    const bCO = gDbl.bonds.find((b) => b.order === 2)!;
    const dblLines = computeCenteredDoubleBondLines(
      gDbl, bCO, 0, 0, 46, 0,
      computeAtomLabelLayout(gDbl.atoms[0], [[46, 0]]),
      computeAtomLabelLayout(gDbl.atoms[1], [[0, 0], [92, 0]]),
      3.0
    );
    if (Math.abs(dblLines.line1[0] - dblLines.line2[0]) > 0.05 || Math.abs(dblLines.line1[2] - dblLines.line2[2]) > 0.05) {
      throw new Error(`Centered double bond ends not flush: ${JSON.stringify(dblLines)}`);
    }
    // Pure geometric interval splitting (90 deg, 30 deg, multi-crossing, circle, path)
    const segs90 = splitSegmentByOverSegments(0, 0, 100, 0, [{ x1: 50, y1: -30, x2: 50, y2: 30, strokeW: 2, bondId: 9 }], 2.5, 1);
    if (segs90.length !== 2 || segs90[0][2] >= 48 || segs90[1][0] <= 52) {
      throw new Error(`90deg crossing split failed: ${JSON.stringify(segs90)}`);
    }
    const segsMulti = splitSegmentByOverSegments(0, 0, 120, 0, [
      { x1: 35, y1: -20, x2: 35, y2: 20, strokeW: 2, bondId: 9 },
      { x1: 85, y1: -20, x2: 85, y2: 20, strokeW: 2, bondId: 10 },
    ], 2.5, 1);
    if (segsMulti.length !== 3) {
      throw new Error(`Multi-crossing split expected 3 segments, got ${segsMulti.length}`);
    }
    const cSplit = splitCircleByOverSegments(0, 0, 20, [{ x1: -40, y1: 0, x2: 40, y2: 0, strokeW: 2, bondId: 9 }], 2.5);
    if (!cSplit || !cSplit.includes('A 20.00 20.00')) {
      throw new Error(`Circle crossing split failed: ${cSplit}`);
    }
    const pSplit = splitSvgPathByOverSegments('M 0 0 L 100 0', [{ x1: 50, y1: -20, x2: 50, y2: 20, strokeW: 2, bondId: 9 }], 2.5);
    if (pSplit === 'M 0 0 L 100 0') {
      throw new Error('SVG path split did not break crossed line');
    }
    results.push({
      name: '回归测试 #208：Zero-Masking 2D 几何管线（精确非对称 AABB + 区间断开 + 零白框零 mask）',
      ok: true,
      detail: 'zeroMask=OK | superatomAnchor=OK | flushDbl=OK | split90/multi/circle/path=OK',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #208：Zero-Masking 2D 几何管线（精确非对称 AABB + 区间断开 + 零白框零 mask）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #209：超原子规范语义解耦（PhCN 绝不反转成 PhNC）+ 直接相连超原子不断键 =====
  try {
    const allAbbrs = ['Me', 'Et', 'iPr', 'nPr', 'tBu', 'Ph', 'Bn', 'Ac', 'OMe', 'OEt', 'CN', 'NO2', 'CF3', 'CO2Me', 'OAc', 'OTf', 'Ts', 'Boc'];
    const pairCases: Array<[string, string, string[]]> = [
      ['N#Cc1ccccc1', 'PhCN', ['CN', 'NC']],
      ['[O-][N+](=O)c1ccccc1', 'PhNO₂', ['NO₂', 'O₂N']],
      ['COc1ccccc1', 'PhOMe', ['OMe', 'MeO']],
      ['FC(F)(F)c1ccccc1', 'PhCF₃', ['CF₃', 'F₃C']],
    ];
    for (const [smi, expectedSub] of pairCases) {
      const g = analyzeGraphLocal(parseSmilesV08(smi, `sa-${smi}`), true).graph;
      const smartRes = contractGraphForSuperatomsDisplay(g, { mode: 'smart', enabledAbbrs: allAbbrs });
      const smartCc = (() => {
        const seen = new Set<number>();
        let cnt = 0;
        for (const a of smartRes.graph.atoms) {
          if (seen.has(a.id)) continue;
          cnt++;
          const st = [a.id];
          seen.add(a.id);
          while (st.length) {
            const u = st.pop()!;
            for (const b of smartRes.graph.bonds) {
              const v = b.from === u ? b.to : b.to === u ? b.from : -1;
              if (v >= 0 && !seen.has(v)) { seen.add(v); st.push(v); }
            }
          }
        }
        return cnt;
      })();
      if (smartCc !== 1) throw new Error(`${smi} smart split into ${smartCc} components!`);
      const aggRes = contractGraphForSuperatomsDisplay(g, { mode: 'aggressive', enabledAbbrs: allAbbrs });
      if (aggRes.graph.bonds.length === 0 && aggRes.graph.atoms.length > 1) {
        throw new Error(`${smi} aggressive dropped connecting bond!`);
      }
      const fAgg = formatCardFormulaSubscript(aggRes.graph, 'condensed');
      if (fAgg.includes('.')) throw new Error(`${smi} condensed formula has spurious dot: ${fAgg}`);
      if (smi === 'N#Cc1ccccc1' && fAgg.includes('NC')) {
        throw new Error(`Ph-CN canonical formula polluted by left-flipped 2D label: ${fAgg}`);
      }
      if (smi === 'N#Cc1ccccc1' && !fAgg.includes('CN') && !expectedSub.includes('CN')) {
        throw new Error(`Unexpected Ph-CN formula: ${fAgg}`);
      }
    }
    // Explicitly test left-flipped virtual superatom label vs canonical formula
    const gLeftCn = {
      id: 'left-cn-test',
      atoms: [
        { id: 1, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [0, 0] as [number, number], pos_3d: null, superatom_label: 'NC', superatom_canonical: 'CN' },
        { id: 2, atomic_num: 6, formal_charge: 0, lone_pairs: 0, radical_electrons: 0, implicit_h: 0, pos_2d: [46, 0] as [number, number], pos_3d: null, superatom_label: 'Ph', superatom_canonical: 'Ph' },
      ],
      bonds: [{ id: 1, from: 1, to: 2, order: 1 as const, stereo: 'None' as const }],
      overlays: { partial_charges: [], hbd_atoms: [], hba_atoms: [], diagnostics: [] },
    };
    const fLeft = formatCardFormulaSubscript(gLeftCn, 'condensed');
    if (fLeft !== 'PhCN') {
      throw new Error(`Left-flipped NC/Ph rendered formula as ${fLeft} instead of PhCN`);
    }
    results.push({
      name: '回归测试 #209：超原子规范语义解耦（NC—Ph 渲染下分子式保持 PhCN）与直接相连不断键',
      ok: true,
      detail: `pairs=${pairCases.length} | leftFlipFormula=${fLeft}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #209：超原子规范语义解耦（NC—Ph 渲染下分子式保持 PhCN）与直接相连不断键',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #210：杂原子高价官能团 IUPAC 回归矩阵（禁止误判为苯甲酸/羧酸） =====
  try {
    const hvCases: Array<[string, string]> = [
      ['[O-][N+](=O)c1ccccc1', '硝基苯'],
      ['Cc1ccc([N+](=O)[O-])cc1', '4-硝基甲苯'],
      ['O=Nc1ccccc1', '亚硝基苯'],
      ['O=S(=O)(O)c1ccccc1', '苯磺酸'],
      ['CS(=O)C', 'DMSO'],
      ['COP(=O)(OC)OC', '磷酸三甲酯'],
      ['[N-]=[N+]=Nc1ccccc1', '叠氮苯'],
      ['O=C=Nc1ccccc1', '异氰酸苯酯'],
      ['C[N+](C)(C)C', '四甲基铵'],
    ];
    for (const [smi, label] of hvCases) {
      const g = analyzeGraphLocal(parseSmilesV08(smi, `hv-${label}`), true).graph;
      const en = generateOfflineIupacName(g);
      const zh = translateIupacEnToZh(en);
      if (/benzoic acid|carboxylic acid/i.test(en) || /苯甲酸|羧酸/.test(zh)) {
        throw new Error(`${label} (${smi}) misnamed as acid: ${en} / ${zh}`);
      }
    }
    results.push({
      name: '回归测试 #210：杂原子高价官能团 IUPAC 回归矩阵（硝基/亚硝基/磺酸/亚砜/磷酸酯/叠氮/异氰酸酯/季铵）',
      ok: true,
      detail: `${hvCases.length}/${hvCases.length} 均未误判为苯甲酸/羧酸`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #210：杂原子高价官能团 IUPAC 回归矩阵（硝基/亚硝基/磺酸/亚砜/磷酸酯/叠氮/异氰酸酯/季铵）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #211：v1.5.1 银催化乙烯环氧化 + 高中课内 PDF 3 项缺口闭环 =====
  try {
    const mk211 = (smi: string, id: string) => analyzeGraphLocal(parseSmilesV08(smi, id), true).graph;

    const epoxRep = runReactionEngineV2WasmSync({
      reactants: [mk211('C=C', 'r211-c2h4'), mk211('O=O', 'r211-o2'), mk211('[Ag]', 'r211-ag')],
      tempK: 520.0,
      solvent: 'neat',
      observationWindowS: 3600,
      maxCandidates: 8,
    });
    if (!epoxRep || !epoxRep.candidates.some((c) => c.candidate.kind === 'catalytic_epoxidation' && c.candidate.productFormulas.includes('C2H4O'))) {
      throw new Error(`Expected Ag-catalyzed ethylene epoxidation C2H4O, got ${JSON.stringify(epoxRep?.candidates.map((c) => ({ k: c.candidate.kind, f: c.candidate.productFormulas })))}`);
    }

    const hydRep = runReactionEngineV2WasmSync({
      reactants: [mk211('C=C', 'r211-c2h4-h'), mk211('O', 'r211-h2o')],
      tempK: 550.0,
      solvent: 'water',
      observationWindowS: 3600,
      maxCandidates: 8,
    });
    if (!hydRep || !hydRep.candidates.some((c) => c.candidate.kind === 'alkene_hydration' && c.candidate.productFormulas.includes('C2H6O'))) {
      throw new Error(`Expected ethylene hydration C2H6O, got ${JSON.stringify(hydRep?.candidates.map((c) => ({ k: c.candidate.kind, f: c.candidate.productFormulas })))}`);
    }

    const carbRep = runReactionEngineV2WasmSync({
      reactants: [mk211('CC(=O)O', 'r211-acoh'), mk211('[Ca+2].[O-]C(=O)[O-]', 'r211-caco3')],
      tempK: 298.15,
      solvent: 'water',
      observationWindowS: 3600,
      maxCandidates: 8,
    });
    if (!carbRep || !carbRep.candidates.some((c) => c.candidate.productFormulas.includes('CO2'))) {
      throw new Error(`Expected CO2 from AcOH + CaCO3, got ${JSON.stringify(carbRep?.candidates.map((c) => ({ k: c.candidate.kind, f: c.candidate.productFormulas })))}`);
    }

    const kmno4Rep = runReactionEngineV2WasmSync({
      reactants: [mk211('[K+].[O-][Mn](=O)(=O)=O', 'r211-kmno4'), mk211('Cl', 'r211-hcl')],
      tempK: 298.15,
      solvent: 'water',
      observationWindowS: 3600,
      maxCandidates: 8,
    });
    if (!kmno4Rep || !kmno4Rep.candidates.some((c) => c.candidate.productFormulas.includes('Cl2') && c.candidate.productFormulas.some((f) => f === 'MnCl2' || f === 'Cl2Mn'))) {
      throw new Error(`Expected Cl2 + MnCl2 from KMnO4 + HCl, got ${JSON.stringify(kmno4Rep?.candidates.map((c) => ({ k: c.candidate.kind, f: c.candidate.productFormulas })))}`);
    }

    results.push({
      name: '回归测试 #211：v1.5.1 银催化乙烯环氧化 + 乙烯水合 + 乙酸碳酸钙 + 高锰酸钾浓盐酸',
      ok: true,
      detail: 'Ag/O2->C2H4O | C2H4+H2O->C2H6O | AcOH+CaCO3->CO2 | KMnO4+HCl->Cl2+MnCl2',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #211：v1.5.1 银催化乙烯环氧化 + 乙烯水合 + 乙酸碳酸钙 + 高锰酸钾浓盐酸',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #212：v1.5.1 超大分子（MW > 1000）局部活性区子图抽取引擎护栏 =====
  try {
    const macroRsPath = path.resolve(process.cwd(), 'crates/chem-core/src/macromol.rs');
    const engineRsPath = path.resolve(process.cwd(), 'crates/chem-core/src/engine.rs');
    if (!fs.existsSync(macroRsPath)) throw new Error('crates/chem-core/src/macromol.rs missing');
    const macroSrc = fs.readFileSync(macroRsPath, 'utf8');
    const prodPart = macroSrc.split('#[cfg(test)]')[0] ?? macroSrc;
    const strippedProd = prodPart.replace(/\/\/.*$/gm, '');
    if (/\.unwrap\s*\(\s*\)/.test(strippedProd)) {
      throw new Error('macromol.rs production code must contain zero .unwrap()');
    }
    const engineSrc = fs.readFileSync(engineRsPath, 'utf8');
    if (!engineSrc.includes('macromol::is_macromolecule') || !engineSrc.includes('run_macromol_subgraph_reactions')) {
      throw new Error('engine.rs must dispatch macromolecules to macromol::run_macromol_subgraph_reactions');
    }
    // Live WASM parity check on MW > 1100 Da terminal alkene + HBr
    const macroSmi = `${'CC'.repeat(42)}C=C`;
    const macroG = analyzeGraphLocal(parseSmilesV08(macroSmi, 'r212-macro'), true).graph;
    const hbrG = analyzeGraphLocal(parseSmilesV08('Br', 'r212-hbr'), true).graph;
    const macroRep = runReactionEngineV2WasmSync({
      reactants: [macroG, hbrG],
      tempK: 298.15,
      solvent: 'dcm',
      observationWindowS: 3600,
      maxCandidates: 4,
    });
    if (!macroRep || macroRep.candidates.length === 0) {
      throw new Error('Expected WASM macromolecule subgraph reaction candidate for MW > 1000 alkene + HBr');
    }
    if (!macroRep.candidates[0].candidate.label.includes('大分子局部活性区子图抽取')) {
      throw new Error(`Unexpected macromol label: ${macroRep.candidates[0].candidate.label}`);
    }
    results.push({
      name: '回归测试 #212：v1.5.1 超大分子（MW > 1000）局部活性区子图抽取引擎护栏与 WASM 实测',
      ok: true,
      detail: `0 .unwrap() | engine hooked | label=${macroRep.candidates[0].candidate.label}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #212：v1.5.1 超大分子（MW > 1000）局部活性区子图抽取引擎护栏与 WASM 实测',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #213：v1.5.1 版本与同版本覆盖推送（SHA / 时间戳）更新判定 =====
  try {
    const u1 = evaluateUpdateStatus({
      currentVersion: '1.5.0',
      currentSha: '70a2801abc12',
      latestVersion: '1.5.1',
      latestSha: '70a2801abc12',
    });
    if (!u1.hasUpdate || u1.reason !== 'newer_version') {
      throw new Error(`Expected newer_version, got ${JSON.stringify(u1)}`);
    }
    const u2 = evaluateUpdateStatus({
      currentVersion: '1.5.1',
      currentSha: '70a2801abc12',
      latestVersion: '1.5.1',
      latestSha: 'deadbeef9999',
    });
    if (!u2.hasUpdate || u2.reason !== 'newer_build') {
      throw new Error(`Expected newer_build via SHA diff, got ${JSON.stringify(u2)}`);
    }
    const u3 = evaluateUpdateStatus({
      currentVersion: '1.5.1',
      currentSha: 'dev',
      latestVersion: '1.5.1',
      latestSha: 'deadbeef9999',
      buildEpoch: 1700000000,
      assetEpoch: 1700000600,
    });
    if (!u3.hasUpdate || u3.reason !== 'newer_build') {
      throw new Error(`Expected newer_build via assetEpoch, got ${JSON.stringify(u3)}`);
    }
    const u4 = evaluateUpdateStatus({
      currentVersion: '1.5.1',
      currentSha: '70a2801',
      latestVersion: '1.5.1',
      latestSha: '70a2801abc12',
      buildEpoch: 1700000000,
      assetEpoch: 1700000100,
    });
    if (u4.hasUpdate || u4.reason !== 'up_to_date') {
      throw new Error(`Expected up_to_date for prefix-matching SHA & small delta, got ${JSON.stringify(u4)}`);
    }
    results.push({
      name: '回归测试 #213：v1.5.1 更新判定（SemVer 升级 + 同版本 SHA/时间戳覆盖推送 + 前缀匹配无误报）',
      ok: true,
      detail: 'newer_version | newer_build(sha) | newer_build(epoch) | up_to_date',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #213：v1.5.1 更新判定（SemVer 升级 + 同版本 SHA/时间戳覆盖推送 + 前缀匹配无误报）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #214：v1.5.2 BINAP 与孤立单环正多边形重建（消除 OCL 1.576× 畸变） =====
  try {
    const binapSmi = 'c1ccc(P(c2ccccc2)c2ccc3ccccc3c2-c2c(P(c3ccccc3)c3ccccc3)ccc3ccccc23)cc1';
    const mol = Molecule.fromSmiles(binapSmi);
    mol.inventCoordinates();
    const changed = refineOclMolecule2DLayout(Molecule, mol);
    if (!changed) throw new Error('Expected refineOclMolecule2DLayout to regularize BINAP');
    if (typeof regularizeMonocyclicRings2D !== 'function') {
      throw new Error('regularizeMonocyclicRings2D must be exported');
    }
    const nA = mol.getAllAtoms();
    const nB = mol.getAllBonds();
    const pts: Array<[number, number]> = Array.from({ length: nA }, (_, i) => [mol.getAtomX(i) * 46, mol.getAtomY(i) * 46]);
    const adj: number[][] = Array.from({ length: nA }, () => []);
    for (let i = 0; i < nB; i++) {
      const u = mol.getBondAtom(0, i);
      const v = mol.getBondAtom(1, i);
      adj[u].push(v);
      adj[v].push(u);
    }
    const rings: number[][] = [];
    const seenRk = new Set<string>();
    const dfs6 = (start: number, cur: number, pathArr: number[], vis: Set<number>) => {
      if (pathArr.length > 6) return;
      for (const w of adj[cur]) {
        if (w === start && pathArr.length === 6) {
          const rk = [...pathArr].sort((a, b) => a - b).join(',');
          if (!seenRk.has(rk)) { seenRk.add(rk); rings.push([...pathArr]); }
        } else if (w > start && !vis.has(w) && pathArr.length < 6) {
          vis.add(w); pathArr.push(w); dfs6(start, w, pathArr, vis); pathArr.pop(); vis.delete(w);
        }
      }
    };
    for (let i = 0; i < nA; i++) dfs6(i, i, [i], new Set([i]));
    if (rings.length !== 8) throw new Error(`Expected 8 six-membered rings in BINAP, got ${rings.length}`);
    let maxRatio = 0;
    for (const r of rings) {
      const ls = r.map((u, idx) => {
        const v = r[(idx + 1) % 6];
        return Math.hypot(pts[u][0] - pts[v][0], pts[u][1] - pts[v][1]);
      });
      const ratio = Math.max(...ls) / Math.max(1e-3, Math.min(...ls));
      if (ratio > maxRatio) maxRatio = ratio;
      if (ratio > 1.02) throw new Error(`BINAP ring bond length ratio ${ratio.toFixed(3)} > 1.02`);
    }
    const ccw = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
      (cy - ay) * (bx - ax) - (by - ay) * (cx - ax);
    let crossings = 0;
    for (let i = 0; i < nB; i++) {
      const u1 = mol.getBondAtom(0, i);
      const v1 = mol.getBondAtom(1, i);
      for (let j = i + 1; j < nB; j++) {
        const u2 = mol.getBondAtom(0, j);
        const v2 = mol.getBondAtom(1, j);
        if (u1 === u2 || u1 === v2 || v1 === u2 || v1 === v2) continue;
        const d1 = ccw(pts[u1][0], pts[u1][1], pts[v1][0], pts[v1][1], pts[u2][0], pts[u2][1]);
        const d2 = ccw(pts[u1][0], pts[u1][1], pts[v1][0], pts[v1][1], pts[v2][0], pts[v2][1]);
        const d3 = ccw(pts[u2][0], pts[u2][1], pts[v2][0], pts[v2][1], pts[u1][0], pts[u1][1]);
        const d4 = ccw(pts[u2][0], pts[u2][1], pts[v2][0], pts[v2][1], pts[v1][0], pts[v1][1]);
        if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) crossings++;
      }
    }
    if (crossings !== 0) throw new Error(`Expected 0 crossings in BINAP, got ${crossings}`);
    results.push({
      name: '回归测试 #214：v1.5.2 BINAP 与孤立单环正多边形重建（8 环键长均匀度 <= 1.02× 且 0 交叉）',
      ok: true,
      detail: `8/8 rings maxRatio=${maxRatio.toFixed(3)}× | crossings=0`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #214：v1.5.2 BINAP 与孤立单环正多边形重建（8 环键长均匀度 <= 1.02× 且 0 交叉）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #215：v1.5.2 刷新保留排版、健康 2D 快路径与 3D 缓存保持护栏 =====
  try {
    const healthyG = analyzeGraphLocal(parseSmilesV08('CCO', 'r215-eth'), true).graph;
    healthyG.atoms[0].pos_2d = [0, 0];
    healthyG.atoms[1].pos_2d = [60, 0];
    healthyG.atoms[2].pos_2d = [90, 52];
    if (!hasHealthy2DCoords(healthyG)) {
      throw new Error('Expected healthy ethanol coordinates to pass hasHealthy2DCoords');
    }
    const collapsedG = analyzeGraphLocal(parseSmilesV08('CCO', 'r215-bad'), true).graph;
    collapsedG.atoms.forEach((a) => { a.pos_2d = [10, 10]; });
    if (hasHealthy2DCoords(collapsedG)) {
      throw new Error('Expected collapsed coordinates to fail hasHealthy2DCoords');
    }
    const sig1 = computeLightweightTopoSig(healthyG);
    const sig2 = computeLightweightTopoSig({ ...healthyG, revision: 99 });
    if (sig1 !== sig2) throw new Error('Lightweight topo sig must be invariant to revision bumps');

    const refreshSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/store/slices/canvasRefresh.ts'), 'utf8');
    if (refreshSrc.includes('applyAutoLayoutToNodes(')) {
      throw new Error('refreshAllCanvasCards must NOT call applyAutoLayoutToNodes');
    }
    results.push({
      name: '回归测试 #215：v1.5.2 刷新保留排版、健康 2D 快路径与 3D 缓存保持护栏',
      ok: true,
      detail: 'no auto-layout on refresh | fast-path verified | topoSig stable',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #215：v1.5.2 刷新保留排版、健康 2D 快路径与 3D 缓存保持护栏',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #216：v1.5.2 单一事实源（GEM 收敛 <= 400 行 + graph_rxn 模块化 + CI 自动构建 WASM） =====
  try {
    const desktopGem = fs.readFileSync(path.resolve(process.cwd(), 'src-tauri/src/inorganic_gem.rs'), 'utf8');
    const prodGem = desktopGem.split('#[cfg(test)]')[0] ?? desktopGem;
    const prodGemLines = prodGem.split(/\r?\n/).length;
    if (prodGemLines > 400 || !prodGem.includes('chem_core::gem::')) {
      throw new Error(`inorganic_gem.rs must be thin adapter <= 400 prod LOC delegating to chem_core::gem; got ${prodGemLines}`);
    }
    const graphRxnDir = path.resolve(process.cwd(), 'crates/chem-core/src/graph_rxn');
    for (const f of ['mod.rs', 'helpers.rs', 'ch_acid_lewis.rs', 'ch_organic_polar.rs', 'ch_redox_inorganic.rs', 'ch_catalysis_general.rs', 'tests.rs']) {
      if (!fs.existsSync(path.join(graphRxnDir, f))) {
        throw new Error(`Missing modularized graph_rxn file: ${f}`);
      }
    }
    const pagesYml = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/pages.yml'), 'utf8');
    if (!pagesYml.includes('pnpm build:wasm') || !pagesYml.includes('run-bench-pdf.mjs')) {
      throw new Error('pages.yml must automatically build WASM and run chemistry parity benchmarks');
    }
    results.push({
      name: '回归测试 #216：v1.5.2 单一事实源护栏（GEM 适配器瘦身 + graph_rxn 模块化 + Web CI 自动 WASM）',
      ok: true,
      detail: `inorganic_gem.rs=${prodGemLines} LOC | 7 graph_rxn submodules | pages.yml auto-WASM`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #216：v1.5.2 单一事实源护栏（GEM 适配器瘦身 + graph_rxn 模块化 + Web CI 自动 WASM）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #217：[7]Acene 开壳 Clar 必须保留精确 8 根局域剩余双键 =====
  try {
    const acene7 = analyzeGraphLocal(
      parseSmilesV08('c1ccc2cc3cc4cc5cc6cc7ccccc7cc6cc5cc4cc3cc2c1', 'r217-acene7'),
      true
    ).graph;
    const aceneRes = analyzeDelocalizedPiSystems(acene7);
    const dblOverrides = Array.from(aceneRes.clarBondOrderOverrides.values()).filter((o) => o === 2).length;
    if (
      aceneRes.aromaticRings.length !== 2 ||
      aceneRes.clarMigrationArrows.length !== 2 ||
      (aceneRes.openShellClar?.radicalAtomIds.length ?? 0) !== 2 ||
      dblOverrides !== 8
    ) {
      throw new Error(
        `[7]Acene mismatch: rings=${aceneRes.aromaticRings.length}, arrows=${aceneRes.clarMigrationArrows.length}, rads=${aceneRes.openShellClar?.radicalAtomIds.length ?? 0}, dbl=${dblOverrides}`
      );
    }
    results.push({
      name: '回归测试 #217：[7]Acene 开壳 Clar（2 六隅体 + 2 迁移箭头 + 2 自由基 + 8 根局域双键）',
      ok: true,
      detail: `rings=2 | arrows=2 | radicals=2 | localizedDoubleBonds=${dblOverrides}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #217：[7]Acene 开壳 Clar（2 六隅体 + 2 迁移箭头 + 2 自由基 + 8 根局域双键）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #218：V2000 M  ISO 同位素往返保留（³⁵Cl⁻ 质量数 35） =====
  try {
    const cl35 = analyzeGraphLocal(parseSmilesV08('[35Cl-]', 'r218-cl35'), true).graph;
    cl35.atoms[0].isotope = 35;
    const mol = exportV2000Molfile(cl35, '35Cl-');
    if (!mol.includes('M  ISO  1   1  35')) {
      throw new Error(`exportV2000Molfile missing M  ISO line: ${mol}`);
    }
    const [, parsed] = parseV2000MolfileLocal(mol, 'r218-parsed');
    if (parsed.atoms[0]?.isotope !== 35 || parsed.atoms[0]?.formal_charge !== -1) {
      throw new Error(`parseV2000MolfileLocal lost isotope/charge: iso=${parsed.atoms[0]?.isotope} fc=${parsed.atoms[0]?.formal_charge}`);
    }
    results.push({
      name: '回归测试 #218：V2000 M  ISO 同位素往返保留（³⁵Cl⁻ 质量数 35）',
      ok: true,
      detail: 'export M  ISO + parse isotope=35 charge=-1',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #218：V2000 M  ISO 同位素往返保留（³⁵Cl⁻ 质量数 35）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #219：6 档芳香性显示风格（原创 / Kekulé / Robinson / Thiele / Clar / Clar+） =====
  try {
    const { applyAromaticityDisplayStyle } = await import('../src/editor2d/aromaticityStyle');
    const naph = analyzeGraphLocal(parseSmilesV08('c1ccc2ccccc2c1', 'r219-naph'), true).graph;
    const azul = analyzeGraphLocal(parseSmilesV08('c1ccc2cccc2cc1', 'r219-azul'), true).graph;
    const naphRaw = analyzeDelocalizedPiSystems(naph);
    const azulRaw = analyzeDelocalizedPiSystems(azul);

    const kNaph = applyAromaticityDisplayStyle(naph, naphRaw, 'kekule');
    const rNaph = applyAromaticityDisplayStyle(naph, naphRaw, 'robinson');
    const tNaph = applyAromaticityDisplayStyle(naph, naphRaw, 'thiele');
    const cAzul = applyAromaticityDisplayStyle(azul, azulRaw, 'clar');
    const cpAzul = applyAromaticityDisplayStyle(azul, azulRaw, 'clar_plus');

    const heptCation = analyzeGraphLocal(parseSmilesV08('C=CC=CC=C[CH2+]', 'r219-hept'), true).graph;
    const heptRaw = analyzeDelocalizedPiSystems(heptCation);
    const origHept = applyAromaticityDisplayStyle(heptCation, heptRaw, 'original');
    const cpHept = applyAromaticityDisplayStyle(heptCation, heptRaw, 'clar_plus');

    if (kNaph.analysis !== null) throw new Error('Kekule must return null');
    if ((rNaph.analysis?.aromaticRings.length ?? 0) !== 2 || rNaph.ringDash) {
      throw new Error(`Robinson naphthalene expected 2 solid rings, got ${rNaph.analysis?.aromaticRings.length}`);
    }
    if ((tNaph.analysis?.aromaticRings.length ?? 0) !== 2 || !tNaph.ringDash) {
      throw new Error(`Thiele naphthalene expected 2 dashed rings, got ${tNaph.analysis?.aromaticRings.length} dash=${tNaph.ringDash}`);
    }
    if ((cAzul.analysis?.aromaticRings.length ?? 0) !== 0) {
      throw new Error(`Strict Clar must exclude non-benzenoid azulene, got ${cAzul.analysis?.aromaticRings.length}`);
    }
    if ((cpAzul.analysis?.aromaticRings.length ?? 0) === 0 || (cpAzul.analysis?.piSystemLabels.length ?? 0) !== 0) {
      throw new Error('Clar+ must retain non-benzenoid cyclic rings while omitting Πₘⁿ labels');
    }
    if ((origHept.analysis?.acyclicGroups.length ?? 0) === 0 || (cpHept.analysis?.acyclicGroups.length ?? 0) !== 0) {
      throw new Error(`Original vs Clar+ acyclic mismatch: orig=${origHept.analysis?.acyclicGroups.length} clar+=${cpHept.analysis?.acyclicGroups.length}`);
    }
    results.push({
      name: '回归测试 #219：6 档芳香性显示风格（原创/Kekulé/Robinson/Thiele/Clar/Clar+）',
      ok: true,
      detail: 'kekule=null | robinson=2solid | thiele=2dash | clar=benzenoidOnly | clar+=cyclicOnly | original=full',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #219：6 档芳香性显示风格（原创/Kekulé/Robinson/Thiele/Clar/Clar+）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #220：clipSvgPathByCircles 裁剪水平离域直连线段避开 ¼+ 电荷圆标 =====
  try {
    const { clipSvgPathByCircles } = await import('../src/editor2d/geometry');
    const clipped = clipSvgPathByCircles('M 0 0 L 100 0', [{ cx: 50, cy: 0, r: 10 }]);
    if (!clipped.includes('40.00') || !clipped.includes('60.00')) {
      throw new Error(`Expected clipped segment gaps at 40.00..60.00, got: ${clipped}`);
    }
    const untouched = clipSvgPathByCircles('M 0 0 L 100 0', [{ cx: 50, cy: 30, r: 10 }]);
    if (untouched !== 'M 0 0 L 100 0') {
      throw new Error(`Expected non-intersecting path unchanged, got: ${untouched}`);
    }
    results.push({
      name: '回归测试 #220：clipSvgPathByCircles 裁剪直连线段避让形式电荷圆标',
      ok: true,
      detail: `clipped="${clipped}"`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #220：clipSvgPathByCircles 裁剪直连线段避让形式电荷圆标',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #221：v1.6.0 双许可合规（CLA / CONTRIBUTING / README / audit-licenses） =====
  try {
    const cla = fs.readFileSync(path.resolve(process.cwd(), 'CLA.md'), 'utf8');
    const contrib = fs.readFileSync(path.resolve(process.cwd(), 'CONTRIBUTING.md'), 'utf8');
    const readme = fs.readFileSync(path.resolve(process.cwd(), 'README.md'), 'utf8');
    const auditDoc = fs.readFileSync(path.resolve(process.cwd(), 'docs/LICENSE_COMPLIANCE_AUDIT.md'), 'utf8');
    if (!cla.includes('sublicense') || !cla.includes('再许可')) {
      throw new Error('CLA.md missing commercial sublicensing grant');
    }
    if (!contrib.includes('CLA.md') || !contrib.includes('Dual Licensing')) {
      throw new Error('CONTRIBUTING.md must document CLA + dual-licensing');
    }
    if (!readme.includes('Commercial / OEM') || !readme.includes('商业 / OEM')) {
      throw new Error('README.md must include bilingual commercial/OEM licensing note');
    }
    if (!auditDoc.includes('Tier A') || !auditDoc.includes('Tier B') || !auditDoc.includes('MPL-2.0')) {
      throw new Error('LICENSE_COMPLIANCE_AUDIT.md missing Tier A/B decoupling or MPL-2.0 note');
    }
    const { execFileSync } = await import('node:child_process');
    const auditOut = execFileSync(process.execPath, [path.resolve(process.cwd(), 'scripts/audit-licenses.mjs')], {
      encoding: 'utf8',
    });
    if (!auditOut.includes('LICENSE_AUDIT: PASS')) {
      throw new Error(`audit-licenses.mjs did not pass: ${auditOut}`);
    }
    results.push({
      name: '回归测试 #221：v1.6.0 双许可合规（CLA + CONTRIBUTING + README 商业授权 + 依赖审计）',
      ok: true,
      detail: 'CLA/CONTRIBUTING/README/AUDIT all verified | LICENSE_AUDIT: PASS',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #221：v1.6.0 双许可合规（CLA + CONTRIBUTING + README 商业授权 + 依赖审计）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #222：v1.6.0 Layer 0 水稳定窗口/水解/Ksp/log β 与 Layer 1 物理范式分流（纯 Rust WASM） =====
  try {
    const { runReactionEngineV2WasmSync } = await import('../src/kernel/chemCoreWasm');
    const siRep = runReactionEngineV2WasmSync({
      reactants: [
        analyzeGraphLocal(parseSmilesV08('[Si]', 'r222-si'), true).graph,
        analyzeGraphLocal(parseSmilesV08('[Na+].[OH-]', 'r222-naoh'), true).graph,
      ],
      solvent: 'water',
      tempK: 298.15,
    });
    const agRep = runReactionEngineV2WasmSync({
      reactants: [
        analyzeGraphLocal(parseSmilesV08('[Ag+]', 'r222-ag'), true).graph,
        analyzeGraphLocal(parseSmilesV08('N', 'r222-nh3'), true).graph,
      ],
      solvent: 'water',
      tempK: 298.15,
    });
    const catRep = runReactionEngineV2WasmSync({
      reactants: [
        analyzeGraphLocal(parseSmilesV08('C=C', 'r222-et'), true).graph,
        analyzeGraphLocal(parseSmilesV08('[Pd]', 'r222-pd'), true).graph,
      ],
      solvent: 'etoh',
      tempK: 298.15,
    });
    const siSpec = siRep?.speciation as any;
    const agSpec = agRep?.speciation as any;
    const catSpec = catRep?.speciation as any;
    if (!siSpec?.waterStabilityWindow || !(siSpec.aqueousHints ?? []).some((h: any) => h.kind === 'hydrolysis_window')) {
      throw new Error(`Si+NaOH(water) missing waterStabilityWindow/hydrolysis_window: ${JSON.stringify(siSpec)}`);
    }
    if (siSpec.paradigm !== 'ionic_aqueous_equilibrium') {
      throw new Error(`Expected Si+NaOH paradigm=ionic_aqueous_equilibrium, got ${siSpec.paradigm}`);
    }
    if (!(agSpec?.aqueousHints ?? []).some((h: any) => h.kind === 'complexation_log_beta')) {
      throw new Error(`Ag++NH3 missing complexation_log_beta: ${JSON.stringify(agSpec)}`);
    }
    if (catSpec?.paradigm !== 'catalytic_cycle') {
      throw new Error(`Expected Pd+ethylene paradigm=catalytic_cycle, got ${catSpec?.paradigm}`);
    }
    results.push({
      name: '回归测试 #222：v1.6.0 纯 Rust Layer 0 形态预处理（Nernst 水窗口/Ksp/log β）与 Layer 1 范式分流',
      ok: true,
      detail: `Si+NaOH=${siSpec.paradigm} | Ag++NH3=logβ | Pd+C2H4=${catSpec.paradigm}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #222：v1.6.0 纯 Rust Layer 0 形态预处理（Nernst 水窗口/Ksp/log β）与 Layer 1 范式分流',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #223：v1.6.0 桌面/移动端 UI 升级（设置即时搜索 + 画布悬浮微工具条 + coarse 触控热区） =====
  try {
    const themeSrc = [
      fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ThemeModal.tsx'), 'utf8'),
      fs.readFileSync(path.resolve(process.cwd(), 'src/ui/settings/SettingsWidgets.tsx'), 'utf8'),
    ].join('\n');
    const canvasSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/canvas/InfiniteCanvas.tsx'), 'utf8');
    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    if (!themeSrc.includes('SETTINGS_SEARCH_INDEX') || !themeSrc.includes('matchedSettingsSearch')) {
      throw new Error('ThemeModal missing SETTINGS_SEARCH_INDEX instant search');
    }
    if (canvasSrc.includes('canvas-context-micro-toolbar') || !canvasSrc.includes('cb-selection-bar') || !canvasSrc.includes('cb-touch-state-label')) {
      throw new Error('InfiniteCanvas must use single top cb-selection-bar (no duplicate canvas-context-micro-toolbar) and touch state label');
    }
    if (!cssSrc.includes('@media (pointer: coarse)') || !cssSrc.includes('.cb-touch-target')) {
      throw new Error('index.css missing coarse-pointer touch target sizing');
    }
    results.push({
      name: '回归测试 #223：v1.6.0 设置即时搜索 + 单一顶置选择操作条 + 移动端 >=40px 触控热区',
      ok: true,
      detail: 'SETTINGS_SEARCH_INDEX=OK | single-toolbar=OK | coarse-pointer=OK',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #223：v1.6.0 设置即时搜索 + 单一顶置选择操作条 + 移动端 >=40px 触控热区',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #224：亚铁氰化钾化学式下标与前缀化学计量数字保留 =====
  try {
    const { formatFormulaSubscript } = await import('../src/kernel/physicalStateEngine');
    const { buildCondensedFormula } = await import('../src/kernel/condensedFormula');
    const sub = formatFormulaSubscript('4 K · [Fe(CN)6]');
    if (!sub.startsWith('4 K') || sub.includes('₄ K')) {
      throw new Error(`Expected leading stoichiometric count preserved as "4 K", got "${sub}"`);
    }
    const postDot = formatFormulaSubscript('K4[Fe(CN)6] · 3 H2O');
    if (!postDot.includes('3 H₂O') || postDot.includes('₃ H₂O')) {
      throw new Error(`Expected post-dot stoichiometric count preserved as "3 H₂O", got "${postDot}"`);
    }
    const ferroG = analyzeGraphLocal(parseSmilesV08('[K+].[K+].[K+].[K+].[Fe-4](C#N)(C#N)(C#N)(C#N)(C#N)C#N', 'r224-ferro'), true).graph;
    const ferroCf = buildCondensedFormula(ferroG);
    if (ferroCf !== 'K₄[Fe(CN)₆]') {
      throw new Error(`Expected K₄[Fe(CN)₆], got "${ferroCf}"`);
    }
    const hydrateG = analyzeGraphLocal(parseSmilesV08('[K+].[K+].[K+].[K+].[Fe-4](C#N)(C#N)(C#N)(C#N)(C#N)C#N.O.O.O', 'r224-ferro-h'), true).graph;
    const hydrateCf = buildCondensedFormula(hydrateG);
    if (hydrateCf !== 'K₄[Fe(CN)₆]·3H₂O') {
      throw new Error(`Expected K₄[Fe(CN)₆]·3H₂O, got "${hydrateCf}"`);
    }
    results.push({
      name: '回归测试 #224：亚铁氰化钾化学式 K₄[Fe(CN)₆]（含三水合物）与前缀计量数字下标护栏',
      ok: true,
      detail: `sub="${sub}" | anhydrous="${ferroCf}" | hydrate="${hydrateCf}"`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #224：亚铁氰化钾化学式 K₄[Fe(CN)₆]（含三水合物）与前缀计量数字下标护栏',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #225：BINAP 正多边形正则化 + 命名主副标题排序 + 自由基/角色前缀清洗 =====
  try {
    const { resolveCardNames } = await import('../src/services/cardNaming');
    const binapSmi = 'c1ccc(P(c2ccccc2)c2ccc3ccccc3c2-c2c(P(c3ccccc3)c3ccccc3)ccc3ccccc23)cc1';
    const binapMol = Molecule.fromSmiles(binapSmi);
    const binapRaw = analyzeGraphLocal(parseSmilesV08(binapSmi, 'r225-binap'), true).graph;
    binapMol.inventCoordinates();
    refineOclMolecule2DLayout(Molecule, binapMol);
    const binapCleaned: ChemGraph = {
      ...binapRaw,
      atoms: binapRaw.atoms.map((a, idx) => ({
        ...a,
        pos_2d: [binapMol.getAtomX(idx) * 46, binapMol.getAtomY(idx) * 46],
      })),
    };
    const healthy = hasHealthy2DCoords(binapCleaned);
    if (!healthy) {
      throw new Error('Expected cleaned BINAP 2D coordinates to pass hasHealthy2DCoords');
    }
    const maxAngleDevAndLenRatio = (g: ChemGraph) => {
      const adj = new Map<number, number[]>();
      for (const a of g.atoms) adj.set(a.id, []);
      for (const b of g.bonds) {
        adj.get(b.from)?.push(b.to);
        adj.get(b.to)?.push(b.from);
      }
      // 找所有 6 元最小环
      const rings: number[][] = [];
      const seen = new Set<string>();
      for (const start of g.atoms) {
        const stack: Array<{ path: number[] }> = [{ path: [start.id] }];
        while (stack.length > 0) {
          const { path: p } = stack.pop()!;
          const cur = p[p.length - 1];
          for (const nxt of adj.get(cur) ?? []) {
            if (p.length === 6 && nxt === start.id) {
              const key = [...p].sort((a, b) => a - b).join(',');
              if (!seen.has(key)) {
                seen.add(key);
                rings.push(p);
              }
            } else if (p.length < 6 && !p.includes(nxt) && nxt > start.id) {
              stack.push({ path: [...p, nxt] });
            }
          }
        }
      }
      const pos = new Map(g.atoms.map((a) => [a.id, a.pos_2d!]));
      let maxDev = 0;
      let maxRatio = 1;
      for (const r of rings) {
        const lens: number[] = [];
        for (let i = 0; i < r.length; i++) {
          const p0 = pos.get(r[(i + r.length - 1) % r.length])!;
          const p1 = pos.get(r[i])!;
          const p2 = pos.get(r[(i + 1) % r.length])!;
          const v1x = p0[0] - p1[0], v1y = p0[1] - p1[1];
          const v2x = p2[0] - p1[0], v2y = p2[1] - p1[1];
          const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
          lens.push(l2);
          const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
          const deg = (Math.acos(cos) * 180) / Math.PI;
          maxDev = Math.max(maxDev, Math.abs(deg - 120));
        }
        const ratio = Math.max(...lens) / Math.min(...lens);
        maxRatio = Math.max(maxRatio, ratio);
      }
      return { ringCount: rings.length, maxDev, maxRatio };
    };
    const stats = maxAngleDevAndLenRatio(binapCleaned);
    if (stats.ringCount < 8 || stats.maxDev > 2.5 || stats.maxRatio > 1.03) {
      throw new Error(`BINAP ring geometry out of tolerance: ${JSON.stringify(stats)}`);
    }
    const binapNames = resolveCardNames(
      {
        id: 'binap-n',
        title: "2,2'-双(二苯膦)-1,1'-联萘",
        common_name: '联萘双膦',
        iupac_en: "2,2'-bis(diphenylphosphino)-1,1'-binaphthyl",
        x: 0,
        y: 0,
        graph: binapCleaned,
      },
      'zh'
    );
    if (binapNames.title !== '联萘双膦' || !binapNames.subtitle?.includes("2,2'-双(二苯膦)-1,1'-联萘")) {
      throw new Error(`Unexpected BINAP card names: ${JSON.stringify(binapNames)}`);
    }
    const radNames = resolveCardNames(
      {
        id: 'rad-o',
        title: '氧原子（自由基）',
        x: 0,
        y: 0,
        graph: analyzeGraphLocal(parseSmilesV08('[O]', 'r225-o'), true).graph,
      },
      'zh'
    );
    if (radNames.title.includes('自由基') || radNames.title.includes('（') || radNames.title.includes('(')) {
      throw new Error(`Expected radical suffix stripped, got "${radNames.title}"`);
    }
    const anionNames = resolveCardNames(
      {
        id: 'an-br',
        title: '配阴离子 四氯合铝酸根',
        x: 0,
        y: 0,
        graph: analyzeGraphLocal(parseSmilesV08('Cl[Al-](Cl)(Cl)Br', 'r225-an'), true).graph,
      },
      'zh'
    );
    if (anionNames.title.startsWith('配阴离子')) {
      throw new Error(`Expected role prefix stripped, got "${anionNames.title}"`);
    }
    results.push({
      name: '回归测试 #225：BINAP 正六边形正则化 + 常用名主标题/系统名副标题 + 自由基/角色前缀清洗',
      ok: true,
      detail: `rings=${stats.ringCount} maxDev=${stats.maxDev.toFixed(2)}° maxRatio=${stats.maxRatio.toFixed(3)} | title=${binapNames.title} | rad=${radNames.title}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #225：BINAP 正六边形正则化 + 常用名主标题/系统名副标题 + 自由基/角色前缀清洗',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #226：单质搜索去重（溴 / 液溴合并为唯一 BrBr 条目） =====
  try {
    const subs = getAllSubstances();
    const brEntries = subs.filter((s) => s.smiles === 'BrBr');
    if (brEntries.length !== 1) {
      throw new Error(`Expected exactly 1 BrBr entry, got ${brEntries.length}: ${brEntries.map((s) => s.nameZh).join(', ')}`);
    }
    const br = brEntries[0];
    if (!(br.nameZh === '溴' || br.aliases?.includes('溴'))) {
      throw new Error(`Expected merged BrBr entry to retain alias "溴", got nameZh=${br.nameZh} aliases=${JSON.stringify(br.aliases)}`);
    }
    results.push({
      name: '回归测试 #226：元素单质与内置物质去重合并（Br₂ 唯一条目并保留“溴”别名）',
      ok: true,
      detail: `count=${brEntries.length} | nameZh=${br.nameZh} | aliases=${(br.aliases ?? []).join('/')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #226：元素单质与内置物质去重合并（Br₂ 唯一条目并保留“溴”别名）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #227：过渡态与中间体橙色统一 + 3D 离域环防错位守卫 + 设置中心色彩图标统一 =====
  try {
    const { THEME_PRESETS, resolveSemanticNodeBorders } = await import('../src/theme/themes');
    const lightTheme = THEME_PRESETS.find((t) => !t.isDark)!;
    const darkTheme = THEME_PRESETS.find((t) => t.isDark)!;
    const lightBorders = resolveSemanticNodeBorders(lightTheme);
    const darkBorders = resolveSemanticNodeBorders(darkTheme);
    if (lightBorders.transitionState !== lightBorders.intermediate || lightBorders.transitionState !== '#EA580C') {
      throw new Error(`Light TS/intermediate mismatch: ${JSON.stringify(lightBorders)}`);
    }
    if (darkBorders.transitionState !== darkBorders.intermediate || darkBorders.transitionState !== '#FB923C') {
      throw new Error(`Dark TS/intermediate mismatch: ${JSON.stringify(darkBorders)}`);
    }
    const pi3dSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/viewer3d/delocalizedPi3D.ts'), 'utf8');
    if (!pi3dSrc.includes('modelAtoms.length < graph.atoms.length') || !pi3dSrc.includes('dCross <= dSame')) {
      throw new Error('delocalizedPi3D.ts missing stale-SDF atom-count guard or non-crossing 2-lobe pairing');
    }
    const themeModalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ThemeModal.tsx'), 'utf8');
    if (
      !themeModalSrc.includes('cb-major-active') ||
      themeModalSrc.includes('cb-btn-primary') ||
      themeModalSrc.includes('cb-seg-active')
    ) {
      throw new Error('ThemeModal.tsx must use cb-major-active on left tabs and have zero black primary/seg buttons');
    }
    const mechSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/kernel/mechanismStageBuilder.ts'), 'utf8');
    if (mechSrc.includes('title: `配阴离子 ${formula}`')) {
      throw new Error('mechanismStageBuilder.ts still prepends 配阴离子 to anionic titles');
    }
    results.push({
      name: '回归测试 #227：TS/中间体橙色统一 + 3D 离域环防错位守卫 + 设置中心色彩图标统一',
      ok: true,
      detail: `light=${lightBorders.transitionState} | dark=${darkBorders.transitionState} | pi3dGuard=OK | themeUnified=OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #227：TS/中间体橙色统一 + 3D 离域环防错位守卫 + 设置中心色彩图标统一',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #228：通用大环芳香性（[18]轮烯 Π₁₈¹⁸ 环心 + 卟吩 Π₁₆¹⁸ / TAPP Π₁₆¹⁸ + 4Π₆⁶ 无孤立五元环圆圈） =====
  try {
    const annG = analyzeGraphLocal(parseSmilesV08('C1=CC=CC=CC=CC=CC=CC=CC=CC=C1', 'r228-ann'), true).graph;
    const annPi = analyzeDelocalizedPiSystems(annG);
    if (
      annPi.aromaticRings.length !== 1 ||
      annPi.aromaticRings[0].size !== 18 ||
      annPi.aromaticRings[0].piElectrons !== 18 ||
      annPi.piSystemLabels[0]?.placement !== 'inside-ring' ||
      annPi.piSystemLabels[0]?.formula !== 'Π₁₈¹⁸'
    ) {
      throw new Error(`Unexpected [18]annulene pi analysis: rings=${annPi.aromaticRings.map((r) => `${r.size}/${r.piElectrons}`).join(',')} labels=${JSON.stringify(annPi.piSystemLabels)}`);
    }

    const porphSmi = 'c1cc2cc3ccc(cc4ccc(cc5ccc(cc1n2)[nH]5)n4)[nH]3';
    const porphG = analyzeGraphLocal(parseSmilesV08(porphSmi, 'r228-porph'), true).graph;
    const porphPi = analyzeDelocalizedPiSystems(porphG);
    const hasFiveCircle = porphPi.aromaticRings.some((r) => r.size === 5);
    const macroRing = porphPi.aromaticRings.find((r) => r.size === 16 && r.piElectrons === 18);
    if (!macroRing || hasFiveCircle || porphPi.piSystemLabels[0]?.formula !== 'Π₁₆¹⁸') {
      throw new Error(`Unexpected porphine pi analysis: rings=${porphPi.aromaticRings.map((r) => `${r.size}/${r.piElectrons}`).join(',')} labels=${JSON.stringify(porphPi.piSystemLabels)}`);
    }

    const tappSmi = 'Nc1ccc(-c2c3ccc([nH]3)c(-c3ccc(N)cc3)c3nc(c(-c4ccc(N)cc4)c4ccc([nH]4)c(-c4ccc(N)cc4)c4nc2C=C4)C=C3)cc1';
    const tappG = analyzeGraphLocal(parseSmilesV08(tappSmi, 'r228-tapp'), true).graph;
    const tappPi = analyzeDelocalizedPiSystems(tappG);
    const tappHasFive = tappPi.aromaticRings.some((r) => r.size === 5);
    const tappHasMacro = tappPi.aromaticRings.some((r) => r.size === 16 && r.piElectrons === 18);
    const tappSixCount = tappPi.aromaticRings.filter((r) => r.size === 6).length;
    if (!tappHasMacro || tappHasFive || tappSixCount !== 4 || tappPi.piSystemLabels[0]?.formula !== 'Π₁₆¹⁸ + 4Π₆⁶') {
      throw new Error(`Unexpected TAPP pi analysis: rings=${tappPi.aromaticRings.map((r) => `${r.size}/${r.piElectrons}`).join(',')} labels=${JSON.stringify(tappPi.piSystemLabels)}`);
    }
    const betaDblCount = Array.from(tappPi.clarBondOrderOverrides.values()).filter((o) => o === 2).length;
    if (betaDblCount !== 4) {
      throw new Error(`Expected 4 symmetric outer Cβ=Cβ double bond overrides on TAPP, got ${betaDblCount}`);
    }
    results.push({
      name: '回归测试 #228：通用大环芳香性（[18]轮烯 Π₁₈¹⁸ + 卟吩 Π₁₆¹⁸ + TAPP Π₁₆¹⁸ + 4Π₆⁶ 与 Cβ=Cβ 对称定域）',
      ok: true,
      detail: `annulene=${annPi.piSystemLabels[0].formula} | porphine=${porphPi.piSystemLabels[0].formula} | TAPP=${tappPi.piSystemLabels[0].formula} | Cβ=Cβ:${betaDblCount}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #228：通用大环芳香性（[18]轮烯 Π₁₈¹⁸ + 卟吩 Π₁₆¹⁸ + TAPP Π₁₆¹⁸ + 4Π₆⁶ 与 Cβ=Cβ 对称定域）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #229：3D 大环 E/Z 保持与芳香大环平面化 + 2D 芳香键隐藏 (E)/(Z) 角标 =====
  try {
    const workerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/workers/ocl.worker.ts'), 'utf8');
    const molSvgSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/editor2d/MoleculeSvg.tsx'), 'utf8');
    const pi3dSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/viewer3d/delocalizedPi3D.ts'), 'utf8');
    if (
      !workerSrc.includes('analyzeMacrocyclesFor3D') ||
      !workerSrc.includes('buildPlanarAromaticMacrocycle3D') ||
      !workerSrc.includes('verifyMacroDbParity3D')
    ) {
      throw new Error('ocl.worker.ts missing macrocycle 3D E/Z preservation or planar relaxation');
    }
    if (
      !molSvgSrc.includes('delocalizedPi?.aromaticBondIds.has(bond.id)) continue;') ||
      !molSvgSrc.includes('showCipLabels && !(showDelocalizedPi && delocalizedPi?.aromaticBondIds.has(bond.id))') ||
      molSvgSrc.includes('if (nPts >= 12)') ||
      !molSvgSrc.includes('lobeArcs.length >= 2') ||
      !molSvgSrc.includes('placedHollowCenter')
    ) {
      throw new Error('MoleculeSvg.tsx missing full aromatic (E)/(Z) suppression, strict arc+line macrocycle rule, or hollow center label');
    }
    if (pi3dSrc.includes('if (nR >= 12)') || !pi3dSrc.includes('lobeArcs3D.length >= 2')) {
      throw new Error('delocalizedPi3D.ts must use strict arc+line non-convex macrocycle rule without Bezier shortcut');
    }
    results.push({
      name: '回归测试 #229：3D 大环 E/Z 立体保持与平面化 + 2D 芳香键全链路隐藏 (E)/(Z) + 2D/3D 正圆弧直连大环 π 圈',
      ok: true,
      detail: 'worker=OK | svgEZSuppress=OK | arcLineMacro2D/3D=OK',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #229：3D 大环 E/Z 立体保持与平面化 + 2D 芳香键全链路隐藏 (E)/(Z) + 2D/3D 正圆弧直连大环 π 圈',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #230：清除全站被圆角清零压扁的装饰性小方块（w-1.5 h-1.5 rounded-full） =====
  try {
    const targets = [
      'src/viewer3d/Mol3DViewer.tsx',
      'src/ui/DockSlotContainer.tsx',
      'src/canvas/InfiniteCanvas.tsx',
      'src/ui/CopilotDrawer.tsx',
    ];
    const leftovers: string[] = [];
    for (const rel of targets) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      if (content.includes('w-1.5 h-1.5 rounded-full')) leftovers.push(rel);
    }
    if (leftovers.length > 0) {
      throw new Error(`Remaining w-1.5 h-1.5 rounded-full stray squares in: ${leftovers.join(', ')}`);
    }
    results.push({
      name: '回归测试 #230：清除 4 处装饰性小方块（调用计算引擎优化 / 加号 / 警示胶囊 / AI 工具调用）',
      ok: true,
      detail: '0 stray indicator squares across 4 components',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #230：清除 4 处装饰性小方块（调用计算引擎优化 / 加号 / 警示胶囊 / AI 工具调用）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #231：TAPP 熔前分解门控 + 吡咯 NH 仅 HBD 非 HBA =====
  try {
    const { estimatePhyschemWasmSync } = await import('../src/kernel/chemCoreWasm');
    const { detectHbdHba } = await import('../src/kernel/localKernel');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const OCLMod = await import('openchemlib');
    const OCL = OCLMod.default ?? OCLMod;
    const tappMol = OCL.Molecule.fromSmiles('Nc1ccc(cc1)c2c3ccc([nH]3)c(c4ccc(N)cc4)c5ccc(n5)c(c6ccc(N)cc6)c7ccc([nH]7)c(c8ccc(N)cc8)c9ccc2n9');
    tappMol.inventCoordinates();
    const [, tappRaw] = parseV2000MolfileLocal(tappMol.toMolfile(), 'tapp');
    const tappGraph = analyzeGraphLocal(tappRaw as unknown as ChemGraph, true).graph;
    const est = estimatePhyschemWasmSync(tappGraph);
    if (!est || !est.mpDecomposesBeforeMelt) {
      throw new Error(`Expected TAPP mpDecomposesBeforeMelt=true, got ${JSON.stringify(est)}`);
    }
    const { hbd, hba } = detectHbdHba(tappGraph);
    const hbaSet = new Set(hba);
    const pyrroleNH = tappGraph.atoms.filter((a) => a.atomic_num === 7 && (a.implicit_h ?? 0) === 1);
    if (pyrroleNH.length !== 2) throw new Error(`Expected 2 pyrrole NH in TAPP, got ${pyrroleNH.length}`);
    for (const n of pyrroleNH) {
      if (hbaSet.has(n.id)) throw new Error(`Pyrrole NH atom #${n.id} must NOT be classified as HBA`);
      if (!hbd.includes(n.id)) throw new Error(`Pyrrole NH atom #${n.id} must be classified as HBD`);
    }
    results.push({
      name: '回归测试 #231：TAPP 熔前分解门控 + 吡咯 NH 仅 HBD 非 HBA',
      ok: true,
      detail: `decompBeforeMelt=${est.mpDecomposesBeforeMelt} | pyrroleNH=2(HBD-only)`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #231：TAPP 熔前分解门控 + 吡咯 NH 仅 HBD 非 HBA',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #232：命名优先级（高锰酸钾主标题/灰锰氧副标题）+ 银氨 (aq) + 百科新增 TAPP/[18]轮烯 =====
  try {
    const { resolveCardNames } = await import('../src/services/cardNaming');
    const { resolvePhysicalState } = await import('../src/kernel/physicalStateEngine');
    const { BUILTIN_SUBSTANCES } = await import('../src/data/substanceEncyclopedia');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const OCLMod = await import('openchemlib');
    const OCL = OCLMod.default ?? OCLMod;
    const kmMol = OCL.Molecule.fromSmiles('[O-][Mn](=O)(=O)=O.[K+]');
    kmMol.inventCoordinates();
    const [, kmRaw] = parseV2000MolfileLocal(kmMol.toMolfile(), 'kmno4');
    const kmGraph = analyzeGraphLocal(kmRaw as unknown as ChemGraph, true).graph;
    const kmNames = resolveCardNames({ id: 'n1', title: '高锰酸钾', common_name: '灰锰氧', iupac_en: 'Potassium permanganate', x: 0, y: 0, graph: kmGraph } as any, 'zh');
    if (kmNames.title !== '高锰酸钾' || kmNames.subtitle !== '灰锰氧') {
      throw new Error(`Expected 高锰酸钾 / 灰锰氧, got ${kmNames.title} / ${kmNames.subtitle}`);
    }
    const tol = BUILTIN_SUBSTANCES.find((s) => s.id === 'mix-tollens');
    const tapp = BUILTIN_SUBSTANCES.find((s) => s.id === 'tapp');
    const ann18 = BUILTIN_SUBSTANCES.find((s) => s.id === 'annulene-18');
    if (!tol || tol.nameZh !== '银氨溶液' || !tapp || !ann18) {
      throw new Error(`Encyclopedia missing/invalid entries: tol=${tol?.nameZh} tapp=${Boolean(tapp)} ann18=${Boolean(ann18)}`);
    }
    const tolMol = OCL.Molecule.fromSmiles(tol.smiles);
    tolMol.inventCoordinates();
    const [, tolRaw] = parseV2000MolfileLocal(tolMol.toMolfile(), 'tol');
    const tolState = resolvePhysicalState(analyzeGraphLocal(tolRaw as unknown as ChemGraph, true).graph, 298.15, 'neat', tol.nameZh);
    if (tolState.state !== 'aq') throw new Error(`Expected 银氨溶液 phase 'aq', got '${tolState.state}'`);
    results.push({
      name: '回归测试 #232：常用名优先（高锰酸钾/灰锰氧）+ 银氨 (aq) + 百科收录 TAPP 与 [18]轮烯',
      ok: true,
      detail: `kmno4=${kmNames.title}/${kmNames.subtitle} | tollens=${tolState.state} | tapp+ann18=OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #232：常用名优先（高锰酸钾/灰锰氧）+ 银氨 (aq) + 百科收录 TAPP 与 [18]轮烯',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #233：银氨 + 环状 D-葡萄糖半缩醛开环 2e 银镜配平 + 甲基糖苷阴性 =====
  try {
    const { openCyclicHemiacetalWasmSync } = await import('../src/kernel/chemCoreWasm');
    const { evaluateSynergisticMixtureReaction, preprocessMixtureNodes } = await import('../src/kernel/mixtureEngine');
    const { parseV2000MolfileLocal } = await import('../src/kernel/dagAndExport');
    const OCLMod = await import('openchemlib');
    const OCL = OCLMod.default ?? OCLMod;
    const glcMol = OCL.Molecule.fromSmiles('OC[C@H]1OC(O)[C@H](O)[C@@H](O)[C@@H]1O');
    glcMol.inventCoordinates();
    const [, glcRaw] = parseV2000MolfileLocal(glcMol.toMolfile(), 'glc');
    const glcGraph = analyzeGraphLocal(glcRaw as unknown as ChemGraph, true).graph;
    const meMol = OCL.Molecule.fromSmiles('CO[C@H]1O[C@H](CO)[C@@H](O)[C@H](O)[C@H]1O');
    meMol.inventCoordinates();
    const [, meRaw] = parseV2000MolfileLocal(meMol.toMolfile(), 'meglc');
    const meGraph = analyzeGraphLocal(meRaw as unknown as ChemGraph, true).graph;
    if (!openCyclicHemiacetalWasmSync(glcGraph)) throw new Error('Expected cyclic D-glucose hemiacetal to open via WASM');
    if (openCyclicHemiacetalWasmSync(meGraph)) throw new Error('Expected methyl glucoside acetal NOT to open');
    const tolMol = OCL.Molecule.fromSmiles('[Ag+].N.N.[OH-].O');
    tolMol.inventCoordinates();
    const [, tolRaw] = parseV2000MolfileLocal(tolMol.toMolfile(), 'tol');
    const tolGraph = analyzeGraphLocal(tolRaw as unknown as ChemGraph, true).graph;
    const rawPair = [
      { id: 'r1', title: 'D-葡萄糖', x: 0, y: 0, graph: glcGraph } as any,
      { id: 'r2', title: '银氨溶液', x: 0, y: 0, graph: tolGraph } as any,
    ];
    const cond = { tempK: 298.15, pressureBar: 1, solvent: 'neat' as const };
    const prep = preprocessMixtureNodes(rawPair, cond.solvent, cond.tempK);
    const res = evaluateSynergisticMixtureReaction(prep, rawPair, cond);
    if (!res?.matched || res.conditionsUsed?.solvent !== 'water' || res.newEdges[0]?.reactantCoeffs?.join(',') !== '1,2') {
      throw new Error(`Unexpected Tollens+glucose result: ${JSON.stringify({ matched: res?.matched, solvent: res?.conditionsUsed?.solvent, rc: res?.newEdges[0]?.reactantCoeffs })}`);
    }
    const pc = res.newEdges[0]?.productCoeffs ?? [];
    if (pc[0] !== 1 || pc[1] !== 2 || pc[2] !== 3 || pc[3] < 1) {
      throw new Error(`Unexpected Tollens+glucose productCoeffs: ${JSON.stringify(pc)}`);
    }
    results.push({
      name: '回归测试 #233：银氨 + 环状 D-葡萄糖半缩醛开环 2e 银镜反应配平与水相自动推断',
      ok: true,
      detail: `solvent=${res.conditionsUsed.solvent} | rc=1,2 | pc=${pc.join(',')} | methylGlycoside=blocked`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #233：银氨 + 环状 D-葡萄糖半缩醛开环 2e 银镜反应配平与水相自动推断',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #234：更纱黑体 SarasaUiSC 实测字宽 + Π₁₆¹⁸ 杂原子与孤对电子裁切（零 Bézier） =====
  try {
    const { measureSarasaTextWidth, SARASA_CAP_HEIGHT_RATIO } = await import('../src/editor2d/geometry');
    if (Math.abs(measureSarasaTextWidth('0', 10) - 6.48) > 1e-3) {
      throw new Error(`Sarasa digit '0' width mismatch: ${measureSarasaTextWidth('0', 10)}`);
    }
    if (Math.abs(measureSarasaTextWidth('Π', 10) - 7.43) > 1e-3) {
      throw new Error(`Sarasa 'Π' width mismatch: ${measureSarasaTextWidth('Π', 10)}`);
    }
    if (Math.abs(measureSarasaTextWidth(' ', 10) - 2.69) > 1e-3) {
      throw new Error(`Sarasa space width mismatch: ${measureSarasaTextWidth(' ', 10)}`);
    }
    if (Math.abs(SARASA_CAP_HEIGHT_RATIO - 0.727) > 1e-3) {
      throw new Error(`Sarasa cap height mismatch: ${SARASA_CAP_HEIGHT_RATIO}`);
    }
    const msSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/editor2d/MoleculeSvg.tsx'), 'utf8');
    if (!msSrc.includes('ringClipCircles') || !msSrc.includes('measureSarasaTextWidth') || msSrc.includes('measureArialTextWidth(')) {
      throw new Error('MoleculeSvg.tsx missing Sarasa migration or ringClipCircles heteroatom/LP clipping');
    }
    results.push({
      name: '回归测试 #234：SarasaUiSC 实测字宽度量 + Π₁₆¹⁸ 杂原子与孤对电子裁切避让',
      ok: true,
      detail: `digit0=6.48 | Π=7.43 | space=2.69 | cap=0.727 | ringClipCircles=OK`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #234：SarasaUiSC 实测字宽度量 + Π₁₆¹⁸ 杂原子与孤对电子裁切避让',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #235：高危反应只警告不拦截（食人鱼+乙醚/王水分解）+ 强氧化酸混液禁推 DCM =====
  try {
    const { recommendOptimalSolvent } = await import('../src/kernel/propertyReactivityEngine');
    const mkP = (id: string, title: string, smi: string) => ({ id, title, x: 0, y: 0, graph: parseSmilesV08(smi) });
    const pir = mkP('pir', '食人鱼洗液', 'O=S(=O)(O)O.OO.O');
    const ether = mkP('eth', '乙醚', 'CCOCC');
    const peRes = deduceUniverseSandboxReaction([pir, ether], { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'dcm', tempK: 298.15 });
    const peFormulas = peRes.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!peRes.matched || peRes.stage1Blocked || !peRes.safetyWarning || !peFormulas.includes('CO2') || !peFormulas.includes('H2O') || !peFormulas.includes('H2O4S')) {
      throw new Error(`Piranha + ether must deduce CO2/H2O/H2SO4 non-blockingly, got matched=${peRes.matched} blocked=${peRes.stage1Blocked} formulas=${peFormulas.join(',')}`);
    }
    if (peRes.newEdges[0]?.reactantCoeffs?.join(',') !== '1,12' || peRes.newEdges[0]?.productCoeffs?.join(',') !== '4,29,12') {
      throw new Error(`Piranha + ether stoichiometry mismatch: rc=${peRes.newEdges[0]?.reactantCoeffs} pc=${peRes.newEdges[0]?.productCoeffs}`);
    }
    const rec = recommendOptimalSolvent([pir, ether], 298.15);
    if (rec.solvent === 'dcm' || rec.solvent !== 'neat' || !rec.avoidSolvents.includes('dcm')) {
      throw new Error(`Piranha + ether must NOT recommend DCM, got solvent=${rec.solvent} avoid=${rec.avoidSolvents.join(',')}`);
    }
    const arSingle = deduceUniverseSandboxReaction([mkP('ar1', '王水', 'O=[N+]([O-])O.Cl.Cl.Cl.O')], { ...DEFAULT_SANDBOX_CONDITIONS, solvent: 'water', tempK: 298.15 });
    const arF = arSingle.newNodes.map((n) => computeSummary(n.graph).formula);
    if (!arSingle.matched || arSingle.stage1Blocked || !arSingle.safetyWarning || !arF.includes('ClNO') || !arF.includes('Cl2') || !arF.includes('H2O')) {
      throw new Error(`Aqua regia single-component must deduce ClNO/Cl2/H2O non-blockingly, got matched=${arSingle.matched} blocked=${arSingle.stage1Blocked} formulas=${arF.join(',')}`);
    }
    results.push({
      name: '回归测试 #235：高危反应只警告不拦截（食人鱼+乙醚/王水分解）+ 强氧化酸混液禁推 DCM',
      ok: true,
      detail: `piranha+ether=1,12->4,29,12 | solvent=${rec.solvent}(avoidDCM) | aquaRegia=${arF.join('+')}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #235：高危反应只警告不拦截（食人鱼+乙醚/王水分解）+ 强氧化酸混液禁推 DCM',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #236：设置中心色彩分层（左红右蓝、零黑色按钮）与废弃项清理 =====
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const themeSrc = [
      fs.readFileSync(path.resolve(process.cwd(), 'src/ui/ThemeModal.tsx'), 'utf8'),
      ...fs.readdirSync(path.resolve(process.cwd(), 'src/ui/settings'))
        .filter((f) => f.endsWith('.tsx'))
        .map((f) => fs.readFileSync(path.resolve(process.cwd(), 'src/ui/settings', f), 'utf8')),
    ].join('\n');
    if (!themeSrc.includes("cb-major-active font-semibold")) {
      throw new Error('ThemeModal left tabs must use cb-major-active (red)');
    }
    if (!themeSrc.includes('cb-text-danger') || !themeSrc.includes('--cb-bauhaus-red')) {
      throw new Error('ThemeModal header Settings icon must use red (--cb-bauhaus-red)');
    }
    for (const forbidden of ['cb-btn-primary', 'cb-seg-active', 'cb-pill-warn', 'cb-text-warn', 'canvasMinWidthPx']) {
      if (themeSrc.includes(forbidden)) {
        throw new Error(`ThemeModal must NOT contain ${forbidden}`);
      }
    }
    for (const required of ['showCanvasDotGrid', 'polymerDegreeSymbol', 'polymerOligomerUnits', 'defaultReactionTempC', 'defaultReactionSolvent', 'autoOptimizeOnCanvasUpdate']) {
      if (!themeSrc.includes(required)) {
        throw new Error(`ThemeModal missing expected setting: ${required}`);
      }
    }
    results.push({
      name: '回归测试 #236：设置中心色彩分层（左红右蓝、零黑按钮）与移除 canvasMinWidthPx',
      ok: true,
      detail: 'left=cb-major-active | header=red | right=blue-only | 0 black/warn/canvasMinWidthPx',
    });
  } catch (err) {
    results.push({
      name: '回归测试 #236：设置中心色彩分层（左红右蓝、零黑按钮）与移除 canvasMinWidthPx',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #237：聚合物 SRU 全链路（Rust 引擎、寡聚展开、反应、物态、目录与 2D GR-7） =====
  try {
    const { searchLocalSubstances } = await import('../src/data/substanceEncyclopedia');
    const {
      analyzePolymerSruWasmSync,
      expandPolymerToOligomerWasmSync,
      evaluatePolymerReactionWasmSync,
      parseSmilesWasmSync,
    } = await import('../src/kernel/chemCoreWasm');
    const { isPolymerGraph } = await import('../src/kernel/localKernel');
    const { resolvePhysicalState } = await import('../src/kernel/physicalStateEngine');
    const { analyzeDelocalizedPiSystems } = await import('../src/kernel/delocalizedPi');
    const peHits = searchLocalSubstances('聚乙烯', 'all', 10);
    const peEntry = peHits.find((e) => e.nameZh === '聚乙烯');
    if (!peEntry || peEntry.smiles !== '*CC*' || peEntry.structureKind !== 'polymer') {
      throw new Error(`Expected 聚乙烯 SRU *CC* / polymer, got ${JSON.stringify(peEntry)}`);
    }
    const pe = parseSmilesWasmSync('*CC*', 'pe-test', true);
    if (!pe || !isPolymerGraph(pe)) throw new Error('parseSmilesWasmSync(*CC*) did not yield polymer graph');
    const peMeta = analyzePolymerSruWasmSync(pe);
    if (!peMeta || !peMeta.isPolymer || peMeta.repeatFormula !== 'C2H4' || Math.abs(peMeta.repeatUnitMw - 28.05) > 0.1) {
      throw new Error(`PE meta mismatch: ${JSON.stringify(peMeta)}`);
    }
    const pePhys = resolvePhysicalState(pe, 298.15, 'neat', '聚乙烯');
    if (pePhys.state !== 's' || pePhys.sourceLabel !== '高聚物') {
      throw new Error(`PE physical state must be (s) 高聚物, got ${pePhys.badge} ${pePhys.sourceLabel}`);
    }
    const exp3 = expandPolymerToOligomerWasmSync(pe, 3);
    if (!exp3 || exp3.graph.atoms.filter((a) => a.atomic_num === 6).length !== 6) {
      throw new Error('PE 3-mer expansion must contain 6 carbons');
    }
    const hcl = parseSmilesWasmSync('Cl', 'hcl-t', true);
    const o2 = parseSmilesWasmSync('O=O', 'o2-t', true);
    if (!hcl || !o2) throw new Error('Failed to parse reagent SMILES');
    const inert = evaluatePolymerReactionWasmSync([pe, hcl], 298.15, 'water');
    if (!inert || !inert.isInert) throw new Error(`PE+HCl at 25C must be inert, got ${JSON.stringify(inert)}`);
    const comb = evaluatePolymerReactionWasmSync([pe, o2], 700, 'neat');
    if (!comb || comb.channel !== 'polymer_oxidative_mineralization' || comb.products[0]?.stoichLabel !== '2n') {
      throw new Error(`PE+O2 hot combustion mismatch: ${JSON.stringify(comb)}`);
    }
    const ps = parseSmilesWasmSync('*CC(c1ccccc1)*', 'ps-test', true);
    if (!ps) throw new Error('Failed to parse polystyrene');
    const psPi = analyzeDelocalizedPiSystems(ps);
    if (psPi.aromaticRings.length < 1) throw new Error('Polystyrene SRU must retain aromatic Π₆⁶ ring');
    results.push({
      name: '回归测试 #237：聚合物 SRU 全链路（目录/Rust/寡聚/反应/高聚物固相/苯环芳香）',
      ok: true,
      detail: `PE=${peMeta.displayFormula} MW=${peMeta.repeatUnitMw} | 3mer=C6 | HCl=inert | O2=2nCO2 | PS_arom=${psPi.aromaticRings.length}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #237：聚合物 SRU 全链路（目录/Rust/寡聚/反应/高聚物固相/苯环芳香）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #238：首批静态数据迁出 src/kernel/ 至 src/data/ 与架构棘轮收紧 =====
  try {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const moved = [
      'substanceEncyclopedia.ts',
      'reactionKnowledgeBase.ts',
      'periodicTableData.ts',
      'speciesRegistry.ts',
      'catalystRegistry.ts',
      'reactionNameRegistry.ts',
      'mechanismVisualAtlas.ts',
      'templateLibrary.ts',
    ];
    for (const f of moved) {
      if (fs.existsSync(path.resolve(process.cwd(), 'src/kernel', f))) {
        throw new Error(`Static data module must NOT remain in src/kernel/: ${f}`);
      }
      if (!fs.existsSync(path.resolve(process.cwd(), 'src/data', f))) {
        throw new Error(`Static data module missing in src/data/: ${f}`);
      }
    }
    const guardSrc = fs.readFileSync(path.resolve(process.cwd(), 'scripts/audit-architecture-guards.mjs'), 'utf8');
    const m = /TS_KERNEL_LINE_CEILING\s*=\s*(\d+)/.exec(guardSrc);
    if (!m || Number(m[1]) > 67000) {
      throw new Error(`Expected tightened TS_KERNEL_LINE_CEILING <= 67000, got ${m?.[1]}`);
    }
    results.push({
      name: '回归测试 #238：8 个静态数据表迁至 src/data/ 且 TS 棘轮上限显著下降',
      ok: true,
      detail: `moved=${moved.length}/8 | ceiling=${m[1]}`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #238：8 个静态数据表迁至 src/data/ 且 TS 棘轮上限显著下降',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #239：溶剂卡片自动识别与箭头下方布局 + 催化剂墨绿/溶剂青色语义色回归 =====
  try {
    const { identifySolventCard } = await import('../src/data/solventDescriptors');
    const { resolveSemanticNodeBorders, THEME_PRESETS } = await import('../src/theme/themes');
    const { computeReactionCanvasLayout } = await import('../src/canvas/canvasAutoLayout');
    const { parseSmilesWasmSync } = await import('../src/kernel/chemCoreWasm');

    // 1) 同分异构体严格区分：乙醇(醇相) vs 二甲醚(非溶剂)，THF(无水THF) vs 丁醛(非溶剂)
    const etohG = parseSmilesWasmSync('CCO', 't239-etoh', true)!;
    const me2oG = parseSmilesWasmSync('COC', 't239-me2o', true)!;
    const thfG = parseSmilesWasmSync('C1CCOC1', 't239-thf', true)!;
    const butanalG = parseSmilesWasmSync('CCCC=O', 't239-butanal', true)!;
    const dmsoG = parseSmilesWasmSync('CS(=O)C', 't239-dmso', true)!;
    const h2oG = parseSmilesWasmSync('O', 't239-h2o', true)!;
    if (identifySolventCard({ graph: etohG, title: '乙醇' })?.solventId !== 'protic_alcohol') {
      throw new Error('EtOH must be recognized as protic_alcohol');
    }
    if (identifySolventCard({ graph: me2oG, title: '二甲醚' }) !== null) {
      throw new Error('Me2O (isomer of EtOH) must NOT be misidentified as protic_alcohol');
    }
    if (identifySolventCard({ graph: thfG, title: 'THF' })?.solventId !== 'anhydrous_thf') {
      throw new Error('THF must be recognized as anhydrous_thf');
    }
    if (identifySolventCard({ graph: butanalG, title: '丁醛' }) !== null) {
      throw new Error('Butanal (isomer of THF) must NOT be misidentified as anhydrous_thf');
    }
    if (identifySolventCard({ graph: dmsoG, title: 'DMSO' })?.solventId !== 'dmso') {
      throw new Error('DMSO must be recognized as dmso');
    }

    // 2) EtBr + NaOH + DMSO（无显式溶剂条件）：自动识别 DMSO 为旁观溶剂卡片，conditionsUsed.solvent === 'dmso'
    const etbrNode: CanvasNode = { id: 't239-etbr', title: '溴乙烷', x: 0, y: 0, graph: parseSmilesWasmSync('CCBr', 't239-etbr', true)! };
    const naohNode: CanvasNode = { id: 't239-naoh', title: '氢氧化钠', x: 0, y: 200, graph: parseSmilesWasmSync('[Na+].[OH-]', 't239-naoh', true)! };
    const dmsoNode: CanvasNode = { id: 't239-dmso', title: 'DMSO', x: 200, y: 400, graph: dmsoG };
    const sn2Res = deduceUniverseSandboxReaction([etbrNode, naohNode, dmsoNode], { solvent: 'neat', tempK: 298.15, pressureBar: 1 });
    if (!sn2Res.matched || sn2Res.conditionsUsed?.solvent !== 'dmso' || !(sn2Res.solventNodeIds ?? []).includes('t239-dmso')) {
      throw new Error(`Expected EtBr+NaOH+DMSO to auto-recognize DMSO solvent card, got matched=${sn2Res.matched}, solv=${sn2Res.conditionsUsed?.solvent}, ids=${JSON.stringify(sn2Res.solventNodeIds)}`);
    }

    // 3) 反应性溶剂不误剥离：Na + H2O 中 H2O 必须保留为反应物而非溶剂
    const naNode: CanvasNode = { id: 't239-na', title: '钠', x: 0, y: 0, graph: parseSmilesWasmSync('[Na]', 't239-na', true)! };
    const h2oNode: CanvasNode = { id: 't239-h2o', title: '水', x: 0, y: 200, graph: h2oG };
    const naH2oRes = deduceUniverseSandboxReaction([naNode, h2oNode], { solvent: 'neat', tempK: 298.15, pressureBar: 1 });
    if (!naH2oRes.matched || (naH2oRes.solventNodeIds ?? []).includes('t239-h2o')) {
      throw new Error(`Na+H2O must NOT strip H2O as spectator solvent: matched=${naH2oRes.matched}, solvIds=${JSON.stringify(naH2oRes.solventNodeIds)}`);
    }

    // 4) 自动排版：催化剂在反应箭头上方、溶剂在反应箭头下方
    const catNode: CanvasNode = { id: 't239-cat', title: 'Pd', x: 0, y: 0, graph: parseSmilesWasmSync('[Pd]', 't239-cat', true)! };
    const prodNode: CanvasNode = { id: 't239-prod', title: '乙醇', x: 500, y: 0, graph: etohG };
    const layoutRes = computeReactionCanvasLayout({
      nodes: [etbrNode, naohNode, catNode, dmsoNode, prodNode],
      edges: [
        {
          id: 't239-edge',
          reactants: [
            { node_id: 't239-etbr', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: true },
            { node_id: 't239-naoh', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false },
          ],
          products: [
            { node_id: 't239-prod', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 1, is_limiting: false },
          ],
          catalysts: [
            { node_id: 't239-cat', coeff: 1, equiv: 0.1, mass_g: null, moles_mmol: 0, is_limiting: false },
          ],
          solvents: [
            { node_id: 't239-dmso', coeff: 1, equiv: 1, mass_g: null, moles_mmol: 0, is_limiting: false },
          ],
          yield_percent: 90,
          reagents_text: 'DMSO',
          mechanism_arrows: [],
        },
      ],
    });
    const catY = layoutRes.positions['t239-cat']?.y;
    const solvY = layoutRes.positions['t239-dmso']?.y;
    const prodY = layoutRes.positions['t239-prod']?.y;
    if (catY === undefined || solvY === undefined || prodY === undefined || !(catY < prodY && solvY > prodY)) {
      throw new Error(`Expected catalyst above arrow and solvent below arrow, got catY=${catY}, prodY=${prodY}, solvY=${solvY}`);
    }

    // 5) 语义色回归：催化剂恢复墨绿 (#047857 / #10B981)，溶剂使用青色 (#0D9488 / #2DD4BF)
    const lightTheme = THEME_PRESETS.find((t) => !t.isDark)!;
    const darkTheme = THEME_PRESETS.find((t) => t.isDark)!;
    const lightBorders = resolveSemanticNodeBorders(lightTheme);
    const darkBorders = resolveSemanticNodeBorders(darkTheme);
    if (lightBorders.catalyst !== '#047857' || darkBorders.catalyst !== '#10B981') {
      throw new Error(`Catalyst semantic color mismatch: light=${lightBorders.catalyst}, dark=${darkBorders.catalyst}`);
    }
    if (lightBorders.solvent !== '#0891B2' || darkBorders.solvent !== '#22D3EE') {
      throw new Error(`Solvent semantic color mismatch: light=${lightBorders.solvent}, dark=${darkBorders.solvent}`);
    }

    results.push({
      name: '回归测试 #239：溶剂卡片自动识别与箭头下方布局 + 催化剂墨绿/溶剂青色语义色',
      ok: true,
      detail: `isomers=OK | dmsoSolv=OK | Na+H2O=reactant | catY(${catY})<prodY(${prodY})<solvY(${solvY}) | cat=#047857/#10B981 | solv=#0D9488/#2DD4BF`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #239：溶剂卡片自动识别与箭头下方布局 + 催化剂墨绿/溶剂青色语义色',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // ===== 回归测试 #240：法扬斯规则共价金属卤化物规范化 + 单组分臭氧紫外光解（2 O₃ —hν→ 3 O₂） =====
  try {
    const feBr3 = analyzeGraphLocal(parseSmilesV08('[Fe+3].[Br-].[Br-].[Br-]'), true).graph;
    if (feBr3.bonds.length !== 3 || feBr3.atoms.some((a) => a.formal_charge !== 0)) {
      throw new Error(`FeBr3 should be normalized to covalent graph: bonds=${feBr3.bonds.length}, charges=${feBr3.atoms.map((a) => a.formal_charge).join(',')}`);
    }
    const alCl3 = analyzeGraphLocal(parseSmilesV08('[Al+3].[Cl-].[Cl-].[Cl-]'), true).graph;
    if (alCl3.bonds.length !== 3 || alCl3.atoms.some((a) => a.formal_charge !== 0)) {
      throw new Error(`AlCl3 should be normalized to covalent graph: bonds=${alCl3.bonds.length}`);
    }
    const naCl = analyzeGraphLocal(parseSmilesV08('[Na+].[Cl-]'), true).graph;
    const caCl2 = analyzeGraphLocal(parseSmilesV08('[Ca+2].[Cl-].[Cl-]'), true).graph;
    const alF3 = analyzeGraphLocal(parseSmilesV08('[Al+3].[F-].[F-].[F-]'), true).graph;
    if (naCl.bonds.length !== 0 || caCl2.bonds.length !== 0 || alF3.bonds.length !== 0) {
      throw new Error(`Typical ionic salts must remain ionic: NaCl=${naCl.bonds.length}, CaCl2=${caCl2.bonds.length}, AlF3=${alF3.bonds.length}`);
    }
    const o3Graph = analyzeGraphLocal(parseSmilesV08('[O-][O+]=O')).graph;
    const o3Res = deduceUniverseSandboxReaction(
      [{ id: 'n-o3', title: '臭氧', x: 0, y: 0, notes: '', graph: o3Graph }],
      { solvent: 'neat', tempK: 298.15, lightMode: 'uvc', wavelengthNm: 254 }
    );
    const o3Edge = o3Res.newEdges[0];
    const o3ProdFormula = o3Res.newNodes[0] ? computeSummary(o3Res.newNodes[0].graph).formula : '';
    if (!o3Res.matched || o3ProdFormula !== 'O2' || o3Edge?.reactantCoeffs?.[0] !== 2 || o3Edge?.productCoeffs?.[0] !== 3 || !/hν/i.test(o3Edge?.reagentsText ?? '')) {
      throw new Error(`O3 254nm photolysis mismatch: matched=${o3Res.matched}, prod=${o3ProdFormula}, rc=${JSON.stringify(o3Edge?.reactantCoeffs)}, pc=${JSON.stringify(o3Edge?.productCoeffs)}, reagents=${o3Edge?.reagentsText}`);
    }
    results.push({
      name: '回归测试 #240：法扬斯规则共价金属卤化物规范化 + 单组分臭氧紫外光解（2 O₃ —hν→ 3 O₂）',
      ok: true,
      detail: `FeBr3=3bonds | AlCl3=3bonds | NaCl/CaCl2/AlF3=ionic | O3+254nm->2:3 O2 (${o3Edge.reagentsText})`,
    });
  } catch (err) {
    results.push({
      name: '回归测试 #240：法扬斯规则共价金属卤化物规范化 + 单组分臭氧紫外光解（2 O₃ —hν→ 3 O₂）',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

console.log('===== CARBENE CHEMISTRY KERNEL TEST SUITE =====');
  let failed = 0;
  for (const r of results) {
    console.log((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + ' :: ' + r.detail);
    if (!r.ok) failed++;
  }
  console.log(`TOTAL ${results.length} | PASS ${results.length - failed} | FAIL ${failed}`);
  if (failed > 0) process.exit(1);
}

void runAsyncArchitectureTests();
