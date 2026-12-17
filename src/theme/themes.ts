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
}

export interface CustomThemeColors {
  canvasBg: string;
  surface: string;
  ink: string;
  border: string;
  accent: string;
  viewer3dBg: string;
}

export const THEME_PRESETS: ThemePalette[] = [
  {
    id: 'bauhaus-studio',
    name: '包豪斯纯白',
    description: '默认 · 纯白基底、构成主义红黑大色块与极简建筑细线',
    styleTone: 'vivid',
    posterAccent: '#C8231B',
    isDark: false,
    canvasBg: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#ECEBE6',
    border: '#D8D6CE',
    ink: '#111111',
    inkMuted: '#525252',
    accent: '#1446A0',
    accentFg: '#FFFFFF',
    bondStroke: '#111111',
    dotColor: '#C8C8C4',
    viewer3dBg: '#F8F8F6',
  },
  {
    id: 'lab-blueprint',
    name: '冷白构成',
    description: '冷白建筑平面与普鲁士蓝、朱红几何色块，锐利干练',
    styleTone: 'vivid',
    posterAccent: '#D93025',
    isDark: false,
    canvasBg: '#F4F7FA',
    surface: '#FFFFFF',
    surfaceAlt: '#E6EDF5',
    border: '#CBD5E1',
    ink: '#0F223A',
    inkMuted: '#475569',
    accent: '#0B57D0',
    accentFg: '#FFFFFF',
    bondStroke: '#0F223A',
    dotColor: '#94A3B8',
    viewer3dBg: '#F1F5F9',
  },
  {
    id: 'dark-slate',
    name: '暗夜构成',
    description: '深炭黑平面与高对比电光青、构成红大色块，适合夜间专注',
    styleTone: 'vivid',
    posterAccent: '#E11D48',
    isDark: true,
    canvasBg: '#0A0E17',
    surface: '#111827',
    surfaceAlt: '#1B2436',
    border: '#273449',
    ink: '#F1F5F9',
    inkMuted: '#94A3B8',
    accent: '#38BDF8',
    accentFg: '#0A0E17',
    bondStroke: '#CBD5E1',
    dotColor: '#334155',
    viewer3dBg: '#0E1422',
  },
  {
    id: 'epaper-warm',
    name: '电纸书暖纸',
    description: '朴素 · 温润暖米白纸底、浓墨细线与克制蓝灰点缀，护眼耐看',
    styleTone: 'plain',
    posterAccent: '#365872',
    isDark: false,
    canvasBg: '#F2EEE4',
    surface: '#FAF7F0',
    surfaceAlt: '#EAE3D5',
    border: '#CFC7B8',
    ink: '#24201A',
    inkMuted: '#635C50',
    accent: '#365872',
    accentFg: '#FAF7F0',
    bondStroke: '#24201A',
    dotColor: '#BFB9AA',
    viewer3dBg: '#F3EFE6',
  },
  {
    id: 'sage-paper',
    name: '护眼松绿纸',
    description: '朴素 · 微松绿档案纸底与沉静松墨色，舒缓长时浏览复杂路线',
    styleTone: 'plain',
    posterAccent: '#276749',
    isDark: false,
    canvasBg: '#EAF1EC',
    surface: '#F7FAF7',
    surfaceAlt: '#E2ECE4',
    border: '#C4D4C8',
    ink: '#18241C',
    inkMuted: '#4E6354',
    accent: '#276749',
    accentFg: '#F7FAF7',
    bondStroke: '#18241C',
    dotColor: '#9BB0A0',
    viewer3dBg: '#EEF4EF',
  },
  {
    id: 'mono-high-contrast',
    name: '纯黑白灰',
    description: '朴素 · 零彩色偏向，纯粹水墨灰阶与 ACS 印刷级对比度',
    styleTone: 'plain',
    posterAccent: '#000000',
    isDark: false,
    canvasBg: '#F2F2F2',
    surface: '#FFFFFF',
    surfaceAlt: '#E8E8E8',
    border: '#C8C8C8',
    ink: '#000000',
    inkMuted: '#4A4A4A',
    accent: '#171717',
    accentFg: '#FFFFFF',
    bondStroke: '#000000',
    dotColor: '#A3A3A3',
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
  return {
    id: 'custom',
    name: '自定义配色',
    description: '用户自定义的专属配色方案',
    styleTone: 'vivid',
    posterAccent: colors.accent,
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
      accent: THEME_PRESETS[0].accent,
      viewer3dBg: THEME_PRESETS[0].viewer3dBg,
    },
    uiScale: 1,
    textScale: 1,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // 从 v1 迁移：保留用户的缩放设置，但主题升级为全新默认「包豪斯纯白」（随时可切回电纸书暖纸）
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
    return {
      themeId: resolvedThemeId,
      styleTone:
        parsed.styleTone === 'vivid' || parsed.styleTone === 'plain'
          ? parsed.styleTone
          : (matchedPreset?.styleTone ?? 'vivid'),
      customColors: {
        ...fallback.customColors,
        ...(parsed.customColors || {}),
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

  root.style.setProperty('--cb-canvas', theme.canvasBg);
  root.style.setProperty('--cb-surface', theme.surface);
  root.style.setProperty('--cb-surface-alt', theme.surfaceAlt);
  root.style.setProperty('--cb-border', theme.border);
  root.style.setProperty('--cb-ink', theme.ink);
  root.style.setProperty('--cb-ink-muted', theme.inkMuted);
  root.style.setProperty('--cb-accent', theme.accent);
  root.style.setProperty('--cb-accent-fg', theme.accentFg);
  root.style.setProperty('--cb-bond', theme.bondStroke);
  root.style.setProperty('--cb-dot', theme.dotColor);
  root.style.setProperty('--cb-3d-bg', theme.viewer3dBg);
  root.style.setProperty('--cb-mol-bg', theme.surface);
  root.style.setProperty(
    '--cb-bauhaus-red',
    tone === 'plain' ? theme.accent : (theme.posterAccent || '#C8231B'),
  );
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
