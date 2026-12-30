/**
 * Pure-Rust `chem-core::reaction_pipeline::sandbox_core` WASM 同步桥接层。
 * 独立拆出以保持 `universalReactionSandbox.ts` 精简；仅做 JSON 序列化 / 透传。
 */
import {
  sandbox_check_edge_conservation_json,
  sandbox_check_surface_passivation_json,
  sandbox_has_hyper_reactive_bool,
  sandbox_light_mode_to_wavelength_num,
  sandbox_normalize_conditions_json,
  sandbox_normalize_light_mode_str,
  sandbox_pressure_dg_corr_num,
  sandbox_score_multi_pair_i32,
  sandbox_try_classic_channel_json,
  sandbox_try_haber_bosch_json,
  sandbox_try_lewis_adduct_json,
  sandbox_try_thiosulfinate_json,
  sandbox_wavelength_to_light_mode_str,
} from '../wasm/chem_core_wasm/chem_core_wasm.js';
import { isChemCoreWasmReady } from './chemCoreWasm';
import type { CanvasNode, ChemGraph } from './types';
import type {
  CanonicalLightMode,
  SandboxDeductionResult,
  SandboxReactionConditions,
} from './universalReactionSandbox';

export interface SandboxChannelWireResult extends SandboxDeductionResult {
  dativeBondHint?: {
    donorNodeId: string;
    acceptorNodeId: string;
    donorAtomId: number;
    acceptorAtomId: number;
    dativeBondId: number;
    donorImplicitH: number;
    acceptorImplicitH: number;
  };
  channelTag?: string;
}

function encodeNodes(nodes: CanvasNode[]) {
  return nodes.map((n) => ({
    id: n.id,
    title: n.title,
    spinLabel: n.spin_label ?? null,
    mediumHint: n.medium_state?.phase ?? null,
    graph: n.graph,
  }));
}

export function sandboxWavelengthToLightModeWasmSync(nm?: number | null): CanonicalLightMode | null {
  if (!isChemCoreWasmReady()) return null;
  return sandbox_wavelength_to_light_mode_str(nm ?? 0) as CanonicalLightMode;
}

export function sandboxLightModeToWavelengthWasmSync(mode?: string | null): number | null {
  if (!isChemCoreWasmReady()) return null;
  const v = sandbox_light_mode_to_wavelength_num(mode ?? 'dark');
  return v > 0 ? v : null;
}

export function sandboxNormalizeLightModeWasmSync(raw?: string | null): CanonicalLightMode | null {
  if (!isChemCoreWasmReady()) return null;
  return sandbox_normalize_light_mode_str(raw ?? 'dark') as CanonicalLightMode;
}

export function sandboxNormalizeConditionsWasmSync(
  raw: Partial<SandboxReactionConditions>
): SandboxReactionConditions | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      sandbox_normalize_conditions_json(JSON.stringify(raw))
    ) as SandboxReactionConditions;
  } catch {
    return null;
  }
}

export function sandboxCheckEdgeConservationWasmSync(
  rGraphs: ChemGraph[],
  pGraphs: ChemGraph[],
  rCoeffs: number[],
  pCoeffs: number[]
): { ok: boolean; reason: string } | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      sandbox_check_edge_conservation_json(
        JSON.stringify(rGraphs),
        JSON.stringify(pGraphs),
        JSON.stringify(rCoeffs),
        JSON.stringify(pCoeffs)
      )
    );
  } catch {
    return null;
  }
}

export function sandboxScoreMultiPairWasmSync(text: string): number | null {
  if (!isChemCoreWasmReady()) return null;
  return sandbox_score_multi_pair_i32(text);
}

export function sandboxPressureDgCorrWasmSync(
  rFormulas: string[],
  pFormulas: string[],
  tempK: number,
  pressureBar: number
): number | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return sandbox_pressure_dg_corr_num(
      JSON.stringify(rFormulas),
      JSON.stringify(pFormulas),
      tempK,
      pressureBar
    );
  } catch {
    return null;
  }
}

export function sandboxHasHyperReactiveWasmSync(graph: ChemGraph): boolean | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return sandbox_has_hyper_reactive_bool(JSON.stringify(graph));
  } catch {
    return null;
  }
}

export function sandboxCheckSurfacePassivationWasmSync(
  nodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxChannelWireResult | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      sandbox_check_surface_passivation_json(
        JSON.stringify({ nodes: encodeNodes(nodes), cond })
      )
    ) as SandboxChannelWireResult | null;
  } catch {
    return null;
  }
}

export function sandboxTryLewisAdductWasmSync(
  nodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxChannelWireResult | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      sandbox_try_lewis_adduct_json(JSON.stringify({ nodes: encodeNodes(nodes), cond }))
    ) as SandboxChannelWireResult | null;
  } catch {
    return null;
  }
}

export function sandboxTryThiosulfinateWasmSync(
  nodes: CanvasNode[],
  cond: SandboxReactionConditions
): SandboxChannelWireResult | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      sandbox_try_thiosulfinate_json(JSON.stringify({ nodes: encodeNodes(nodes), cond }))
    ) as SandboxChannelWireResult | null;
  } catch {
    return null;
  }
}

export function sandboxTryHaberBoschWasmSync(
  nodes: CanvasNode[],
  cond: SandboxReactionConditions,
  inferredCatalyst?: string
): SandboxChannelWireResult | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      sandbox_try_haber_bosch_json(
        JSON.stringify({
          nodes: encodeNodes(nodes),
          cond,
          inferredCatalyst: inferredCatalyst ?? null,
        })
      )
    ) as SandboxChannelWireResult | null;
  } catch {
    return null;
  }
}

export function sandboxTryClassicChannelWasmSync(
  nodes: CanvasNode[],
  cond: SandboxReactionConditions,
  conflictBanner?: string
): SandboxChannelWireResult | null {
  if (!isChemCoreWasmReady()) return null;
  try {
    return JSON.parse(
      sandbox_try_classic_channel_json(
        JSON.stringify({
          nodes: encodeNodes(nodes),
          cond,
          conflictBanner: conflictBanner ?? null,
        })
      )
    ) as SandboxChannelWireResult | null;
  } catch {
    return null;
  }
}
