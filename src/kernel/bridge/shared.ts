import { invoke } from '@tauri-apps/api/core';
import { ensureChemCoreWasm } from '../chemCoreWasm';
import type { EngineCapabilities } from '../types';

export interface RuntimeInfo {
  appName: string;
  version: string;
  platform: string;
  arch: string;
  kernel: string;
}

export interface OpenedFilePayload {
  fileName: string;
  extension: string;
  textContent: string | null;
  smartGraphJson: string | null;
  filePath?: string | null;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getRuntimeInfo(): Promise<RuntimeInfo> {
  if (isTauriRuntime()) {
    return invoke<RuntimeInfo>('get_runtime_info');
  }
  const wasmOk = await ensureChemCoreWasm();
  return {
    appName: 'Carbene',
    version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.1',
    platform: 'web-preview',
    arch: wasmOk ? 'wasm32' : 'ts-fallback',
    kernel: wasmOk ? 'chem-core-rust-wasm' : 'chem-core-ts-fallback',
  };
}

export async function getEngineCapabilities(
  xtbPath?: string,
  obabelPath?: string
): Promise<EngineCapabilities> {
  if (isTauriRuntime()) {
    return invoke<EngineCapabilities>('get_engine_capabilities', {
      xtbPath: xtbPath || null,
      obabelPath: obabelPath || null,
    });
  }
  return {
    xtb: {
      available: false,
      binary_path: null,
      message: 'Web 轻量近似模式：已启用 Web-UFF/EEQ 构象优化与 NEB 路径松弛（桌面端支持完整 GFN2-xTB）',
    },
    obabel: {
      available: false,
      binary_path: null,
      message: '浏览器预览模式：常规 .mol/.sdf/.xyz 已原生支持',
    },
    onnx: {
      ready: true,
      discovered_models: ['GraphEdit-BE-Web-ONNX-v1'],
      message: 'Web ONNX Runtime 已就绪（预置 GraphEdit-BE 1.06 MB 神经图编辑模型，100% 本地 WASM 离线推理）',
    },
  };
}

