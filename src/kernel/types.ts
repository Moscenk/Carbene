/**
 * 前后端严格共享的核心数据契约（与 crates/chem-core serde 结构 1:1 对齐）
 */

/**
 * 2D 化学键立体化学语义：
 * - Wedge / Dash：标准实心楔形键 / 虚线楔形键（Hash），细端(from)严格指向手性中心
 * - HollowWedge：空心楔形键（仅用于保留外部 CDXML 导入的相对构型显示，自动产物不生成）
 * - Bold / Down：粗键 Up（约 4 倍线宽）/ 平行虚线 Down（非楔形，用于平面外立体表达）
 * - Wavy / Either：波浪键（未知立体构型、外消旋/混合物、无定型）
 * - DoubleEither：交叉双键（顺反未知 E/Z，对应 V2000 stereo=3 / CDXML DoubleEither）
 */
export type BondStereo =
  | 'None'
  | 'Wedge'
  | 'Dash'
  | 'Either'
  | 'HollowWedge'
  | 'Bold'
  | 'Down'
  | 'Wavy'
  | 'DoubleEither';

/** 非立体键线型 / 相互作用语义（与虚线楔形键 Hash 严格区分） */
export type BondStyle = 'Solid' | 'Dashed' | 'Dative';

/** 查询 / Markush 枚举键语义（独立于立体化学，不污染 BondStereo） */
export type BondQueryType =
  | 'Any'
  | 'SingleAromatic'
  | 'DoubleAromatic'
  | 'SingleDouble'
  | 'Break';
export type ComputeSource = 'GasteigerL1' | 'XtbL3';
export type DiagSeverity = 'Info' | 'Warning' | 'Error';

export interface ValenceDiag {
  atom_id: number;
  severity: DiagSeverity;
  message: string;
}

export type EnhancedStereoKind = 'ABS' | 'OR' | 'AND';

export interface EnhancedStereoTag {
  kind: EnhancedStereoKind;
  group_id: number;
}

export interface PolymerSGroup {
  id: string;
  kind: 'SRU' | 'SUP' | 'MUL' | 'GEN';
  label: string;
  atom_ids: number[];
  repeat_pattern?: string;
}

export interface AtomNode {
  id: number;
  atomic_num: number;
  /** r10 的 reactivity engine 会读 atom.element（元素符号）。未设置时按 atomic_num 解析。 */
  element?: string;
  formal_charge: number;
  lone_pairs: number;
  radical_electrons: number;
  implicit_h: number;
  pos_2d: [number, number];
  pos_3d: [number, number, number] | null;
  /** 核素质量数 A（如 14 表示 ¹⁴C、235 表示 ²³⁵U、2 表示 ²H；undefined/null 表示天然丰度） */
  isotope?: number | null;
  /** 反应原子-原子映射编号 (:1, :2, ...) */
  atom_map_num?: number;
  /** 马库什 R-group 标签 (如 R1, R2) */
  r_group_label?: string;
  /** 折叠态化学超原子缩写标签 (如 Boc, Ph, OTf, CO2Me；仅用于 2D 朝向展示，可左翻为 NC/O₂N/MeO) */
  superatom_label?: string;
  /** 超原子规范化学缩写（与 2D 左右朝向解耦，供缩合分子式/命名/搜索使用，如 CN/NO₂/OMe） */
  superatom_canonical?: string;
  /** 增强立体化学基团标注 (ABS / OR1 / AND1) */
  enhanced_stereo?: EnhancedStereoTag;
  /**
   * 芳香性标记。部分来源（SMILES 解析、CDXML 导入、基准测试 parser）会设置；
   * Molfile V2000 把芳香键存成 order=4 或 Kekulé 交替单双键时不带此字段，
   * propertyReactivityEngine 因此还做跨表示检测，不只依赖它。
   */
  is_aromatic?: boolean;
  /** 反应中间体中参与成键/去质子的活性位氢（如 Wheland σ-络合物的 ipso-H），智能模式下默认显式保留 */
  is_active_site_h?: boolean;
  /** 显式零氢标记（对应 V2000 原子行 valence=15 或 SMILES 方括号零氢单原子如 [S]/[C]/[P]/[Si]，防止 perceiveImplicitH 误补为 H₂S/CH₄） */
  explicit_zero_h?: boolean;
}

export interface BondEdge {
  id: number;
  from: number;
  to: number;
  order: number; // 1, 2, 3
  stereo: BondStereo;
  /** 芳香键标记（r10 reactivity engine 读取；order=4 的 Molfile 芳香键可用） */
  is_aromatic?: boolean;
  /** 可选键型样式：Solid（默认共价键）/ Dashed（氢键·离子键·过渡态·部分键）/ Dative（配位键 donor→acceptor） */
  bond_style?: BondStyle;
  /** 可选查询/Markush 枚举键类型（Any / SingleAromatic / DoubleAromatic / SingleDouble / Break） */
  query_type?: BondQueryType;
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

export type TetrahedralParity = 'Clockwise' | 'CounterClockwise' | 'Racemic' | 'Unspecified';
export type DoubleBondConfig = 'Cis' | 'Trans' | 'Either' | 'Unspecified';
export type AxialConfig = 'Ra' | 'Sa' | 'Unspecified';
export type StereoTransitionKind = 'Retained' | 'Inverted' | 'Racemized' | 'DoubleBondCleared';
export type MultiCenterKind = 'Hapticity' | 'ThreeCenterTwoElectron' | 'Agostic';

export interface ChiralCenterConstraint {
  atom_id: number;
  parity: TetrahedralParity;
  neighbor_ids: number[];
}

export interface DoubleBondStereoConstraint {
  bond_id: number;
  config: DoubleBondConfig;
  ref_from: number;
  ref_to: number;
}

export interface AxialStereoConstraint {
  axis_atoms: [number, number];
  config: AxialConfig;
}

export interface StereoLayer {
  chiral_centers: ChiralCenterConstraint[];
  double_bonds: DoubleBondStereoConstraint[];
  axial_centers: AxialStereoConstraint[];
}

export interface StereoTransitionEvent {
  target_id: number;
  kind: StereoTransitionKind;
  detail: string;
}

export interface DativeBond {
  id: number;
  donor_atom_id: number;
  acceptor_atom_id: number;
  donated_electrons: number;
  label?: string | null;
}

export interface MultiCenterGroup {
  id: number;
  kind: MultiCenterKind;
  center_atom_id: number;
  ligand_atom_ids: number[];
  hapticity: number;
  donated_electrons: number;
  label?: string | null;
}

export interface CoordinationLayer {
  dative_bonds: DativeBond[];
  multicenter_groups: MultiCenterGroup[];
}

export interface ElectronCountReport {
  metal_atom_id: number;
  symbol: string;
  metal_valence_electrons: number;
  covalent_x_electrons: number;
  dative_l_electrons: number;
  multicenter_electrons: number;
  formal_charge_adjustment: number;
  total_electrons: number;
  satisfies_18e_rule: boolean;
  summary: string;
}

export interface CustomPiSystem {
  id: string;
  atom_ids: number[];
  bond_ids: number[];
  pi_electrons: number;
  is_ring: boolean;
  label?: string;
}

export interface ChemGraph {
  id: string;
  revision: number;
  atoms: AtomNode[];
  bonds: BondEdge[];
  overlays: AtomOverlayCache;
  /** 独立立体化学层（与 BE-matrix 电子层解耦） */
  stereo?: StereoLayer;
  /** 扩展配位与非经典多中心键层（不污染 BE-matrix 共价键级） */
  coordination?: CoordinationLayer;
  /** 用户在 2D/3D 编辑器中手动选中多个键一键芳香化/离域化的大 π 键体系 */
  custom_pi_systems?: CustomPiSystem[];
  /** 聚合物重复单元 / 超原子 / 多重基团 S-Group 标注 */
  sgroups?: PolymerSGroup[];
  /** 已优化的含全原子（含显式氢）3D SDF 缓存，防止切换卡片后仅靠重原子 pos_3d 重建丢失氢原子 */
  sdf_3d?: string | null;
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
  stereo_events?: StereoTransitionEvent[];
}

// ===== 里程碑 2：可计算无限合成画布 & 响应式当量 DAG =====

export type CanvasNodeKind = 'molecule' | 'intermediate' | 'transition_state' | 'reagent';
export type ReactionArrowKind = 'forward' | 'equilibrium' | 'resonance' | 'retrosynthesis' | 'nuclear';

export interface NuclearReactionMeta {
  category: 'decay' | 'fission' | 'fusion' | 'transmutation' | 'capture';
  qValueMev: number;
  halfLifeText?: string;
  modeLabel?: string;
  massDefectU?: number;
}

export interface MediumState {
  /** 'neat' = 纯化合物/无水液态/气态/固态; 'aqueous' = 水溶液; 'organic' = 有机相 */
  phase: 'neat' | 'aqueous' | 'organic';
  /** 溶质摩尔浓度 (mol/L)，如浓盐酸 ~12 M、稀盐酸 ~1 M、浓硝酸 ~15.8 M、稀硝酸 ~2 M */
  molarity?: number;
  /** 水活度 a(H2O) ∈ [0, 1]：纯水/稀溶液 ≈ 1.0，浓酸 0.01–0.45，无水纯品 = 0 */
  waterActivity: number;
  /** Hammett 酸度函数 H₀（无水/浓强酸介质判据，如无水 HF ≈ -11.0、98% H₂SO₄ ≈ -11.9） */
  hammettH0?: number;
  /** 可选介质显示标签 */
  label?: string;
}

export interface CanvasNode {
  id: string;
  title: string;
  x: number;
  y: number;
  graph: ChemGraph;
  notes: string;
  kind?: CanvasNodeKind;
  spin_label?: string;
  /**
   * 计量模式：
   *  - 'stoichiometric'（默认）足量：按配平系数恰好反应完
   *  - 'excess' 过量：该反应物过量推动平衡（仍按配平系数写方程，但标注过量）
   *  - undefined 等同于 'stoichiometric'
   */
  stoich_mode?: 'stoichiometric' | 'excess';
  /** 显式分子数量比例（摩尔当量）；设置后优先于 stoich_mode 的默认系数 */
  stoich_ratio?: number | null;
  /** 系统英文 IUPAC 命名 */
  iupac_en?: string;
  /** 常见俗名 / 商品名（如 1-单马来酰甘油酯、阿司匹林） */
  common_name?: string;
  /** 27 位标准 InChIKey */
  inchikey?: string;
  /** 介质与活度状态（用于 Nernst 动态电势分流与无水/水相体系区分） */
  medium_state?: MediumState;
  /** 同素异形体/晶型物种主键（Species Registry）；CAS 与分子式只是其别名/属性 */
  species_id?: string;
  /** 同素异形体/晶型标签，如 白磷 P₄、红磷（聚合网络）、石墨 sp² 层状碳 */
  allotrope?: string;
  /** 'molecular' | 'covalent_network' | 'amorphous' | 'polyatomic' | 'polymer' */
  structure_kind?: 'molecular' | 'covalent_network' | 'amorphous' | 'polyatomic' | 'polymer';
  /** 该物种条目的主 CAS（通用 CAS 存放在别名中，不作为唯一主键） */
  cas?: string;
  /** 计量基准单元（如 S8 / P4 / C60；用于与通用元素换算） */
  formula_unit?: string;
  /** 分类热力学键（如 S8.alpha / P4.white / C.graphite） */
  thermo_key?: string;
  /** 标准状态相态（s/l/g） */
  phase_at_stp?: 's' | 'l' | 'g';
  /** 若该节点是从某条反应边展开到画布上的关键中间体，记录其归属反应边键（供一键收回） */
  intermediate_of_edge_id?: string;
  /**
   * 卡片角色与生命周期类型：
   *  - 'normal'（默认）：常规物质/反应物卡片
   *  - 'solvent_conflict'：溶剂副反应预警卡片（红框 + 溶剂标识，切换安全溶剂自动回收；复制或正常化后转为 'normal'）
   *  - 'ephemeral_catalyst'：由反应条件附带的临时催化剂卡片（复制或正常化后转为 'normal'）
   *  - 'reagent_source'：多反应物料分流总源卡片（位于最左侧，自动加总各分身支路的化学计量数）
   */
  node_role?: 'normal' | 'solvent_conflict' | 'ephemeral_catalyst' | 'reagent_source';
  /** 若该卡片为多反应自动分身产生的真实反应物卡片，记录其归属的初始总源卡片 ID */
  split_source_id?: string;
  /** 当 node_role === 'solvent_conflict' 时记录推荐替换溶剂与冲突摘要 */
  solvent_conflict_meta?: {
    solvent: string;
    solventLabel: string;
    recommendedSolvent: string;
    recommendedSolventLabel: string;
    shortReason: string;
  };
}

export interface StoichEntry {
  node_id: string;
  coeff: number;
  equiv: number;
  mass_g: number | null;
  moles_mmol: number;
  is_limiting: boolean;
}

export interface MissingSpeciesSnapshot {
  title: string;
  formula: string;
  iupac_en?: string;
  common_name?: string;
  graph: ChemGraph;
  coeff?: number;
}

export interface ReactionEdge {
  id: string;
  reactants: StoichEntry[];
  products: StoichEntry[];
  /** 催化反应中不参与计量消耗、单独居中显示在反应箭头正上方的催化剂节点 */
  catalysts?: StoichEntry[];
  /** 反应中不参与计量消耗、单独居中显示在反应箭头正下方的溶剂节点 */
  solvents?: StoichEntry[];
  /** 复合反应（同一反应物同时参与多条出边）的物料池分配策略：split_ratio（按权重分流，默认）/ excess_independent（过量公共试剂独立计耗）/ priority_cascade（按顺序扣减余量） */
  allocation_mode?: 'split_ratio' | 'excess_independent' | 'priority_cascade';
  /** 竞争/并联分支的分流权重（>0；同一共享限量底物的多条 split_ratio 出边会自动归一化） */
  branch_share?: number;
  yield_percent: number;
  reagents_text: string;
  mechanism_arrows: CurvedArrowOp[];
  arrow_kind?: ReactionArrowKind;
  /** 核化学反应元数据（仅 arrow_kind === 'nuclear' 时使用，与化学反应引擎完全解耦） */
  nuclear_meta?: NuclearReactionMeta;
  mechanism_atlas_id?: string;
  step_label?: string;
  /** 反应生成后若用户修改了关联物质卡片的用量/比例，箭头变虚线提示需重新推演或配平 */
  stoich_dirty?: boolean;
  /** 删除反应物节点后暂存的缺失反应物快照，供虚线箭头提示「反应物不全」与一键补齐 */
  missing_reactants?: MissingSpeciesSnapshot[];
  /** 删除产物节点后暂存的缺失产物快照，供虚线箭头重算时自动补齐或提示 */
  missing_products?: MissingSpeciesSnapshot[];
  /** 重算失败时的明确化学诊断提示 */
  stoich_warning?: string;
  /** 用户是否手动编辑过该反应的条件/标题/机理详情（顶部醒目标注「已编辑」） */
  user_edited?: boolean;
  /** 最近一次手动编辑的 ISO 时间戳 */
  user_edited_at?: string;
  /** 用户手动覆盖的反应标题 */
  custom_title?: string;
  /** 用户手动覆盖的反应摘要/说明 */
  custom_summary?: string;
  /** 用户手动编辑的反应机理笔记内容 */
  custom_mechanism_note?: string;
}

export interface CanvasAiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: string[];
  createdAt?: string;
}

export interface CanvasScratchpadImage {
  id: string;
  name: string;
  dataUrl: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  createdAt: string;
}

export interface CanvasScratchpadNote {
  id: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  createdAt: string;
}

export interface CanvasScratchpadCard {
  id: string;
  sourceNodeId?: string;
  title: string;
  formula?: string;
  molecularWeight?: number;
  smiles?: string;
  note?: string;
  graph: ChemGraph;
  x?: number;
  y?: number;
  w?: number;
  createdAt: string;
}

export interface CanvasScratchpad {
  text: string;
  drawingDataUrl?: string;
  images: CanvasScratchpadImage[];
  cards?: CanvasScratchpadCard[];
  notes?: CanvasScratchpadNote[];
  updatedAt?: string;
}

export interface CanvasDocument {
  id: string;
  title: string;
  nodes: CanvasNode[];
  edges: ReactionEdge[];
  /** 随画布保存的草稿纸（文字笔记、手绘草图、截图/图片） */
  scratchpad?: CanvasScratchpad;
  /** 随画布保存的 AI 助手聊天记录，关闭或重开画布后可继续读取上下文 */
  aiChatHistory?: CanvasAiChatMessage[];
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
