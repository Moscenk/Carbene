import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import OCL from 'openchemlib';
import { parseV2000MolfileLocal } from '../src/kernel/dagAndExport';
import { analyzeGraphLocal, computeSummary } from '../src/kernel/localKernel';
import { deduceUniverseSandboxReaction } from '../src/kernel/universalReactionSandbox';
import {
  runStage2ReactionVerification,
  validateClosedShellGraphValence,
} from '../src/kernel/stage2Verification';
import { injectWebGraphEditSessionForNode } from '../src/kernel/webGraphEditOnnx';
import type { CanvasNode } from '../src/types/chem';

interface RedTeamCase {
  id: string;
  cat: string;
  reactants: Array<[string, string]>;
  solvent: string;
  tempK: number;
  expect: string;
  note: string;
}

function makeNode(id: string, title: string, smiles: string): CanvasNode {
  const m = OCL.Molecule.fromSmiles(smiles);
  m.inventCoordinates();
  const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
  return {
    id,
    title,
    kind: 'molecule',
    x: 0,
    y: 0,
    width: 220,
    height: 180,
    notes: '',
    graph: analyzeGraphLocal(g, false).graph,
  };
}

function graphToSmilesQuick(g: CanvasNode['graph']): string {
  try {
    const mol = new OCL.Molecule(g.atoms.length, g.bonds.length);
    const idxMap = new Map<number, number>();
    for (const a of g.atoms) {
      const idx = mol.addAtom(a.atomic_num);
      idxMap.set(a.id, idx);
      if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
      if (a.radical_electrons === 1) mol.setAtomRadical(idx, OCL.Molecule.cAtomRadicalStateD);
      else if (a.radical_electrons >= 2) mol.setAtomRadical(idx, OCL.Molecule.cAtomRadicalStateT);
    }
    for (const b of g.bonds) {
      const u = idxMap.get(b.from);
      const v = idxMap.get(b.to);
      if (u === undefined || v === undefined) continue;
      const bi = mol.addBond(u, v);
      if (b.order === 2) mol.setBondType(bi, OCL.Molecule.cBondTypeDouble);
      else if (b.order === 3) mol.setBondType(bi, OCL.Molecule.cBondTypeTriple);
      else if (b.order === 4) mol.setBondType(bi, OCL.Molecule.cBondTypeDelocalized);
    }
    mol.ensureHelperArrays(OCL.Molecule.cHelperRings);
    return mol.toSmiles();
  } catch {
    return computeSummary(g).formula;
  }
}

async function main() {
  const root = process.cwd();
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.wasmPaths = pathToFileURL(path.resolve(root, 'public/ort')).href + '/';
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const modelBuf = new Uint8Array(fs.readFileSync(path.resolve(root, 'public/models/graphedit_be.onnx')));
  const session = await ort.InferenceSession.create(modelBuf, { executionProviders: ['wasm'] });
  injectWebGraphEditSessionForNode(session as unknown as Parameters<typeof injectWebGraphEditSessionForNode>[0]);
  console.log('[RedTeam] Real graphedit_be.onnx loaded into Node WASM runtime.');

  const cases = JSON.parse(
    fs.readFileSync(path.resolve(root, 'benchmarks/redteam-cases.json'), 'utf8')
  ) as RedTeamCase[];

  const lines: string[] = [];
  lines.push('# Carbene v0.9.11 Red-Team Audit Raw Report (Real GraphEdit ONNX + Stage 1/2)');
  lines.push('');
  lines.push(`Total cases: ${cases.length}`);
  lines.push('');

  let chemFailCount = 0;
  let uiFailCount = 0;
  let expectFailCount = 0;
  let onnxUsedCount = 0;

  for (const tc of cases) {
    const nodes = tc.reactants.map(([name, smi], idx) => makeNode(`${tc.id}_r${idx}`, name, smi));
    const s1 = deduceUniverseSandboxReaction(nodes, {
      tempK: tc.tempK,
      solvent: tc.solvent as never,
    });
    const stage1Prods = (s1.newNodes ?? []).map((n) => ({
      title: n.title,
      graph: n.graph,
    }));
    const s2 = await runStage2ReactionVerification(
      nodes,
      stage1Prods,
      { tempK: tc.tempK, solvent: tc.solvent as never, equiv: 1 },
      {
        mode: stage1Prods.length > 0 ? 'verify' : 'fallback_predict',
        enableReactionT5: true,
        enableXtbThermo: true,
        reactionModelEnabled: false,
        reactionModelInstalled: false,
        xtbAvailable: false,
        stage1Blocked: s1.stage1Blocked,
        stage2Resolved: s1.stage2Resolved,
        stage1DeltaGKjMol: s1.deltaGKjMol ?? null,
        graphToSmilesFn: async (g) => graphToSmilesQuick(g),
        smilesToGraphFn: async (smi, id) => {
          const m = OCL.Molecule.fromSmiles(smi);
          m.inventCoordinates();
          const [, g] = parseV2000MolfileLocal(m.toMolfile(), id);
          return analyzeGraphLocal(g, false).graph;
        },
      }
    );

    const chemIssues: string[] = [];
    const uiIssues: string[] = [];
    const expectIssues: string[] = [];

    if (s2.participatingTracks?.includes('graphedit_onnx') || s2.engine === 'graphedit') {
      onnxUsedCount += 1;
    }

    // 1) 化学硬不变量检查：Stage 1 产物 + Stage 2 未拦截候选
    const reactantsHaveRadicals = nodes.some((n) => n.graph.atoms.some((a) => a.radical_electrons > 0));
    for (const p of stage1Prods) {
      const vc = validateClosedShellGraphValence(p.graph, reactantsHaveRadicals);
      if (!vc.ok) chemIssues.push(`S1产物(${p.title})非法价态: ${vc.reason}`);
    }
    const validAiCands = (s2.aiCandidates ?? []).filter((c) => !c.atomMismatchWarning);
    for (const c of validAiCands) {
      try {
        const m = OCL.Molecule.fromSmiles(c.smiles);
        m.inventCoordinates();
        const [, g] = parseV2000MolfileLocal(m.toMolfile(), 'cand');
        const vc = validateClosedShellGraphValence(g, reactantsHaveRadicals);
        if (!vc.ok) chemIssues.push(`S2未拦截候选(${c.smiles})非法价态: ${vc.reason}`);
        if (c.smiles.includes('[F-]') && tc.reactants.some(([, s]) => s.includes('C(F)(F)'))) {
          chemIssues.push(`S2未拦截候选(${c.smiles})疑似断 -CF3 释放 [F-]`);
        }
      } catch {
        chemIssues.push(`S2未拦截候选 SMILES 无法解析: ${c.smiles}`);
      }
    }

    // 2) UI 自洽合约检查（映射当前 InfiniteCanvas 真实逻辑）
    if ((s1.solventConflict || s1.stage1Blocked) && s2.summary.includes('规则未命中')) {
      uiIssues.push(`S1已拦截(${s1.title})但S2摘要误报"规则未命中"`);
    }
    if ((s1.solventConflict || s1.stage1Blocked) && s1.summary.includes('可参考下方 2D 弯箭头')) {
      uiIssues.push('拦截态摘要出现悬空弯箭头引导');
    }
    if (s2.participatingTracks?.includes('reaction_t5')) {
      uiIssues.push('Web-Lite 未配 ReactionT5v2 却点亮 reaction_t5 徽标');
    }
    if (s2.summary.includes('ReactionT5v2 已运行') || s2.summary.includes('ReactionT5v2 仅检出')) {
      uiIssues.push(`Web-Lite 摘要误写 ReactionT5v2: ${s2.summary}`);
    }
    if (!s2.aiTopSmiles && stage1Prods.length === 0 && s2.deltaGKjMol !== null) {
      uiIssues.push(`无有效产物却顶置 deltaGKjMol=${s2.deltaGKjMol}`);
    }
    if (nodes.length === 1 && s1.title.includes('请至少选中 2 种物质')) {
      uiIssues.push('单组分仍被"请至少选中 2 种物质"拦截');
    }

    // 3) 预期方向检查
    if (tc.expect === 'fatal_solvent_conflict' && s1.solventConflict?.severity !== 'fatal') {
      expectIssues.push(`期望 fatal 溶剂冲突，实际 title=${s1.title}, conflict=${s1.solventConflict?.severity ?? 'none'}`);
    }
    if (tc.expect === 'no_solvent_conflict' && s1.solventConflict) {
      expectIssues.push(`期望白名单豁免无溶剂冲突，实际触发 ${s1.solventConflict.title}`);
    }
    if (tc.expect === 'single_stable' && (!s1.stage1Blocked || s1.solventConflict || stage1Prods.length > 0)) {
      expectIssues.push(`期望单组分稳定，实际 title=${s1.title}, prods=${stage1Prods.length}`);
    }
    if (tc.expect === 'no_reaction' && (stage1Prods.length > 0 || Boolean(s2.aiTopSmiles))) {
      expectIssues.push(`期望不反应，实际产出 S1=${stage1Prods.map((p) => p.title).join('+')} | S2Top=${s2.aiTopSmiles ?? 'none'}`);
    }
    if (tc.expect === 'react_clean' && stage1Prods.length === 0 && !s2.aiTopSmiles) {
      expectIssues.push(`期望检出反应产物，实际未命中 (S1=${s1.title})`);
    }
    if (tc.expect === 'no_hallucination' && (stage1Prods.length > 0 || validAiCands.length > 0)) {
      expectIssues.push(`期望无幻觉产物，实际 S1=${stage1Prods.length}, S2Valid=${validAiCands.length} (${s2.aiTopSmiles ?? ''})`);
    }

    if (chemIssues.length > 0) chemFailCount += 1;
    if (uiIssues.length > 0) uiFailCount += 1;
    if (expectIssues.length > 0) expectFailCount += 1;

    const prodStr =
      stage1Prods.length > 0
        ? stage1Prods.map((p) => `${p.title}[${graphToSmilesQuick(p.graph)}]`).join(' + ')
        : s2.aiTopSmiles
          ? `S2-Top1: ${s2.aiTopSmiles}`
          : '(无有效产物)';
    const allCandsCount = s2.aiCandidates?.length ?? 0;
    const flag =
      chemIssues.length > 0 || expectIssues.length > 0
        ? '❌'
        : uiIssues.length > 0
          ? '⚠️'
          : '✅';

    lines.push(
      `- ${flag} **${tc.id}** [${tc.cat}] \`${tc.reactants.map((r) => r[0]).join(' + ')}\` (${tc.solvent}, ${tc.tempK}K) — *${tc.note}*`
    );
    lines.push(
      `  - S1: \`${s1.title}\` | blocked=${Boolean(s1.stage1Blocked)} | resolved=${Boolean(s1.stage2Resolved)} | conflict=${s1.solventConflict?.severity ?? 'none'} | ΔG=${s1.deltaGKjMol ?? 'null'}`
    );
    lines.push(
      `  - 产物: ${prodStr}`
    );
    lines.push(
      `  - S2: status=${s2.status} | engine=${s2.engine} | tracks=[${(s2.participatingTracks ?? []).join(',')}] | ΔG=${s2.deltaGKjMol ?? 'null'} | cands=${allCandsCount}(valid=${validAiCands.length}) | summary="${s2.summary}"`
    );
    if (chemIssues.length > 0) lines.push(`  - **CHEM_FAIL**: ${chemIssues.join(' ; ')}`);
    if (uiIssues.length > 0) lines.push(`  - **UI_FAIL**: ${uiIssues.join(' ; ')}`);
    if (expectIssues.length > 0) lines.push(`  - **EXPECT_FAIL**: ${expectIssues.join(' ; ')}`);
  }

  lines.push('');
  lines.push('## Summary');
  lines.push(`- Total: ${cases.length}`);
  lines.push(`- Real ONNX invoked: ${onnxUsedCount} cases`);
  lines.push(`- Chemical invariant fails: ${chemFailCount}`);
  lines.push(`- UI invariant fails: ${uiFailCount}`);
  lines.push(`- Chemistry expectation mismatches: ${expectFailCount}`);

  const outPath = path.resolve(root, 'benchmarks/redteam-report.md');
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
  console.log(
    `[RedTeam] Done! Total=${cases.length} | ONNX=${onnxUsedCount} | ChemFail=${chemFailCount} | UIFail=${uiFailCount} | ExpectFail=${expectFailCount}`
  );
  console.log(`[RedTeam] Report written to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
