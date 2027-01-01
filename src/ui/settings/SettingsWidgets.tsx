import React, { useEffect, useState } from 'react';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import {
  REACTION_HALF_LIFE_PRESETS,
  findMatchingHalfLifePresetIndex,
  formatReactionHalfLifeThreshold,
  eyringBarrierForHalfLifeSeconds,
  eyringBarrierForHalfLifeKcal,
} from '../../kernel/reactionTimePolicy';
import { isTauriRuntime } from '../../kernel/kernelBridge';
import type { CustomThemeColors } from '../../theme/themes';

export type SettingsTabId = 'appearance' | 'canvas' | 'units' | 'compute' | 'network' | 'data';

export const CUSTOM_FIELD_GROUPS: Array<{
  title: string;
  fields: Array<{ key: keyof CustomThemeColors; label: string; desc: string }>;
}> = [
  {
    title: '界面基础',
    fields: [
      { key: 'canvasBg', label: '画布底色', desc: '主画布背景纸面色' },
      { key: 'surface', label: '面板底色', desc: '弹窗、侧栏与分子卡片底色' },
      { key: 'ink', label: '主文字', desc: '正文、化学键线与元素符号' },
      { key: 'border', label: '分割线', desc: '边框线与面板分割线' },
      { key: 'posterAccent', label: '大类强调色', desc: '顶栏面板激活与一级分类高亮' },
      { key: 'accent', label: '细分强调色', desc: '细分类页签、徽章与交互组件高亮' },
      { key: 'viewer3dBg', label: '3D 背景', desc: '3D 分子视窗背景色' },
    ],
  },
  {
    title: '画布卡片与反应箭头',
    fields: [
      { key: 'nodeBorderCatalyst', label: '催化剂卡片与催化箭头', desc: '催化剂/原位活化卡片边框、催化激活/再生箭头及箭头头部的统一颜色' },
      { key: 'nodeBorderSolvent', label: '溶剂卡片与溶剂连线', desc: '反应溶剂卡片边框及反应箭头下方溶剂连线的统一青色' },
      { key: 'nodeBorderSolventConflict', label: '溶剂冲突卡片与冲突箭头', desc: '高危不相容预警卡片边框及对应反应箭头的统一颜色' },
      { key: 'nodeBorderIntermediate', label: '中间体 / 自由基 / 过渡态边框与标注', desc: '反应中间体虚线框、开壳层自由基（无括号）与 TS‡ 过渡态卡片/标注的统一橙色' },
      { key: 'nodeBorderPhoton', label: '光波卡与光化学标记', desc: '光化学激发光源卡片边框与 hν 标记的统一颜色' },
      { key: 'arrowDefault', label: '常规卡片与反应箭头', desc: '未选中常规物质卡片边框与常规反应箭头必须完全相同的统一色' },
      { key: 'arrowActive', label: '选中状态色', desc: '所有被选中的物质卡片（含催化剂/中间体/TS/核素等）与反应箭头统一高亮色' },
      { key: 'arrowNuclear', label: '核反应卡片与核反应箭头', desc: '核反应双线箭头、支线及参与核反应卡片边框的统一红色' },
    ],
  },
  {
    title: '全局语义状态色',
    fields: [
      { key: 'semSuccess', label: '成功 / 热力学有利', desc: '已优化、放能 ΔG 与通过徽标' },
      { key: 'semWarning', label: '警示 / 宏观提醒', desc: '吸能接近平衡、待注意提示' },
      { key: 'semDanger', label: '错误 / 拦截冲突', desc: '高危警报与违背守恒拦截' },
      { key: 'semKinetics', label: '动力学 / 能垒高亮', desc: '能垒曲线 ΔG‡、TS‡ 标记与 LUMO 轨道高亮' },
    ],
  },
];

export const HalfLifeThresholdSetting: React.FC<{ isEn?: boolean }> = ({ isEn = false }) => {
  const thresholdSec = useWorkspaceStore((s) => s.reactionHalfLifeThresholdSec);
  const setThreshold = useWorkspaceStore((s) => s.setReactionHalfLifeThresholdSec);
  const [customHours, setCustomHours] = useState(() => Number((thresholdSec / 3600).toFixed(3)));
  useEffect(() => {
    setCustomHours(Number((thresholdSec / 3600).toFixed(3)));
  }, [thresholdSec]);
  const matchedIndex = findMatchingHalfLifePresetIndex(thresholdSec);
  const sliderIndex = matchedIndex >= 0 ? matchedIndex : 2;
  const maxIdx = Math.max(1, REACTION_HALF_LIFE_PRESETS.length - 1);
  const selectedBarrierKj = eyringBarrierForHalfLifeSeconds(thresholdSec, 298.15);
  const selectedBarrierKcal = eyringBarrierForHalfLifeKcal(thresholdSec, 298.15);
  const applyCustom = () => {
    const h = Number(customHours);
    if (Number.isFinite(h) && h > 0) setThreshold(h * 3600);
  };
  return (
    <div className="space-y-2 pt-2 border-t border-slate-800/70">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-slate-300">
          {isEn ? 'Kinetic Observation Window (Half-Life)' : '反应动力学观察窗（半衰期阈值）'}
        </span>
        <span className="font-mono text-xs text-slate-200">
          {formatReactionHalfLifeThreshold(thresholdSec)}
          {matchedIndex >= 0 ? (isEn ? ' (Preset)' : '（预设）') : (isEn ? ' (Custom)' : '（自定义）')}
        </span>
      </div>
      <div className="space-y-1">
        <input
          type="range"
          min={0}
          max={maxIdx}
          step={1}
          value={sliderIndex}
          onChange={(e) => setThreshold(REACTION_HALF_LIFE_PRESETS[Number(e.target.value)].seconds)}
          className="w-full block accent-[var(--cb-accent)] cursor-pointer"
          aria-label={isEn ? 'Half-life observation window presets' : '反应半衰期观察窗预设：30 min、3 h、24 h、1 周、1 月、1 年'}
        />
        <div className="relative h-4 text-[9px] text-slate-400 font-mono">
          {REACTION_HALF_LIFE_PRESETS.map((preset, idx) => {
            const posStyle: React.CSSProperties =
              idx === 0
                ? { left: 0 }
                : idx === maxIdx
                  ? { right: 0 }
                  : {
                      left: `calc((100% - 14px) * ${idx / maxIdx} + 7px)`,
                      transform: 'translateX(-50%)',
                    };
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => setThreshold(preset.seconds)}
                style={posStyle}
                className={`absolute top-0 whitespace-nowrap leading-4 ${
                  matchedIndex === idx ? 'text-[var(--cb-accent)] font-semibold' : 'hover:text-slate-200'
                }`}
                title={`${preset.label}：25 °C 参考 ΔG‡ ≈ ${eyringBarrierForHalfLifeSeconds(preset.seconds, 298.15) ?? '—'} kJ/mol`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="text-[10px] text-slate-400 leading-snug">
        {isEn ? (
          <>25 °C ref: ΔG‡ ≈ <span className="font-mono text-slate-200">{selectedBarrierKj ?? '—'} kJ/mol</span> ({selectedBarrierKcal ?? '—'} kcal/mol). Threshold–1 yr is treated as a slow gray zone rather than non-reactive.</>
        ) : (
          <>25 °C 参考：ΔG‡ ≈ <span className="font-mono text-slate-200">{selectedBarrierKj ?? '—'} kJ/mol</span>（{selectedBarrierKcal ?? '—'} kcal/mol）；三重分区：≤阈值直接可反应 / 阈值–1 年为极缓慢·长期风险灰区 / &gt;1 年按该温度下实质不反应。灰区不会直接判“不反应”。</>
        )}
      </div>
      <div className="flex items-center gap-2 text-[11px] text-slate-300">
        <span>{isEn ? 'Custom:' : '自定义：'}</span>
        <input
          type="number"
          min={0.0167}
          step={0.5}
          value={customHours}
          onChange={(e) => setCustomHours(Number(e.target.value))}
          onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(); }}
          className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 font-mono text-xs text-slate-100"
          aria-label={isEn ? 'Custom half-life threshold (hours)' : '自定义半衰期阈值（小时）'}
        />
        <span>{isEn ? 'h' : '小时'}</span>
        <button type="button" onClick={applyCustom} className="cb-btn-secondary px-2 py-0.5 rounded text-[11px]">
          {isEn ? 'Apply' : '应用'}
        </button>
      </div>
    </div>
  );
};

export const RuntimeCapabilityCard: React.FC<{ isEn?: boolean }> = ({ isEn = false }) => {
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const graphEditModelStatus = useWorkspaceStore((s) => s.graphEditModelStatus);
  const onnxSuiteStatus = useWorkspaceStore((s) => s.onnxSuiteStatus);
  const desktop = isTauriRuntime();
  return (
    <div className="space-y-2 text-[11px] text-slate-300">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-400">
        <div className="flex items-center justify-between gap-2">
          <span>{isEn ? 'Runtime' : '运行环境'}</span>
          <span className="font-mono text-slate-200">{desktop ? (isEn ? 'Desktop Tauri' : '桌面 Tauri') : 'Web'}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>xTB</span>
          <span className="font-mono text-slate-200">{capabilities?.xtb?.available ? (isEn ? 'Ready' : '可用') : (isEn ? 'Not installed' : '未安装')}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>ReactionT5</span>
          <span className="font-mono text-slate-200">{reactionModelStatus?.installed ? (reactionModelStatus.onnxReady ? (isEn ? 'ONNX ready' : 'ONNX 就绪') : (isEn ? 'Deps missing' : '依赖未就绪')) : (isEn ? 'Not installed' : '未安装')}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>GraphEdit</span>
          <span className="font-mono text-slate-200">{graphEditModelStatus?.onnxReady ? (isEn ? 'ONNX ready' : 'ONNX 就绪') : (isEn ? 'Built-in BE' : '内置 BE 核')}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span>{isEn ? 'ONNX Suite' : 'ONNX 套件'}</span>
          <span className="font-mono text-slate-200">{onnxSuiteStatus ? `${onnxSuiteStatus.installedCount}/${onnxSuiteStatus.totalCount}` : (isEn ? 'Unknown' : '状态未知')}</span>
        </div>
      </div>
      <p className="text-[10px] text-slate-500 leading-snug">
        {isEn
          ? 'Web uses chem-core WASM and the built-in GraphEdit-BE kernel. Heavy ONNX models load on demand; uninstalled components are reported truthfully.'
          : 'Web 端使用 chem-core WASM 与内置 GraphEdit-BE 小模型；重型 ONNX 模型按需下载缓存，未安装组件均如实显示。'}
      </p>
    </div>
  );
};

export const SETTINGS_SEARCH_INDEX: Array<{
    id: string;
    tab: SettingsTabId;
    titleZh: string;
    titleEn: string;
    keywords: string;
  }> = [
    { id: 'lang', tab: 'appearance', titleZh: '界面语言（中文 / English）', titleEn: 'Interface Language', keywords: 'language locale zh en 语言 英文 中文' },
    { id: 'theme', tab: 'appearance', titleZh: '主题配色与鲜明/朴素基调', titleEn: 'Theme Palette & Vivid/Plain Tone', keywords: 'theme dark light color palette 主题 暗夜 暖白 配色 鲜明 朴素' },
    { id: 'scale', tab: 'appearance', titleZh: '界面缩放与文字缩放', titleEn: 'UI & Text Scale', keywords: 'scale zoom font text 缩放 字号 字体' },
    { id: 'layout', tab: 'appearance', titleZh: '屏幕布局（自动 / 竖屏 / 横屏）', titleEn: 'Viewport Layout Mode', keywords: 'layout portrait landscape mobile 布局 竖屏 横屏 移动' },
    { id: 'formula', tab: 'canvas', titleZh: '卡片分子式与外文名显示', titleEn: 'Card Formula & Subtitle Mode', keywords: 'formula hill mw 分子式 简式 实验式 分子量' },
    { id: 'superatom', tab: 'canvas', titleZh: '超原子缩写（Ph / Me / Et / Ac / t-Bu 等）', titleEn: 'Superatom Abbreviations', keywords: 'superatom ph me et ac t-bu 缩写 超原子 苯' },
    { id: 'aromaticity', tab: 'canvas', titleZh: '芳香性显示风格（原创 / Kekulé / Robinson / Thiele / Clar / Clar+）', titleEn: 'Aromaticity Display Style', keywords: 'aromaticity clar thiele robinson kekule original pi 芳香 clar thiele robinson kekule 原创 大π' },
    { id: 'stroke', tab: 'canvas', titleZh: '粗细倍率（键 / 离域弧 / 箭头 / 方括号）', titleEn: 'Line Thickness Scale', keywords: 'stroke width thickness bold 粗细 线宽 倍率' },
    { id: 'polymer-display', tab: 'canvas', titleZh: '聚合物聚合度下标与 3D 寡聚链长', titleEn: 'Polymer Degree Symbol & 3D Oligomer Length', keywords: 'polymer sru oligomer n m x 聚合物 寡聚 高聚物' },
    { id: 'dot-grid', tab: 'canvas', titleZh: '画布点阵背景与每步绘制规范化', titleEn: 'Canvas Dot Grid & Regularize on Edit', keywords: 'grid dot regularize 网格 点阵 规范化' },
    { id: 'undo-limit', tab: 'canvas', titleZh: '撤销上限与自动排版间距', titleEn: 'Undo Limit & Auto-Layout Spacing', keywords: 'undo spacing layout 撤销 间距 排版' },
    { id: 'status-dur', tab: 'canvas', titleZh: '状态指示灯停留时长', titleEn: 'Status Light Duration', keywords: 'status light duration 指示灯 时长' },
    { id: '3d-lowpower', tab: 'canvas', titleZh: '3D 渲染风格与低功耗模式', titleEn: '3D Render Style & Low Power', keywords: '3d low power render 3dmol 低功耗 抗锯齿' },
    { id: 'units', tab: 'units', titleZh: '单位制（温度 / 压强 / 物质的量 / 质量 / 能量）', titleEn: 'Units (Temp / Pressure / Energy)', keywords: 'unit celsius kelvin atm bar kcal kj 单位 温度 压强 能量' },
    { id: 'export', tab: 'units', titleZh: '期刊导出预设 / DPI / 背景色', titleEn: 'Journal Export Preset / DPI / Background', keywords: 'export acs rsc nature angewandte dpi png svg 导出 期刊 分辨率' },
    { id: 'auto-optimize', tab: 'compute', titleZh: '画布更新自动优化与最大原子数', titleEn: 'Auto-Optimize on Canvas Update', keywords: 'auto optimize atoms 自动优化 原子数 队列' },
    { id: 'xtb', tab: 'compute', titleZh: 'ONNX 加速 / 线程 / 超时上限 / 缓存', titleEn: 'ONNX Accel / Threads / Timeouts / Cache', keywords: 'xtb onnx gpu directml timeout thread cache 引擎 超时 线程 加速 缓存' },
    { id: 'default-rxn-cond', tab: 'compute', titleZh: '新反应默认温度与溶剂', titleEn: 'Default Reaction Temperature & Solvent', keywords: 'temperature solvent default neat water 默认 温度 溶剂' },
    { id: 'auto-dg', tab: 'compute', titleZh: '打开反应边自动计算 ΔG', titleEn: 'Auto-Compute ΔG', keywords: 'delta g thermo auto 热力学 自动' },
    { id: 'halflife', tab: 'compute', titleZh: '反应动力学观察窗（半衰期阈值）', titleEn: 'Reaction Half-Life Threshold', keywords: 'half life barrier kinetics 半衰期 能垒 动力学 阈值' },
    { id: 'isomer-batch', tab: 'compute', titleZh: '构造异构枚举分批数量（50 / 100 / 200）', titleEn: 'Isomer Enumeration Batch Size', keywords: 'isomer batch 50 100 200 异构 分批' },
    { id: 'proxy', tab: 'network', titleZh: '网络代理设置', titleEn: 'Network Proxy', keywords: 'proxy http socks 代理 网络' },
    { id: 'mirrors', tab: 'network', titleZh: '模型下载加速镜像', titleEn: 'Model Download Mirrors', keywords: 'mirror download github 镜像 下载' },
    { id: 'runtime-cap', tab: 'data', titleZh: '运行能力与模型状态', titleEn: 'Runtime & Model Status', keywords: 'runtime capability xtb reactiont5 graphedit onnx 运行能力 模型状态' },
    { id: 'autosave', tab: 'data', titleZh: '自动保存间隔与保留数量', titleEn: 'Autosave Interval & Retention', keywords: 'autosave backup interval 自动保存 保留 间隔' },
    { id: 'close-behavior', tab: 'data', titleZh: '关闭行为、开机自启与最小化到托盘', titleEn: 'Close Behavior, Autostart & Tray', keywords: 'close autostart tray startup minimize 关闭 开机 自启 托盘 最小化' },
    { id: 'favorites', tab: 'data', titleZh: '独立导出 / 导入 / 清空收藏夹', titleEn: 'Export / Import / Clear Favorites', keywords: 'favorite backup export import 收藏 备份 导出 导入' },
    { id: 'config-io', tab: 'data', titleZh: '导出 / 导入完整配置文件与重置设置', titleEn: 'Export / Import Config & Reset', keywords: 'config json reset portable 配置 导入 导出 重置 便携' },
    { id: 'update', tab: 'data', titleZh: '检查与下载更新（含同版本新推送）', titleEn: 'Check & Download Updates', keywords: 'update version sha 更新 检查 下载' },
  ];