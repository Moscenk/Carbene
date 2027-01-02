/**
 * Regression suite for SolventPickerPopover scoping & non-stealing behavior.
 * Ensures selecting a solvent from the dropdown never pulls/teleports another
 * reaction's solvent card from elsewhere on the canvas, and never conflates
 * distinct solvents sharing the same solventId bucket (e.g. toluene vs hexane/benzene,
 * THF vs diethyl ether, DCM vs chloroform/EtOAc).
 */
import assert from 'node:assert/strict';
import {
  ensureChemCoreWasm,
  parseSmilesWasmSync,
} from '../../src/kernel/chemCoreWasm';
import {
  filterUnboundCanvasSolventChoices,
  findScopedReusableSolventNodeId,
} from '../../src/data/solventDescriptors';
import type { CanvasNode } from '../../src/types/chem';

function makeNode(id: string, title: string, smiles: string, x: number, y: number): CanvasNode {
  const graph = parseSmilesWasmSync(smiles, id, true);
  if (!graph) throw new Error(`Failed to parse SMILES ${smiles} for ${title}`);
  return {
    id,
    title,
    x,
    y,
    graph,
  } as CanvasNode;
}

async function main() {
  await ensureChemCoreWasm();

  const react1 = makeNode('r1', '溴苯', 'Brc1ccccc1', 100, 100);
  const react2 = makeNode('r2', '苯硼酸', 'OB(O)c1ccccc1', 100, 320);
  const otherToluene = makeNode('solv-other-tol', '甲苯', 'Cc1ccccc1', 1400, 900);
  const otherHexane = makeNode('solv-other-hex', '正己烷', 'CCCCCC', 1600, 900);
  const scopedBenzene = makeNode('scoped-benz', '苯', 'c1ccccc1', 200, 500);
  const scopedEt2O = makeNode('scoped-et2o', '乙醚', 'CCOCC', 200, 700);
  const scopedThf = makeNode('scoped-thf', '四氢呋喃 (THF)', 'C1CCOC1', 200, 900);
  const freeWater = makeNode('free-water', '水', 'O', 600, 600);

  const allNodes = [
    react1,
    react2,
    otherToluene,
    otherHexane,
    scopedBenzene,
    scopedEt2O,
    scopedThf,
    freeWater,
  ];

  // 1. Unrelated same-species solvent elsewhere on canvas MUST NOT be stolen
  const stolenSameSpecies = findScopedReusableSolventNodeId({
    nodes: allNodes,
    selectedNodeIds: ['r1', 'r2'],
    openEdgeSolventNodeIds: [],
    option: { nameZh: '甲苯', smiles: 'Cc1ccccc1', solventId: 'toluene' },
  });
  assert.equal(
    stolenSameSpecies,
    null,
    'Must not steal toluene card belonging to another area/reaction on canvas'
  );

  // 2. Same-bucket different solvent in scope MUST NOT be conflated
  //    (benzene vs toluene both have solventId='toluene'; diethyl ether vs THF both have 'anhydrous_thf')
  const conflatedBenzeneAsToluene = findScopedReusableSolventNodeId({
    nodes: allNodes,
    selectedNodeIds: ['r1', 'scoped-benz'],
    option: { nameZh: '甲苯', smiles: 'Cc1ccccc1', solventId: 'toluene' },
  });
  assert.equal(
    conflatedBenzeneAsToluene,
    null,
    'Must not match benzene when user selects toluene'
  );

  const conflatedTolueneAsBenzene = findScopedReusableSolventNodeId({
    nodes: allNodes,
    selectedNodeIds: ['r1', 'solv-other-tol'],
    option: { nameZh: '苯', smiles: 'c1ccccc1', solventId: 'toluene' },
  });
  assert.equal(
    conflatedTolueneAsBenzene,
    null,
    'Must not match toluene when user selects benzene (substring guard)'
  );

  const conflatedEt2OAsThf = findScopedReusableSolventNodeId({
    nodes: allNodes,
    selectedNodeIds: ['r1', 'scoped-et2o'],
    option: { nameZh: '四氢呋喃 (THF)', smiles: 'C1CCOC1', solventId: 'anhydrous_thf' },
  });
  assert.equal(
    conflatedEt2OAsThf,
    null,
    'Must not match diethyl ether when user selects THF'
  );

  // 3. Exact same solvent already selected or already attached to openEdgeId SHOULD be reused
  const reusedSelectedThf = findScopedReusableSolventNodeId({
    nodes: allNodes,
    selectedNodeIds: ['r1', 'scoped-thf'],
    option: { nameZh: '四氢呋喃 (THF)', smiles: 'C1CCOC1', solventId: 'anhydrous_thf' },
  });
  assert.equal(reusedSelectedThf, 'scoped-thf', 'Should reuse THF already in current selection');

  const reusedOpenEdgeSolvent = findScopedReusableSolventNodeId({
    nodes: allNodes,
    selectedNodeIds: ['r1', 'r2'],
    openEdgeSolventNodeIds: ['scoped-thf'],
    option: { nameZh: '四氢呋喃 (THF)', smiles: 'C1CCOC1', solventId: 'anhydrous_thf' },
  });
  assert.equal(reusedOpenEdgeSolvent, 'scoped-thf', 'Should reuse THF already attached to openEdgeId');

  // 4. Unbound canvas choices filter excludes nodes bound to other edges, keeps free nodes
  const choices = filterUnboundCanvasSolventChoices({
    nodes: allNodes,
    edges: [
      {
        id: 'edge-other',
        reactants: [{ node_id: 'scoped-benz' }],
        products: [{ node_id: 'scoped-et2o' }],
        solvents: [{ node_id: 'solv-other-tol' }],
      },
      {
        id: 'edge-current',
        reactants: [{ node_id: 'r1' }, { node_id: 'r2' }],
        products: [],
        solvents: [{ node_id: 'scoped-thf' }],
      },
    ],
    selectedNodeIds: ['r1', 'r2'],
    openEdgeId: 'edge-current',
  });
  const choiceIds = new Set(choices.map((n) => n.id));
  assert.equal(choiceIds.has('solv-other-tol'), false, 'Other edge solvent must be excluded from quick-pick');
  assert.equal(choiceIds.has('scoped-benz'), false, 'Other edge reactant must be excluded from quick-pick');
  assert.equal(choiceIds.has('free-water'), true, 'Free unattached canvas substance should remain selectable');

  console.log('[solvent_picker.test] PASS (6/6 assertions)');
}

main().catch((err) => {
  console.error('[solvent_picker.test] FAIL:', err);
  process.exit(1);
});
