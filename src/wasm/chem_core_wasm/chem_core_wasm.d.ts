/* tslint:disable */
/* eslint-disable */
export function chem_core_version(): string;
export function analyze_graph_json(graph_json: string, perceive_h: boolean): string;
export function run_curved_arrows_json(reactant_json: string, arrows_json: string): string;
export function recompute_stoich_dag_json(doc_json: string): string;
export function export_acs_svg_json(graph_json: string): string;
export function export_latex_chemfig_json(graph_json: string): string;
export function parse_molfile_v2000_json(content: string, id: string): string;
export function parse_sdf_batch_json(content: string): string;
export function evaluate_18e_rule_json(graph_json: string, metal_atom_id: number): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly analyze_graph_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly chem_core_version: () => [number, number];
  readonly evaluate_18e_rule_json: (a: number, b: number, c: number) => [number, number, number, number];
  readonly export_acs_svg_json: (a: number, b: number) => [number, number, number, number];
  readonly export_latex_chemfig_json: (a: number, b: number) => [number, number, number, number];
  readonly parse_molfile_v2000_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly parse_sdf_batch_json: (a: number, b: number) => [number, number, number, number];
  readonly recompute_stoich_dag_json: (a: number, b: number) => [number, number, number, number];
  readonly run_curved_arrows_json: (a: number, b: number, c: number, d: number) => [number, number, number, number];
  readonly __wbindgen_export_0: WebAssembly.Table;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __externref_table_dealloc: (a: number) => void;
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
