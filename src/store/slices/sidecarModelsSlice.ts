/**
 * Focused workspace slice: offline ONNX / GraphEdit / ReactionT5 / OpenBabel sidecar model management.
 */
import {
  downloadGraphEditModel,
  downloadInt8Model,
  downloadReactionModel,
  exportReactionModelOnnx,
  getGraphEditModelStatus,
  getOnnxSuiteStatus,
  getReactionModelStatus,
  installObabelEngine,
  predictReactionOffline,
} from '../../kernel/kernelBridge';

export interface SidecarModelsSliceDeps {
  trackDownloadProgress: () => () => void;
}

export function createSidecarModelsSlice(
  set: (patch: any) => void,
  get: () => any,
  deps: SidecarModelsSliceDeps
) {
  return {
    setReactionModelEnabled: (enabled: boolean) => {
      set({
        reactionModelEnabled: enabled,
        statusMessage: enabled
          ? '已开启纯离线反应预测模块（需先确认本地权重已下载）'
          : '已关闭离线反应预测模块',
      });
      void get().persistCurrentConfig();
    },

    refreshReactionModelStatus: async () => {
      const { reactionModelDir, pythonCustomPath } = get();
      try {
        const [st, ge] = await Promise.all([
          getReactionModelStatus(reactionModelDir, pythonCustomPath),
          getGraphEditModelStatus().catch(() => null),
        ]);
        set((s: any) => ({
          reactionModelStatus: st,
          graphEditModelStatus: ge ?? s.graphEditModelStatus,
          reactionModelEnabled: st.installed ? true : s.reactionModelEnabled,
        }));
      } catch {
        // ignore
      }
    },

    refreshGraphEditModelStatus: async () => {
      try {
        const ge = await getGraphEditModelStatus();
        set({ graphEditModelStatus: ge });
      } catch {
        // ignore
      }
    },

    refreshOnnxSuiteStatus: async () => {
      try {
        const st = await getOnnxSuiteStatus();
        set({ onnxSuiteStatus: st });
      } catch {
        // ignore
      }
    },

    downloadGraphEditModel: async (opts?: { mirrorPrefix?: string; localPath?: string }) => {
      set({ statusMessage: '正在安装轻量化 GraphEdit-BE ONNX 图编辑扩展…' });
      const stopGe = deps.trackDownloadProgress();
      try {
        const ge = await downloadGraphEditModel({
          mirrorPrefix: opts?.mirrorPrefix,
          localPath: opts?.localPath,
        });
        stopGe();
        set({
          graphEditModelStatus: ge,
          statusMessage: ge.onnxReady
            ? `GraphEdit-BE ONNX 扩展已就绪（${ge.modelPath}）`
            : ge.message,
        });
      } catch (err) {
        stopGe();
        set({
          statusMessage: `GraphEdit-BE ONNX 安装失败：${err instanceof Error ? err.message : String(err)}`,
        });
        throw err;
      }
    },

    installObabelEngine: async (opts?: { mirrorPrefix?: string }) => {
      const { obabelCustomPath } = get();
      set({ statusMessage: '正在安装 OpenBabel…' });
      const stopOb = deps.trackDownloadProgress();
      try {
        const res = await installObabelEngine({
          customPath: obabelCustomPath || undefined,
          mirrorPrefix: opts?.mirrorPrefix,
        });
        stopOb();
        await get().refreshCapabilities();
        set({
          statusMessage: res.available
            ? `OpenBabel 已就绪（${res.binary_path ?? 'obabel'}）`
            : res.message,
        });
      } catch (err) {
        stopOb();
        set({
          statusMessage: `OpenBabel 安装失败：${err instanceof Error ? err.message : String(err)}`,
        });
        throw err;
      }
    },

    downloadInt8Model: async (mirrorPrefix?: string) => {
      const { reactionModelDir } = get();
      set({ statusMessage: '正在下载 ReactionT5 INT8 模型，约 152 MB…' });
      const stopT5p = deps.trackDownloadProgress();
      try {
        const dir = await downloadInt8Model(reactionModelDir, mirrorPrefix);
        stopT5p();
        const st = await getReactionModelStatus(reactionModelDir, get().pythonCustomPath);
        set({
          reactionModelStatus: st,
          reactionModelEnabled: true,
          statusMessage: `ReactionT5 INT8 模型已就绪（${dir}），全程离线推理`,
        });
        void get().persistCurrentConfig();
        void get().refreshCapabilities();
      } catch (err) {
        stopT5p();
        set({
          statusMessage: `INT8 模型下载失败：${err instanceof Error ? err.message : String(err)}`,
        });
        throw err;
      }
    },

    exportReactionModelOnnx: async () => {
      const { reactionModelDir, pythonCustomPath } = get();
      set({ statusMessage: '正在导出 ONNX INT8 量化模型（首次约 1-2 分钟）…' });
      try {
        const dir = await exportReactionModelOnnx(reactionModelDir, pythonCustomPath);
        set({
          statusMessage: `ONNX INT8 模型已导出到 ${dir}，后续推理将自动使用（快约 6 倍）`,
        });
        void get().refreshCapabilities();
      } catch (err) {
        set({
          statusMessage: `ONNX 导出失败：${err instanceof Error ? err.message : String(err)}`,
        });
        throw err;
      }
    },

    downloadOfflineReactionModel: async (hfEndpoint?: string) => {
      const { reactionModelDir, pythonCustomPath } = get();
      set({
        isDownloadingModel: true,
        statusMessage: '正在下载 ReactionT5v2-forward 模型（约 760 MB，仅首次）…',
      });
      try {
        const st = await downloadReactionModel(reactionModelDir, pythonCustomPath, hfEndpoint);
        set({
          reactionModelStatus: st,
          reactionModelEnabled: st.installed ? true : get().reactionModelEnabled,
          isDownloadingModel: false,
          statusMessage: 'ReactionT5v2-forward 权重已下载完成并自动启用，现可彻底断网离线预测',
        });
        void get().persistCurrentConfig();
      } catch (e) {
        set({
          isDownloadingModel: false,
          statusMessage: e instanceof Error ? e.message : '下载模型权重失败',
        });
        throw e;
      }
    },

    runOfflineReactionPrediction: async (reactantSmiles: string, reagentSmiles: string) => {
      const { reactionModelDir, pythonCustomPath } = get();
      set({
        isPredictingReaction: true,
        statusMessage: '正在纯离线运行 ReactionT5v2-forward 预测候选产物…',
      });
      try {
        const res = await predictReactionOffline(
          reactantSmiles,
          reagentSmiles,
          5,
          reactionModelDir,
          pythonCustomPath
        );
        set({
          lastReactionPrediction: res,
          isPredictingReaction: false,
          statusMessage: `离线预测完成（${res.elapsedMs} ms）：生成 ${res.candidates.length} 个候选产物`,
        });
      } catch (e) {
        set({
          isPredictingReaction: false,
          statusMessage: e instanceof Error ? e.message : '离线反应预测失败',
        });
        throw e;
      }
    },
  };
}
