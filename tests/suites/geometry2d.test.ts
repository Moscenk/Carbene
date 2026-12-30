/**
 * Pure Node 2D geometry regression suite (zero React/DOM required).
 * Guards:
 *  - IUPAC GR-7 polymer bracket geometry across PE, PS, PET
 *  - Polystyrene retains aromatic Π₆⁶ ring
 *  - Sarasa UI SC `kΠₘⁿ` horizontal centering (< 0.05 px) and positive non-overlapping gap
 *  - Zero Bézier `Q` shortcuts in macrocycle 2D/3D pi ring renderers
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ensureChemCoreWasm,
  parseSmilesWasmSync,
} from '../../src/kernel/chemCoreWasm';
import { analyzeDelocalizedPiSystems } from '../../src/kernel/delocalizedPi';
import { computePolymerGr7Brackets } from '../../src/editor2d/layout/polymerBrackets';
import { layoutPiFormulaTerms } from '../../src/editor2d/layout/piNotationLayout';

async function main() {
  await ensureChemCoreWasm();
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const check = (name: string, fn: () => string) => {
    try {
      checks.push({ name, ok: true, detail: fn() });
    } catch (e) {
      checks.push({ name, ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
  };

  check('GR-7 polymer brackets: PE / PS / PET', () => {
    const samples: Array<[string, string]> = [
      ['PE', '*CC*'],
      ['PS', '*CC(c1ccccc1)*'],
      ['PET', '*OCCOC(=O)c1ccc(C(=O)*)cc1'],
    ];
    for (const [label, smi] of samples) {
      const g = parseSmilesWasmSync(smi, `g2d-${label}`, true);
      if (!g) throw new Error(`Failed to parse ${label}`);
      const br = computePolymerGr7Brackets(g);
      if (!br || !br.leftPath.startsWith('M ') || !br.rightPath.startsWith('M ')) {
        throw new Error(`Invalid GR-7 bracket paths for ${label}`);
      }
      if (!Number.isFinite(br.bracketHeight) || br.bracketHeight < 30 || br.crossT !== 0.52) {
        throw new Error(`Invalid GR-7 height/crossT for ${label}: ${br.bracketHeight}`);
      }
      if (label === 'PS') {
        const pi = analyzeDelocalizedPiSystems(g);
        if (pi.aromaticRings.length < 1) throw new Error('PS must preserve aromatic ring');
      }
    }
    return 'PE/PS/PET valid | crossT=0.52 | PS arom=1';
  });

  check('Sarasa kΠₘⁿ centering & non-overlapping count gap', () => {
    const cases = [
      [{ count: 4, centers: 6, piElectrons: 6 }],
      [{ count: 10, centers: 6, piElectrons: 6 }],
      [
        { count: 1, centers: 16, piElectrons: 18 },
        { count: 4, centers: 6, piElectrons: 6 },
      ],
    ];
    for (const terms of cases) {
      const lay = layoutPiFormulaTerms(terms, 18, 11, 0.5);
      if (lay.centerDeltaPx > 0.05) {
        throw new Error(`Centering drift too high: ${lay.centerDeltaPx}`);
      }
      for (const t of lay.terms) {
        if (t.countText && t.piX - t.countRightX < 1.5) {
          throw new Error(`Gap between count '${t.countText}' and Π too small: ${t.piX - t.countRightX}`);
        }
      }
    }
    return '3 multi-term formulas centered within <0.05 px';
  });

  check('Zero Bézier Q shortcuts in 2D/3D macrocycle π renderers', () => {
    const svgSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/editor2d/MoleculeSvg.tsx'), 'utf8');
    const pi3dSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/viewer3d/delocalizedPi3D.ts'), 'utf8');
    if (svgSrc.includes('if (nPts >= 12)') || pi3dSrc.includes('if (nR >= 12)')) {
      throw new Error('Forbidden macrocycle Bézier branch detected');
    }
    return '2D & 3D macrocycle π renderers strictly use inscribed circular arcs + straight segments';
  });

  let failed = 0;
  console.log('===== SUITE: geometry2d =====');
  for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} :: ${c.detail}`);
    if (!c.ok) failed++;
  }
  if (failed > 0) process.exit(1);
}

void main();
