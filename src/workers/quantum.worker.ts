/// <reference lib="webworker" />
import { buildHuckelMoCube } from '../viewer3d/orbitalVolumetric';
import type { ChemGraph } from '../kernel/types';

/**
 * 量子化学体积网格 Web Worker：
 * 将 3D 体积波函数 .cube 网格采样（数万格点的 Slater 2p_z 指数求值与文本序列化）
 * 完全移出主线程，保证 2D 画布拖拽与 3D 轨道旋转零掉帧。
 */

interface HuckelCubeRequest {
  id: number;
  type: 'build-huckel-cube';
  payload: {
    graph: ChemGraph;
    sdf: string;
    mode: 'homo' | 'lumo';
  };
}

self.onmessage = (event: MessageEvent<HuckelCubeRequest>) => {
  const { id, type, payload } = event.data;
  try {
    if (type === 'build-huckel-cube') {
      const cubeText = buildHuckelMoCube(payload.graph, payload.sdf, payload.mode);
      self.postMessage({ id, ok: true, result: cubeText });
      return;
    }
    throw new Error(`未知量子 Worker 任务类型: ${String(type)}`);
  } catch (err: unknown) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
