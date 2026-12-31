import fs from 'node:fs';
import { ensureChemCoreWasm, parseSmilesWasmSync } from '../src/kernel/chemCoreWasm';
import { recommendOptimalSolvent } from '../src/kernel/propertyReactivityEngine';
import { deduceUniverseSandboxReaction } from '../src/kernel/universalReactionSandbox';
import {
  buildTwelveSlotSolventMenu,
  detectSelectedSpectatorSolvent,
  getSolventDescriptor,
  identifySolventCard,
  rankSolventsForReaction,
} from '../src/data/solventDescriptors';
import type { CanvasNode } from '../src/kernel/types';

function stripAtomMaps(smi: string): string {
  return smi.replace(/:(\d+)\]/g, ']').trim();
}

function makeNode(id: string, smi: string): CanvasNode | null {
  try {
    const clean = stripAtomMaps(smi);
    if (!clean) return null;
    const g = parseSmilesWasmSync(clean, id, true);
    if (!g || g.atoms.length === 0) return null;
    g.id = id;
    return { id, title: clean, x: 0, y: 0, notes: '', graph: g };
  } catch {
    return null;
  }
}

async function main() {
  await ensureChemCoreWasm();
  const csvPath = process.argv[2] || 'D:\\Carbene\\datasets\\uspto\\USPTO_MIT.csv';
  const targetCount = Number(process.argv[3] || 500);
  const raw = fs.readFileSync(csvPath, 'utf8');
  const lines = raw.split(/\r?\n/).slice(1).filter((l) => l.includes('>'));

  // Deterministic stride sampling across the full 400k+ USPTO_MIT dataset
  const stride = Math.max(1, Math.floor(lines.length / (targetCount * 3)));
  let tested = 0;
  let twelveSlotOk = 0;
  let top1Exact = 0;
  let top3Exact = 0;
  let top10Exact = 0;
  let top10ClassMatch = 0;
  let zeroHazardOk = 0;
  let spectatorDetected = 0;
  let spectatorChecked = 0;
  const recDist: Record<string, number> = {};
  const gtDist: Record<string, number> = {};
  const failures: string[] = [];

  // Also test 30 reactions end-to-end through runUniversalReactionSandbox
  let rxnChecked = 0;
  let rxnValid = 0;
  let rxnHasMech = 0;
  let rxnHasFiniteDg = 0;

  for (let i = 0; i < lines.length && tested < targetCount; i += stride) {
    const parts = lines[i].trim().split('>');
    if (parts.length !== 3) continue;
    const [rStr, reagStr] = parts;
    if (!rStr || !reagStr) continue;

    // Identify ground-truth solvent(s) in reagents field
    const reagFrags = reagStr.split('.').filter(Boolean);
    const gtSolventIds = new Set<string>();
    let gtSolventNode: CanvasNode | null = null;
    for (let j = 0; j < reagFrags.length; j++) {
      const n = makeNode(`reag-${i}-${j}`, reagFrags[j]);
      if (!n) continue;
      const hit = identifySolventCard({ graph: n.graph, title: n.title });
      if (hit) {
        gtSolventIds.add(hit.solventId);
        if (!gtSolventNode) gtSolventNode = n;
      }
    }
    if (gtSolventIds.size === 0) continue;

    const rFrags = rStr.split('.').filter(Boolean).slice(0, 4);
    const reactantNodes: CanvasNode[] = [];
    for (let j = 0; j < rFrags.length; j++) {
      const n = makeNode(`r-${i}-${j}`, rFrags[j]);
      if (n) reactantNodes.push(n);
    }
    if (reactantNodes.length === 0) continue;

    const rec = recommendOptimalSolvent(reactantNodes, { tempK: 298.15, pressureBar: 1 });
    const ranked10 = rankSolventsForReaction(rec, '', 10);
    const menu12 = buildTwelveSlotSolventMenu(rec, null, '');

    tested++;
    recDist[rec.solvent] = (recDist[rec.solvent] || 0) + 1;
    for (const gid of gtSolventIds) gtDist[gid] = (gtDist[gid] || 0) + 1;

    const slotInvariant =
      menu12.length === 12 &&
      menu12[11].kind === 'other' &&
      (rec.solvent === 'neat' ? menu12[0].kind === 'none' : menu12[10].kind === 'none');
    if (slotInvariant) twelveSlotOk++;
    else if (failures.length < 5) failures.push(`12-slot invariant failed at line ${i}`);

    const top1Ids = new Set(ranked10.slice(0, 1).map((x) => x.solventId));
    const top3Ids = new Set(ranked10.slice(0, 3).map((x) => x.solventId));
    const top10Ids = new Set(ranked10.map((x) => x.solventId));

    const hit1 = [...gtSolventIds].some((g) => top1Ids.has(g) || rec.solvent === g);
    const hit3 = [...gtSolventIds].some((g) => top3Ids.has(g));
    const hit10 = [...gtSolventIds].some((g) => top10Ids.has(g));
    if (hit1) top1Exact++;
    if (hit3) top3Exact++;
    if (hit10) top10Exact++;

    // Physicochemical class match: same protic/aprotic class in top 3
    const gtProtic = [...gtSolventIds].map((g) => getSolventDescriptor(g).protic);
    const top3Protic = ranked10.slice(0, 3).map((x) => getSolventDescriptor(x.solventId).protic);
    if (gtProtic.some((p) => top3Protic.includes(p))) top10ClassMatch++;

    // Safety check: recommended top-1 must never be in avoidSolvents
    const avoidSet = new Set(rec.avoidSolvents);
    if (!avoidSet.has(rec.solvent as never) && !avoidSet.has(ranked10[0]?.solventId as never)) {
      zeroHazardOk++;
    }

    // Test spectator detection when ground-truth solvent card is co-selected
    if (gtSolventNode) {
      spectatorChecked++;
      const withSolv = [...reactantNodes, gtSolventNode];
      const spec = detectSelectedSpectatorSolvent(withSolv, rec.avoidSolvents);
      const menuWithSel = buildTwelveSlotSolventMenu(rec, spec, '');
      if (spec && menuWithSel.length === 12 && menuWithSel[0].kind === 'selected') {
        spectatorDetected++;
      }
    }

    // End-to-end reaction check on first 30 smaller reactions (<= 35 heavy atoms total)
    const totalAtoms = reactantNodes.reduce((s, n) => s + n.graph.atoms.length, 0);
    if (rxnChecked < 30 && totalAtoms <= 35 && reactantNodes.length >= 2) {
      rxnChecked++;
      try {
        const res = deduceUniverseSandboxReaction(reactantNodes, {
          solvent: rec.solvent,
          tempK: 298.15,
          pressureBar: 1,
        });
        if (res && res.matched && typeof res.title === 'string' && res.title.length > 0) rxnValid++;
        if (res && res.matched && ((res.mechanismSteps && res.mechanismSteps.length > 0) || (res.summary && res.summary.length > 0))) rxnHasMech++;
        if (res && res.matched && typeof res.deltaGKjMol === 'number' && Number.isFinite(res.deltaGKjMol)) rxnHasFiniteDg++;
      } catch {
        // count as invalid
      }
    }
  }

  const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : 'N/A');
  console.log(`\n=== 500-Reaction USPTO_MIT Solvent & Reaction Benchmark ===`);
  console.log(`Tested reactions       : ${tested}`);
  console.log(`12-Slot UI invariant   : ${twelveSlotOk}/${tested} (${pct(twelveSlotOk, tested)})`);
  console.log(`Zero-hazard top-1 safe : ${zeroHazardOk}/${tested} (${pct(zeroHazardOk, tested)})`);
  console.log(`Top-10 Exact Hit Rate  : ${top10Exact}/${tested} (${pct(top10Exact, tested)})`);
  console.log(`Top-3 Exact Hit Rate   : ${top3Exact}/${tested} (${pct(top3Exact, tested)})`);
  console.log(`Top-1 Exact Hit Rate   : ${top1Exact}/${tested} (${pct(top1Exact, tested)})`);
  console.log(`Top-3 Protic/Aprotic   : ${top10ClassMatch}/${tested} (${pct(top10ClassMatch, tested)})`);
  console.log(`Spectator Detection    : ${spectatorDetected}/${spectatorChecked} (${pct(spectatorDetected, spectatorChecked)})`);
  console.log(`E2E Reaction Check (30): valid=${rxnValid}/${rxnChecked}, mech/summary=${rxnHasMech}/${rxnChecked}, finite_dG=${rxnHasFiniteDg}/${rxnChecked}`);
  console.log(`Ground-Truth Solvents  :`, gtDist);
  console.log(`Recommended Top-1 Dist :`, recDist);
  if (failures.length) console.log(`Failures:`, failures);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
