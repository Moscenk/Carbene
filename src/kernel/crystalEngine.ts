/**
 * 晶体学 CIF 解析、超胞/配位多面体构建与离线粉末 X 射线衍射 (XRD) 模拟引擎
 */

export interface CifAsymmetricSite {
  label: string;
  element: string;
  fx: number;
  fy: number;
  fz: number;
  occupancy: number;
}

export interface ParsedCrystal {
  name: string;
  formula: string;
  spaceGroup: string;
  a: number;
  b: number;
  c: number;
  alpha: number;
  beta: number;
  gamma: number;
  volumeA3: number;
  densityGcm3: number;
  symOps: string[];
  asymmetricSites: CifAsymmetricSite[];
  unitCellAtoms: CrystalAtom[];
}

export interface CrystalAtom {
  index: number;
  element: string;
  label: string;
  fx: number;
  fy: number;
  fz: number;
  x: number;
  y: number;
  z: number;
  occupancy: number;
}

export interface CrystalBond {
  from: number;
  to: number;
  lengthA: number;
}

export interface CoordinationPolyhedron {
  centerIndex: number;
  centerElement: string;
  ligandIndices: number[];
  cn: number;
  meanBondLengthA: number;
  colorHex: string;
  /** Triangular faces [a, b, c] indexing into supercell.atoms */
  faces: Array<[number, number, number]>;
}

export interface CrystalSupercell {
  crystal: ParsedCrystal;
  na: number;
  nb: number;
  nc: number;
  atoms: CrystalAtom[];
  bonds: CrystalBond[];
  polyhedra: CoordinationPolyhedron[];
  cellEdges: Array<{ start: [number, number, number]; end: [number, number, number] }>;
  axes: {
    origin: [number, number, number];
    aVec: [number, number, number];
    bVec: [number, number, number];
    cVec: [number, number, number];
  };
  coordinationStats: Array<{ element: string; cn: number; meanDistA: number }>;
}

export interface XrdReflection {
  h: number;
  k: number;
  l: number;
  hklLabel: string;
  twoTheta: number;
  dSpacingA: number;
  relIntensity: number; // 0..100
  multiplicity: number;
}

export interface PowderXrdResult {
  wavelengthA: number;
  sourceLabel: string;
  reflections: XrdReflection[];
  curve: Array<{ twoTheta: number; intensity: number }>;
}

export const XRD_SOURCES: Array<{ id: string; label: string; wavelengthA: number }> = [
  { id: 'CuKa', label: 'Cu Kα (1.5406 Å)', wavelengthA: 1.5406 },
  { id: 'MoKa', label: 'Mo Kα (0.7107 Å)', wavelengthA: 0.7107 },
  { id: 'CoKa', label: 'Co Kα (1.7890 Å)', wavelengthA: 1.789 },
];

const ATOMIC_MASS: Record<string, number> = {
  H: 1.008, Li: 6.94, Be: 9.012, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998,
  Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, K: 39.098,
  Ca: 40.078, Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933,
  Ni: 58.693, Cu: 63.546, Zn: 65.38, Br: 79.904, Sr: 87.62, Zr: 91.224, Ag: 107.868,
  I: 126.904, Cs: 132.905, Ba: 137.327, Pt: 195.084, Au: 196.967, Pb: 207.2,
};

const ATOMIC_NUMBER: Record<string, number> = {
  H: 1, Li: 3, Be: 4, B: 5, C: 6, N: 7, O: 8, F: 9,
  Na: 11, Mg: 12, Al: 13, Si: 14, P: 15, S: 16, Cl: 17, K: 19,
  Ca: 20, Ti: 22, V: 23, Cr: 24, Mn: 25, Fe: 26, Co: 27,
  Ni: 28, Cu: 29, Zn: 30, Br: 35, Sr: 38, Zr: 40, Ag: 47,
  I: 53, Cs: 55, Ba: 56, Pt: 78, Au: 79, Pb: 82,
};

// Effective crystal/covalent bond radius (Å) for solid-state bond detection
const BOND_RADIUS_A: Record<string, number> = {
  H: 0.37, Li: 1.28, B: 0.85, C: 0.77, N: 0.75, O: 1.26, F: 1.19,
  Na: 1.16, Mg: 0.86, Al: 0.68, Si: 1.11, P: 1.07, S: 1.70, Cl: 1.67, K: 1.52,
  Ca: 1.14, Ti: 0.75, V: 0.72, Cr: 0.76, Mn: 0.81, Fe: 0.78, Co: 0.75,
  Ni: 0.70, Cu: 0.87, Zn: 0.88, Br: 1.82, Sr: 1.32, Zr: 0.86, Ag: 1.29,
  I: 2.06, Cs: 1.81, Ba: 1.49, Pt: 1.36, Au: 1.44, Pb: 1.33,
};

const POLY_COLORS: Record<string, string> = {
  Ti: '#0ea5e9',
  Fe: '#ea580c',
  Al: '#94a3b8',
  Si: '#f59e0b',
  Ca: '#22c55e',
  Na: '#a855f7',
  Zn: '#6366f1',
  Cu: '#d97706',
  Mn: '#ec4899',
  Cr: '#14b8a6',
};

function stripCifNum(raw: string): number {
  const cleaned = raw.replace(/\([^)]*\)/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function cleanElementSymbol(raw: string): string {
  const m = raw.trim().match(/^([A-Z][a-z]?)/);
  return m ? m[1] : 'X';
}

function tokenizeCifLine(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i])) i++;
    if (i >= line.length) break;
    const ch = line[i];
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      const start = i;
      while (i < line.length && line[i] !== q) i++;
      out.push(line.slice(start, i));
      if (i < line.length && line[i] === q) i++;
    } else {
      const start = i;
      while (i < line.length && !/\s/.test(line[i])) i++;
      out.push(line.slice(start, i));
    }
  }
  return out;
}

function wrap01(v: number): number {
  let w = v - Math.floor(v);
  if (w >= 1 - 1e-6 || w < 1e-6) w = 0;
  return w;
}

function evalSymExpr(expr: string, x: number, y: number, z: number): number {
  const normalized = expr.replace(/\s+/g, '').toLowerCase();
  // Tokenize signed terms like "+1/2", "-x", "+y", "1/4"
  const terms = normalized.match(/[+-]?[^+-]+/g) ?? [];
  let acc = 0;
  for (const term of terms) {
    let sign = 1;
    let body = term;
    if (body.startsWith('+')) body = body.slice(1);
    else if (body.startsWith('-')) {
      sign = -1;
      body = body.slice(1);
    }
    if (body === 'x') acc += sign * x;
    else if (body === 'y') acc += sign * y;
    else if (body === 'z') acc += sign * z;
    else if (body.includes('/')) {
      const [num, den] = body.split('/').map(Number);
      if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
        acc += sign * (num / den);
      }
    } else {
      const v = Number(body);
      if (Number.isFinite(v)) acc += sign * v;
    }
  }
  return wrap01(acc);
}

function evalSymOp(opStr: string, fx: number, fy: number, fz: number): [number, number, number] {
  const parts = opStr.split(',');
  if (parts.length !== 3) return [wrap01(fx), wrap01(fy), wrap01(fz)];
  return [
    evalSymExpr(parts[0], fx, fy, fz),
    evalSymExpr(parts[1], fx, fy, fz),
    evalSymExpr(parts[2], fx, fy, fz),
  ];
}

export function fracToCartMatrix(
  a: number,
  b: number,
  c: number,
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number
): [
  [number, number, number],
  [number, number, number],
  [number, number, number],
] {
  const rad = Math.PI / 180;
  const al = alphaDeg * rad;
  const be = betaDeg * rad;
  const ga = gammaDeg * rad;
  const cosA = Math.cos(al);
  const cosB = Math.cos(be);
  const cosG = Math.cos(ga);
  const sinG = Math.max(1e-6, Math.sin(ga));

  const ax = a;
  const bx = b * cosG;
  const by = b * sinG;
  const cx = c * cosB;
  const cy = (c * (cosA - cosB * cosG)) / sinG;
  const cz = Math.sqrt(Math.max(1e-8, c * c - cx * cx - cy * cy));
  return [
    [ax, bx, cx],
    [0, by, cy],
    [0, 0, cz],
  ];
}

function applyMat3(
  M: [[number, number, number], [number, number, number], [number, number, number]],
  fx: number,
  fy: number,
  fz: number
): [number, number, number] {
  return [
    M[0][0] * fx + M[0][1] * fy + M[0][2] * fz,
    M[1][0] * fx + M[1][1] * fy + M[1][2] * fz,
    M[2][0] * fx + M[2][1] * fy + M[2][2] * fz,
  ];
}

function fracDistPeriodic(
  a: [number, number, number],
  b: [number, number, number]
): number {
  const dx = Math.abs(a[0] - b[0]);
  const dy = Math.abs(a[1] - b[1]);
  const dz = Math.abs(a[2] - b[2]);
  const wx = Math.min(dx, 1 - dx);
  const wy = Math.min(dy, 1 - dy);
  const wz = Math.min(dz, 1 - dz);
  return Math.hypot(wx, wy, wz);
}

export function parseCifText(cifText: string, fallbackName = 'Custom CIF'): ParsedCrystal {
  const lines = cifText.split(/\r?\n/);
  let name = fallbackName;
  let formula = '';
  let spaceGroup = 'P 1';
  let a = 5.0;
  let b = 5.0;
  let c = 5.0;
  let alpha = 90;
  let beta = 90;
  let gamma = 90;

  const symOps: string[] = [];
  const asymmetricSites: CifAsymmetricSite[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    if (raw.startsWith('data_') && raw.length > 5 && name === fallbackName) {
      name = raw.slice(5).trim();
      continue;
    }

    const kv = raw.match(/^(_[A-Za-z0-9_.\-/]+)\s+(.+)$/);
    if (kv) {
      const key = kv[1].toLowerCase();
      const val = kv[2].replace(/^['"]|['"]$/g, '').trim();
      if (key === '_cell_length_a') { const v = stripCifNum(val); if (!Number.isNaN(v)) a = v; }
      else if (key === '_cell_length_b') { const v = stripCifNum(val); if (!Number.isNaN(v)) b = v; }
      else if (key === '_cell_length_c') { const v = stripCifNum(val); if (!Number.isNaN(v)) c = v; }
      else if (key === '_cell_angle_alpha') { const v = stripCifNum(val); if (!Number.isNaN(v)) alpha = v; }
      else if (key === '_cell_angle_beta') { const v = stripCifNum(val); if (!Number.isNaN(v)) beta = v; }
      else if (key === '_cell_angle_gamma') { const v = stripCifNum(val); if (!Number.isNaN(v)) gamma = v; }
      else if (
        key === '_symmetry_space_group_name_h-m' ||
        key === '_space_group_name_h-m_alt'
      ) {
        if (val && val !== '?') spaceGroup = val;
      } else if (
        key === '_chemical_formula_sum' ||
        key === '_chemical_formula_structural'
      ) {
        if (val && !formula) formula = val;
      } else if (
        key === '_chemical_name_common' ||
        key === '_chemical_name_mineral'
      ) {
        if (val) name = val;
      }
      continue;
    }

    if (raw.toLowerCase() === 'loop_') {
      const cols: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim().startsWith('_')) {
        cols.push(lines[j].trim().toLowerCase());
        j++;
      }
      const isSymLoop = cols.some(
        (col) =>
          col === '_symmetry_equiv_pos_as_xyz' ||
          col === '_space_group_symop_operation_xyz'
      );
      const isAtomLoop = cols.includes('_atom_site_fract_x');

      while (j < lines.length) {
        const l = lines[j].trim();
        if (!l || l.startsWith('#')) {
          j++;
          continue;
        }
        if (l.startsWith('_') || l.toLowerCase() === 'loop_' || l.startsWith('data_')) {
          break;
        }
        const toks = tokenizeCifLine(l);
        if (isSymLoop && toks.length > 0) {
          const symIdx = cols.findIndex(
            (col) =>
              col === '_symmetry_equiv_pos_as_xyz' ||
              col === '_space_group_symop_operation_xyz'
          );
          const op = toks[symIdx >= 0 ? symIdx : toks.length - 1];
          if (op && op.includes(',')) symOps.push(op);
        } else if (isAtomLoop && toks.length >= cols.length) {
          const ix = cols.indexOf('_atom_site_fract_x');
          const iy = cols.indexOf('_atom_site_fract_y');
          const iz = cols.indexOf('_atom_site_fract_z');
          const iLbl = cols.indexOf('_atom_site_label');
          const iTyp = cols.indexOf('_atom_site_type_symbol');
          const iOcc = cols.indexOf('_atom_site_occupancy');
          const fx = stripCifNum(toks[ix]);
          const fy = stripCifNum(toks[iy]);
          const fz = stripCifNum(toks[iz]);
          if (!Number.isNaN(fx) && !Number.isNaN(fy) && !Number.isNaN(fz)) {
            const label = iLbl >= 0 ? toks[iLbl] : `Atom${asymmetricSites.length + 1}`;
            const rawType = iTyp >= 0 ? toks[iTyp] : label;
            const element = cleanElementSymbol(rawType);
            const occ = iOcc >= 0 ? stripCifNum(toks[iOcc]) : 1.0;
            asymmetricSites.push({
              label,
              element,
              fx: wrap01(fx),
              fy: wrap01(fy),
              fz: wrap01(fz),
              occupancy: Number.isNaN(occ) ? 1.0 : occ,
            });
          }
        }
        j++;
      }
      i = j - 1;
    }
  }

  const effectiveOps = symOps.length > 0 ? symOps : ['x,y,z'];
  const M = fracToCartMatrix(a, b, c, alpha, beta, gamma);
  const unitCellAtoms: CrystalAtom[] = [];

  for (const site of asymmetricSites) {
    for (const op of effectiveOps) {
      const [fx, fy, fz] = evalSymOp(op, site.fx, site.fy, site.fz);
      const dup = unitCellAtoms.some(
        (existing) =>
          existing.element === site.element &&
          fracDistPeriodic([existing.fx, existing.fy, existing.fz], [fx, fy, fz]) < 0.025
      );
      if (dup) continue;
      const [x, y, z] = applyMat3(M, fx, fy, fz);
      unitCellAtoms.push({
        index: unitCellAtoms.length,
        element: site.element,
        label: site.label,
        fx,
        fy,
        fz,
        x,
        y,
        z,
        occupancy: site.occupancy,
      });
    }
  }

  const volumeA3 = Math.abs(M[0][0] * M[1][1] * M[2][2]);
  const cellMassU = unitCellAtoms.reduce(
    (sum, at) => sum + (ATOMIC_MASS[at.element] ?? 28.0) * at.occupancy,
    0
  );
  // density (g/cm^3) = (mass_amu / 6.02214e23) / (volume_A3 * 1e-24) = mass_amu * 1.66054 / volume_A3
  const densityGcm3 = volumeA3 > 1e-6 ? (cellMassU * 1.66054) / volumeA3 : 0;

  if (!formula) {
    const counts = new Map<string, number>();
    for (const at of unitCellAtoms) {
      counts.set(at.element, (counts.get(at.element) ?? 0) + 1);
    }
    const vals = Array.from(counts.values());
    const gcd = (x: number, y: number): number => (y === 0 ? x : gcd(y, x % y));
    const g = vals.length > 0 ? vals.reduce(gcd) : 1;
    formula = Array.from(counts.entries())
      .map(([el, cnt]) => {
        const r = Math.round(cnt / g);
        return r > 1 ? `${el}${r}` : el;
      })
      .join(' ');
  }

  return {
    name,
    formula,
    spaceGroup,
    a,
    b,
    c,
    alpha,
    beta,
    gamma,
    volumeA3: Math.round(volumeA3 * 100) / 100,
    densityGcm3: Math.round(densityGcm3 * 1000) / 1000,
    symOps: effectiveOps,
    asymmetricSites,
    unitCellAtoms,
  };
}

function buildConvexPolyhedronFaces(
  center: CrystalAtom,
  ligands: CrystalAtom[]
): Array<[number, number, number]> {
  const n = ligands.length;
  if (n < 4 || n > 12) return [];
  const faces: Array<[number, number, number]> = [];
  const sub = (a: CrystalAtom, b: CrystalAtom): [number, number, number] => [
    a.x - b.x,
    a.y - b.y,
    a.z - b.z,
  ];
  const cross = (u: [number, number, number], v: [number, number, number]): [number, number, number] => [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const dot = (u: [number, number, number], v: [number, number, number]) =>
    u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

  // Exact brute-force convex hull over 4..12 vertices (at most C(12,3)=220 checks)
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const vi = ligands[i];
        const vj = ligands[j];
        const vk = ligands[k];
        const e1 = sub(vj, vi);
        const e2 = sub(vk, vi);
        let normal = cross(e1, e2);
        const nLen = Math.hypot(normal[0], normal[1], normal[2]);
        if (nLen < 1e-6) continue;
        normal = [normal[0] / nLen, normal[1] / nLen, normal[2] / nLen];
        // Orient outward from center
        const fromCenter = sub(vi, center);
        if (dot(normal, fromCenter) < 0) {
          normal = [-normal[0], -normal[1], -normal[2]];
        }
        let allOnInside = true;
        for (let m = 0; m < n; m++) {
          if (m === i || m === j || m === k) continue;
          const d = dot(normal, sub(ligands[m], vi));
          if (d > 0.08) {
            allOnInside = false;
            break;
          }
        }
        if (allOnInside) {
          const indices: [number, number, number] =
            dot(cross(e1, e2), fromCenter) >= 0
              ? [vi.index, vj.index, vk.index]
              : [vi.index, vk.index, vj.index];
          faces.push(indices);
        }
      }
    }
  }
  return faces;
}

export function buildCrystalSupercell(
  crystal: ParsedCrystal,
  na = 1,
  nb = 1,
  nc = 1
): CrystalSupercell {
  const M = fracToCartMatrix(
    crystal.a,
    crystal.b,
    crystal.c,
    crystal.alpha,
    crystal.beta,
    crystal.gamma
  );
  const atoms: CrystalAtom[] = [];
  for (let ia = 0; ia < na; ia++) {
    for (let ib = 0; ib < nb; ib++) {
      for (let ic = 0; ic < nc; ic++) {
        for (const u of crystal.unitCellAtoms) {
          const fx = u.fx + ia;
          const fy = u.fy + ib;
          const fz = u.fz + ic;
          const [x, y, z] = applyMat3(M, fx, fy, fz);
          atoms.push({
            index: atoms.length,
            element: u.element,
            label: u.label,
            fx,
            fy,
            fz,
            x,
            y,
            z,
            occupancy: u.occupancy,
          });
        }
      }
    }
  }

  // Bonds & neighbor lookup
  const bonds: CrystalBond[] = [];
  const nbrs: Array<Array<{ idx: number; dist: number }>> = atoms.map(() => []);
  for (let i = 0; i < atoms.length; i++) {
    const a1 = atoms[i];
    const r1 = BOND_RADIUS_A[a1.element] ?? 1.2;
    for (let j = i + 1; j < atoms.length; j++) {
      const a2 = atoms[j];
      const r2 = BOND_RADIUS_A[a2.element] ?? 1.2;
      const dist = Math.hypot(a1.x - a2.x, a1.y - a2.y, a1.z - a2.z);
      const maxBond = (r1 + r2) * 1.18;
      // Avoid bogus anion-anion bonds in purely ionic halides/oxides when distance is long
      const bothNonMetal =
        ['O', 'F', 'Cl', 'Br', 'I', 'S'].includes(a1.element) &&
        ['O', 'F', 'Cl', 'Br', 'I', 'S'].includes(a2.element) &&
        a1.element === a2.element;
      if (dist > 0.6 && dist <= maxBond && (!bothNonMetal || dist < 2.2)) {
        bonds.push({ from: i, to: j, lengthA: Math.round(dist * 1000) / 1000 });
        nbrs[i].push({ idx: j, dist });
        nbrs[j].push({ idx: i, dist });
      }
    }
  }

  // Coordination polyhedra (on non-halogen/oxygen centers when CN >= 4 and <= 8)
  const polyhedra: CoordinationPolyhedron[] = [];
  const statsByEl = new Map<string, { sumCn: number; sumDist: number; count: number }>();
  for (let i = 0; i < atoms.length; i++) {
    const at = atoms[i];
    const cn = nbrs[i].length;
    if (cn > 0) {
      const meanD = nbrs[i].reduce((s, n) => s + n.dist, 0) / cn;
      const prev = statsByEl.get(at.element) ?? { sumCn: 0, sumDist: 0, count: 0 };
      prev.sumCn += cn;
      prev.sumDist += meanD;
      prev.count += 1;
      statsByEl.set(at.element, prev);
    }

    const isAnion = ['O', 'F', 'Cl', 'Br', 'I', 'S'].includes(at.element);
    if (!isAnion && cn >= 4 && cn <= 8) {
      const ligands = nbrs[i].map((n) => atoms[n.idx]);
      const faces = buildConvexPolyhedronFaces(at, ligands);
      if (faces.length >= 4) {
        const meanDist = nbrs[i].reduce((s, n) => s + n.dist, 0) / cn;
        polyhedra.push({
          centerIndex: i,
          centerElement: at.element,
          ligandIndices: ligands.map((l) => l.index),
          cn,
          meanBondLengthA: Math.round(meanDist * 1000) / 1000,
          colorHex: POLY_COLORS[at.element] ?? '#38bdf8',
          faces,
        });
      }
    }
  }

  const coordinationStats = Array.from(statsByEl.entries()).map(([element, st]) => ({
    element,
    cn: Math.round((st.sumCn / st.count) * 10) / 10,
    meanDistA: Math.round((st.sumDist / st.count) * 1000) / 1000,
  }));

  // 12 edges of primary unit cell (0..1)
  const pt = (fx: number, fy: number, fz: number) => applyMat3(M, fx, fy, fz);
  const c000 = pt(0, 0, 0);
  const c100 = pt(1, 0, 0);
  const c010 = pt(0, 1, 0);
  const c001 = pt(0, 0, 1);
  const c110 = pt(1, 1, 0);
  const c101 = pt(1, 0, 1);
  const c011 = pt(0, 1, 1);
  const c111 = pt(1, 1, 1);
  const cellEdges: Array<{ start: [number, number, number]; end: [number, number, number] }> = [
    { start: c000, end: c100 }, { start: c000, end: c010 }, { start: c000, end: c001 },
    { start: c100, end: c110 }, { start: c100, end: c101 },
    { start: c010, end: c110 }, { start: c010, end: c011 },
    { start: c001, end: c101 }, { start: c001, end: c011 },
    { start: c110, end: c111 }, { start: c101, end: c111 }, { start: c011, end: c111 },
  ];

  return {
    crystal,
    na,
    nb,
    nc,
    atoms,
    bonds,
    polyhedra,
    cellEdges,
    axes: {
      origin: c000,
      aVec: c100,
      bVec: c010,
      cVec: c001,
    },
    coordinationStats,
  };
}

export function supercellToXyz(supercell: CrystalSupercell): string {
  const lines = [String(supercell.atoms.length), `${supercell.crystal.name} (${supercell.na}x${supercell.nb}x${supercell.nc})`];
  for (const at of supercell.atoms) {
    lines.push(`${at.element} ${at.x.toFixed(5)} ${at.y.toFixed(5)} ${at.z.toFixed(5)}`);
  }
  return lines.join('\n');
}

function invert3x3(m: number[][]): number[][] {
  const [a, b, c] = m[0];
  const [d, e, f] = m[1];
  const [g, h, i] = m[2];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const invDet = 1 / (Math.abs(det) > 1e-12 ? det : 1e-12);
  return [
    [(e * i - f * h) * invDet, (c * h - b * i) * invDet, (b * f - c * e) * invDet],
    [(f * g - d * i) * invDet, (a * i - c * g) * invDet, (c * d - a * f) * invDet],
    [(d * h - e * g) * invDet, (b * g - a * h) * invDet, (a * e - b * d) * invDet],
  ];
}

function approxFormFactor(element: string, sinThetaOverLambda: number): number {
  const Z = ATOMIC_NUMBER[element] ?? 14;
  // Accurate 2-Gaussian neutral scattering factor decay model calibrated to Z at s=0
  const s2 = sinThetaOverLambda * sinThetaOverLambda;
  return Z * (0.62 * Math.exp(-9.5 * s2) + 0.38 * Math.exp(-32.0 * s2));
}

export function simulatePowderXrd(
  crystal: ParsedCrystal,
  options: {
    wavelengthA?: number;
    sourceLabel?: string;
    twoThetaMin?: number;
    twoThetaMax?: number;
    fwhmDeg?: number;
  } = {}
): PowderXrdResult {
  const wavelengthA = options.wavelengthA ?? 1.5406;
  const sourceLabel = options.sourceLabel ?? 'Cu Kα (1.5406 Å)';
  const ttMin = options.twoThetaMin ?? 10;
  const ttMax = options.twoThetaMax ?? 90;
  const fwhmDeg = options.fwhmDeg ?? 0.35;

  const M = fracToCartMatrix(
    crystal.a,
    crystal.b,
    crystal.c,
    crystal.alpha,
    crystal.beta,
    crystal.gamma
  );
  // Real-space columns of M are lattice vectors a, b, c.
  // Reciprocal basis rows of B = M^{-1} satisfy a*_i · a_j = delta_ij (without 2π), so |q| = |h a* + k b* + l c*| = 1 / d_hkl.
  const invM = invert3x3(M);
  const dMin = wavelengthA / (2 * Math.sin(((ttMax + 1) * Math.PI) / 360));
  const hMax = Math.min(12, Math.max(2, Math.ceil(crystal.a / Math.max(0.4, dMin))));
  const kMax = Math.min(12, Math.max(2, Math.ceil(crystal.b / Math.max(0.4, dMin))));
  const lMax = Math.min(12, Math.max(2, Math.ceil(crystal.c / Math.max(0.4, dMin))));

  interface RawPeak {
    h: number;
    k: number;
    l: number;
    twoTheta: number;
    dSpacingA: number;
    rawIntensity: number;
  }
  const rawPeaks: RawPeak[] = [];

  for (let h = -hMax; h <= hMax; h++) {
    for (let k = -kMax; k <= kMax; k++) {
      for (let l = -lMax; l <= lMax; l++) {
        if (h === 0 && k === 0 && l === 0) continue;
        const qx = h * invM[0][0] + k * invM[1][0] + l * invM[2][0];
        const qy = h * invM[0][1] + k * invM[1][1] + l * invM[2][1];
        const qz = h * invM[0][2] + k * invM[1][2] + l * invM[2][2];
        const qLen = Math.hypot(qx, qy, qz);
        if (qLen < 1e-8) continue;
        const d = 1 / qLen;
        const sinTheta = wavelengthA / (2 * d);
        if (sinTheta <= 0 || sinTheta >= 0.999) continue;
        const thetaRad = Math.asin(sinTheta);
        const twoTheta = (2 * thetaRad * 180) / Math.PI;
        if (twoTheta < ttMin - 1 || twoTheta > ttMax + 1) continue;

        const s = sinTheta / wavelengthA;
        let re = 0;
        let im = 0;
        for (const at of crystal.unitCellAtoms) {
          const phase = 2 * Math.PI * (h * at.fx + k * at.fy + l * at.fz);
          const f = approxFormFactor(at.element, s) * at.occupancy;
          re += f * Math.cos(phase);
          im += f * Math.sin(phase);
        }
        const f2 = re * re + im * im;
        if (f2 < 1e-4) continue;
        const cosT = Math.cos(thetaRad);
        const cos2T = Math.cos(2 * thetaRad);
        const lp = (1 + cos2T * cos2T) / (sinTheta * sinTheta * cosT);
        rawPeaks.push({
          h,
          k,
          l,
          twoTheta,
          dSpacingA: d,
          rawIntensity: f2 * lp,
        });
      }
    }
  }

  rawPeaks.sort((p1, p2) => p1.twoTheta - p2.twoTheta);

  // Merge equivalent reflections within 0.08 deg, preferring canonical all-nonnegative Miller index label
  const merged: Array<{
    h: number;
    k: number;
    l: number;
    twoTheta: number;
    dSpacingA: number;
    intensitySum: number;
    multiplicity: number;
    score: number;
  }> = [];

  const hklScore = (h: number, k: number, l: number) =>
    (h >= 0 ? 10 : 0) + (k >= 0 ? 10 : 0) + (l >= 0 ? 10 : 0) + h * 0.1 + k * 0.05 + l * 0.01;

  for (const pk of rawPeaks) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(pk.twoTheta - prev.twoTheta) <= 0.08) {
      prev.intensitySum += pk.rawIntensity;
      prev.multiplicity += 1;
      const sc = hklScore(pk.h, pk.k, pk.l);
      if (sc > prev.score) {
        prev.h = pk.h;
        prev.k = pk.k;
        prev.l = pk.l;
        prev.score = sc;
      }
    } else {
      merged.push({
        h: pk.h,
        k: pk.k,
        l: pk.l,
        twoTheta: pk.twoTheta,
        dSpacingA: pk.dSpacingA,
        intensitySum: pk.rawIntensity,
        multiplicity: 1,
        score: hklScore(pk.h, pk.k, pk.l),
      });
    }
  }

  const maxInt = Math.max(1e-9, ...merged.map((m) => m.intensitySum));
  const reflections: XrdReflection[] = merged
    .filter((m) => (m.intensitySum / maxInt) * 100 >= 0.4)
    .map((m) => ({
      h: m.h,
      k: m.k,
      l: m.l,
      hklLabel: `(${m.h}${m.k}${m.l})`,
      twoTheta: Math.round(m.twoTheta * 100) / 100,
      dSpacingA: Math.round(m.dSpacingA * 1000) / 1000,
      relIntensity: Math.round(((m.intensitySum / maxInt) * 100) * 10) / 10,
      multiplicity: m.multiplicity,
    }));

  // Pseudo-Voigt continuous diffraction pattern
  const sigma = fwhmDeg / (2 * Math.sqrt(2 * Math.LN2));
  const gamma = fwhmDeg * 0.5;
  const step = 0.2;
  const curve: Array<{ twoTheta: number; intensity: number }> = [];
  for (let tt = ttMin; tt <= ttMax + 1e-6; tt += step) {
    let val = 0;
    for (const ref of reflections) {
      const dx = tt - ref.twoTheta;
      if (Math.abs(dx) > fwhmDeg * 8) continue;
      const gauss = Math.exp(-(dx * dx) / (2 * sigma * sigma));
      const lorentz = 1 / (1 + (dx / gamma) * (dx / gamma));
      val += ref.relIntensity * (0.65 * gauss + 0.35 * lorentz);
    }
    curve.push({
      twoTheta: Math.round(tt * 100) / 100,
      intensity: Math.round(Math.min(100, val) * 100) / 100,
    });
  }

  return {
    wavelengthA,
    sourceLabel,
    reflections,
    curve,
  };
}

export interface CrystalPreset {
  id: string;
  titleZh: string;
  categoryZh: string;
  descriptionZh: string;
  cifText: string;
}

export const CRYSTAL_PRESETS: CrystalPreset[] = [
  {
    id: 'nacl',
    titleZh: '氯化钠 (岩盐结构 NaCl)',
    categoryZh: '离子晶体',
    descriptionZh: '面心立方 Fm-3m (a = 5.640 Å)，Na⁺/Cl⁻ 配位数 CN = 6，正八面体共棱连接。',
    cifText: `data_NaCl
_chemical_name_common 'Sodium chloride (Halite)'
_chemical_formula_sum 'Na4 Cl4'
_symmetry_space_group_name_H-M 'F m -3 m'
_cell_length_a 5.6402
_cell_length_b 5.6402
_cell_length_c 5.6402
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_symmetry_equiv_pos_as_xyz
'x,y,z'
'x+1/2,y+1/2,z'
'x+1/2,y,z+1/2'
'x,y+1/2,z+1/2'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Na1 Na 0.0 0.0 0.0
Cl1 Cl 0.5 0.5 0.5`,
  },
  {
    id: 'perovskite',
    titleZh: '钛酸钙 (钙钛矿 CaTiO₃)',
    categoryZh: '功能材料',
    descriptionZh: '典型立方钙钛矿骨架 Pm-3m (a = 3.84 Å)：[TiO₆] 共顶点八面体网络包围体心 Ca²⁺ (CN=12)。',
    cifText: `data_CaTiO3
_chemical_name_mineral 'Perovskite'
_chemical_formula_sum 'Ca Ti O3'
_symmetry_space_group_name_H-M 'P m -3 m'
_cell_length_a 3.840
_cell_length_b 3.840
_cell_length_c 3.840
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Ca1 Ca 0.5 0.5 0.5
Ti1 Ti 0.0 0.0 0.0
O1 O 0.5 0.0 0.0
O2 O 0.0 0.5 0.0
O3 O 0.0 0.0 0.5`,
  },
  {
    id: 'diamond',
    titleZh: '金刚石 (sp³ 立体共价网状)',
    categoryZh: '原子晶体',
    descriptionZh: '金刚石立方 Fd-3m (a = 3.567 Å)：每个碳原子呈正四面体四配位，键长 1.544 Å。',
    cifText: `data_Diamond
_chemical_name_mineral 'Diamond'
_chemical_formula_sum 'C8'
_symmetry_space_group_name_H-M 'F d -3 m'
_cell_length_a 3.567
_cell_length_b 3.567
_cell_length_c 3.567
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.0 0.0 0.0
C2 C 0.5 0.5 0.0
C3 C 0.5 0.0 0.5
C4 C 0.0 0.5 0.5
C5 C 0.25 0.25 0.25
C6 C 0.75 0.75 0.25
C7 C 0.75 0.25 0.75
C8 C 0.25 0.75 0.75`,
  },
  {
    id: 'graphite',
    titleZh: '石墨 (2H 层状六方共轭片)',
    categoryZh: '混合键型',
    descriptionZh: '六方 P6₃/mmc (a = 2.464 Å, c = 6.711 Å)：层内 sp² 共轭键长 1.42 Å，层间距 3.355 Å 靠 π–π 范德华力堆叠。',
    cifText: `data_Graphite
_chemical_name_mineral 'Graphite 2H'
_chemical_formula_sum 'C4'
_symmetry_space_group_name_H-M 'P 63/m m c'
_cell_length_a 2.464
_cell_length_b 2.464
_cell_length_c 6.711
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 120
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.0 0.0 0.25
C2 C 0.0 0.0 0.75
C3 C 0.3333 0.6667 0.25
C4 C 0.6667 0.3333 0.75`,
  },
  {
    id: 'rutile',
    titleZh: '金红石 (TiO₂ 四方光催化晶相)',
    categoryZh: '氧化物材料',
    descriptionZh: '四方 P4₂/mnm (a = 4.594 Å, c = 2.959 Å)：[TiO₆] 变形八面体沿 c 轴共棱连成链。',
    cifText: `data_Rutile_TiO2
_chemical_name_mineral 'Rutile'
_chemical_formula_sum 'Ti2 O4'
_symmetry_space_group_name_H-M 'P 42/m n m'
_cell_length_a 4.5937
_cell_length_b 4.5937
_cell_length_c 2.9587
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_symmetry_equiv_pos_as_xyz
'x,y,z'
'-x,-y,z'
'-y+1/2,x+1/2,z+1/2'
'y+1/2,-x+1/2,z+1/2'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Ti1 Ti 0.0 0.0 0.0
O1 O 0.3053 0.3053 0.0`,
  },
  {
    id: 'cscl',
    titleZh: '氯化铯 (CsCl 简单立方配位)',
    categoryZh: '离子晶体',
    descriptionZh: 'Pm-3m (a = 4.123 Å)：高半径比 r⁺/r⁻ ≈ 0.93 使 Cs⁺ 采取 CN = 8 体心立方配位。',
    cifText: `data_CsCl
_chemical_name_common 'Cesium chloride'
_chemical_formula_sum 'Cs Cl'
_symmetry_space_group_name_H-M 'P m -3 m'
_cell_length_a 4.123
_cell_length_b 4.123
_cell_length_c 4.123
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Cs1 Cs 0.0 0.0 0.0
Cl1 Cl 0.5 0.5 0.5`,
  },
  {
    id: 'fluorite',
    titleZh: '萤石 (CaF₂ 8:4 配位典型)',
    categoryZh: '离子晶体',
    descriptionZh: 'Fm-3m (a = 5.463 Å)：Ca²⁺ 呈 CN=8 立方体配位，F⁻ 位于四面体空隙 (CN=4)。',
    cifText: `data_Fluorite
_chemical_name_mineral 'Fluorite (CaF2)'
_chemical_formula_sum 'Ca4 F8'
_symmetry_space_group_name_H-M 'F m -3 m'
_cell_length_a 5.463
_cell_length_b 5.463
_cell_length_c 5.463
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_symmetry_equiv_pos_as_xyz
'x,y,z'
'x+1/2,y+1/2,z'
'x+1/2,y,z+1/2'
'x,y+1/2,z+1/2'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Ca1 Ca 0.0 0.0 0.0
F1 F 0.25 0.25 0.25
F2 F 0.75 0.75 0.75`,
  },
  {
    id: 'zincblende',
    titleZh: '闪锌矿 (ZnS 半导体四面体晶格)',
    categoryZh: '半导体',
    descriptionZh: 'F-43m (a = 5.409 Å)：Zn²⁺ 与 S²⁻ 均呈正四面体 4:4 配位，III-V / II-VI 半导体母体结构。',
    cifText: `data_ZnS
_chemical_name_mineral 'Sphalerite (ZnS)'
_chemical_formula_sum 'Zn4 S4'
_symmetry_space_group_name_H-M 'F -4 3 m'
_cell_length_a 5.409
_cell_length_b 5.409
_cell_length_c 5.409
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_symmetry_equiv_pos_as_xyz
'x,y,z'
'x+1/2,y+1/2,z'
'x+1/2,y,z+1/2'
'x,y+1/2,z+1/2'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Zn1 Zn 0.0 0.0 0.0
S1 S 0.25 0.25 0.25`,
  },
  {
    id: 'alpha_fe',
    titleZh: 'α-铁素体 (BCC 体心立方金属)',
    categoryZh: '金属晶体',
    descriptionZh: 'Im-3m (a = 2.866 Å)：空间利用率 68%，室温钢铁顺磁/铁磁基体相。',
    cifText: `data_alpha_Fe
_chemical_name_common 'alpha-Iron (BCC)'
_chemical_formula_sum 'Fe2'
_symmetry_space_group_name_H-M 'I m -3 m'
_cell_length_a 2.866
_cell_length_b 2.866
_cell_length_c 2.866
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Fe1 Fe 0.0 0.0 0.0
Fe2 Fe 0.5 0.5 0.5`,
  },
  {
    id: 'copper_fcc',
    titleZh: '铜 (FCC 面心立方密堆积)',
    categoryZh: '金属晶体',
    descriptionZh: 'Fm-3m (a = 3.615 Å)：ABC 密排堆积，配位数 12，空间利用率 74.05%。',
    cifText: `data_Copper
_chemical_name_common 'Copper (FCC)'
_chemical_formula_sum 'Cu4'
_symmetry_space_group_name_H-M 'F m -3 m'
_cell_length_a 3.615
_cell_length_b 3.615
_cell_length_c 3.615
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
Cu1 Cu 0.0 0.0 0.0
Cu2 Cu 0.5 0.5 0.0
Cu3 Cu 0.5 0.0 0.5
Cu4 Cu 0.0 0.5 0.5`,
  },
];
