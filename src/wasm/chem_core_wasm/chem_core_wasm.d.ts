/* tslint:disable */
/* eslint-disable */
export function export_cdxml_json(graph_json: string): string;
export function parse_molfile_v3000_json(content: string, id: string): string;
export function project_3d_to_2d_json(graph_json: string, rx_deg: number, ry_deg: number, rz_deg: number): string;
export function convert_projection_json(graph_json: string, kind_json: string, front_atom_id?: number | null, back_atom_id?: number | null): string;
export function expand_superatom_json(abbr: string): string;
export function detect_contractible_groups_json(graph_json: string): string;
export function export_latex_chemnum_json(figure_pdf_path: string, compound_keys_json: string, caption: string, label: string): string;
export function export_clipboard_svg_json(graph_json: string): string;
export function parse_clipboard_svg_json(svg: string): string;
export function analyze_workstation_json(graph_json: string): string;
/**
 * Layer 0-2 O(N) mixture reactivity funnel (E°, pKa, hydrolysis, BEP/Eyring ΔG‡, Top-K curved arrows).
 */
export function evaluate_mixture_reactivity_json(graphs_json: string, solvent: string, temp_k: number): string;
/**
 * Layer 1 conservation-guaranteed Top-K curved-arrow proposer.
 */
export function propose_curved_arrows_json(graphs_json: string, top_k: number): string;
export function chem_core_version(): string;
export function analyze_graph_json(graph_json: string, perceive_h: boolean): string;
export function run_curved_arrows_json(reactant_json: string, arrows_json: string): string;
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

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly analyze_graph_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly analyze_workstation_json: (a: number, b: number) => [number, number, number, number];
  readonly assign_cip_json: (a: number, b: number) => [number, number, number, number];
  readonly canonicalize_tautomer_json: (a: number, b: number) => [number, number, number, number];
  readonly chem_core_version: () => [number, number];
  readonly compute_ecfp4_tanimoto_json: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly compute_extended_descriptors_json: (a: number, b: number) => [number, number, number, number];
  readonly convert_projection_json: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
  readonly detect_contractible_groups_json: (a: number, b: number) => [number, number, number, number];
  readonly detect_functional_groups_json: (a: number, b: number) => [number, number, number, number];
  readonly evaluate_18e_rule_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly evaluate_mixture_reactivity_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly expand_superatom_json: (a: number, b: number) => [number, number, number, number];
  readonly export_acs_svg_json: (a: number, b: number) => [number, number, number, number];
  readonly export_cdxml_json: (a: number, b: number) => [number, number, number, number];
  readonly export_clipboard_svg_json: (a: number, b: number) => [number, number, number, number];
  readonly export_latex_chemfig_json: (a: number, b: number) => [number, number, number, number];
  readonly export_latex_chemnum_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number, number];
  readonly generate_3d_conformer_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly parse_cdxml_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_clipboard_svg_json: (a: number, b: number) => [number, number, number, number];
  readonly parse_molfile_v2000_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_molfile_v3000_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_sdf_batch_json: (a: number, b: number) => [number, number, number, number];
  readonly parse_smiles_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly predict_spectroscopy_json: (a: number, b: number) => [number, number, number, number];
  readonly project_3d_to_2d_json: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly propose_curved_arrows_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly recompute_stoich_dag_json: (a: number, b: number) => [number, number, number, number];
  readonly run_curved_arrows_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly smarts_match_json: (a: number, b: number, c: number, d: number) => [number, number, number];
  readonly to_canonical_smiles_json: (a: number, b: number) => [number, number, number, number];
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
