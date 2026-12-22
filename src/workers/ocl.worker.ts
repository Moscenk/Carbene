/// <reference lib="webworker" />
import {
  ConformerGenerator,
  ForceFieldMMFF94,
  Molecule,
  MoleculeProperties,
  Resources,
  SSSearcher,
} from 'openchemlib';
import { getDiastereotopicAtomIDs, getHoseCodesForAtom } from 'openchemlib-utils';
import { computeCageLayoutCoords, computeCageStereoBonds } from '../editor2d/cageLayoutTemplates';
import { clean2DCoordinatesWithOcl, refineOclMolecule2DLayout, type Clean2DPayload } from '../editor2d/geometry';
import { sanitizeGraphWithOclMolecule } from '../kernel/chemSanitizer';
import type { ChemGraph } from '../kernel/types';
import { normalizeStretchedXHBonds, STANDARD_XH_BOND_LENGTHS } from '../viewer3d/trajectoryBuilder';

/**
 * L0 严格隔离 Web Worker（绝不阻塞主线程 UI）：
 * 1. smiles-to-2d: 将 SMILES 转化为带标准 2D 坐标的 V2000 Molfile
 * 2. clean-2d: 对任意拓扑结构按化学绘图规范重排 2D 坐标（统一 72 px 键长、120°/180° 键角）
 * 3. mol-to-3d: 基于拓扑生成 3D 构象并强制执行 MMFF94s 力场优化（不静默降级为未优化或 2D 坐标）
 */

let resourcesLoaded = false;

async function ensureResources(): Promise<void> {
  if (resourcesLoaded) return;
  try {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
    const resp = await fetch(`${base}ocl_resources.json`);
    if (resp.ok) {
      const json = await resp.json();
      Resources.register(json);
    }
  } catch {
    // 离线环境若已内联资源可继续，否则后续计算会明确报错
  }
  resourcesLoaded = true;
}

type WorkerRequest =
  | { id: number; type: 'smiles-to-2d'; payload: string }
  | { id: number; type: 'mol-to-3d'; payload: string }
  | { id: number; type: 'clean-2d'; payload: Clean2DPayload }
  | { id: number; type: 'graph-to-smiles'; payload: Clean2DPayload }
  | { id: number; type: 'analyze-chem'; payload: AnalyzeChemPayload }
  | { id: number; type: 'sanitize-stereo'; payload: { graph: ChemGraph; racemic?: boolean } }
  | {
      id: number;
      type: 'batch-substructure-filter';
      payload: {
        querySmiles: string;
        items: Array<{ index: number; molfile: string }>;
      };
    };

interface AnalyzeChemPayload {
  atoms: Array<{
    id: number;
    atomic_num: number;
    formal_charge: number;
    radical_electrons: number;
    pos_2d: [number, number];
  }>;
  bonds: Array<{
    id: number;
    from: number;
    to: number;
    order: number;
    stereo: 'None' | 'Wedge' | 'Dash';
  }>;
}

function clean2DGraph(payload: Clean2DPayload): Record<number, [number, number]> {
  return clean2DCoordinatesWithOcl(Molecule, payload, computeCageLayoutCoords);
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const { id, type, payload } = ev.data;
  try {
    await ensureResources();

    if (type === 'smiles-to-2d') {
      const mol = Molecule.fromSmiles(payload);
      if (!mol || mol.getAllAtoms() === 0) {
        throw new Error('SMILES 解析失败');
      }
      // 修复 OpenChemLib 将单原子方括号金属（如 [Al]）误补隐式氢为 AlH3 的已知缺陷
      if (mol.getAllAtoms() === 1 && /^\[[A-Z][a-z]?\]$/.test(payload.trim())) {
        mol.setAtomAbnormalValence(0, 0);
      }
      mol.inventCoordinates();

      // 刚体 3D 绕 X 轴旋转 180°（y → -y 且 Wedge ↔ Dash，行列式 det = +1，严格保持全部 (R)/(S) 绝对构型不变）：
      // 当 OpenChemLib 恰好按反面（α 面）展开多手性骨架（如胆固醇 7 虚 1 实）时，自动翻正为教材标准 β 面（实楔为主）视图
      {
        const totalB = mol.getAllBonds();
        let wedgeCnt = 0;
        let dashCnt = 0;
        for (let j = 0; j < totalB; j++) {
          const bt = mol.getBondType(j);
          if (bt === Molecule.cBondTypeUp) wedgeCnt++;
          else if (bt === Molecule.cBondTypeDown) dashCnt++;
        }
        if (dashCnt > wedgeCnt + 1) {
          const totalA = mol.getAllAtoms();
          for (let i = 0; i < totalA; i++) {
            mol.setAtomY(i, -mol.getAtomY(i));
          }
          for (let j = 0; j < totalB; j++) {
            const bt = mol.getBondType(j);
            if (bt === Molecule.cBondTypeUp) mol.setBondType(j, Molecule.cBondTypeDown);
            else if (bt === Molecule.cBondTypeDown) mol.setBondType(j, Molecule.cBondTypeUp);
          }
        }
      }

      // 若为经典三维笼状/桥环分子（金刚烷/立方烷/降冰片烷/P4S3/富勒烯 C60/C70 等），自动套用教材级投影
      const nAtoms = mol.getAllAtoms();
      const nBonds = mol.getAllBonds();
      let cageApplied = false;
      if (nAtoms >= 6 && nAtoms <= 120) {
        const cageAtoms: Array<{ id: number; atomic_num: number }> = [];
        const cageBonds: Array<{ from: number; to: number }> = [];
        const existing = new Map<number, [number, number]>();
        for (let i = 0; i < nAtoms; i++) {
          const aid = i + 1;
          cageAtoms.push({ id: aid, atomic_num: mol.getAtomicNo(i) });
          existing.set(aid, [mol.getAtomX(i) * 46, mol.getAtomY(i) * 46]);
        }
        for (let j = 0; j < nBonds; j++) {
          cageBonds.push({
            from: mol.getBondAtom(0, j) + 1,
            to: mol.getBondAtom(1, j) + 1,
          });
        }
        const cageCoords = computeCageLayoutCoords(cageAtoms, cageBonds, existing);
        if (cageCoords) {
          cageApplied = true;
          for (let i = 0; i < nAtoms; i++) {
            const p = cageCoords[i + 1];
            if (p) {
              // OCL Molfile 坐标系与 SVG 同样 Y 轴向下，按 46 px/Å 写回（parse_v2000_molfile 读出时乘 46 并翻转 Y，因此这里取 -Y 以保证最终 SVG 正立）
              mol.setAtomX(i, (p[0] - 310) / 46);
              mol.setAtomY(i, (p[1] - 240) / 46);
            }
          }
          // 笼状/桥环分子的教材式立体楔形/虚线键（如 P4S3 的 3D 笼状透视）
          const cageStereo = computeCageStereoBonds(cageAtoms, cageBonds);
          if (cageStereo) {
            for (const edge of cageStereo) {
              const a = edge.from - 1;
              const b = edge.to - 1;
              for (let j = 0; j < nBonds; j++) {
                const b0 = mol.getBondAtom(0, j);
                const b1 = mol.getBondAtom(1, j);
                if ((b0 === a && b1 === b) || (b0 === b && b1 === a)) {
                  mol.setBondType(j, edge.stereo === 'Wedge' ? Molecule.cBondTypeUp : Molecule.cBondTypeDown);
                  break;
                }
              }
            }
          }
        }
      }
      if (!cageApplied) {
        refineOclMolecule2DLayout(Molecule, mol);
      }

      const molfile2d = mol.toMolfile();
      self.postMessage({ id, ok: true, result: molfile2d });
      return;
    }

    if (type === 'clean-2d') {
      const coords = clean2DGraph(payload);
      self.postMessage({ id, ok: true, result: coords });
      return;
    }

    if (type === 'sanitize-stereo') {
      const res = sanitizeGraphWithOclMolecule(payload.graph, Molecule, {
        racemic: payload.racemic,
      });
      self.postMessage({ id, ok: true, result: res });
      return;
    }

    if (type === 'graph-to-smiles') {
      const { atoms, bonds } = payload;
      const mol = new Molecule(atoms.length, bonds.length);
      const idToOcl = new Map<number, number>();
      const xs = atoms.map((a) => a.pos_2d?.[0]).filter((v): v is number => Number.isFinite(v));
      const ys = atoms.map((a) => a.pos_2d?.[1]).filter((v): v is number => Number.isFinite(v));
      const hasCoords =
        xs.length === atoms.length &&
        ys.length === atoms.length &&
        (Math.max(...xs) - Math.min(...xs) > 1 || Math.max(...ys) - Math.min(...ys) > 1);
      for (const a of atoms) {
        const idx = mol.addAtom(a.atomic_num);
        if (hasCoords && a.pos_2d) {
          mol.setAtomX(idx, a.pos_2d[0] / 48);
          mol.setAtomY(idx, a.pos_2d[1] / 48);
        }
        if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
        if (a.radical_electrons === 1) mol.setAtomRadical(idx, Molecule.cAtomRadicalStateD);
        else if (a.radical_electrons >= 2) mol.setAtomRadical(idx, Molecule.cAtomRadicalStateT);
        idToOcl.set(a.id, idx);
      }
      for (const b of bonds) {
        const i1 = idToOcl.get(b.from);
        const i2 = idToOcl.get(b.to);
        if (i1 !== undefined && i2 !== undefined) {
          const bi = mol.addBond(i1, i2);
          const bt =
            b.order >= 3
              ? Molecule.cBondTypeTriple
              : b.order === 2
                ? Molecule.cBondTypeDouble
                : b.stereo === 'Wedge'
                  ? Molecule.cBondTypeUp
                  : b.stereo === 'Dash'
                    ? Molecule.cBondTypeDown
                    : Molecule.cBondTypeSingle;
          mol.setBondType(bi, bt);
        }
      }
      mol.ensureHelperArrays(Molecule.cHelperParities);
      const smi = mol.toIsomericSmiles() || mol.toSmiles();
      self.postMessage({ id, ok: true, result: smi });
      return;
    }

    if (type === 'analyze-chem') {
      const { atoms, bonds } = payload;
      const mol = new Molecule(atoms.length, bonds.length);
      const idToOcl = new Map<number, number>();
      const oclToId = new Map<number, number>();
      for (const a of atoms) {
        const idx = mol.addAtom(a.atomic_num);
        if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
        if (a.radical_electrons === 1) mol.setAtomRadical(idx, Molecule.cAtomRadicalStateD);
        else if (a.radical_electrons >= 2) mol.setAtomRadical(idx, Molecule.cAtomRadicalStateT);
        // OpenChemLib 内部 2D 坐标系与 SVG 同样是 Y 轴向下，直接按比例传入以严格保持 (R)/(S) 立体手性一致
        mol.setAtomX(idx, a.pos_2d[0] / 48);
        mol.setAtomY(idx, a.pos_2d[1] / 48);
        idToOcl.set(a.id, idx);
        oclToId.set(idx, a.id);
      }

      const oclBondToId = new Map<number, number>();
      for (const b of bonds) {
        const i1 = idToOcl.get(b.from);
        const i2 = idToOcl.get(b.to);
        if (i1 !== undefined && i2 !== undefined) {
          const bi = mol.addBond(i1, i2);
          let bt = Molecule.cBondTypeSingle;
          if (b.order >= 3) bt = Molecule.cBondTypeTriple;
          else if (b.order === 2) bt = Molecule.cBondTypeDouble;
          else if (b.stereo === 'Wedge') bt = Molecule.cBondTypeUp;
          else if (b.stereo === 'Dash') bt = Molecule.cBondTypeDown;
          mol.setBondType(bi, bt);
          oclBondToId.set(bi, b.id);
        }
      }

      mol.ensureHelperArrays(Molecule.cHelperCIP);
      const cipAtoms: Array<{ atomId: number; label: 'R' | 'S' | 'r' | 's' }> = [];
      for (let i = 0; i < mol.getAllAtoms(); i++) {
        const parity = mol.getAtomCIPParity(i);
        const aid = oclToId.get(i);
        if (!aid || parity === Molecule.cAtomCIPParityNone || parity === Molecule.cAtomCIPParityProblem) continue;
        const isPseudo = mol.isAtomParityPseudo(i);
        const label =
          parity === Molecule.cAtomCIPParityRorM
            ? isPseudo ? 'r' : 'R'
            : isPseudo ? 's' : 'S';
        cipAtoms.push({ atomId: aid, label });
      }

      const cipBonds: Array<{ bondId: number; label: 'E' | 'Z' }> = [];
      for (let i = 0; i < mol.getAllBonds(); i++) {
        const parity = mol.getBondCIPParity(i);
        const bid = oclBondToId.get(i);
        if (!bid || parity === Molecule.cBondCIPParityNone || parity === Molecule.cBondCIPParityProblem) continue;
        cipBonds.push({
          bondId: bid,
          label: parity === Molecule.cBondCIPParityEorP ? 'E' : 'Z',
        });
      }

      const props = new MoleculeProperties(mol);
      let diastereotopicIds: Record<number, string> = {};
      const hoseCodes: Record<number, string[]> = {};
      try {
        const diaArr = getDiastereotopicAtomIDs(mol);
        for (let i = 0; i < diaArr.length; i++) {
          const aid = oclToId.get(i);
          if (aid !== undefined) diastereotopicIds[aid] = diaArr[i];
        }
      } catch {
        diastereotopicIds = {};
      }
      try {
        // 为重原子计算 Sphere 1..3 标准 OpenChemLib HOSE 码（供 NMRShiftDB2 查表与波谱归属）
        for (let i = 0; i < Math.min(mol.getAllAtoms(), 80); i++) {
          const aid = oclToId.get(i);
          if (aid === undefined) continue;
          const z = mol.getAtomicNo(i);
          if (z === 6 || z === 7 || z === 8 || z === 9 || z === 15) {
            hoseCodes[aid] = getHoseCodesForAtom(mol, i, { maxSphereSize: 3 });
          }
        }
      } catch {
        // 忽略极端配合物 HOSE 异常
      }

      self.postMessage({
        id,
        ok: true,
        result: {
          canonicalSmiles: mol.toIsomericSmiles() || mol.toSmiles(),
          cipAtoms,
          cipBonds,
          cLogP: Number(props.logP.toFixed(2)),
          cLogS: Number(props.logS.toFixed(2)),
          tpsa: Number(props.polarSurfaceArea.toFixed(1)),
          rotatableBonds: props.rotatableBondCount,
          hbd: props.donorCount,
          hba: props.acceptorCount,
          stereoCenterCount: props.stereoCenterCount,
          diastereotopicIds,
          hoseCodes,
        },
      });
      return;
    }

    if (type === 'mol-to-3d') {
      const mol = Molecule.fromMolfile(payload);
      if (!mol || mol.getAllAtoms() === 0) {
        throw new Error('无法解析分子拓扑以生成 3D 构象');
      }

      const COVALENT_RADII: Record<number, number> = {
        1: 0.31, 3: 1.28, 5: 0.84, 6: 0.76, 7: 0.71, 8: 0.66, 9: 0.57,
        11: 1.66, 12: 1.41, 13: 1.21, 14: 1.11, 15: 1.07, 16: 1.05, 17: 1.02,
        19: 2.03, 20: 1.76, 24: 1.39, 25: 1.39, 26: 1.32, 28: 1.24, 29: 1.32,
        30: 1.22, 35: 1.20, 47: 1.45, 53: 1.39, 82: 1.46,
      };
      const idealBondLen = (z1: number, z2: number, order: number): number => {
        const r1 = COVALENT_RADII[z1] ?? 1.25;
        const r2 = COVALENT_RADII[z2] ?? 1.25;
        const base = r1 + r2;
        if (order >= 3) return Math.max(1.05, base - 0.28);
        if (order === 2) return Math.max(1.15, base - 0.16);
        return Math.max(0.92, base);
      };

      // 1) 单重原子氢化物特判（如 HBr / HCl / HI / HF / H2O / H2S / NH3 / PH3 / CH4 / BH3 / AlH3）：
      // OpenChemLib 的 ConformerGenerator 对无重原子-重原子键的单重原子小分子不会自动补全显式 H，直接按 VSEPR 生成精准 3D 构型。
      if (mol.getAllAtoms() === 1) {
        const z0 = mol.getAtomicNo(0);
        const sym0 = mol.getAtomLabel(0);
        mol.ensureHelperArrays(Molecule.cHelperNeighbours);
        const implH = mol.getImplicitHydrogens(0);
        if (implH > 0) {
          mol.addImplicitHydrogens();
          const nAll = mol.getAllAtoms();
          const r = STANDARD_XH_BOND_LENGTHS[sym0]?.target ?? idealBondLen(z0, 1, 1);
          mol.setAtomX(0, 0);
          mol.setAtomY(0, 0);
          mol.setAtomZ(0, 0);
          const hCount = nAll - 1;
          const dirs: Array<[number, number, number]> = [];
          if (hCount === 1) {
            dirs.push([1, 0, 0]);
          } else if (hCount === 2) {
            const halfAng = ((z0 === 8 ? 104.5 : z0 === 16 ? 92.1 : 120) * Math.PI) / 360;
            dirs.push([Math.sin(halfAng), Math.cos(halfAng), 0]);
            dirs.push([-Math.sin(halfAng), Math.cos(halfAng), 0]);
          } else if (hCount === 3) {
            const isPlanar = z0 === 5 || z0 === 13;
            const zTilt = isPlanar ? 0 : z0 === 7 ? -0.38 : -0.58;
            const xyR = Math.sqrt(Math.max(0.01, 1 - zTilt * zTilt));
            for (let k = 0; k < 3; k++) {
              const phi = (k * 2 * Math.PI) / 3;
              dirs.push([xyR * Math.cos(phi), xyR * Math.sin(phi), zTilt]);
            }
          } else {
            const invS3 = 1 / Math.sqrt(3);
            dirs.push(
              [invS3, invS3, invS3],
              [invS3, -invS3, -invS3],
              [-invS3, invS3, -invS3],
              [-invS3, -invS3, invS3]
            );
          }
          for (let i = 1; i < nAll; i++) {
            const d = dirs[i - 1] ?? [Math.cos(i), Math.sin(i), 0.3];
            mol.setAtomX(i, d[0] * r);
            mol.setAtomY(i, d[1] * r);
            mol.setAtomZ(i, d[2] * r);
          }
          self.postMessage({ id, ok: true, result: mol.toMolfile() });
          return;
        }
        // 纯单原子（如金属 Fe/Zn 或裸离子 Br-）：确保在原点返回有效 3D SDF
        mol.setAtomX(0, 0);
        mol.setAtomY(0, 0);
        mol.setAtomZ(0, 0);
        self.postMessage({ id, ok: true, result: mol.toMolfile() });
        return;
      }

      // 通用轻量 3D 几何松弛器（用于有机金属/超 MMFF94s 分子，保证显式氢完整、键长合理且绝无非键原子挤成三元环）
      const relaxGeometric3D = (m: Molecule, iterations = 60): void => {
        const n = m.getAllAtoms();
        const nb = m.getAllBonds();
        const coords: Array<[number, number, number]> = Array.from({ length: n }, (_, i) => [
          m.getAtomX(i),
          m.getAtomY(i),
          m.getAtomZ(i),
        ]);
        const zs = Array.from({ length: n }, (_, i) => m.getAtomicNo(i));
        const bondedPairs = new Set<string>();
        const bonds: Array<{ i: number; j: number; target: number }> = [];
        const adj: number[][] = Array.from({ length: n }, () => []);
        for (let b = 0; b < nb; b++) {
          const i = m.getBondAtom(0, b);
          const j = m.getBondAtom(1, b);
          const order = m.getBondOrder(b) || 1;
          bondedPairs.add(i < j ? `${i}-${j}` : `${j}-${i}`);
          bonds.push({ i, j, target: idealBondLen(zs[i], zs[j], order) });
          adj[i].push(j);
          adj[j].push(i);
        }
        // 若所有原子几乎共面（|z| 极小），给 sp3/金属分支注入轻微 z 扰动以打破 2D 平面简并
        const maxAbsZ = coords.reduce((acc, c) => Math.max(acc, Math.abs(c[2])), 0);
        if (maxAbsZ < 0.05) {
          for (let i = 0; i < n; i++) {
            coords[i][2] = ((i % 3) - 1) * 0.45 + (zs[i] === 1 ? (i % 2 === 0 ? 0.55 : -0.55) : 0);
          }
        }
        for (let iter = 0; iter < iterations; iter++) {
          const forces: Array<[number, number, number]> = Array.from({ length: n }, () => [0, 0, 0]);
          // 1. 键长弹性约束
          for (const b of bonds) {
            const dx = coords[b.j][0] - coords[b.i][0];
            const dy = coords[b.j][1] - coords[b.i][1];
            const dz = coords[b.j][2] - coords[b.i][2];
            const d = Math.hypot(dx, dy, dz) || 1e-4;
            const diff = (d - b.target) * 0.42;
            const fx = (dx / d) * diff;
            const fy = (dy / d) * diff;
            const fz = (dz / d) * diff;
            forces[b.i][0] += fx;
            forces[b.i][1] += fy;
            forces[b.i][2] += fz;
            forces[b.j][0] -= fx;
            forces[b.j][1] -= fy;
            forces[b.j][2] -= fz;
          }
          // 2. 1-3 键角撑开约束（防止异丁基/金属配体折叠成伪三元环）
          for (let c = 0; c < n; c++) {
            const nbs = adj[c];
            if (nbs.length < 2) continue;
            const angleRad = nbs.length === 2 ? (120 * Math.PI) / 180 : nbs.length === 3 ? (116 * Math.PI) / 180 : (109.5 * Math.PI) / 180;
            for (let aIdx = 0; aIdx < nbs.length; aIdx++) {
              for (let bIdx = aIdx + 1; bIdx < nbs.length; bIdx++) {
                const u = nbs[aIdx];
                const v = nbs[bIdx];
                const du = idealBondLen(zs[c], zs[u], 1);
                const dv = idealBondLen(zs[c], zs[v], 1);
                const target13 = Math.sqrt(du * du + dv * dv - 2 * du * dv * Math.cos(angleRad));
                const dx = coords[v][0] - coords[u][0];
                const dy = coords[v][1] - coords[u][1];
                const dz = coords[v][2] - coords[u][2];
                const d = Math.hypot(dx, dy, dz) || 1e-4;
                if (d < target13) {
                  const push = (target13 - d) * 0.28;
                  const fx = (dx / d) * push;
                  const fy = (dy / d) * push;
                  const fz = (dz / d) * push;
                  forces[u][0] -= fx;
                  forces[u][1] -= fy;
                  forces[u][2] -= fz;
                  forces[v][0] += fx;
                  forces[v][1] += fy;
                  forces[v][2] += fz;
                }
              }
            }
          }
          // 3. 非键范德华排斥（避免非成键原子落入 3Dmol 自动成键阈值内）
          for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
              if (bondedPairs.has(`${i}-${j}`)) continue;
              const minSep = zs[i] === 1 && zs[j] === 1 ? 1.75 : zs[i] === 1 || zs[j] === 1 ? 2.05 : 2.55;
              const dx = coords[j][0] - coords[i][0];
              const dy = coords[j][1] - coords[i][1];
              const dz = coords[j][2] - coords[i][2];
              const d = Math.hypot(dx, dy, dz) || 1e-4;
              if (d < minSep) {
                const push = (minSep - d) * 0.22;
                const fx = (dx / d) * push;
                const fy = (dy / d) * push;
                const fz = (dz / d) * push;
                forces[i][0] -= fx;
                forces[i][1] -= fy;
                forces[i][2] -= fz;
                forces[j][0] += fx;
                forces[j][1] += fy;
                forces[j][2] += fz;
              }
            }
          }
          for (let i = 0; i < n; i++) {
            coords[i][0] += Math.max(-0.4, Math.min(0.4, forces[i][0]));
            coords[i][1] += Math.max(-0.4, Math.min(0.4, forces[i][1]));
            coords[i][2] += Math.max(-0.4, Math.min(0.4, forces[i][2]));
          }
        }
        // 居中到原点
        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (const c of coords) {
          cx += c[0];
          cy += c[1];
          cz += c[2];
        }
        cx /= n;
        cy /= n;
        cz /= n;
        for (let i = 0; i < n; i++) {
          m.setAtomX(i, coords[i][0] - cx);
          m.setAtomY(i, coords[i][1] - cy);
          m.setAtomZ(i, coords[i][2] - cz);
        }
      };

      // 防止 OCL 对单线态二价卡宾（如 :CCl₂ / :CF₂）错误补齐 2 个隐式氢变成 CH₂Cl₂
      mol.ensureHelperArrays(Molecule.cHelperNeighbours);
      for (let i = 0; i < mol.getAllAtoms(); i++) {
        if (
          mol.getAtomicNo(i) === 6 &&
          mol.getAtomCharge(i) === 0 &&
          mol.getAtomRadical(i) === Molecule.cAtomRadicalStateS &&
          mol.getAllConnAtoms(i) === 2
        ) {
          mol.setAtomAbnormalValence(i, 2);
        }
      }

      let conf: Molecule | null = null;
      let mmffConverged = false;
      try {
        const gen = new ConformerGenerator(1);
        conf = gen.getOneConformerAsMolecule(mol);
      } catch {
        conf = null;
      }

      if (conf) {
        try {
          const ff = new ForceFieldMMFF94(conf, 'MMFF94s');
          ff.minimise({ maxIts: 500, gradTol: 1e-4, funcTol: 1e-6 });
          mmffConverged = true;
        } catch {
          // 含 Al / Mg / B / 过渡金属等超出 MMFF94s 参数集的分子：保留 ConformerGenerator 生成的显式氢 3D 骨架并做几何松弛
          relaxGeometric3D(conf, 45);
        }
      } else {
        // ConformerGenerator 无法嵌入的金属配合物/有机金属：显式补全全部氢原子后按 3D 键长+键角+非键排斥生成立体构型
        mol.ensureHelperArrays(Molecule.cHelperNeighbours);
        mol.addImplicitHydrogens();
        const nAll = mol.getAllAtoms();
        // 先将 2D 坐标归一化到 Å 尺度并给显式 H 赋予初始立体方向
        for (let i = 0; i < nAll; i++) {
          const x = mol.getAtomX(i);
          const y = mol.getAtomY(i);
          if (!Number.isFinite(x) || !Number.isFinite(y)) {
            mol.setAtomX(i, Math.cos(i) * 1.4);
            mol.setAtomY(i, Math.sin(i) * 1.4);
          }
          mol.setAtomZ(i, ((i % 3) - 1) * 0.45);
        }
        relaxGeometric3D(mol, 80);
        conf = mol;
      }

      const METAL_Z_SET = new Set([3, 4, 11, 12, 13, 19, 20, 22, 24, 25, 26, 27, 28, 29, 30, 46, 47, 50, 78, 79, 80, 82]);
      const IONIC_RADII: Record<number, number> = {
        3: 0.76, 11: 1.02, 12: 0.72, 13: 0.54, 19: 1.38, 20: 1.00, 25: 0.67, 26: 0.65,
        29: 0.73, 30: 0.74, 47: 1.15, 7: 1.46, 8: 1.35, 9: 1.33, 16: 1.84, 17: 1.81, 35: 1.96, 53: 2.20,
      };

      /** 将多片段盐类中的游离抗衡离子按 1 对 1 形式电荷互补规则放置在对应负/正电荷原子外侧合理配位距，避免飘在远处或穿模连线 */
      const placeCounterionsNearOppositeCharges = (m: Molecule): void => {
        const n = m.getAllAtoms();
        const nb = m.getAllBonds();
        if (n < 2) return;
        const adj: number[][] = Array.from({ length: n }, () => []);
        for (let b = 0; b < nb; b++) {
          const i = m.getBondAtom(0, b);
          const j = m.getBondAtom(1, b);
          adj[i].push(j);
          adj[j].push(i);
        }
        const compId = new Array<number>(n).fill(-1);
        const comps: number[][] = [];
        for (let i = 0; i < n; i++) {
          if (compId[i] >= 0) continue;
          const id = comps.length;
          const members: number[] = [];
          const q = [i];
          compId[i] = id;
          while (q.length > 0) {
            const cur = q.shift()!;
            members.push(cur);
            for (const nxt of adj[cur]) {
              if (compId[nxt] < 0) {
                compId[nxt] = id;
                q.push(nxt);
              }
            }
          }
          comps.push(members);
        }
        if (comps.length < 2) return;

        const freeCations: number[] = [];
        const anionSites: number[] = [];
        for (let i = 0; i < n; i++) {
          const fc = m.getAtomCharge(i);
          const z = m.getAtomicNo(i);
          if (adj[i].length === 0 && (fc > 0 || METAL_Z_SET.has(z))) {
            freeCations.push(i);
          } else if (fc < 0) {
            anionSites.push(i);
          }
        }
        if (freeCations.length === 0 || anionSites.length === 0) return;

        // 全局多碎片离子团簇排布：
        // 只要存在 >=2 个独立阴离子碎片（无论单阳离子如 Al(OH)₃ / FeCl₃ / Al(NO₃)₃，
        // 还是多阳离子复盐/多价盐如 KAl(SO₄)₂ / Al₂(SO₄)₃ / Fe₂(SO₄)₃ / Ca₃(PO₄)₂），
        // 均先将全部阴离子碎片围绕原点按对称配位几何紧密排布，再将阳离子置入桥连中心并执行刚体静电-空间弛豫，
        // 彻底杜绝 OpenChemLib 将多碎片排得过远导致离子“消失”或孤立。
        const cationCompSet = new Set(freeCations.map((ci) => compId[ci]));
        const distinctAnionComps = Array.from(new Set(anionSites.map((an) => compId[an]))).filter(
          (cid) => !cationCompSet.has(cid)
        );
        const makeSymDirs = (k: number): Array<[number, number, number]> => {
          const dirs: Array<[number, number, number]> = [];
          if (k === 1) {
            dirs.push([1, 0, 0]);
          } else if (k === 2) {
            dirs.push([1, 0, 0], [-1, 0, 0]);
          } else if (k === 3) {
            for (let i = 0; i < 3; i++) {
              const phi = (i * 2 * Math.PI) / 3;
              dirs.push([Math.cos(phi), Math.sin(phi), 0]);
            }
          } else if (k === 4) {
            const s = 1 / Math.sqrt(3);
            dirs.push([s, s, s], [s, -s, -s], [-s, s, -s], [-s, -s, s]);
          } else if (k === 6) {
            dirs.push([1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]);
          } else {
            const golden = Math.PI * (3 - Math.sqrt(5));
            for (let i = 0; i < k; i++) {
              const y = 1 - (i / Math.max(1, k - 1)) * 2;
              const radius = Math.sqrt(Math.max(0, 1 - y * y));
              const theta = golden * i;
              dirs.push([Math.cos(theta) * radius, y, Math.sin(theta) * radius]);
            }
          }
          return dirs;
        };

        // 辅助：将多原子碎片刚体平移使其配位/几何中心对准目标点，并让负电配位原子朝向中心
        const translateComp = (members: number[], dx: number, dy: number, dz: number) => {
          for (const mi of members) {
            m.setAtomX(mi, m.getAtomX(mi) + dx);
            m.setAtomY(mi, m.getAtomY(mi) + dy);
            m.setAtomZ(mi, m.getAtomZ(mi) + dz);
          }
        };

        if (freeCations.length === 1 && distinctAnionComps.length >= 2) {
          const catIdx = freeCations[0];
          const rCat = IONIC_RADII[m.getAtomicNo(catIdx)] ?? 0.75;
          m.setAtomX(catIdx, 0);
          m.setAtomY(catIdx, 0);
          m.setAtomZ(catIdx, 0);

          const dirs = makeSymDirs(distinctAnionComps.length);
          distinctAnionComps.forEach((cid, idx) => {
            const members = comps[cid] ?? [];
            const donor = members.find((ai) => m.getAtomCharge(ai) < 0) ?? members[0];
            if (donor === undefined) return;
            const rAn = IONIC_RADII[m.getAtomicNo(donor)] ?? 1.35;
            const coordDist = Math.max(1.85, Math.min(2.55, rCat + rAn));
            const dir = dirs[idx] ?? [1, 0, 0];
            const tx = dir[0] * coordDist;
            const ty = dir[1] * coordDist;
            const tz = dir[2] * coordDist;

            if (members.length === 1) {
              m.setAtomX(donor, tx);
              m.setAtomY(donor, ty);
              m.setAtomZ(donor, tz);
            } else if (members.length === 2) {
              const other = members.find((ai) => ai !== donor)!;
              const bl = idealBondLen(m.getAtomicNo(donor), m.getAtomicNo(other), 1);
              const refAx: [number, number, number] = Math.abs(dir[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0];
              const px = dir[1] * refAx[2] - dir[2] * refAx[1];
              const py = dir[2] * refAx[0] - dir[0] * refAx[2];
              const pz = dir[0] * refAx[1] - dir[1] * refAx[0];
              const pLen = Math.hypot(px, py, pz) || 1;
              const outAngle = (112 * Math.PI) / 180;
              const cosA = -Math.cos(outAngle);
              const sinA = Math.sin(outAngle);
              m.setAtomX(donor, tx);
              m.setAtomY(donor, ty);
              m.setAtomZ(donor, tz);
              m.setAtomX(other, tx + (dir[0] * cosA + (px / pLen) * sinA) * bl);
              m.setAtomY(other, ty + (dir[1] * cosA + (py / pLen) * sinA) * bl);
              m.setAtomZ(other, tz + (dir[2] * cosA + (pz / pLen) * sinA) * bl);
            } else {
              // 多原子阴离子（如 NO3-、SO4^2-）：先将碎片居中至原点，若负电中心偏离朝内方向则翻转，再平移至配位壳层
              let cx = 0; let cy = 0; let cz = 0;
              for (const mi of members) { cx += m.getAtomX(mi); cy += m.getAtomY(mi); cz += m.getAtomZ(mi); }
              cx /= members.length; cy /= members.length; cz /= members.length;
              let maxR = 0;
              for (const mi of members) {
                maxR = Math.max(maxR, Math.hypot(m.getAtomX(mi) - cx, m.getAtomY(mi) - cy, m.getAtomZ(mi) - cz));
              }
              const shellR = Math.max(coordDist + maxR * 0.55, 2.8);
              translateComp(members, dir[0] * shellR - cx, dir[1] * shellR - cy, dir[2] * shellR - cz);
            }
          });
          return;
        }

        if (freeCations.length >= 2 && distinctAnionComps.length >= 2) {
          // 多阳离子 + 多阴离子复盐/多价盐（如 KAl(SO4)2、Al2(SO4)3、Fe2(SO4)3、Ca3(PO4)2）：
          // 1) 按电荷从高到低排序阳离子（高价中心如 Al3+ 居核心桥连位，低价如 K+ 居侧翼桥连位）
          const sortedCations = [...freeCations].sort((a, b) => {
            const qa = Math.max(1, m.getAtomCharge(a));
            const qb = Math.max(1, m.getAtomCharge(b));
            if (qb !== qa) return qb - qa;
            return (IONIC_RADII[m.getAtomicNo(a)] ?? 1.0) - (IONIC_RADII[m.getAtomicNo(b)] ?? 1.0);
          });

          // 2) 对称排布全部阴离子碎片围绕原点，保证多原子阴离子（如两个 SO4^2-）紧密且无穿模
          const anDirs = makeSymDirs(distinctAnionComps.length);
          const fragMeta: Array<{ cid: number; members: number[]; isCation: boolean; charge: number }> = [];
          let maxAnRadius = 0;
          for (const cid of distinctAnionComps) {
            const members = comps[cid] ?? [];
            let cx = 0; let cy = 0; let cz = 0;
            for (const mi of members) { cx += m.getAtomX(mi); cy += m.getAtomY(mi); cz += m.getAtomZ(mi); }
            cx /= Math.max(1, members.length); cy /= Math.max(1, members.length); cz /= Math.max(1, members.length);
            let rMax = 0;
            for (const mi of members) {
              rMax = Math.max(rMax, Math.hypot(m.getAtomX(mi) - cx, m.getAtomY(mi) - cy, m.getAtomZ(mi) - cz));
            }
            maxAnRadius = Math.max(maxAnRadius, rMax);
          }
          const anRingR = Math.max(2.65, maxAnRadius + 1.55);
          distinctAnionComps.forEach((cid, idx) => {
            const members = comps[cid] ?? [];
            let cx = 0; let cy = 0; let cz = 0;
            let netQ = 0;
            for (const mi of members) {
              cx += m.getAtomX(mi); cy += m.getAtomY(mi); cz += m.getAtomZ(mi);
              netQ += m.getAtomCharge(mi);
            }
            cx /= Math.max(1, members.length); cy /= Math.max(1, members.length); cz /= Math.max(1, members.length);
            const dir = anDirs[idx] ?? [1, 0, 0];
            translateComp(members, dir[0] * anRingR - cx, dir[1] * anRingR - cy, dir[2] * anRingR - cz);
            fragMeta.push({ cid, members, isCation: false, charge: netQ < 0 ? netQ : -1 });
          });

          // 3) 放置全部阳离子到桥连位：最高价阳离子置于原点附近，其余置于正交桥连轴（±Y / ±Z）
          const catBridgePositions: Array<[number, number, number]> = [
            [0, 0.35, 0],
            [0, -2.55, 0.55],
            [0, 2.55, -0.55],
            [0, 0, 2.65],
            [0, 0, -2.65],
          ];
          sortedCations.forEach((catIdx, idx) => {
            const pos =
              idx < catBridgePositions.length
                ? catBridgePositions[idx]
                : (() => {
                    const d = makeSymDirs(sortedCations.length)[idx] ?? [0, 1, 0];
                    return [d[0] * 2.7, d[1] * 2.7, d[2] * 2.7] as [number, number, number];
                  })();
            m.setAtomX(catIdx, pos[0]);
            m.setAtomY(catIdx, pos[1]);
            m.setAtomZ(catIdx, pos[2]);
            fragMeta.push({
              cid: compId[catIdx],
              members: [catIdx],
              isCation: true,
              charge: Math.max(1, m.getAtomCharge(catIdx)),
            });
          });

          // 4) 40 步刚体离子团簇弛豫：保持多原子阴离子内部键长/键角严格不变，
          //    在静电吸引与硬球排斥间收敛为紧凑、无穿模、全桥连的物理 3D 构型
          const stepSize = 0.08;
          for (let iter = 0; iter < 40; iter++) {
            const forces: Array<[number, number, number]> = fragMeta.map(() => [0, 0, 0]);
            for (let fi = 0; fi < fragMeta.length; fi++) {
              for (let fj = fi + 1; fj < fragMeta.length; fj++) {
                const A = fragMeta[fi];
                const B = fragMeta[fj];
                const opposite = A.isCation !== B.isCation;
                for (const ai of A.members) {
                  const ax = m.getAtomX(ai); const ay = m.getAtomY(ai); const az = m.getAtomZ(ai);
                  const qa = m.getAtomCharge(ai);
                  for (const bj of B.members) {
                    const bx = m.getAtomX(bj); const by = m.getAtomY(bj); const bz = m.getAtomZ(bj);
                    const qb = m.getAtomCharge(bj);
                    const dx = bx - ax; const dy = by - ay; const dz = bz - az;
                    const dist = Math.hypot(dx, dy, dz) || 1e-3;
                    const ux = dx / dist; const uy = dy / dist; const uz = dz / dist;

                    // 空间硬球排斥
                    const minClear = opposite ? 1.95 : A.isCation && B.isCation ? 3.1 : 2.75;
                    let fMag = 0;
                    if (dist < minClear) {
                      fMag -= (minClear - dist) * 6.5;
                    }
                    // 相反电荷离子对温和桥连吸引（拉近至 2.2–2.6 Å）
                    if (opposite && (qa !== 0 || qb !== 0)) {
                      const targetD = 2.35;
                      if (dist > targetD) {
                        const weight = Math.min(3, Math.abs(qa * qb) || 1);
                        fMag += Math.min(1.6, (dist - targetD) * 0.45 * weight);
                      }
                    } else if (!opposite && dist < 4.5) {
                      // 同号离子温和排斥，防止重叠
                      fMag -= 0.35 / Math.max(0.6, dist * dist);
                    }
                    if (fMag !== 0) {
                      forces[fi][0] += ux * fMag;
                      forces[fi][1] += uy * fMag;
                      forces[fi][2] += uz * fMag;
                      forces[fj][0] -= ux * fMag;
                      forces[fj][1] -= uy * fMag;
                      forces[fj][2] -= uz * fMag;
                    }
                  }
                }
              }
            }
            for (let fi = 0; fi < fragMeta.length; fi++) {
              const [fx, fy, fz] = forces[fi];
              const fLen = Math.hypot(fx, fy, fz);
              if (fLen < 1e-4) continue;
              const disp = Math.min(0.35, fLen * stepSize);
              const scale = disp / fLen;
              translateComp(fragMeta[fi].members, fx * scale, fy * scale, fz * scale);
            }
          }

          // 5) 将整个离子团簇质心归零，确保初始 3D 完整居中显示在镜头视野内
          let gcx = 0; let gcy = 0; let gcz = 0;
          for (let i = 0; i < n; i++) {
            gcx += m.getAtomX(i); gcy += m.getAtomY(i); gcz += m.getAtomZ(i);
          }
          gcx /= n; gcy /= n; gcz /= n;
          for (let i = 0; i < n; i++) {
            m.setAtomX(i, m.getAtomX(i) - gcx);
            m.setAtomY(i, m.getAtomY(i) - gcy);
            m.setAtomZ(i, m.getAtomZ(i) - gcz);
          }
          return;
        }

        const hostAtoms: number[] = [];
        const freeSet = new Set(freeCations);
        for (let i = 0; i < n; i++) {
          if (!freeSet.has(i)) hostAtoms.push(i);
        }
        if (hostAtoms.length === 0) return;
        let hcx = 0;
        let hcy = 0;
        let hcz = 0;
        for (const hi of hostAtoms) {
          hcx += m.getAtomX(hi);
          hcy += m.getAtomY(hi);
          hcz += m.getAtomZ(hi);
        }
        hcx /= hostAtoms.length;
        hcy /= hostAtoms.length;
        hcz /= hostAtoms.length;

        const assignedCount = new Map<number, number>();
        for (const an of anionSites) assignedCount.set(an, 0);

        const placedCations: Array<[number, number, number]> = [];
        for (const catIdx of freeCations) {
          const eligible = anionSites
            .filter((an) => compId[an] !== compId[catIdx])
            .sort((a, b) => (assignedCount.get(a) ?? 0) - (assignedCount.get(b) ?? 0));
          if (eligible.length === 0) continue;
          const targetAn = eligible[0];
          const slot = assignedCount.get(targetAn) ?? 0;
          assignedCount.set(targetAn, slot + 1);

          const ax = m.getAtomX(targetAn);
          const ay = m.getAtomY(targetAn);
          const az = m.getAtomZ(targetAn);
          let ox = ax - hcx;
          let oy = ay - hcy;
          let oz = az - hcz;
          if (adj[targetAn].length > 0) {
            let nbx = 0;
            let nby = 0;
            let nbz = 0;
            for (const nb of adj[targetAn]) {
              nbx += m.getAtomX(nb);
              nby += m.getAtomY(nb);
              nbz += m.getAtomZ(nb);
            }
            nbx /= adj[targetAn].length;
            nby /= adj[targetAn].length;
            nbz /= adj[targetAn].length;
            const bx = ax - nbx;
            const by = ay - nby;
            const bz = az - nbz;
            const blen = Math.hypot(bx, by, bz);
            if (blen > 1e-3) {
              const olen = Math.hypot(ox, oy, oz) || 1;
              ox = (bx / blen) * 0.75 + (ox / olen) * 0.25;
              oy = (by / blen) * 0.75 + (oy / olen) * 0.25;
              oz = (bz / blen) * 0.75 + (oz / olen) * 0.25;
            }
          }
          const oLen = Math.hypot(ox, oy, oz);
          const dir: [number, number, number] = oLen > 1e-3 ? [ox / oLen, oy / oLen, oz / oLen] : [1, 0, 0];

          const refAxis: [number, number, number] = Math.abs(dir[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
          const ux = dir[1] * refAxis[2] - dir[2] * refAxis[1];
          const uy = dir[2] * refAxis[0] - dir[0] * refAxis[2];
          const uz = dir[0] * refAxis[1] - dir[1] * refAxis[0];
          const uLen = Math.hypot(ux, uy, uz) || 1;
          const uVec: [number, number, number] = [ux / uLen, uy / uLen, uz / uLen];
          const vVec: [number, number, number] = [
            dir[1] * uVec[2] - dir[2] * uVec[1],
            dir[2] * uVec[0] - dir[0] * uVec[2],
            dir[0] * uVec[1] - dir[1] * uVec[0],
          ];

          const rCat = IONIC_RADII[m.getAtomicNo(catIdx)] ?? 1.05;
          const rAn = IONIC_RADII[m.getAtomicNo(targetAn)] ?? 1.35;
          const targetDist = Math.max(2.15, Math.min(2.65, rCat + rAn));

          const candidateAngles: Array<[number, number]> =
            slot === 0
              ? [[0, 0], [0.38, 0], [0.38, 1.57], [0.38, 3.14], [0.38, 4.71], [0.72, 0.78], [0.72, 2.35], [0.72, 3.92], [0.72, 5.5]]
              : [[0.55, slot * 2.1], [0.55, slot * 2.1 + 1.57], [0.55, slot * 2.1 + 3.14], [0.85, slot * 2.1]];

          let bestPos: [number, number, number] = [
            ax + dir[0] * targetDist,
            ay + dir[1] * targetDist,
            az + dir[2] * targetDist,
          ];
          let bestMinClearance = -Infinity;

          for (const [tilt, phi] of candidateAngles) {
            const ct = Math.cos(tilt);
            const st = Math.sin(tilt);
            const cp = Math.cos(phi);
            const sp = Math.sin(phi);
            const dx = dir[0] * ct + (uVec[0] * cp + vVec[0] * sp) * st;
            const dy = dir[1] * ct + (uVec[1] * cp + vVec[1] * sp) * st;
            const dz = dir[2] * ct + (uVec[2] * cp + vVec[2] * sp) * st;
            const px = ax + dx * targetDist;
            const py = ay + dy * targetDist;
            const pz = az + dz * targetDist;

            let minClear = Infinity;
            for (const hi of hostAtoms) {
              if (hi === targetAn) continue;
              const d = Math.hypot(px - m.getAtomX(hi), py - m.getAtomY(hi), pz - m.getAtomZ(hi));
              if (d < minClear) minClear = d;
            }
            for (const pc of placedCations) {
              const d = Math.hypot(px - pc[0], py - pc[1], pz - pc[2]);
              if (d < minClear) minClear = d;
            }
            if (minClear > bestMinClearance) {
              bestMinClearance = minClear;
              bestPos = [px, py, pz];
            }
          }

          m.setAtomX(catIdx, bestPos[0]);
          m.setAtomY(catIdx, bestPos[1]);
          m.setAtomZ(catIdx, bestPos[2]);
          placedCations.push(bestPos);
        }

        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (let i = 0; i < n; i++) {
          cx += m.getAtomX(i);
          cy += m.getAtomY(i);
          cz += m.getAtomZ(i);
        }
        cx /= n;
        cy /= n;
        cz /= n;
        for (let i = 0; i < n; i++) {
          m.setAtomX(i, m.getAtomX(i) - cx);
          m.setAtomY(i, m.getAtomY(i) - cy);
          m.setAtomZ(i, m.getAtomZ(i) - cz);
        }
      };

      // 1.5) 二配位卡宾（如单线态 :CCl2 / :CF2 / :CH2 与三线态 :CH2 · 133.7°）VSEPR 孤对电子/未成对电子构型修正：
      // OpenChemLib 的 ConformerGenerator + MMFF94s 会忽略卡宾碳上的孤对电子/未成对电子，把二配位碳拉成 180° 直线型。
      const enforceCarbeneVsepr3D = (m: Molecule): void => {
        const n = m.getAllAtoms();
        const nb = m.getAllBonds();
        if (n < 3) return;
        const adj: Array<Array<{ to: number; order: number }>> = Array.from({ length: n }, () => []);
        for (let b = 0; b < nb; b++) {
          const i = m.getBondAtom(0, b);
          const j = m.getBondAtom(1, b);
          const ord = m.getBondOrder(b) || 1;
          adj[i].push({ to: j, order: ord });
          adj[j].push({ to: i, order: ord });
        }
        for (let c = 0; c < n; c++) {
          if (m.getAtomicNo(c) !== 6 || m.getAtomCharge(c) !== 0) continue;
          if (adj[c].length !== 2) continue;
          if (adj[c][0].order !== 1 || adj[c][1].order !== 1) continue;
          const rad = m.getAtomRadical(c);
          const isSinglet = rad === Molecule.cAtomRadicalStateS;
          const isTriplet = rad === Molecule.cAtomRadicalStateT;
          if (!isSinglet && !isTriplet) continue;

          const u = adj[c][0].to;
          const v = adj[c][1].to;
          const zu = m.getAtomicNo(u);
          const zv = m.getAtomicNo(v);
          const targetDeg = isTriplet
            ? 133.7
            : zu === 17 && zv === 17
              ? 109.2
              : zu === 9 && zv === 9
                ? 104.9
                : zu === 1 && zv === 1
                  ? 102.4
                  : 106.0;

          if (n === 3) {
            const du = idealBondLen(6, zu, 1);
            const dv = idealBondLen(6, zv, 1);
            const halfRad = ((targetDeg * Math.PI) / 180) * 0.5;
            m.setAtomX(c, 0);
            m.setAtomY(c, 0.25);
            m.setAtomZ(c, 0);
            m.setAtomX(u, -du * Math.sin(halfRad));
            m.setAtomY(u, 0.25 - du * Math.cos(halfRad));
            m.setAtomZ(u, 0);
            m.setAtomX(v, dv * Math.sin(halfRad));
            m.setAtomY(v, 0.25 - dv * Math.cos(halfRad));
            m.setAtomZ(v, 0);
          } else {
            // 较大分子中的取代卡宾 R1-C:-R2：若当前夹角 > 155°（被力场拉直），沿法向量把 v 侧子树旋转至目标 VSEPR 键角
            const cx = m.getAtomX(c), cy = m.getAtomY(c), cz = m.getAtomZ(c);
            const ux = m.getAtomX(u) - cx, uy = m.getAtomY(u) - cy, uz = m.getAtomZ(u) - cz;
            const vx = m.getAtomX(v) - cx, vy = m.getAtomY(v) - cy, vz = m.getAtomZ(v) - cz;
            const lu = Math.hypot(ux, uy, uz) || 1;
            const lv = Math.hypot(vx, vy, vz) || 1;
            const cosCur = Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (lu * lv)));
            const curRad = Math.acos(cosCur);
            const targetRad = (targetDeg * Math.PI) / 180;
            if (curRad > (155 * Math.PI) / 180) {
              // 收集 v 侧连通分量（不穿过 c）
              const sub = new Set<number>([v]);
              const queue = [v];
              while (queue.length > 0) {
                const cur = queue.shift()!;
                for (const nbEdge of adj[cur]) {
                  if (nbEdge.to !== c && !sub.has(nbEdge.to)) {
                    sub.add(nbEdge.to);
                    queue.push(nbEdge.to);
                  }
                }
              }
              if (!sub.has(u)) {
                let ax = uy * vz - uz * vy;
                let ay = uz * vx - ux * vz;
                let az = ux * vy - uy * vx;
                let al = Math.hypot(ax, ay, az);
                if (al < 1e-3) {
                  // 共线时选与 u 垂直的任意轴
                  const ref: [number, number, number] = Math.abs(uz / lu) < 0.8 ? [0, 0, 1] : [1, 0, 0];
                  ax = uy * ref[2] - uz * ref[1];
                  ay = uz * ref[0] - ux * ref[2];
                  az = ux * ref[1] - uy * ref[0];
                  al = Math.hypot(ax, ay, az) || 1;
                }
                ax /= al; ay /= al; az /= al;
                const delta = targetRad - curRad;
                const cd = Math.cos(delta), sd = Math.sin(delta);
                for (const idx of sub) {
                  const px = m.getAtomX(idx) - cx;
                  const py = m.getAtomY(idx) - cy;
                  const pz = m.getAtomZ(idx) - cz;
                  const dot = ax * px + ay * py + az * pz;
                  const rx = px * cd + (ay * pz - az * py) * sd + ax * dot * (1 - cd);
                  const ry = py * cd + (az * px - ax * pz) * sd + ay * dot * (1 - cd);
                  const rz = pz * cd + (ax * py - ay * px) * sd + az * dot * (1 - cd);
                  m.setAtomX(idx, cx + rx);
                  m.setAtomY(idx, cy + ry);
                  m.setAtomZ(idx, cz + rz);
                }
              }
            }
          }
        }
      };

      const nAtoms3d = conf.getAllAtoms();
      placeCounterionsNearOppositeCharges(conf);
      enforceCarbeneVsepr3D(conf);
      const atoms3d = Array.from({ length: nAtoms3d }, (_, idx) => ({
        symbol: conf!.getAtomLabel(idx),
        x: conf!.getAtomX(idx),
        y: conf!.getAtomY(idx),
        z: conf!.getAtomZ(idx),
      }));
      const bonds3d = Array.from({ length: conf.getAllBonds() }, (_, bi) => ({
        i: conf!.getBondAtom(0, bi),
        j: conf!.getBondAtom(1, bi),
      }));
      if (normalizeStretchedXHBonds(atoms3d, bonds3d)) {
        atoms3d.forEach((a, idx) => {
          conf!.setAtomX(idx, a.x);
          conf!.setAtomY(idx, a.y);
          conf!.setAtomZ(idx, a.z);
        });
      }
      void mmffConverged;
      const sdf3d = conf.toMolfile();
      self.postMessage({ id, ok: true, result: sdf3d });
      return;
    }

    if (type === 'batch-substructure-filter') {
      const q = payload.querySmiles.trim();
      if (!q) {
        self.postMessage({ id, ok: true, result: payload.items.map((x) => x.index) });
        return;
      }
      const queryMol = Molecule.fromSmiles(q);
      if (!queryMol || queryMol.getAllAtoms() === 0) {
        throw new Error('无效的子结构 SMILES/片段');
      }
      queryMol.setFragment(true);
      const searcher = new SSSearcher();
      searcher.setFragment(queryMol);
      const matched: number[] = [];
      for (const item of payload.items) {
        try {
          const target = Molecule.fromMolfile(item.molfile);
          if (target && target.getAllAtoms() > 0) {
            searcher.setMolecule(target);
            if (searcher.isFragmentInMolecule()) {
              matched.push(item.index);
            }
          }
        } catch {
          // 跳过无法解析的单条 SDF 记录
        }
      }
      self.postMessage({ id, ok: true, result: matched });
    }
  } catch (err: unknown) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
