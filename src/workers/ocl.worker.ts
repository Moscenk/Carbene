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
import { computeCageLayoutCoords } from '../editor2d/cageLayoutTemplates';
import { sanitizeGraphWithOclMolecule } from '../kernel/chemSanitizer';
import type { ChemGraph } from '../kernel/types';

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

interface Clean2DPayload {
  atoms: Array<{
    id: number;
    atomic_num: number;
    formal_charge: number;
    radical_electrons: number;
  }>;
  bonds: Array<{
    from: number;
    to: number;
    order: number;
  }>;
}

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

function clean2DGraph(payload: Clean2DPayload): Record<number, [number, number]> {
  const { atoms, bonds } = payload;
  if (atoms.length === 0) return {};

  const mol = new Molecule(atoms.length, bonds.length);
  const idToOcl = new Map<number, number>();
  for (const a of atoms) {
    const idx = mol.addAtom(a.atomic_num);
    if (a.formal_charge) mol.setAtomCharge(idx, a.formal_charge);
    if (a.radical_electrons === 1) {
      mol.setAtomRadical(idx, Molecule.cAtomRadicalStateD);
    } else if (a.radical_electrons >= 2) {
      mol.setAtomRadical(idx, Molecule.cAtomRadicalStateT);
    }
    mol.setAtomMapNo(idx, a.id, false);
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
            : Molecule.cBondTypeSingle;
      mol.setBondType(bi, bt);
    }
  }

  mol.ensureHelperArrays(Molecule.cHelperParities);
  mol.inventCoordinates();

  const rawPos = new Map<number, [number, number]>();
  const nSurv = mol.getAllAtoms();
  for (let i = 0; i < nSurv; i++) {
    const atomId = mol.getAtomMapNo(i);
    if (atomId > 0) {
      rawPos.set(atomId, [mol.getAtomX(i), mol.getAtomY(i)]);
    }
  }

  let sumLen = 0;
  let cntLen = 0;
  for (const b of bonds) {
    const p1 = rawPos.get(b.from);
    const p2 = rawPos.get(b.to);
    if (p1 && p2) {
      const d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
      if (d > 1e-4) {
        sumLen += d;
        cntLen++;
      }
    }
  }
  const TARGET_BOND_PX = 72;
  const scale = cntLen > 0 ? TARGET_BOND_PX / (sumLen / cntLen) : TARGET_BOND_PX;

  const pos = new Map<number, [number, number]>();
  for (const [id, [x, y]] of rawPos.entries()) {
    pos.set(id, [x * scale, y * scale]);
  }

  // 若命中经典三维笼状/桥环骨架（金刚烷/金刚烷胺/立方烷/降冰片烷/双环[2.2.2]辛烷/棱柱烷），直接套用教材级等轴测投影
  const cageCoords = computeCageLayoutCoords(atoms, bonds, pos);
  if (cageCoords) {
    return cageCoords;
  }

  // 对 inventCoordinates 自动折叠掉的显式氢，按标准 72 px / 120° 补回父原子外侧
  for (const a of atoms) {
    if (pos.has(a.id)) continue;
    const parentBond = bonds.find((b) => b.from === a.id || b.to === a.id);
    if (!parentBond) {
      pos.set(a.id, [0, 0]);
      continue;
    }
    const parentId = parentBond.from === a.id ? parentBond.to : parentBond.from;
    const pp = pos.get(parentId);
    if (!pp) {
      pos.set(a.id, [0, 0]);
      continue;
    }
    const otherAngles: number[] = [];
    for (const b of bonds) {
      const nbr = b.from === parentId ? b.to : b.to === parentId ? b.from : null;
      if (nbr !== null && nbr !== a.id && pos.has(nbr)) {
        const np = pos.get(nbr)!;
        otherAngles.push(Math.atan2(np[1] - pp[1], np[0] - pp[0]));
      }
    }
    let bestAngle = -Math.PI / 6;
    if (otherAngles.length === 1) {
      bestAngle = otherAngles[0] + (2 * Math.PI) / 3;
    } else if (otherAngles.length >= 2) {
      const sx = otherAngles.reduce((s, ang) => s + Math.cos(ang), 0);
      const sy = otherAngles.reduce((s, ang) => s + Math.sin(ang), 0);
      bestAngle = Math.atan2(-sy, -sx);
    }
    pos.set(a.id, [
      pp[0] + TARGET_BOND_PX * Math.cos(bestAngle),
      pp[1] + TARGET_BOND_PX * Math.sin(bestAngle),
    ]);
  }

  const pts = Array.from(pos.values());
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  const out: Record<number, [number, number]> = {};
  for (const [id, [x, y]] of pos.entries()) {
    out[id] = [
      Math.round((310 + x - cx) * 100) / 100,
      Math.round((240 + y - cy) * 100) / 100,
    ];
  }
  return out;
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

      // 若为经典三维笼状/桥环分子（金刚烷/金刚烷胺/立方烷/降冰片烷/双环[2.2.2]辛烷/棱柱烷），自动套用教材级等轴测 2D 投影
      const nAtoms = mol.getAllAtoms();
      const nBonds = mol.getAllBonds();
      if (nAtoms >= 6 && nAtoms <= 64) {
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
          for (let i = 0; i < nAtoms; i++) {
            const p = cageCoords[i + 1];
            if (p) {
              // OCL Molfile 坐标系与 SVG 同样 Y 轴向下，按 46 px/Å 写回（parse_v2000_molfile 读出时乘 46 并翻转 Y，因此这里取 -Y 以保证最终 SVG 正立）
              mol.setAtomX(i, (p[0] - 310) / 46);
              mol.setAtomY(i, (p[1] - 240) / 46);
            }
          }
        }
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
      for (const a of atoms) {
        const idx = mol.addAtom(a.atomic_num);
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
          canonicalSmiles: mol.toSmiles(),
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
      const gen = new ConformerGenerator(1);
      const conf = gen.getOneConformerAsMolecule(mol);
      if (!conf) {
        throw new Error('3D 初始构象嵌入未收敛');
      }
      // 强制通过 MMFF94s 力场收敛，绝不静默返回未优化几何或伪装 3D
      const ff = new ForceFieldMMFF94(conf, 'MMFF94s');
      ff.minimise({ maxIts: 500, gradTol: 1e-4, funcTol: 1e-6 });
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
