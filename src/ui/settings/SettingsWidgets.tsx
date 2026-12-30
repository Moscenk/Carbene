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
      { key: 'semKinetics', label: '动力学 / 能垒高亮', desc: 'ΔG‡ 活化能垒与曲线标注' },
    ],
  },
];

export const HalfLifeThresholdSetting: React.FC = () => {
  const thresholdSec = useWorkspaceStore((s) => s.reactionHalfLifeThresholdSec);
  const setThreshold = useWorkspaceStore((s) => s.setReactionHalfLifeThresholdSec);
  const [customHours, setCustomHours] = useState(() => Number((thresholdSec / 3600).toFixed(3)));
  useEffect(() => {
    setCustomHours(Number((thresholdSec / 3600).toFixed(3)));
  }, [thresholdSec]);
  const matchedIndex = findMatchingHalfLifePresetIndex(thresholdSec);
  const sliderIndex = matchedIndex >= 0 ? matchedIndex : 2;
  const selectedBarrierKj = eyringBarrierForHalfLifeSeconds(thresholdSec, 298.15);
  const selectedBarrierKcal = eyringBarrierForHalfLifeKcal(thresholdSec, 298.15);
  const applyCustom = () => {
    const h = Number(customHours);
    if (Number.isFinite(h) && h > 0) setThreshold(h * 3600);
  };
  return (
    <div className="space-y-2 pt-2 border-t border-slate-800/70">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-slate-300">反应动力学观察窗（半衰期阈值）</span>
        <span className="font-mono text-xs text-slate-200">{formatReactionHalfLifeThreshold(thresholdSec)}{matchedIndex >= 0 ? '（预设）' : '（自定义）'}</span>
      </div>
      <input
        type="range"
        min={0}
        max={REACTION_HALF_LIFE_PRESETS.length - 1}
        step={1}
        value={sliderIndex}
        onChange={(e) => setThreshold(REACTION_HALF_LIFE_PRESETS[Number(e.target.value)].seconds)}
        className="w-full accent-[var(--cb-accent)] cursor-pointer"
        aria-label="反应半衰期观察窗预设：30 min、3 h、24 h、1 周、1 月、1 年"
      />
      <div className="flex justify-between text-[9px] text-slate-400 font-mono gap-1">
        {REACTION_HALF_LIFE_PRESETS.map((preset, idx) => (
          <button
            key={preset.key}
            type="button"
            onClick={() => setThreshold(preset.seconds)}
            className={`px-0.5 rounded ${matchedIndex === idx ? 'text-[var(--cb-accent)] font-semibold' : 'hover:text-slate-200'}`}
            title={`${preset.label}：25 °C 参考 ΔG‡ ≈ ${eyringBarrierForHalfLifeSeconds(preset.seconds, 298.15) ?? '—'} kJ/mol`}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <div className="text-[10px] text-slate-400 leading-snug">
        25 °C 参考：ΔG‡ ≈ <span className="font-mono text-slate-200">{selectedBarrierKj ?? '—'} kJ/mol</span>（{selectedBarrierKcal ?? '—'} kcal/mol）；三重分区：≤阈值直接可反应 / 阈值–1 年为极缓慢·长期风险灰区 / &gt;1 年按该温度下实质不反应。灰区不会直接判“不反应”。
      </div>
      <div className="text-[10px] text-slate-500 leading-snug">
        半衰期按当前温度下 Eyring 模型估算；双分子反应还依赖初始浓度（本软件未自动补浓度项，默认参考 1 M 等摩尔，实际请以动力学实验为准）。
      </div>
      <div className="flex items-center gap-2 text-[11px] text-slate-300">
        <span>自定义：</span>
        <input
          type="number"
          min={0.0167}
          step={0.5}
          value={customHours}
          onChange={(e) => setCustomHours(Number(e.target.value))}
          onKeyDown={(e) => { if (e.key === 'Enter') applyCustom(); }}
          className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 font-mono text-xs text-slate-100"
          aria-label="自定义半衰期阈值（小时）"
        />
        <span>小时</span>
        <button type="button" onClick={applyCustom} className="px-2 py-0.5 rounded border border-[color:var(--cb-border)] text-slate-200 hover:border-[var(--cb-accent)]">应用</button>
      </div>
      <p className="text-[10px] text-slate-400 leading-snug">
        超过该阈值的反应视为超出观察窗：不会自动写入画布，只在「扩展信息 → 反应」显示路径与能垒，需手动确认生成。
      </p>
    </div>
  );
};

export const RuntimeCapabilityCard: React.FC = () => {
  const capabilities = useWorkspaceStore((s) => s.capabilities);
  const reactionModelStatus = useWorkspaceStore((s) => s.reactionModelStatus);
  const graphEditModelStatus = useWorkspaceStore((s) => s.graphEditModelStatus);
  const onnxSuiteStatus = useWorkspaceStore((s) => s.onnxSuiteStatus);
  const desktop = isTauriRuntime();
  return (
    <div className="space-y-1 pt-2 border-t border-slate-800/70 text-[11px] text-slate-300">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-slate-300">运行能力与模型状态</span>
        <span className="px-1.5 py-0.5 rounded border border-[color:var(--cb-border)] font-mono text-[10px] text-slate-400">
          {desktop ? '桌面 Tauri' : 'Web'}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
        <span>xTB</span><span className="font-mono">{capabilities?.xtb?.available ? '可用' : '不可用/未安装'}</span>
        <span>ReactionT5</span><span className="font-mono">{reactionModelStatus?.installed ? (reactionModelStatus.onnxReady ? 'ONNX 就绪' : '已安装（依赖未就绪）') : '未安装'}</span>
        <span>GraphEdit</span><span className="font-mono">{graphEditModelStatus?.onnxReady ? 'ONNX 就绪' : '内置 BE 核'}</span>
        <span>ONNX 套件</span><span className="font-mono">{onnxSuiteStatus ? `${onnxSuiteStatus.installedCount}/${onnxSuiteStatus.totalCount}` : '状态未知'}</span>
      </div>
      <p className="text-[10px] text-slate-500 leading-snug">
        Web 端使用 chem-core WASM 与内置 GraphEdit-BE 小模型；ReactionT5/Barrier-GNN 等重型模型按需下载缓存，不随首屏强制加载。任何未安装的模型都会明确显示为未就绪，不会伪装成可用。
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
    { id: 'hmode', tab: 'canvas', titleZh: '2D 原子与氢显示模式', titleEn: '2D Atom & Hydrogen Display', keywords: 'hydrogen atom smart full 氢 展开 简化 自定义' },
    { id: 'superatom', tab: 'canvas', titleZh: '超原子缩写（Ph / Me / Et / Ac / t-Bu 等）', titleEn: 'Superatom Abbreviations', keywords: 'superatom ph me et ac t-bu 缩写 超原子 苯' },
    { id: 'aromaticity', tab: 'canvas', titleZh: '芳香性显示风格（原创 / Kekulé / Robinson / Thiele / Clar / Clar+）', titleEn: 'Aromaticity Display Style', keywords: 'aromaticity clar thiele robinson kekule original pi 芳香 clar thiele robinson kekule 原创 大π' },
    { id: 'stroke', tab: 'canvas', titleZh: '粗细倍率（键 / 离域弧 / 箭头 / 方括号）', titleEn: 'Line Thickness Scale', keywords: 'stroke width thickness bold 粗细 线宽 倍率' },
    { id: 'halflife', tab: 'canvas', titleZh: '反应动力学观察窗（半衰期阈值）', titleEn: 'Reaction Half-Life Threshold', keywords: 'half life barrier kinetics 半衰期 能垒 动力学 阈值' },
    { id: 'isomer-batch', tab: 'canvas', titleZh: '构造异构枚举分批数量（50 / 100 / 200）', titleEn: 'Isomer Enumeration Batch Size', keywords: 'isomer batch 50 100 200 异构 分批' },
    { id: 'dot-grid', tab: 'canvas', titleZh: '画布点阵背景与新增卡片自动优化', titleEn: 'Canvas Dot Grid & Auto-Optimize New Cards', keywords: 'grid dot auto optimize 网格 点阵 自动优化' },
    { id: 'polymer-display', tab: 'canvas', titleZh: '聚合物聚合度下标与 3D 寡聚链长', titleEn: 'Polymer Degree Symbol & 3D Oligomer Length', keywords: 'polymer sru oligomer n m x 聚合物 寡聚 高聚物' },
    { id: 'default-rxn-cond', tab: 'compute', titleZh: '新反应默认温度与溶剂', titleEn: 'Default Reaction Temperature & Solvent', keywords: 'temperature solvent default neat water 默认 温度 溶剂' },
    { id: 'reagent-feed', tab: 'canvas', titleZh: '左侧原料汇总与分流线', titleEn: 'Reactant Feed Lines', keywords: 'feed line reagent 原料 分流 汇总' },
    { id: 'status-dur', tab: 'canvas', titleZh: '状态指示灯停留时长', titleEn: 'Status Light Duration', keywords: 'status light duration 指示灯 时长' },
    { id: 'units', tab: 'units', titleZh: '单位制（温度 / 压强 / 物质的量 / 质量 / 能量）', titleEn: 'Units (Temp / Pressure / Energy)', keywords: 'unit celsius kelvin atm bar kcal kj 单位 温度 压强 能量' },
    { id: 'export', tab: 'units', titleZh: '期刊导出预设 / DPI / 背景色', titleEn: 'Journal Export Preset / DPI / Background', keywords: 'export acs rsc nature angewandte dpi png svg 导出 期刊 分辨率' },
    { id: 'autosave', tab: 'units', titleZh: '自动保存与撤销步数上限', titleEn: 'Autosave & Undo Limit', keywords: 'autosave undo close 保存 自动 撤销 关闭' },
    { id: '3d-lowpower', tab: 'compute', titleZh: '3D 渲染风格与低功耗模式', titleEn: '3D Render Style & Low Power', keywords: '3d low power render 3dmol 低功耗 抗锯齿' },
    { id: 'xtb', tab: 'compute', titleZh: 'GFN2-xTB / OpenBabel / Python 本地引擎路径', titleEn: 'GFN2-xTB / OpenBabel Paths', keywords: 'xtb obabel openbabel python 引擎 路径 加速' },
    { id: 'auto-dg', tab: 'compute', titleZh: '自动计算反应 ΔG', titleEn: 'Auto-Compute ΔG', keywords: 'delta g thermo auto 热力学 自动' },
    { id: 'proxy', tab: 'network', titleZh: '网络代理设置', titleEn: 'Network Proxy', keywords: 'proxy http socks 代理 网络' },
    { id: 'mirrors', tab: 'network', titleZh: '模型下载加速镜像', titleEn: 'Model Download Mirrors', keywords: 'mirror download github 镜像 下载' },
    { id: 'update', tab: 'data', titleZh: '检查与下载更新（含同版本新推送）', titleEn: 'Check & Download Updates', keywords: 'update version sha 更新 检查 下载' },
    { id: 'tray-autostart', tab: 'data', titleZh: '开机自启与最小化到系统托盘', titleEn: 'Autostart & Minimize to Tray', keywords: 'autostart tray startup minimize 开机 自启 托盘 最小化' },
    { id: 'favorites', tab: 'data', titleZh: '独立导出 / 导入 / 清空收藏夹', titleEn: 'Export / Import / Clear Favorites', keywords: 'favorite backup export import 收藏 备份 导出 导入' },
    { id: 'config-io', tab: 'data', titleZh: '导出 / 导入完整配置文件与重置设置', titleEn: 'Export / Import Config & Reset', keywords: 'config json reset portable 配置 导入 导出 重置 便携' },
  ];