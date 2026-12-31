import { invoke } from '@tauri-apps/api/core';
import {
  exportAcsSvgLocal,
  exportLatexChemfigLocal,
  parseMultiSdfLocal,
  parseV2000MolfileLocal,
  recomputeStoichDagLocal,
} from '../dagAndExport';
import {
  analyzeGraphWasm,
  ensureChemCoreWasm,
  evaluate18eRuleWasm,
  exportAcsSvgWasm,
  exportLatexChemfigWasm,
  parseMolfileV2000Wasm,
  parseSdfBatchWasm,
  recomputeStoichDagWasm,
  runCurvedArrowsWasm,
} from '../chemCoreWasm';
import { analyzeGraphLocal, applyCurvedArrowsLocal, runValenceDiagnostics } from '../localKernel';
import type {
  AnalyzeGraphResponse,
  CanvasDocument,
  ChemGraph,
  CurvedArrowOp,
  ElectronCountReport,
  MechanismResult,
  SdfBatchRow,
} from '../types';
import { isTauriRuntime } from './shared';

export async function analyzeGraph(
  graph: ChemGraph,
  perceiveH = true
): Promise<AnalyzeGraphResponse> {
  if (isTauriRuntime()) {
    return invoke<AnalyzeGraphResponse>('analyze_graph', { graph, perceiveH });
  }
  if (await ensureChemCoreWasm()) {
    const res = await analyzeGraphWasm(graph, perceiveH);
    // 同步统一使用最新主族超价规则（IF₇ 14e / XeF₆ 16e / [XeF₈]²⁻ 18e），防止旧版 WASM 缓存误报超价虚线圈
    const freshDiags = runValenceDiagnostics(res.graph);
    return {
      ...res,
      graph: {
        ...res.graph,
        overlays: {
          ...res.graph.overlays,
          diagnostics: freshDiags,
        },
      },
    };
  }
  return analyzeGraphLocal(graph, perceiveH);
}

export async function runCurvedArrows(
  reactant: ChemGraph,
  arrows: CurvedArrowOp[]
): Promise<MechanismResult> {
  if (isTauriRuntime()) {
    return invoke<MechanismResult>('run_curved_arrows', { reactant, arrows });
  }
  if (await ensureChemCoreWasm()) {
    return runCurvedArrowsWasm(reactant, arrows);
  }
  return applyCurvedArrowsLocal(reactant, arrows);
}

export async function recomputeCanvasDag(doc: CanvasDocument): Promise<CanvasDocument> {
  let out: CanvasDocument;
  if (isTauriRuntime()) {
    out = await invoke<CanvasDocument>('recompute_canvas_dag', { doc });
  } else if (await ensureChemCoreWasm()) {
    out = await recomputeStoichDagWasm(doc);
  } else {
    out = recomputeStoichDagLocal(doc);
  }
  const origNodeMap = new Map(doc.nodes.map((n) => [n.id, n]));
  const origEdgeMap = new Map(doc.edges.map((e) => [e.id, e]));
  return {
    ...out,
    nodes: out.nodes.map((n) => {
      const orig = origNodeMap.get(n.id);
      return orig ? { ...orig, ...n, stoich_ratio: orig.stoich_ratio ?? n.stoich_ratio, stoich_mode: orig.stoich_mode ?? n.stoich_mode, iupac_en: orig.iupac_en ?? n.iupac_en, common_name: orig.common_name ?? n.common_name, inchikey: orig.inchikey ?? n.inchikey } : n;
    }),
    edges: out.edges.map((e) => {
      const orig = origEdgeMap.get(e.id);
      return orig
        ? {
            ...orig,
            ...e,
            catalysts: orig.catalysts ?? e.catalysts,
            solvents: orig.solvents ?? e.solvents,
            stoich_dirty: orig.stoich_dirty ?? e.stoich_dirty,
            missing_reactants: orig.missing_reactants ?? e.missing_reactants,
            missing_products: orig.missing_products ?? e.missing_products,
            stoich_warning: orig.stoich_warning ?? e.stoich_warning,
          }
        : e;
    }),
  };
}

export async function exportGraphAcsSvg(graph: ChemGraph): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('export_graph_acs_svg', { graph });
  }
  if (await ensureChemCoreWasm()) {
    return exportAcsSvgWasm(graph);
  }
  return exportAcsSvgLocal(graph);
}

export async function exportGraphChemfig(graph: ChemGraph): Promise<string> {
  if (isTauriRuntime()) {
    return invoke<string>('export_graph_chemfig', { graph });
  }
  if (await ensureChemCoreWasm()) {
    return exportLatexChemfigWasm(graph);
  }
  return exportLatexChemfigLocal(graph);
}

export async function parseMolfileV2000(
  content: string,
  id: string
): Promise<[string, ChemGraph]> {
  if (isTauriRuntime()) {
    return invoke<[string, ChemGraph]>('parse_molfile_v2000', { content, id });
  }
  if (await ensureChemCoreWasm()) {
    return parseMolfileV2000Wasm(content, id);
  }
  return parseV2000MolfileLocal(content, id);
}

export async function parseSdfBatch(content: string): Promise<SdfBatchRow[]> {
  if (isTauriRuntime()) {
    return invoke<SdfBatchRow[]>('parse_sdf_batch', { content });
  }
  if (await ensureChemCoreWasm()) {
    return parseSdfBatchWasm(content);
  }
  return parseMultiSdfLocal(content);
}

export async function evaluate18eRule(
  graph: ChemGraph,
  metalAtomId: number
): Promise<ElectronCountReport | null> {
  if (isTauriRuntime()) {
    return invoke<ElectronCountReport | null>('evaluate_18e_rule_cmd', {
      graph,
      metalAtomId,
    });
  }
  if (await ensureChemCoreWasm()) {
    return evaluate18eRuleWasm(graph, metalAtomId);
  }
  return null;
}

