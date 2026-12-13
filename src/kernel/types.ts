/**
 * 前后端严格共享的核心数据契约（与 crates/chem-core serde 结构 1:1 对齐）
 */

export type BondStereo = 'None' | 'Wedge' | 'Dash' | 'Either';
export type ComputeSource = 'GasteigerL1' | 'XtbL3';
export type DiagSeverity = 'Info' | 'Warning' | 'Error';

export interface ValenceDiag {
  atom_id: number;
  severity: DiagSeverity;
  message: string;
}

export interface AtomNode {
  id: number;
  atomic_num: number;
  formal_charge: number;
  lone_pairs: number;
  radical_electrons: number;
  implicit_h: number;
  pos_2d: [number, number];
  pos_3d: [number, number, number] | null;
}

export interface BondEdge {
  id: number;
  from: number;
  to: number;
  order: number; // 1, 2, 3
  stereo: BondStereo;
}

export interface AtomOverlayCache {
  partial_charges: number[];
  charge_source: ComputeSource;
  fukui_nucleophilic: number[] | null;
  fukui_electrophilic: number[] | null;
  hbd_atoms: number[];
  hba_atoms: number[];
  diagnostics: ValenceDiag[];
}

export interface ChemGraph {
  id: string;
  revision: number;
  atoms: AtomNode[];
  bonds: BondEdge[];
  overlays: AtomOverlayCache;
}

export type ElectronSource =
  | { LonePair: number }
  | { Bond: number }
  | { Radical: number };

export type ElectronTarget =
  | { Atom: number }
  | { NewBond: [number, number] };

export interface CurvedArrowOp {
  electrons: 1 | 2;
  source: ElectronSource;
  target: ElectronTarget;
}

export interface GraphSummary {
  formula: string;
  exact_mass: number;
  mol_weight: number;
  hbd_count: number;
  hba_count: number;
  heavy_atoms: number;
  net_charge: number;
}

export interface AnalyzeGraphResponse {
  graph: ChemGraph;
  summary: GraphSummary;
}

export interface MechanismResult {
  product: ChemGraph;
  summary: GraphSummary;
  total_electrons_moved: number;
  bonds_broken: number;
  bonds_formed: number;
}

// ===== 里程碑 2：可计算无限合成画布 & 响应式当量 DAG =====

export type CanvasNodeKind = 'molecule' | 'intermediate' | 'transition_state' | 'reagent';
export type ReactionArrowKind = 'forward' | 'equilibrium' | 'resonance' | 'retrosynthesis';

export interface CanvasNode {
  id: string;
  title: string;
  x: number;
  y: number;
  graph: ChemGraph;
  notes: string;
  kind?: CanvasNodeKind;
  spin_label?: string;
}

export interface StoichEntry {
  node_id: string;
  coeff: number;
  equiv: number;
  mass_g: number | null;
  moles_mmol: number;
  is_limiting: boolean;
}

export interface ReactionEdge {
  id: string;
  reactants: StoichEntry[];
  products: StoichEntry[];
  yield_percent: number;
  reagents_text: string;
  mechanism_arrows: CurvedArrowOp[];
  arrow_kind?: ReactionArrowKind;
  mechanism_atlas_id?: string;
  step_label?: string;
}

export interface CanvasDocument {
  id: string;
  title: string;
  nodes: CanvasNode[];
  edges: ReactionEdge[];
}

// ===== 里程碑 3 & 4：L2/L3 引擎状态、xTB 结果与多分子 SDF 批量行 =====

export interface XtbResult {
  optimized_coords_3d: Array<[number, number, number]>;
  partial_charges: number[];
  fukui_nucleophilic: number[];
  fukui_electrophilic: number[];
  total_energy_hartree: number | null;
  charge_source: ComputeSource;
  optimized_xyz?: string | null;
}

export interface EngineCapabilities {
  xtb: { available: boolean; binary_path: string | null; message: string };
  obabel: { available: boolean; binary_path: string | null; message: string };
  onnx: { ready: boolean; discovered_models: string[]; message: string };
}

export interface SdfBatchRow {
  index: number;
  name: string;
  formula: string;
  mol_weight: number;
  exact_mass: number;
  hbd_count: number;
  hba_count: number;
  heavy_atoms: number;
  lipinski_violations: number;
  graph: ChemGraph;
}

export interface SavedProjectSummary {
  id: string;
  title: string;
  updatedAt: number;
  nodeCount: number;
  edgeCount: number;
}

export interface ElementMeta {
  atomic_num: number;
  symbol: string;
  valence_electrons: number;
  default_valence: number;
  max_octet_electrons: number;
  period: number;
  is_transition_metal: boolean;
  atomic_weight: number;
  exact_mass: number;
  gasteiger_a: number;
  gasteiger_b: number;
  gasteiger_c: number;
  color: string;
}
