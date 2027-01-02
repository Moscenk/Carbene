export type StyleTone = 'vivid' | 'plain';

export interface ThemePalette {
  id: string;
  name: string;
  description: string;
  /** 主题所属风格家族：vivid = 鲜明构成派（海报大色块），plain = 朴素克制派（纸墨舒缓） */
  styleTone: StyleTone;
  /** 鲜明构成派主几何锚色（朴素模式下自动退让为克制主色 accent） */
  posterAccent: string;
  isDark: boolean;
  canvasBg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  ink: string;
  inkMuted: string;
  accent: string;
  accentFg: string;
  bondStroke: string;
  dotColor: string;
  viewer3dBg: string;
  /** 语义卡片边框色（未填写时按明暗模式自动回落默认值） */
  nodeBorderNormal?: string;
  nodeBorderCatalyst?: string;
  nodeBorderSolvent?: string;
  nodeBorderSolventConflict?: string;
  nodeBorderIntermediate?: string;
  nodeBorderTransitionState?: string;
  nodeBorderPhoton?: string;
  /** 反应箭头独立语义色（与中间体边框解耦） */
  arrowDefault?: string;
  arrowActive?: string;
  arrowNuclear?: string;
  /** 全局语义状态色 */
  semSuccess?: string;
  semWarning?: string;
  semDanger?: string;
  semKinetics?: string;
}

export interface CustomThemeColors {
  canvasBg: string;
  surface: string;
  ink: string;
  border: string;
  posterAccent: string;
  accent: string;
  viewer3dBg: string;
  nodeBorderNormal?: string;
  nodeBorderCatalyst?: string;
  nodeBorderSolvent?: string;
  nodeBorderSolventConflict?: string;
  nodeBorderIntermediate?: string;
  nodeBorderTransitionState?: string;
  nodeBorderPhoton?: string;
  arrowDefault?: string;
  arrowActive?: string;
  arrowNuclear?: string;
  semSuccess?: string;
  semWarning?: string;
  semDanger?: string;
  semKinetics?: string;
}

export const DEFAULT_NODE_BORDER_PHOTON_LIGHT = '#9333EA';
export const DEFAULT_NODE_BORDER_PHOTON_DARK = '#C084FC';

export function resolveSemanticNodeBorders(theme: ThemePalette): {
  normal: string;
  catalyst: string;
  solvent: string;
  solventConflict: string;
  intermediate: string;
  transitionState: string;
  photon: string;
} {
  return {
    // 常规卡片边框与常规反应箭头必须使用同一个颜色源；旧的 nodeBorderNormal 个性化值不再单独覆盖箭头色
    normal: theme.arrowDefault || theme.accent || (theme.isDark ? '#60A5FA' : '#1D4ED8'),
    // 催化剂保持墨绿色（浅色 #047857 / 暗色 #10B981）；天青蓝（浅色 #0891B2 / 暗色 #22D3EE）专用于溶剂卡片与溶剂连线以拉大色差
    catalyst: theme.nodeBorderCatalyst || (theme.isDark ? '#10B981' : '#047857'),
    solvent: theme.nodeBorderSolvent || (theme.isDark ? '#22D3EE' : '#0891B2'),
    solventConflict: theme.nodeBorderSolventConflict || (theme.isDark ? '#FB7185' : '#DC2626'),
    intermediate: theme.nodeBorderIntermediate || (theme.isDark ? '#FB923C' : '#EA580C'),
    transitionState: theme.nodeBorderTransitionState || (theme.isDark ? '#FB923C' : '#EA580C'),
    photon: theme.nodeBorderPhoton || (theme.isDark ? DEFAULT_NODE_BORDER_PHOTON_DARK : DEFAULT_NODE_BORDER_PHOTON_LIGHT),
  };
}

export function resolveSemanticArrowsAndStates(theme: ThemePalette): {
  arrowDefault: string;
  arrowActive: string;
  arrowNuclear: string;
  semSuccess: string;
  semWarning: string;
  semDanger: string;
  semKinetics: string;
} {
  const intermediateOrange = theme.nodeBorderIntermediate || (theme.isDark ? '#FB923C' : '#EA580C');
  return {
    arrowDefault: theme.arrowDefault || theme.accent || (theme.isDark ? '#60A5FA' : '#1D4ED8'),
    arrowActive: theme.arrowActive || (theme.isDark ? '#FBBF24' : '#F59E0B'),
    arrowNuclear: theme.arrowNuclear || theme.posterAccent || (theme.isDark ? '#F87171' : '#C8231B'),
    semSuccess: theme.semSuccess || (theme.isDark ? '#34D399' : '#15803D'),
    semWarning: theme.semWarning || (theme.isDark ? '#FDE047' : '#FACC15'),
    semDanger: theme.semDanger || (theme.isDark ? '#FF6B70' : '#DC2626'),
    semKinetics: theme.semKinetics || intermediateOrange,
  };
}

export const THEME_PRESETS: ThemePalette[] = [
  {
    id: 'bauhaus-studio',
    name: '暖白',
    description: '',
    styleTone: 'vivid',
    posterAccent: '#C8231B',
    isDark: false,
    canvasBg: '#FAF9F6',
    surface: '#FFFFFF',
    surfaceAlt: '#F3F1EB',
    border: '#DEDAD0',
    ink: '#181715',
    inkMuted: '#5A564E',
    accent: '#1446A0',
    accentFg: '#FFFFFF',
    bondStroke: '#181715',
    dotColor: '#CCC7BB',
    viewer3dBg: '#F9F8F5',
  },
  {
    id: 'lab-blueprint',
    name: '冷白',
    description: '',
    styleTone: 'vivid',
    posterAccent: '#C8231B',
    isDark: false,
    canvasBg: '#F4F7FB',
    surface: '#FFFFFF',
    surfaceAlt: '#E7EEF6',
    border: '#C5D0DD',
    ink: '#0E1F33',
    inkMuted: '#46586D',
    accent: '#0B57D0',
    accentFg: '#FFFFFF',
    bondStroke: '#0E1F33',
    dotColor: '#A8B5C5',
    viewer3dBg: '#F1F5FA',
  },
  {
    id: 'dark-slate',
    name: '暗夜',
    description: '',
    styleTone: 'vivid',
    posterAccent: '#CF444A',
    isDark: true,
    canvasBg: '#0A0E17',
    surface: '#111827',
    surfaceAlt: '#1A2333',
    border: '#2E3B52',
    ink: '#EDF2F8',
    inkMuted: '#9AA8BC',
    accent: '#56A8FF',
    accentFg: '#06101C',
    bondStroke: '#CBD5E1',
    dotColor: '#2C3A50',
    viewer3dBg: '#0E1422',
  },
  {
    id: 'epaper-warm',
    name: '温馨',
    description: '',
    styleTone: 'plain',
    posterAccent: '#365872',
    isDark: false,
    canvasBg: '#F2EEE4',
    surface: '#FAF7F0',
    surfaceAlt: '#EAE3D5',
    border: '#C9C0AE',
    ink: '#24201A',
    inkMuted: '#5B5448',
    accent: '#365872',
    accentFg: '#FAF7F0',
    bondStroke: '#24201A',
    dotColor: '#BFB9AA',
    viewer3dBg: '#F3EFE6',
  },
  {
    id: 'sage-paper',
    name: '护眼',
    description: '',
    styleTone: 'plain',
    posterAccent: '#276749',
    isDark: false,
    canvasBg: '#EAF1EC',
    surface: '#F7FAF7',
    surfaceAlt: '#E2ECE4',
    border: '#BCCFC3',
    ink: '#18241C',
    inkMuted: '#465C4D',
    accent: '#276749',
    accentFg: '#F7FAF7',
    bondStroke: '#18241C',
    dotColor: '#9DB2A3',
    viewer3dBg: '#EEF4EF',
  },
  {
    id: 'mono-high-contrast',
    name: '灰阶',
    description: '',
    styleTone: 'plain',
    posterAccent: '#000000',
    isDark: false,
    canvasBg: '#F2F2F2',
    surface: '#FFFFFF',
    surfaceAlt: '#E8E8E8',
    border: '#BDBDBD',
    ink: '#000000',
    inkMuted: '#4A4A4A',
    accent: '#171717',
    accentFg: '#FFFFFF',
    bondStroke: '#000000',
    dotColor: '#ADADAD',
    viewer3dBg: '#F6F6F6',
  },
];

export const DEFAULT_THEME_ID = 'bauhaus-studio';
const STORAGE_KEY = 'carbene_theme_v2';
const LEGACY_STORAGE_KEY = 'carbene_theme_v1';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [245, 245, 245];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixHex(a: string, b: string, ratio: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(
    r1 + (r2 - r1) * ratio,
    g1 + (g2 - g1) * ratio,
    b1 + (b2 - b1) * ratio,
  );
}

function isColorDark(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.48;
}

export function buildCustomTheme(colors: CustomThemeColors): ThemePalette {
  const dark = isColorDark(colors.surface);
  const accentDark = isColorDark(colors.accent);
  const poster = colors.posterAccent || THEME_PRESETS[0].posterAccent;
  return {
    id: 'custom',
    name: '自定义',
    description: '',
    styleTone: 'vivid',
    posterAccent: poster,
    isDark: dark,
    canvasBg: colors.canvasBg,
    surface: colors.surface,
    surfaceAlt: mixHex(colors.surface, colors.canvasBg, 0.55),
    border: colors.border,
    ink: colors.ink,
    inkMuted: mixHex(colors.ink, colors.surface, 0.42),
    accent: colors.accent,
    accentFg: accentDark ? '#FFFFFF' : '#0F172A',
    bondStroke: colors.ink,
    dotColor: mixHex(colors.canvasBg, colors.ink, 0.22),
    viewer3dBg: colors.viewer3dBg,
    nodeBorderNormal: colors.nodeBorderNormal,
    nodeBorderCatalyst: colors.nodeBorderCatalyst,
    nodeBorderSolvent: colors.nodeBorderSolvent,
    nodeBorderSolventConflict: colors.nodeBorderSolventConflict,
    nodeBorderIntermediate: colors.nodeBorderIntermediate,
    nodeBorderTransitionState: colors.nodeBorderTransitionState,
    nodeBorderPhoton: colors.nodeBorderPhoton,
    arrowDefault: colors.arrowDefault,
    arrowActive: colors.arrowActive,
    arrowNuclear: colors.arrowNuclear,
    semSuccess: colors.semSuccess,
    semWarning: colors.semWarning,
    semDanger: colors.semDanger,
    semKinetics: colors.semKinetics,
  };
}

/** 界面缩放档位：既提供预设档，也允许任意数值 */
export const UI_SCALE_PRESETS = [
  { id: 'compact', label: '紧凑', value: 0.85 },
  { id: 'normal', label: '标准', value: 1 },
  { id: 'comfortable', label: '舒适', value: 1.15 },
  { id: 'large', label: '大', value: 1.3 },
  { id: 'xlarge', label: '特大', value: 1.5 },
] as const;

/** 文字缩放档位（只放大文字，不改变布局尺寸） */
export const TEXT_SCALE_PRESETS = [
  { id: 'small', label: '小', value: 0.9 },
  { id: 'normal', label: '标准', value: 1 },
  { id: 'large', label: '大', value: 1.15 },
  { id: 'xlarge', label: '特大', value: 1.3 },
] as const;

export const UI_SCALE_MIN = 0.75;
export const UI_SCALE_MAX = 2;
export const TEXT_SCALE_MIN = 0.8;
export const TEXT_SCALE_MAX = 1.8;

export interface PersistedThemeState {
  themeId: string;
  /** 视觉风格基调：鲜明构成派（vivid） / 朴素克制派（plain） */
  styleTone?: StyleTone;
  customColors: CustomThemeColors;
  /** 界面整体缩放倍率（含间距、图标） */
  uiScale?: number;
  /** 纯文字缩放倍率 */
  textScale?: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(max, Math.max(min, v));
}

/**
 * 应用缩放：写入 CSS 变量，全局生效且不触碰任何组件的类名。
 * - uiScale   → --cb-ui-scale（作用于 #root 的 zoom）
 * - textScale → --cb-text-scale（作用于 html 根字号，所有 rem 字号等比跟随）
 */
export function applyScaleToDocument(uiScale: number, textScale: number): void {
  if (typeof document === 'undefined') return;
  const ui = clamp(uiScale, UI_SCALE_MIN, UI_SCALE_MAX);
  const text = clamp(textScale, TEXT_SCALE_MIN, TEXT_SCALE_MAX);
  const root = document.documentElement;
  root.style.setProperty('--cb-ui-scale', String(ui));
  root.style.setProperty('--cb-text-scale', String(text));
  root.setAttribute('data-ui-scale', String(ui));
  root.setAttribute('data-text-scale', String(text));
}

export function loadPersistedTheme(): PersistedThemeState {
  const fallback: PersistedThemeState = {
    themeId: DEFAULT_THEME_ID,
    customColors: {
      canvasBg: THEME_PRESETS[0].canvasBg,
      surface: THEME_PRESETS[0].surface,
      ink: THEME_PRESETS[0].ink,
      border: THEME_PRESETS[0].border,
      posterAccent: THEME_PRESETS[0].posterAccent,
      accent: THEME_PRESETS[0].accent,
      viewer3dBg: THEME_PRESETS[0].viewer3dBg,
    },
    uiScale: 1,
    textScale: 1,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // 从 v1 迁移：保留用户的缩放设置，但主题升级为全新默认「暖白」（随时可切回电纸书暖纸）
      const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as Partial<PersistedThemeState>;
        return {
          ...fallback,
          uiScale: clamp(Number(legacy.uiScale ?? 1), UI_SCALE_MIN, UI_SCALE_MAX),
          textScale: clamp(Number(legacy.textScale ?? 1), TEXT_SCALE_MIN, TEXT_SCALE_MAX),
        };
      }
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedThemeState>;
    const resolvedThemeId = parsed.themeId || DEFAULT_THEME_ID;
    const matchedPreset = THEME_PRESETS.find((t) => t.id === resolvedThemeId);
    const rawSemWarn = parsed.customColors?.semWarning;
    const migratedSemWarn =
      rawSemWarn && (rawSemWarn.toUpperCase() === '#CA8A04' || rawSemWarn.toUpperCase() === '#C25E00')
        ? '#FACC15'
        : rawSemWarn;
    return {
      themeId: resolvedThemeId,
      styleTone:
        parsed.styleTone === 'vivid' || parsed.styleTone === 'plain'
          ? parsed.styleTone
          : (matchedPreset?.styleTone ?? 'vivid'),
      customColors: {
        ...fallback.customColors,
        ...(parsed.customColors || {}),
        ...(migratedSemWarn ? { semWarning: migratedSemWarn } : {}),
      },
      uiScale: clamp(Number(parsed.uiScale ?? 1), UI_SCALE_MIN, UI_SCALE_MAX),
      textScale: clamp(Number(parsed.textScale ?? 1), TEXT_SCALE_MIN, TEXT_SCALE_MAX),
    };
  } catch {
    return fallback;
  }
}

export function savePersistedTheme(state: PersistedThemeState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function resolveTheme(themeId: string, customColors: CustomThemeColors): ThemePalette {
  if (themeId === 'custom') return buildCustomTheme(customColors);
  return THEME_PRESETS.find((t) => t.id === themeId) || THEME_PRESETS[0];
}

export function applyThemeToDocument(theme: ThemePalette, styleToneOverride?: StyleTone): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const tone: StyleTone = styleToneOverride ?? theme.styleTone ?? 'vivid';
  root.setAttribute('data-theme-mode', theme.isDark ? 'dark' : 'light');
  root.setAttribute('data-theme-id', theme.id);
  root.setAttribute('data-style-tone', tone);
  root.classList.toggle('dark', theme.isDark);
  // 原生控件（滚动条/滑块/下拉）与移动端状态栏跟随主题
  root.style.colorScheme = theme.isDark ? 'dark' : 'light';
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) themeColorMeta.setAttribute('content', theme.canvasBg);

  root.style.setProperty('--cb-canvas', theme.canvasBg);
  root.style.setProperty('--cb-surface', theme.surface);
  root.style.setProperty('--cb-surface-alt', theme.surfaceAlt);
  root.style.setProperty('--cb-border', theme.border);
  root.style.setProperty('--cb-ink', theme.ink);
  root.style.setProperty('--cb-ink-muted', theme.inkMuted);
  root.style.setProperty('--cb-accent', theme.accent);
  root.style.setProperty('--cb-accent-fg', theme.accentFg);
  const activeBg = theme.id === 'dark-slate' ? '#1D4ED8' : theme.accent;
  const activeFg = theme.id === 'dark-slate' ? '#FFFFFF' : theme.accentFg;
  root.style.setProperty('--cb-active-bg', activeBg);
  root.style.setProperty('--cb-active-fg', activeFg);
  root.style.setProperty('--cb-bond', theme.bondStroke);
  root.style.setProperty('--cb-dot', theme.dotColor);
  root.style.setProperty('--cb-3d-bg', theme.viewer3dBg);
  root.style.setProperty('--cb-mol-bg', theme.surface);
  const nodeBorders = resolveSemanticNodeBorders(theme);
  const arrowStates = resolveSemanticArrowsAndStates(theme);
  root.style.setProperty('--cb-node-border-normal', nodeBorders.normal);
  root.style.setProperty('--cb-node-border-catalyst', nodeBorders.catalyst);
  root.style.setProperty('--cb-node-border-solvent', nodeBorders.solvent);
  root.style.setProperty('--cb-node-border-solvent-conflict', nodeBorders.solventConflict);
  root.style.setProperty('--cb-node-border-intermediate', nodeBorders.intermediate);
  root.style.setProperty('--cb-node-border-ts', nodeBorders.transitionState);
  root.style.setProperty('--cb-node-border-photon', nodeBorders.photon);
  root.style.setProperty('--cb-arrow-default', arrowStates.arrowDefault);
  root.style.setProperty('--cb-arrow-active', arrowStates.arrowActive);
  root.style.setProperty('--cb-arrow-nuclear', arrowStates.arrowNuclear);
  root.style.setProperty('--cb-node-border-nuclear', arrowStates.arrowNuclear);
  root.style.setProperty('--cb-sem-thermo', arrowStates.semSuccess);
  root.style.setProperty('--cb-sem-macro', arrowStates.semWarning);
  root.style.setProperty(
    '--cb-sem-macro-fg',
    theme.isDark
      ? arrowStates.semWarning
      : `color-mix(in srgb, ${arrowStates.semWarning} 46%, ${theme.ink})`,
  );
  root.style.setProperty('--cb-sem-danger', arrowStates.semDanger);
  root.style.setProperty('--cb-sem-kinetics', arrowStates.semKinetics);
  root.style.setProperty('--cb-sem-mech', theme.accent);
  root.style.setProperty(
    '--cb-bauhaus-red',
    theme.id === 'custom'
      ? (theme.posterAccent || '#C8231B')
      : tone === 'plain'
        ? theme.accent
        : (theme.posterAccent || '#C8231B'),
  );
}

export interface ExportedThemeFile {
  schema: 'carbene-theme-v1';
  name: string;
  styleTone: StyleTone;
  isDark: boolean;
  colors: CustomThemeColors;
}

export function exportThemeJson(theme: ThemePalette, styleToneOverride?: StyleTone): string {
  const borders = resolveSemanticNodeBorders(theme);
  const arrowStates = resolveSemanticArrowsAndStates(theme);
  const payload: ExportedThemeFile = {
    schema: 'carbene-theme-v1',
    name: theme.name || '自定义主题',
    styleTone: styleToneOverride ?? theme.styleTone ?? 'vivid',
    isDark: theme.isDark,
    colors: {
      canvasBg: theme.canvasBg,
      surface: theme.surface,
      ink: theme.ink,
      border: theme.border,
      posterAccent: theme.posterAccent,
      accent: theme.accent,
      viewer3dBg: theme.viewer3dBg,
      nodeBorderNormal: borders.normal,
      nodeBorderCatalyst: borders.catalyst,
      nodeBorderSolvent: borders.solvent,
      nodeBorderSolventConflict: borders.solventConflict,
      nodeBorderIntermediate: borders.intermediate,
      nodeBorderTransitionState: borders.transitionState,
      nodeBorderPhoton: borders.photon,
      arrowDefault: arrowStates.arrowDefault,
      arrowActive: arrowStates.arrowActive,
      arrowNuclear: arrowStates.arrowNuclear,
      semSuccess: arrowStates.semSuccess,
      semWarning: arrowStates.semWarning,
      semDanger: arrowStates.semDanger,
      semKinetics: arrowStates.semKinetics,
    },
  };
  return JSON.stringify(payload, null, 2);
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function parseImportedThemeJson(
  raw: string,
  fallback: CustomThemeColors
): { ok: true; colors: CustomThemeColors; name: string; styleTone?: StyleTone } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(raw) as Partial<ExportedThemeFile> & { customColors?: Partial<CustomThemeColors> };
    const src = parsed.colors ?? parsed.customColors;
    if (!src || typeof src !== 'object') {
      return { ok: false, error: '未找到 colors 字段，请确认是有效的 Carbene 主题文件（.carbene-theme.json）' };
    }
    const pick = (key: keyof CustomThemeColors): string | undefined => {
      const val = src[key];
      if (typeof val === 'string' && HEX_COLOR_RE.test(val.trim())) return val.trim().toUpperCase();
      return fallback[key];
    };
    const rawArrowDefault = pick('arrowDefault');
    const rawNodeBorderNormal = pick('nodeBorderNormal');
    const unifiedNodeBorderNormal =
      !rawNodeBorderNormal || rawNodeBorderNormal.toUpperCase() === '#3B6FD4'
        ? rawArrowDefault
        : rawNodeBorderNormal;
    const next: CustomThemeColors = {
      canvasBg: pick('canvasBg') ?? fallback.canvasBg,
      surface: pick('surface') ?? fallback.surface,
      ink: pick('ink') ?? fallback.ink,
      border: pick('border') ?? fallback.border,
      posterAccent: pick('posterAccent') ?? fallback.posterAccent,
      accent: pick('accent') ?? fallback.accent,
      viewer3dBg: pick('viewer3dBg') ?? fallback.viewer3dBg,
      nodeBorderNormal: unifiedNodeBorderNormal,
      nodeBorderCatalyst: pick('nodeBorderCatalyst'),
      nodeBorderSolvent: pick('nodeBorderSolvent'),
      nodeBorderSolventConflict: pick('nodeBorderSolventConflict'),
      nodeBorderIntermediate: pick('nodeBorderIntermediate'),
      nodeBorderTransitionState: pick('nodeBorderTransitionState'),
      nodeBorderPhoton: pick('nodeBorderPhoton'),
      arrowDefault: rawArrowDefault,
      arrowActive: pick('arrowActive'),
      arrowNuclear: pick('arrowNuclear'),
      semSuccess: pick('semSuccess'),
      semWarning: pick('semWarning'),
      semDanger: pick('semDanger'),
      semKinetics: pick('semKinetics'),
    };
    const styleTone =
      parsed.styleTone === 'vivid' || parsed.styleTone === 'plain' ? parsed.styleTone : undefined;
    return {
      ok: true,
      colors: next,
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : '导入主题',
      styleTone,
    };
  } catch {
    return { ok: false, error: 'JSON 解析失败，请检查文件内容是否完整' };
  }
}

/** 浅色纸墨模式下使用高对比印刷 CPK 色，暗夜模式保留高明度元素色 */
export function getThemedElementColor(atomicNum: number, defaultDarkColor: string, isDark: boolean): string {
  if (isDark) return defaultDarkColor;
  switch (atomicNum) {
    case 6:
      return 'var(--cb-ink)';
    case 8:
      return '#B83B2E'; // 朱砂红 O
    case 7:
      return '#24528A'; // 普鲁士蓝 N
    case 16:
      return '#9A6B00'; // 赭黄 S
    case 15:
      return '#B45309'; // 焦橙 P
    case 9:
      return '#2E7D32'; // 松绿 F
    case 17:
      return '#1F7A4C'; // 翠墨绿 Cl
    case 35:
      return '#8C3A2B'; // 赭棕 Br
    case 53:
      return '#6B21A8'; // 靛紫 I
    case 79:
      return '#9A6F0F'; // 暗金 Au
    case 27:
      return '#1E40AF'; // 钴蓝 Co
    case 46:
      return '#0F766E'; // 深青 Pd
    case 26:
      return '#9A3412'; // 铁锈棕 Fe
    default:
      return 'var(--cb-ink)';
  }
}
