/* tslint:disable */
/* eslint-disable */
export function export_cdxml_json(graph_json: string): string;
export function parse_molfile_v3000_json(content: string, id: string): string;
export function project_3d_to_2d_json(graph_json: string, rx_deg: number, ry_deg: number, rz_deg: number): string;
export function convert_projection_json(graph_json: string, kind_json: string, front_atom_id?: number | null, back_atom_id?: number | null): string;
/**
 * Layer 1 conservation-guaranteed Top-K curved-arrow proposer.
 */
export function propose_curved_arrows_json(graphs_json: string, top_k: number): string;
/**
 * 生成多构象 3D 系综（按 L-BFGS 能量排序并执行距离矩阵 RMSD 去重）
 */
export function generate_3d_conformers_json(graph_json: string, count: number, max_iters: number, rmsd_threshold: number): string;
/**
 * 纯 Rust SMIRKS 反应变换（支持单/多组分输入，返回按规范 SMILES 去重后的产物集合）
 */
export function apply_smirks_json(reactants_json: string, smirks: string, max_products: number): string;
/**
 * 批量 SMARTS 匹配（单次编译 + 位掩码预筛选）
 */
export function batch_smarts_match_json(graphs_json: string, smarts: string): string;
/**
 * 纯 Rust 无机吉布斯自由能最小化（GEM）WASM 导出，与桌面端同源两阶段单纯形求解。
 */
export function solve_inorganic_gem_json(req_json: string): string;
/**
 * 纯 Rust 无机水相离子平衡/氧化还原/Ksp/NASA9 联合求解 WASM 导出（与桌面端 `inorganic_gem` 100% 同源）。
 */
export function solve_inorganic_equilibrium_v2_json(req_json: string): string;
/**
 * 纯 Rust 无机连续温度/压力平衡扫描 WASM 导出（与桌面端 `sweep_inorganic_equilibrium` 100% 同源）。
 */
export function sweep_inorganic_equilibrium_v2_json(req_json: string): string;
/**
 * Jenkins–Glasser 体积热力学（VBT）晶格势能与固态标准熵 WASM 导出，用于库外新型离子盐自由能动态估算。
 */
export function estimate_vbt_salt_thermo_json(req_json: string): string;
export function expand_superatom_json(abbr: string): string;
export function detect_contractible_groups_json(graph_json: string): string;
/**
 * IUPAC 2008 GR-2.3 超原子缩写检测 v2（支持 smart/aggressive、元素撞车抑制与反应位点保护）。
 */
export function detect_contractible_groups_v2_json(graph_json: string, opts_json: string): string;
export function export_latex_chemnum_json(figure_pdf_path: string, compound_keys_json: string, caption: string, label: string): string;
export function export_clipboard_svg_json(graph_json: string): string;
export function parse_clipboard_svg_json(svg: string): string;
export function analyze_workstation_json(graph_json: string): string;
/**
 * Layer 0-2 O(N) mixture reactivity funnel (E°, pKa, hydrolysis, BEP/Eyring ΔG‡, Top-K curved arrows).
 */
export function evaluate_mixture_reactivity_json(graphs_json: string, solvent: string, temp_k: number): string;
/**
 * 简化版 ADCR (MD/CD 反应路径与网络自动探索) WASM 导出，与桌面端同源。
 */
export function run_adcr_explore_json(req_json: string): string;
/**
 * 纯 Rust 通用图反应候选生成器（质子转移 / 路易斯酸碱配位 / 极性 π 键亲核加成），与桌面端同源。
 */
export function generate_graph_reactions_json(req_json: string): string;
/**
 * 纯 Rust 确定性 IUPAC 2013 命名器（含 Von Baeyer 桥环与杂环替换命名），与桌面端同源。
 */
export function generate_iupac_name_json(graph_json: string): string;
/**
 * 纯 Rust 温度 × 时间 二维条件选择性热力图。
 */
export function compute_condition_selectivity_map_json(req_json: string): string;
/**
 * 纯 Rust 广义大 Clar 与离域 π 体系核心分析器（与桌面端同源单一事实来源）。
 */
export function analyze_delocalized_pi_core_json(graph_json: string): string;
/**
 * 纯 Rust Klopman–Salem 双分子前线轨道 (FMO) 相互作用分析器。
 */
export function analyze_bimolecular_fmo_json(graph_a_json: string, graph_b_json: string): string;
/**
 * 纯 Rust 多组分混合物四角色分类与惰性载体剥离。
 */
export function classify_mixture_json(req_json: string): string;
/**
 * 纯 Rust 聚合物重复单元 (SRU) 拓扑分析。
 */
export function analyze_polymer_sru_json(graph_json: string): string;
/**
 * 纯 Rust 聚合物头尾寡聚展开（用于 3D 展示与反应推演代理）。
 */
export function expand_polymer_to_oligomer_json(graph_json: string, n_units: number): string;
/**
 * 纯 Rust 聚合物通用反应通道评估。
 */
export function evaluate_polymer_reaction_json(reactants_json: string, temp_k: number, solvent: string): string;
/**
 * 纯 Rust 分批可续算构造异构体枚举器（支持 50/100/200 分批与 WL 同构去重）。
 */
export function enumerate_constitutional_isomers_batch_json(formula: string, skip_count: number, limit: number): string;
/**
 * 纯 Rust 标准电极电势表查询 (E°, 298.15 K vs SHE)。
 */
export function query_standard_potentials_json(query: string): string;
export function chem_core_version(): string;
/**
 * 纯 Rust v1.2.4 多保真度六边形反应引擎（L0 物种分布 + L2/L3 图算子 + L4 打分 + L5 微动力学选择性 + L6 非拦截安全评估）。
 */
export function run_reaction_engine_v2_json(req_json: string): string;
/**
 * 纯 Rust 第一性原理熔沸点/相态估算器（含 3-round WL 缓存键与严格 GNN AD 判定）。
 */
export function estimate_physchem_json(graph_json: string): string;
/**
 * Layer 0 通用环状半缩醛（还原糖吡喃/呋喃糖）开链变旋平衡：返回开链醛式 ChemGraph JSON，非半缩醛返回 "null"。
 */
export function open_cyclic_hemiacetal_json(graph_json: string): string;
/**
 * P3 Sans-I/O `ReactionSession` 创建导出（返回序列化后的会话状态 JSON）。
 */
export function create_reaction_session_json(req_json: string): string;
/**
 * P3 Sans-I/O `ReactionSession` 单步推进导出（输入会话状态 + 可选证据补丁，返回新状态与下一步指令）。
 */
export function step_reaction_session_json(session_json: string, patches_json: string): string;
/**
 * 纯 Rust 全价层 EHT 分子轨道求解器（能量本征值 + 原子贡献 + HOMO/LUMO）。
 */
export function solve_eht_orbitals_json(graph_json: string): string;
/**
 * 零拷贝 Float32Array 3D 分子轨道体素网格（前 10 float 为元数据头，其后为 nx*ny*nz 体素值）。
 */
export function compute_eht_mo_grid_f32(graph_json: string, orbital_index: number, grid_n: number): Float32Array;
/**
 * 纯 Rust EHT 分子轨道 Gaussian .cube 文本输出（供 3Dmol.js addVolumetricData 直接渲染）。
 */
export function compute_eht_mo_cube_json(graph_json: string, orbital_index: number, grid_n: number): string;
/**
 * 纯 Rust 刚性反应动力学 ODE（可逆平行反应网络 A ⇌ P_i，质量严格守恒、无条件正定）。
 */
export function solve_reaction_kinetics_ode_json(req_json: string): string;
/**
 * 纯 Rust 原电池/氧化还原电对电动势与 Nernst pH/T 修正计算。
 */
export function predict_redox_cell_json(ox_query: string, red_query: string, ph: number, temp_k: number): string;
/**
 * 纯 Rust UN GHS 危险性档案总表。
 */
export function all_ghs_profiles_json(): string;
/**
 * 纯 Rust UN GHS 反应混合物不相容与危险性评估。
 */
export function evaluate_ghs_hazards_json(reactants_json: string, solvent: string): string;
export function translate_iupac_en_to_zh_str(en_name: string): string;
export function ensure_ion_name_en_str(name_en: string, net_charge: number): string;
export function ensure_ion_title_zh_str(title_zh: string, net_charge: number): string;
export function has_untranslated_english_residue_bool(zh: string): boolean;
export function validate_closed_shell_valence_json(graph_json: string, allow_radicals: boolean): string;
export function audit_reaction_conservation_json(reactants_json: string, r_coeffs_json: string, products_json: string, p_coeffs_json: string): string;
export function solve_positive_stoich_balance_json(reactants_json: string, products_json: string, max_coeff: number): string;
export function recommend_optimal_solvent_json(req_json: string): string;
/**
 * 纯 Rust 难溶盐溶度积常数 (Ksp, 298.15 K) 表查询。
 */
export function query_ksp_table_json(query: string): string;
/**
 * 纯 Rust IUPAC 高精度 pKa 参考锚点表查询。
 */
export function query_pka_anchors_json(query: string): string;
/**
 * 纯 Rust 通用无机物价态与 Lewis 拓扑 SMILES 合成器（绝不输出裸自由基原子堆）。
 */
export function synthesize_inorganic_smiles_str(formula: string): string;
/**
 * 纯 Rust Hammett/Taft pKa 与 Henderson–Hasselbalch 微物种分布预测。
 */
export function predict_pka_microspecies_json(graph_json: string): string;
/**
 * 纯 Rust pKa 驱动的反应条件推荐。
 */
export function recommend_reaction_conditions_json(graph_json: string): string;
/**
 * 纯 Rust 绿色化学路线评估（AE / RME / PMI / E-因子 / EHS 扣分）。
 */
export function evaluate_route_green_metrics_json(doc_json: string, focus_edge_id: string): string;
/**
 * 纯 Rust 实验室工艺 SOP 卡片生成。
 */
export function build_reaction_sop_card_json(doc_json: string, focus_edge_id: string, temp_k: number, pressure_bar: number, solvent: string): string;
/**
 * 纯 Rust 称量配料工作台计划计算。
 */
export function build_route_weighing_plan_json(doc_json: string, options_json: string): string;
export function lookup_inorganic_formula_en_str(formula: string): string;
export function evaluate_sulfur_kinetic_gate_json(reactants_json: string, solvent: string, temp_k: number): string;
export function compute_cft_analysis_json(req_json: string): string;
export function build_peptide_from_sequence_json(seq: string, n_cap: string, c_cap: string): string;
export function build_nucleic_from_sequence_json(seq: string, kind: string): string;
export function solve_thermo_sweep_json(req_json: string): string;
export function compute_pourbaix_json(req_json: string): string;
export function parse_cif_text_json(cif_text: string, fallback_name: string): string;
export function build_crystal_supercell_json(crystal_json: string, na: number, nb: number, nc: number): string;
export function simulate_powder_xrd_json(crystal_json: string, wavelength_a: number, source_label: string, tt_min: number, tt_max: number, fwhm_deg: number): string;
export function parse_exp_spectrum_json(content: string, file_name: string): string;
export function compare_spectra_json(pred_json: string, exp_points_json: string, mode: string): string;
export function compute_hrms_isotope_json(counts_json: string, adduct_id: string): string;
export function find_formula_by_exact_mass_json(target_mz: number, adduct_id: string, ppm_tol: number, max_n: number, max_o: number, max_s: number, max_f: number, max_cl: number, max_br: number): string;
export function compute_semf_binding_energy_mev_num(z: number, a: number): number;
export function get_nuclide_mass_u_semf_num(z: number, a: number): number;
export function evaluate_nuclear_reaction_json(lhs_json: string, rhs_json: string): string;
export function solve_bateman_chain_json(chain_json: string, n_points: number): string;
export function solve_huckel_mo_json(graph_json: string): string;
export function jacobi_eigen_json(matrix_json: string): string;
export function eval_hydrogen_psi_num(n: number, l: number, m: number, x: number, y: number, z: number, z_nuc: number): number;
export function eval_radial_r_num(n: number, l: number, r: number, z_nuc: number): number;
export function build_condensed_formula_json(graph_json: string): string;
export function compute_exact_mass_num(graph_json: string): number;
export function estimate_organic_thermo_benson_json(graph_json: string): string;
export function canonical_topology_hash_str(graph_json: string): string;
export function enumerate_stereoisomers_json(graph_json: string): string;
export function enumerate_tautomers_json(graph_json: string): string;
export function enumerate_resonance_structures_json(graph_json: string): string;
export function plan_retrosynthesis_json(graph_json: string): string;
export function search_multi_step_retrosynthesis_json(req_json: string): string;
export function classify_substance_json(req_json: string): string;
export function extract_unique_elements_json(formula: string): string;
export function is_strict_elemental_bool(name_zh: string, name_en: string, formula: string): boolean;
export function analyze_graph_json(graph_json: string, perceive_h: boolean): string;
export function estimate_reaction_delta_g_benson_json(reactants_json: string, products_json: string): string;
export function lookup_bond_energy_kj_num(z1: number, z2: number, order: number): number;
export function estimate_graph_stabilization_kj_json(graph_json: string, temp_k: number): string;
export function estimate_reaction_delta_g_local_json(req_json: string): string;
export function simulate_macro_process_json(req_json: string): string;
export function format_macro_time_str(sec: number): string;
export function evaluate_nernst_acid_redox_json(req_json: string): string;
export function match_half_species_json(graph_json: string): string;
export function balance_redox_pair_json(req_json: string): string;
export function normalize_ascii_formula_str(formula: string): string;
export function normalize_ion_lookup_key_str(raw: string): string;
export function parse_formula_and_charge_json(raw: string): string;
export function inspect_solvent_reagent_conflicts_json(req_json: string): string;
export function auto_complete_small_byproducts_json(req_json: string): string;
export function decompose_residual_byproducts_json(reactants_json: string, candidate_json: string, reactant_coeffs_json: string, solvent: string): string;
export function try_auto_repair_mild_hallucination_json(reactants_json: string, candidate_json: string, reactant_coeffs_json: string): string;
export function is_inert_unstrained_alkane_bool(graph_json: string): boolean;
export function check_rearrangement_plausibility_json(req_json: string): string;
export function has_transition_metal_coordination_complex_bool(graphs_json: string): boolean;
export function deduce_single_reactant_thermal_decomp_json(req_json: string): string;
export function derive_half_reaction_e0_json(req_json: string): string;
export function derive_solubility_ksp_json(solid_dg_kj: number, ions_dg_kj: number, temp_k: number): string;
export function analyze_huckel_rings_and_fmo_json(graph_json: string): string;
export function estimate_kinetic_barrier_bep_json(reaction_class: string, delta_g_kj_mol: number, temp_k: number): string;
export function build_kinetic_from_barrier_json(reaction_class: string, delta_g_kj_mol: number, delta_g_dagger_kj_mol: number, temp_k: number): string;
export function profile_species_full_json(req_json: string): string;
export function build_proton_transfer_products_json(req_json: string): string;
export function propose_curved_arrows_full_json(nodes_json: string, top_k: number): string;
export function evaluate_mixture_reactivity_full_json(req_json: string): string;
export function deduce_general_inorganic_and_organic_rules_json(req_json: string): string;
export function stage2_check_atom_balance_json(reactants_json: string, products_json: string, r_coeffs_json: string, p_coeffs_json: string): string;
export function stage2_check_excess_atoms_json(reactants_json: string, candidate_json: string, r_coeffs_json: string, assume_all_excess: boolean): string;
export function stage2_condensed_driving_json(req_json: string): string;
export function stage2_canonical_multiset_key_str(main_smiles: string, byproducts_json: string): string;
export function stage2_is_organic_carbon_bool(graph_json: string): boolean;
export function stage2_classify_simple_role_str(graph_json: string): string;
export function stage2_is_proton_transfer_rewrite_bool(reactants_json: string, products_json: string): boolean;
export function stage2_format_gem_eq_str(raw_eq: string): string;
export function stage2_audit_unchanged_reactants_json(req_json: string): string;
export function finalize_and_validate_graph_json(graph_json: string, id_suffix: string): string;
export function build_standard_small_graph_json(key: string, suffix: string): string;
export function stage2_parse_ksp_delta_g_json(text: string, temp_k: number): string;
export function stage2_map_solvent_alpb_str(solvent: string): string;
export function stage2_solvent_reagent_smiles_str(solvent: string): string;
export function stage2_clamp_confidence_num(score: number): number;
export function stage2_has_invalid_bare_metal_bool(graphs_json: string): boolean;
export function stage2_is_multi_salt_coord_bool(reactants_json: string, products_json: string, funnel_stage: string, stage1_reaction_class: string): boolean;
export function stage2_validate_ml_smiles_hard_json(smiles: string): string;
export function stage2_calibrate_confidence_num(req_json: string): number;
export function stage2_matches_rule_canonical_bool(rule_main_smiles: string, cand_smiles: string, all_rule_smiles_json: string): boolean;
export function build_full_ion_pair_graph_json(cation: string, anion: string, suffix: string): string;
export function has_isocyanate_group_bool(graph_json: string): boolean;
export function run_product_rewriter_op_json(req_json: string): string;
export function sandbox_check_surface_passivation_json(req_json: string): string;
export function sandbox_try_lewis_adduct_json(req_json: string): string;
export function sandbox_try_thiosulfinate_json(req_json: string): string;
export function sandbox_try_haber_bosch_json(req_json: string): string;
export function sandbox_try_classic_channel_json(req_json: string): string;
export function run_curved_arrows_json(reactant_json: string, arrows_json: string): string;
export function sandbox_wavelength_to_light_mode_str(nm: number): string;
export function sandbox_light_mode_to_wavelength_num(mode: string): number;
export function sandbox_normalize_light_mode_str(raw: string): string;
export function sandbox_normalize_conditions_json(raw_json: string): string;
export function sandbox_check_edge_conservation_json(r_graphs_json: string, p_graphs_json: string, r_coeffs_json: string, p_coeffs_json: string): string;
export function sandbox_score_multi_pair_i32(text: string): number;
export function sandbox_pressure_dg_corr_num(r_formulas_json: string, p_formulas_json: string, temp_k: number, pressure_bar: number): number;
export function sandbox_has_hyper_reactive_bool(graph_json: string): boolean;
export function assign_cip_json(graph_json: string): string;
export function compute_ecfp4_tanimoto_json(smiles_a: string, smiles_b: string): number;
export function smarts_match_json(graph_json: string, smarts: string): boolean;
export function detect_functional_groups_json(graph_json: string): string;
export function canonicalize_tautomer_json(graph_json: string): string;
export function generate_3d_conformer_json(graph_json: string, max_iters: number): string;
export function predict_spectroscopy_json(graph_json: string): string;
export function parse_cdxml_json(cdxml: string, id: string): string;
export function recompute_stoich_dag_json(doc_json: string): string;
export function export_acs_svg_json(graph_json: string): string;
export function export_latex_chemfig_json(graph_json: string): string;
export function parse_molfile_v2000_json(content: string, id: string): string;
export function parse_sdf_batch_json(content: string): string;
export function evaluate_18e_rule_json(graph_json: string, metal_atom_id: number): string;
export function parse_smiles_json(smiles: string, id: string, auto_layout_2d: boolean): string;
export function to_canonical_smiles_json(graph_json: string): string;
export function compute_extended_descriptors_json(graph_json: string): string;
/**
 * 长生命周期 WASM 分子上下文句柄：单次反序列化并预计算 CSR 拓扑、SSSR 环集与位掩码，
 * 避免多次跨边界 JSON 拷贝与重复环感知。
 */
export class WasmMolContext {
  free(): void;
  atom_count(): number;
  ring_count(): number;
  static from_smiles(smiles: string, id: string): WasmMolContext;
  smarts_match(smarts: string): boolean;
  constructor(graph_json: string);
  canonical_smiles(): string;
  descriptors_json(): string;
  apply_smirks_json(smirks: string, max_products: number): string;
  functional_groups_json(): string;
  cip_json(): string;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly __wbg_wasmmolcontext_free: (a: number, b: number) => void;
  readonly all_ghs_profiles_json: () => [number, number, number, number];
  readonly analyze_bimolecular_fmo_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly analyze_delocalized_pi_core_json: (a: number, b: number) => [number, number, number, number];
  readonly analyze_graph_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly analyze_huckel_rings_and_fmo_json: (a: number, b: number) => [number, number, number, number];
  readonly analyze_polymer_sru_json: (a: number, b: number) => [number, number, number, number];
  readonly analyze_workstation_json: (a: number, b: number) => [number, number, number, number];
  readonly apply_smirks_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly assign_cip_json: (a: number, b: number) => [number, number, number, number];
  readonly audit_reaction_conservation_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly auto_complete_small_byproducts_json: (a: number, b: number) => [number, number, number, number];
  readonly balance_redox_pair_json: (a: number, b: number) => [number, number, number, number];
  readonly batch_smarts_match_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly build_condensed_formula_json: (a: number, b: number) => [number, number, number, number];
  readonly build_crystal_supercell_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly build_full_ion_pair_graph_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly build_kinetic_from_barrier_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly build_nucleic_from_sequence_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly build_peptide_from_sequence_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly build_proton_transfer_products_json: (a: number, b: number) => [number, number, number, number];
  readonly build_reaction_sop_card_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly build_route_weighing_plan_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly build_standard_small_graph_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly canonical_topology_hash_str: (a: number, b: number) => [number, number, number, number];
  readonly canonicalize_tautomer_json: (a: number, b: number) => [number, number, number, number];
  readonly check_rearrangement_plausibility_json: (a: number, b: number) => [number, number, number, number];
  readonly chem_core_version: () => [number, number];
  readonly classify_mixture_json: (a: number, b: number) => [number, number, number, number];
  readonly classify_substance_json: (a: number, b: number) => [number, number, number, number];
  readonly compare_spectra_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly compute_cft_analysis_json: (a: number, b: number) => [number, number, number, number];
  readonly compute_condition_selectivity_map_json: (a: number, b: number) => [number, number, number, number];
  readonly compute_ecfp4_tanimoto_json: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly compute_eht_mo_cube_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly compute_eht_mo_grid_f32: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly compute_exact_mass_num: (a: number, b: number) => [number, number, number];
  readonly compute_extended_descriptors_json: (a: number, b: number) => [number, number, number, number];
  readonly compute_hrms_isotope_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly compute_pourbaix_json: (a: number, b: number) => [number, number, number, number];
  readonly compute_semf_binding_energy_mev_num: (a: number, b: number) => number;
  readonly convert_projection_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly create_reaction_session_json: (a: number, b: number) => [number, number, number, number];
  readonly decompose_residual_byproducts_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly deduce_general_inorganic_and_organic_rules_json: (a: number, b: number) => [number, number, number, number];
  readonly deduce_single_reactant_thermal_decomp_json: (a: number, b: number) => [number, number, number, number];
  readonly derive_half_reaction_e0_json: (a: number, b: number) => [number, number, number, number];
  readonly derive_solubility_ksp_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly detect_contractible_groups_json: (a: number, b: number) => [number, number, number, number];
  readonly detect_contractible_groups_v2_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly detect_functional_groups_json: (a: number, b: number) => [number, number, number, number];
  readonly ensure_ion_name_en_str: (a: number, b: number, c: number) => [number, number];
  readonly ensure_ion_title_zh_str: (a: number, b: number, c: number) => [number, number];
  readonly enumerate_constitutional_isomers_batch_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly enumerate_resonance_structures_json: (a: number, b: number) => [number, number, number, number];
  readonly enumerate_stereoisomers_json: (a: number, b: number) => [number, number, number, number];
  readonly enumerate_tautomers_json: (a: number, b: number) => [number, number, number, number];
  readonly estimate_graph_stabilization_kj_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly estimate_kinetic_barrier_bep_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly estimate_organic_thermo_benson_json: (a: number, b: number) => [number, number, number, number];
  readonly estimate_physchem_json: (a: number, b: number) => [number, number, number, number];
  readonly estimate_reaction_delta_g_benson_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly estimate_reaction_delta_g_local_json: (a: number, b: number) => [number, number, number, number];
  readonly estimate_vbt_salt_thermo_json: (a: number, b: number) => [number, number, number, number];
  readonly eval_hydrogen_psi_num: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
  readonly eval_radial_r_num: (a: number, b: number, c: number, d: number) => number;
  readonly evaluate_18e_rule_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly evaluate_ghs_hazards_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly evaluate_mixture_reactivity_full_json: (a: number, b: number) => [number, number, number, number];
  readonly evaluate_mixture_reactivity_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly evaluate_nernst_acid_redox_json: (a: number, b: number) => [number, number, number, number];
  readonly evaluate_nuclear_reaction_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly evaluate_polymer_reaction_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly evaluate_route_green_metrics_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly evaluate_sulfur_kinetic_gate_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly expand_polymer_to_oligomer_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly expand_superatom_json: (a: number, b: number) => [number, number, number, number];
  readonly export_acs_svg_json: (a: number, b: number) => [number, number, number, number];
  readonly export_cdxml_json: (a: number, b: number) => [number, number, number, number];
  readonly export_clipboard_svg_json: (a: number, b: number) => [number, number, number, number];
  readonly export_latex_chemfig_json: (a: number, b: number) => [number, number, number, number];
  readonly export_latex_chemnum_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly extract_unique_elements_json: (a: number, b: number) => [number, number, number, number];
  readonly finalize_and_validate_graph_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly find_formula_by_exact_mass_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => [number, number, number, number];
  readonly format_macro_time_str: (a: number) => [number, number];
  readonly generate_3d_conformer_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly generate_3d_conformers_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly generate_graph_reactions_json: (a: number, b: number) => [number, number, number, number];
  readonly generate_iupac_name_json: (a: number, b: number) => [number, number, number, number];
  readonly get_nuclide_mass_u_semf_num: (a: number, b: number) => number;
  readonly has_isocyanate_group_bool: (a: number, b: number) => [number, number, number];
  readonly has_transition_metal_coordination_complex_bool: (a: number, b: number) => [number, number, number];
  readonly has_untranslated_english_residue_bool: (a: number, b: number) => number;
  readonly inspect_solvent_reagent_conflicts_json: (a: number, b: number) => [number, number, number, number];
  readonly is_inert_unstrained_alkane_bool: (a: number, b: number) => [number, number, number];
  readonly is_strict_elemental_bool: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
  readonly jacobi_eigen_json: (a: number, b: number) => [number, number, number, number];
  readonly lookup_bond_energy_kj_num: (a: number, b: number, c: number) => number;
  readonly lookup_inorganic_formula_en_str: (a: number, b: number) => [number, number];
  readonly match_half_species_json: (a: number, b: number) => [number, number, number, number];
  readonly normalize_ascii_formula_str: (a: number, b: number) => [number, number];
  readonly normalize_ion_lookup_key_str: (a: number, b: number) => [number, number];
  readonly open_cyclic_hemiacetal_json: (a: number, b: number) => [number, number, number, number];
  readonly parse_cdxml_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_cif_text_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_clipboard_svg_json: (a: number, b: number) => [number, number, number, number];
  readonly parse_exp_spectrum_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_formula_and_charge_json: (a: number, b: number) => [number, number, number, number];
  readonly parse_molfile_v2000_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_molfile_v3000_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_sdf_batch_json: (a: number, b: number) => [number, number, number, number];
  readonly parse_smiles_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly plan_retrosynthesis_json: (a: number, b: number) => [number, number, number, number];
  readonly predict_pka_microspecies_json: (a: number, b: number) => [number, number, number, number];
  readonly predict_redox_cell_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly predict_spectroscopy_json: (a: number, b: number) => [number, number, number, number];
  readonly profile_species_full_json: (a: number, b: number) => [number, number, number, number];
  readonly project_3d_to_2d_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly propose_curved_arrows_full_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly propose_curved_arrows_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly query_ksp_table_json: (a: number, b: number) => [number, number, number, number];
  readonly query_pka_anchors_json: (a: number, b: number) => [number, number, number, number];
  readonly query_standard_potentials_json: (a: number, b: number) => [number, number, number, number];
  readonly recommend_optimal_solvent_json: (a: number, b: number) => [number, number, number, number];
  readonly recommend_reaction_conditions_json: (a: number, b: number) => [number, number, number, number];
  readonly recompute_stoich_dag_json: (a: number, b: number) => [number, number, number, number];
  readonly run_adcr_explore_json: (a: number, b: number) => [number, number, number, number];
  readonly run_curved_arrows_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly run_product_rewriter_op_json: (a: number, b: number) => [number, number, number, number];
  readonly run_reaction_engine_v2_json: (a: number, b: number) => [number, number, number, number];
  readonly sandbox_check_edge_conservation_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly sandbox_check_surface_passivation_json: (a: number, b: number) => [number, number, number, number];
  readonly sandbox_has_hyper_reactive_bool: (a: number, b: number) => [number, number, number];
  readonly sandbox_light_mode_to_wavelength_num: (a: number, b: number) => number;
  readonly sandbox_normalize_conditions_json: (a: number, b: number) => [number, number, number, number];
  readonly sandbox_normalize_light_mode_str: (a: number, b: number) => [number, number];
  readonly sandbox_pressure_dg_corr_num: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
  readonly sandbox_score_multi_pair_i32: (a: number, b: number) => number;
  readonly sandbox_try_classic_channel_json: (a: number, b: number) => [number, number, number, number];
  readonly sandbox_try_haber_bosch_json: (a: number, b: number) => [number, number, number, number];
  readonly sandbox_try_lewis_adduct_json: (a: number, b: number) => [number, number, number, number];
  readonly sandbox_try_thiosulfinate_json: (a: number, b: number) => [number, number, number, number];
  readonly sandbox_wavelength_to_light_mode_str: (a: number) => [number, number];
  readonly search_multi_step_retrosynthesis_json: (a: number, b: number) => [number, number, number, number];
  readonly simulate_macro_process_json: (a: number, b: number) => [number, number, number, number];
  readonly simulate_powder_xrd_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly smarts_match_json: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly solve_bateman_chain_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly solve_eht_orbitals_json: (a: number, b: number) => [number, number, number, number];
  readonly solve_huckel_mo_json: (a: number, b: number) => [number, number, number, number];
  readonly solve_inorganic_equilibrium_v2_json: (a: number, b: number) => [number, number, number, number];
  readonly solve_inorganic_gem_json: (a: number, b: number) => [number, number, number, number];
  readonly solve_positive_stoich_balance_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly solve_reaction_kinetics_ode_json: (a: number, b: number) => [number, number, number, number];
  readonly solve_thermo_sweep_json: (a: number, b: number) => [number, number, number, number];
  readonly stage2_audit_unchanged_reactants_json: (a: number, b: number) => [number, number, number, number];
  readonly stage2_calibrate_confidence_num: (a: number, b: number) => [number, number, number];
  readonly stage2_canonical_multiset_key_str: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly stage2_check_atom_balance_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly stage2_check_excess_atoms_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
  readonly stage2_clamp_confidence_num: (a: number) => number;
  readonly stage2_classify_simple_role_str: (a: number, b: number) => [number, number, number, number];
  readonly stage2_condensed_driving_json: (a: number, b: number) => [number, number, number, number];
  readonly stage2_format_gem_eq_str: (a: number, b: number) => [number, number];
  readonly stage2_has_invalid_bare_metal_bool: (a: number, b: number) => [number, number, number];
  readonly stage2_is_multi_salt_coord_bool: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
  readonly stage2_is_organic_carbon_bool: (a: number, b: number) => [number, number, number];
  readonly stage2_is_proton_transfer_rewrite_bool: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly stage2_map_solvent_alpb_str: (a: number, b: number) => [number, number];
  readonly stage2_matches_rule_canonical_bool: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
  readonly stage2_parse_ksp_delta_g_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly stage2_solvent_reagent_smiles_str: (a: number, b: number) => [number, number];
  readonly stage2_validate_ml_smiles_hard_json: (a: number, b: number) => [number, number, number, number];
  readonly step_reaction_session_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly sweep_inorganic_equilibrium_v2_json: (a: number, b: number) => [number, number, number, number];
  readonly synthesize_inorganic_smiles_str: (a: number, b: number) => [number, number];
  readonly to_canonical_smiles_json: (a: number, b: number) => [number, number, number, number];
  readonly translate_iupac_en_to_zh_str: (a: number, b: number) => [number, number];
  readonly try_auto_repair_mild_hallucination_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly validate_closed_shell_valence_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly wasmmolcontext_apply_smirks_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly wasmmolcontext_atom_count: (a: number) => number;
  readonly wasmmolcontext_canonical_smiles: (a: number) => [number, number];
  readonly wasmmolcontext_cip_json: (a: number) => [number, number, number, number];
  readonly wasmmolcontext_descriptors_json: (a: number) => [number, number, number, number];
  readonly wasmmolcontext_from_graph_json: (a: number, b: number) => [number, number, number];
  readonly wasmmolcontext_from_smiles: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly wasmmolcontext_functional_groups_json: (a: number) => [number, number, number, number];
  readonly wasmmolcontext_ring_count: (a: number) => number;
  readonly wasmmolcontext_smarts_match: (a: number, b: number, c: number) => [number, number, number];
  readonly __wbindgen_export_0: WebAssembly.Table;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
