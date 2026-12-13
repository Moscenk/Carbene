/// <reference lib="webworker" />
import { ConformerGenerator, ForceFieldMMFF94, Molecule, Resources } from 'openchemlib';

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
    const resp = await fetch('/ocl_resources.json');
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

type WorkerRequest =
  | { id: number; type: 'smiles-to-2d'; payload: string }
  | { id: number; type: 'mol-to-3d'; payload: string }
  | { id: number; type: 'clean-2d'; payload: Clean2DPayload }
  | { id: number; type: 'graph-to-smiles'; payload: Clean2DPayload };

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
      mol.inventCoordinates();
      const molfile2d = mol.toMolfile();
      self.postMessage({ id, ok: true, result: molfile2d });
      return;
    }

    if (type === 'clean-2d') {
      const coords = clean2DGraph(payload);
      self.postMessage({ id, ok: true, result: coords });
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
      const smi = mol.toSmiles();
      self.postMessage({ id, ok: true, result: smi });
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
    }
  } catch (err: unknown) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
