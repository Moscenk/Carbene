/**
 * Carbene 工具箱 ↔ 无限画布 高内聚低耦合桥接器（Canvas Tool Bridge）
 *
 * 将「元素周期表」「核化学实验室」「晶体与 XRD」「晶体场 CFT」「滴定与称量」
 * 写入画布的节点/反应网络构造逻辑统一收口于纯函数层，避免各弹窗重复拼装 ChemGraph 与防重叠坐标。
 */

import { Molecule } from 'openchemlib';
import { repairOclMacrocycleKekule } from '../services/oclMacrocycleRepair';
import { analyzeGraphLocal, elementByNum } from '../kernel/localKernel';
import { buildNuclideCanvasNode } from '../kernel/nuclearChemEngine';
import { PERIODIC_ELEMENTS } from '../data/periodicTableData';
import type { CanvasNode, ChemGraph, ReactionEdge } from '../kernel/types';

function buildGraphFromSmilesSync(smiles: string, id: string): ChemGraph {
  const mol = Molecule.fromSmiles(smiles);
  repairOclMacrocycleKekule(Molecule, mol, smiles);
  mol.inventCoordinates();
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);
  const atoms: ChemGraph['atoms'] = [];
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    atoms.push({
      id: i + 1,
      atomic_num: mol.getAtomicNo(i),
      formal_charge: mol.getAtomCharge(i),
      lone_pairs: 0,
      radical_electrons: mol.getAtomRadical(i) ? 1 : 0,
      implicit_h: mol.getImplicitHydrogens(i),
      pos_2d: [Math.round(mol.getAtomX(i) * 400) / 10, Math.round(mol.getAtomY(i) * 400) / 10],
      pos_3d: null,
    });
  }
  const bonds: ChemGraph['bonds'] = [];
  for (let i = 0; i < mol.getAllBonds(); i++) {
    bonds.push({
      id: i + 1,
      from: mol.getBondAtom(0, i) + 1,
      to: mol.getBondAtom(1, i) + 1,
      order: Math.max(1, Math.min(3, mol.getBondOrder(i))) as 1 | 2 | 3,
      stereo: 'None',
    });
  }
  const raw: ChemGraph = {
    id,
    revision: 1,
    atoms,
    bonds,
    overlays: emptyOverlays(),
  };
  return analyzeGraphLocal(raw, false).graph;
}

function emptyOverlays() {
  return {
    partial_charges: [],
    charge_source: 'GasteigerL1' as const,
    fukui_nucleophilic: null,
    fukui_electrophilic: null,
    hbd_atoms: [],
    hba_atoms: [],
    diagnostics: [],
  };
}

/** 构造单元素 / 同位素画布节点（无虚假隐式氢） */
export function buildElementCanvasNode(atomicNum: number, isotope?: number | null): CanvasNode {
  if (isotope != null && isotope > 0) {
    return buildNuclideCanvasNode(atomicNum, isotope, 0, 0, 'el-iso');
  }
  const el = elementByNum(atomicNum);
  const pEl = PERIODIC_ELEMENTS.find((e) => e.z === atomicNum);
  const uid = `el-${atomicNum}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const graph: ChemGraph = {
    id: uid,
    revision: 1,
    atoms: [
      {
        id: 1,
        atomic_num: atomicNum,
        formal_charge: 0,
        lone_pairs: 0,
        radical_electrons: 0,
        implicit_h: 0,
        pos_2d: [0, 0],
        pos_3d: [0, 0, 0],
      },
    ],
    bonds: [],
    overlays: emptyOverlays(),
  };
  return {
    id: uid,
    title: pEl ? `${pEl.zh} (${pEl.sym})` : el.symbol,
    x: 0,
    y: 0,
    graph,
    notes: `来自元素周期表 · Z = ${atomicNum}`,
    kind: 'molecule',
  };
}

/** 构造晶体场（CFT）配合物节点（中心金属 + n 个单齿配体简化拓扑） */
export function buildCftComplexNode(
  metalZ: number,
  oxState: number,
  ligandFormula: string,
  geometry: string
): CanvasNode {
  const el = elementByNum(metalZ);
  const uid = `cft-${metalZ}-${Date.now().toString(36)}`;
  const coordN = geometry.toLowerCase().includes('tetra') || geometry.toLowerCase().includes('square') ? 4 : 6;
  const radius = 58;
  const atoms: ChemGraph['atoms'] = [
    {
      id: 1,
      atomic_num: metalZ,
      formal_charge: oxState,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: [0, 0],
      pos_3d: [0, 0, 0],
    },
  ];
  const bonds: ChemGraph['bonds'] = [];
  const ligZ = /CN|NH3|en|bpy|N/i.test(ligandFormula)
    ? 7
    : /Cl/i.test(ligandFormula)
      ? 17
      : /Br/i.test(ligandFormula)
        ? 35
        : /F/i.test(ligandFormula)
          ? 9
          : 8;
  for (let i = 0; i < coordN; i++) {
    const ang = (Math.PI * 2 * i) / coordN - Math.PI / 2;
    const aid = i + 2;
    atoms.push({
      id: aid,
      atomic_num: ligZ,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: [Math.round(Math.cos(ang) * radius * 10) / 10, Math.round(Math.sin(ang) * radius * 10) / 10],
      pos_3d: null,
      superatom_label: ligandFormula,
    });
    bonds.push({
      id: i + 1,
      from: aid,
      to: 1,
      order: 1,
      stereo: 'None',
      bond_style: 'Dative',
    });
  }
  const graph: ChemGraph = {
    id: uid,
    revision: 1,
    atoms,
    bonds,
    overlays: emptyOverlays(),
  };
  return {
    id: uid,
    title: `[${el.symbol}(${ligandFormula})${coordN}]${oxState > 0 ? `${oxState}+` : ''}`,
    x: 0,
    y: 0,
    graph,
    notes: `来自晶体场 CFT 计算器 · ${geometry} 配位 (${el.symbol}${oxState > 0 ? `${oxState}+` : ''})`,
    kind: 'molecule',
  };
}

/**
 * 将新生成的子网络（节点 + 反应边）平滑平移到现有画布卡片右侧无遮挡区域（按 25px 模数对齐）
 */
export function offsetNetworkWithoutOverlap(
  existingNodes: CanvasNode[],
  newNodes: CanvasNode[],
  gapX = 125
): CanvasNode[] {
  if (newNodes.length === 0) return [];
  const minNewX = Math.min(...newNodes.map((n) => n.x));
  const minNewY = Math.min(...newNodes.map((n) => n.y));
  if (existingNodes.length === 0) {
    return newNodes.map((n) => ({
      ...n,
      x: Math.round(n.x - minNewX + 50),
      y: Math.round(n.y - minNewY + 50),
    }));
  }
  const maxExistX = Math.max(...existingNodes.map((n) => n.x + 300));
  const minExistY = Math.min(...existingNodes.map((n) => n.y));
  const dx = Math.round(maxExistX + gapX - minNewX);
  const dy = Math.round(minExistY - minNewY);
  return newNodes.map((n) => ({
    ...n,
    x: n.x + dx,
    y: n.y + dy,
  }));
}

/** 工具箱构造通用酸碱滴定/反应边快照 */
export function buildPairEdgeSkeleton(
  rNodes: CanvasNode[],
  pNodes: CanvasNode[],
  stepLabel: string,
  reagentsText: string
): ReactionEdge {
  return {
    id: `tool-edge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    reactants: rNodes.map((n, i) => ({
      node_id: n.id,
      coeff: 1,
      equiv: 1,
      mass_g: null,
      moles_mmol: 1,
      is_limiting: i === 0,
    })),
    products: pNodes.map((n) => ({
      node_id: n.id,
      coeff: 1,
      equiv: 1,
      mass_g: null,
      moles_mmol: 1,
      is_limiting: false,
    })),
    yield_percent: 100,
    reagents_text: reagentsText,
    mechanism_arrows: [],
    arrow_kind: 'equilibrium',
    step_label: stepLabel,
  };
}

/** 构造晶体晶胞化学式画布节点（支持任意内置或自定义导入的 .cif 文件） */
export function buildCrystalUnitNode(
  name: string,
  formula: string,
  spaceGroup: string,
  densityGcm3: number
): CanvasNode {
  const uid = `xtal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const tokens = Array.from(formula.matchAll(/([A-Z][a-z]?)(\d*(?:\.\d+)?)/g));
  const atoms: ChemGraph['atoms'] = [];
  const bonds: ChemGraph['bonds'] = [];
  const elNums = new Map<string, number>();
  for (let z = 1; z <= 118; z++) {
    const el = elementByNum(z);
    if (el) elNums.set(el.symbol, z);
  }
  const uniqueSyms: string[] = [];
  for (const m of tokens) {
    const sym = m[1];
    if (elNums.has(sym) && !uniqueSyms.includes(sym)) uniqueSyms.push(sym);
  }
  if (uniqueSyms.length === 0) uniqueSyms.push('C');
  const rad = uniqueSyms.length === 1 ? 0 : 48;
  uniqueSyms.forEach((sym, i) => {
    const ang = (Math.PI * 2 * i) / uniqueSyms.length - Math.PI / 2;
    atoms.push({
      id: i + 1,
      atomic_num: elNums.get(sym) ?? 6,
      formal_charge: 0,
      lone_pairs: 0,
      radical_electrons: 0,
      implicit_h: 0,
      pos_2d: [Math.round(Math.cos(ang) * rad * 10) / 10, Math.round(Math.sin(ang) * rad * 10) / 10],
      pos_3d: null,
    });
    if (i > 0) {
      bonds.push({
        id: i,
        from: 1,
        to: i + 1,
        order: 1,
        stereo: 'None',
        bond_style: 'Solid',
      });
    }
  });
  const graph: ChemGraph = {
    id: uid,
    revision: 1,
    atoms,
    bonds,
    overlays: emptyOverlays(),
  };
  return {
    id: uid,
    title: `${name} (${formula})`,
    x: 0,
    y: 0,
    graph,
    notes: `来自晶体与 XRD 实验室 · 空间群 ${spaceGroup} · 理论密度 ${densityGcm3.toFixed(2)} g/cm³`,
    kind: 'molecule',
  };
}

const ACID_PRESET_SMILES: Record<string, string> = {
  hcl: 'Cl',
  acoh: 'CC(=O)O',
  h2co3: 'O=C(O)O',
  h3po4: 'O=P(O)(O)O',
  glycine: 'NCC(=O)O',
};

/** 构造酸碱滴定体系（酸 + NaOH ⇌ 共轭体系）画布反应网络 */
export function buildTitrationCanvasNetwork(
  acidId: string,
  acidName: string,
  acidFormula: string,
  acidConcM: number,
  acidVolMl: number,
  baseConcM: number,
  vBaseMl: number,
  pH: number
): { nodes: CanvasNode[]; edges: ReactionEdge[] } {
  const ts = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const acidSmiles = ACID_PRESET_SMILES[acidId] ?? 'O=P(O)(O)O';
  const acidGraph = buildGraphFromSmilesSync(acidSmiles, `tit-acid-${ts}`);
  const baseGraph = buildGraphFromSmilesSync('[Na+].[OH-]', `tit-base-${ts}`);
  const waterGraph = buildGraphFromSmilesSync('O', `tit-h2o-${ts}`);

  const acidNode: CanvasNode = {
    id: `tit-acid-${ts}`,
    title: `${acidName} (${acidFormula})`,
    x: 0,
    y: 0,
    graph: acidGraph,
    notes: `滴定被测酸 · ${acidConcM.toFixed(2)} M, ${acidVolMl.toFixed(1)} mL`,
    kind: 'molecule',
  };
  const baseNode: CanvasNode = {
    id: `tit-base-${ts}`,
    title: '氢氧化钠 (NaOH)',
    x: 0,
    y: 260,
    graph: baseGraph,
    notes: `标准滴定碱 · ${baseConcM.toFixed(2)} M, 已滴加 ${vBaseMl.toFixed(1)} mL`,
    kind: 'molecule',
  };
  const waterNode: CanvasNode = {
    id: `tit-h2o-${ts}`,
    title: '水 (H₂O)',
    x: 440,
    y: 130,
    graph: waterGraph,
    notes: `滴定中和产物 · 当前溶液 pH = ${pH.toFixed(2)}`,
    kind: 'molecule',
  };
  const edge = buildPairEdgeSkeleton(
    [acidNode, baseNode],
    [waterNode],
    `酸碱滴定 (pH ${pH.toFixed(2)})`,
    `${acidConcM.toFixed(2)} M ${acidFormula} / ${baseConcM.toFixed(2)} M NaOH (${vBaseMl.toFixed(1)} mL)`
  );
  return { nodes: [acidNode, baseNode, waterNode], edges: [edge] };
}
