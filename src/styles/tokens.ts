/**
 * Graphite Query Design System Tokens (verbatim from DESIGN.md)
 * Centralized JS/TS source of truth for Leaflet, SVG, Canvas, and dynamic styles.
 */

export type ThemeMode = 'light' | 'dark';

export interface GraphitePalette {
  canvas: string;
  grid: string;
  module: string;
  chip: string;
  hairline: string;
  outline: string;
  ink: string;
  text: string;
  secondary: string;
  tertiary: string;
}

export interface TypographyRoleToken {
  fontFamily: string;
  fontStyle?: 'italic' | 'normal';
  fontSize: number;
  fontWeight: 200 | 300 | 400 | 500;
  lineHeight: number;
  letterSpacing?: number;
}

const FONT_SANS =
  '"SF Pro Display", "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang HK", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif';
const FONT_SERIF =
  '"New York", "Iowan Old Style", Georgia, "Noto Serif TC", "Songti TC", serif';
const FONT_MONO =
  '"SF Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export const GRAPHITE_TOKENS = {
  dark: {
    canvas: '#141414',
    grid: '#1E2122',
    module: '#1F1F1F',
    chip: '#2A2C2D',
    hairline: '#2B2B2B',
    outline: '#4A4A4A',
    ink: '#F5F5F3',
    text: '#D9D9D6',
    secondary: '#9A9A97',
    tertiary: '#6A6A68',
  } satisfies GraphitePalette,

  light: {
    canvas: '#F2F2F0',
    grid: '#E4E4E1',
    module: '#FFFFFF',
    chip: '#ECECEA',
    hairline: '#DADAD7',
    outline: '#B9B9B6',
    ink: '#141414',
    text: '#2B2B2B',
    secondary: '#6E6E6E',
    tertiary: '#9A9A9A',
  } satisfies GraphitePalette,

  accent: {
    teal: '#22B8CF',
    tealInk: '#0B2A30',
    tealDim: 'rgba(34, 184, 207, 0.22)',
  },

  typography: {
    heroHeadline: {
      fontFamily: FONT_SANS,
      fontSize: 40,
      fontWeight: 300,
      lineHeight: 1.08,
      letterSpacing: -1.2,
    },
    accentSerif: {
      fontFamily: FONT_SERIF,
      fontStyle: 'italic',
      fontSize: 44,
      fontWeight: 400,
      lineHeight: 1.0,
      letterSpacing: -1.6,
    },
    threadTitle: {
      fontFamily: FONT_SANS,
      fontSize: 30,
      fontWeight: 300,
      lineHeight: 1.12,
      letterSpacing: -0.6,
    },
    heroNumeral: {
      fontFamily: FONT_SANS,
      fontSize: 72,
      fontWeight: 200,
      lineHeight: 1.0,
      letterSpacing: -2.5,
    },
    navTitle: {
      fontFamily: FONT_SANS,
      fontSize: 18,
      fontWeight: 400,
      lineHeight: 1.2,
    },
    moduleHead: {
      fontFamily: FONT_SANS,
      fontSize: 16,
      fontWeight: 500,
      lineHeight: 1.25,
    },
    question: {
      fontFamily: FONT_SANS,
      fontSize: 16,
      fontWeight: 500,
      lineHeight: 1.3,
    },
    body: {
      fontFamily: FONT_SANS,
      fontSize: 15.5,
      fontWeight: 400,
      lineHeight: 1.45,
    },
    rowLabel: {
      fontFamily: FONT_SANS,
      fontSize: 15,
      fontWeight: 400,
      lineHeight: 1.3,
    },
    chip: {
      fontFamily: FONT_SANS,
      fontSize: 14,
      fontWeight: 400,
      lineHeight: 1.2,
    },
    meta: {
      fontFamily: FONT_SANS,
      fontSize: 13,
      fontWeight: 400,
      lineHeight: 1.3,
    },
    monoIndex: {
      fontFamily: FONT_MONO,
      fontSize: 12,
      fontWeight: 400,
      lineHeight: 1.2,
    },
    sectionLabel: {
      fontFamily: FONT_SANS,
      fontSize: 12,
      fontWeight: 500,
      lineHeight: 1.2,
      letterSpacing: 0.4,
    },
  } satisfies Record<string, TypographyRoleToken>,

  spacing: {
    grid: 24,
    margin: 20,
    modulePadding: 18,
    moduleGap: 12,
    rowHeight: 48,
    chipGap: 8,
    sectionGap: 28,
    railWidth: 96,
    bottomBarMax: 520,
    bottomBarHeight: 64,
    panePadRight: 20,
    scrollEndGap: 28,
  },

  radii: {
    unified: 10,
    field: 10,
    chip: 10,
    module: 10,
    pill: 10,
  },
} as const;

export interface MapThemeTokens {
  theme: ThemeMode;
  canvas: string;
  grid: string;
  module: string;
  chip: string;
  hairline: string;
  outline: string;
  ink: string;
  text: string;
  secondary: string;
  textMuted: string;
  borderStrong: string;
  teal: string;
  tealInk: string;
  tealDim: string;
  routeStroke: string;
  routeCasing: string;
  dotFill: string;
  dotStroke: string;
  badgeBg: string;
  badgeText: string;
  leaderStroke: string;
  selectedHalo: string;
  gpsFill: string;
  gpsRing: string;
}

export function getMapThemeTokens(theme: ThemeMode): MapThemeTokens {
  const palette = theme === 'dark' ? GRAPHITE_TOKENS.dark : GRAPHITE_TOKENS.light;
  const casing = theme === 'dark' ? palette.canvas : palette.module;

  return {
    theme,
    canvas: palette.canvas,
    grid: palette.grid,
    module: palette.module,
    chip: palette.chip,
    hairline: palette.hairline,
    outline: palette.outline,
    ink: palette.ink,
    text: palette.text,
    secondary: palette.secondary,
    textMuted: theme === 'dark' ? palette.secondary : '#5E5E5E',
    borderStrong: theme === 'dark' ? '#767673' : '#858582',
    teal: GRAPHITE_TOKENS.accent.teal,
    tealInk: GRAPHITE_TOKENS.accent.tealInk,
    tealDim: GRAPHITE_TOKENS.accent.tealDim,
    routeStroke: GRAPHITE_TOKENS.accent.teal,
    routeCasing: casing,
    dotFill: GRAPHITE_TOKENS.accent.teal,
    dotStroke: casing,
    badgeBg: palette.ink,
    badgeText: casing,
    leaderStroke: palette.ink,
    selectedHalo: 'rgba(34, 184, 207, 0.28)',
    gpsFill: GRAPHITE_TOKENS.accent.teal,
    gpsRing: GRAPHITE_TOKENS.accent.tealDim,
  };
}

const LRT_LINE_COLORS: Record<string, string> = {
  '505': '#DA2128',
  '507': '#00A650',
  '610': '#551B14',
  '614': '#4DC6F4',
  '614P': '#F4858E',
  '615': '#FFDD00',
  '615P': '#006684',
  '705': '#72BF44',
  '706': '#B27AB4',
  '751': '#F58220',
  '761P': '#6F2C91',
};

const TFL_LINE_COLORS: Record<string, string> = {
  bakerloo: '#B36305',
  central: '#E32017',
  circle: '#FFD300',
  district: '#00782A',
  elizabeth: '#6950A1',
  'hammersmith-city': '#F3A9BB',
  jubilee: '#A0A5A9',
  metropolitan: '#9B0056',
  northern: '#111111',
  piccadilly: '#003688',
  victoria: '#0098D4',
  'waterloo-city': '#95CDBA',
  dlr: '#00A4A7',
  'london-overground': '#EE7C0E',
  liberty: '#5D6061',
  lioness: '#FFA600',
  mildmay: '#0077AD',
  suffragette: '#5BBD72',
  weaver: '#823A62',
  windrush: '#ED1B00',
  tram: '#84B817',
  'river-bus': '#00A0DF',
  'cable-car': '#E21836',
};

const SG_MRT_COLORS: Record<string, string> = {
  NS: '#D42E12',
  EW: '#009645',
  CG: '#009645',
  NE: '#9900AA',
  CC: '#FA9E0D',
  CE: '#FA9E0D',
  DT: '#005EC4',
  TE: '#9D5B25',
};

export function resolveRouteLineColor(route: {
  operator: string;
  route: string;
  color?: string;
  externalLineId?: string;
  cityMode?: string;
}): string {
  const c = route.color?.trim();
  if (c && /^#[0-9a-f]{6}$/i.test(c)) {
    return c;
  }
  const op = route.operator;
  const rCode = route.route.trim().toUpperCase();
  if (op === 'KMB') return '#E2231A';
  if (op === 'LWB') return '#F97316';
  if (op === 'CTB') {
    if (/^N?A\d+/i.test(rCode)) return '#9B111E';
    return '#F5C400';
  }
  if (op === 'NLB') return '#0EA5E9';
  if (op === 'MTRB') return '#2563EB';
  if (op === 'DB') return '#38BDF8';
  if (op === 'PI') return '#14B8A6';
  if (op === 'XB') return '#D97706';
  if (op === 'GMB') return '#16A34A';
  if (op === 'RMB') return '#DC2626';
  if (op === 'LRT') return LRT_LINE_COLORS[rCode] || '#D3A809';
  if (op === 'TRAM') return '#007A3D';
  if (op === 'FERRY') return '#0284C7';
  if (op === 'TFL') {
    const ext = String(route.externalLineId || '').toLowerCase();
    return TFL_LINE_COLORS[ext] || '#DC241F';
  }
  if (op === 'SGMRT') {
    const pfx = rCode.slice(0, 2);
    return SG_MRT_COLORS[pfx] || '#748477';
  }
  if (op === 'SGBUS') return '#16A34A';
  if (op === 'TPEBUS' || op === 'SELBUS') return '#2563EB';
  if (op === 'SYD' || op === 'MEL') {
    if (route.cityMode === 'mtr') return '#F97316';
    if (route.cityMode === 'tram' || route.cityMode === 'lrt') return '#78BE20';
    if (route.cityMode === 'ferry') return '#16A34A';
    return '#009EDB';
  }
  return GRAPHITE_TOKENS.accent.teal;
}

function parseHexRgb(hex: string): [number, number, number] {
  const m = hex.trim().match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return [34, 184, 207];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function relLuminance([r, g, b]: [number, number, number]): number {
  const srgb = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function getRouteLineStyle(
  strokeHex: string,
  theme: ThemeMode
): { stroke: string; casing: string; halo: string; dotStroke: string } {
  const rgb = parseHexRgb(strokeHex);
  const lum = relLuminance(rgb);
  const defaultCasing = theme === 'dark' ? GRAPHITE_TOKENS.dark.canvas : GRAPHITE_TOKENS.light.module;
  let casing: string = defaultCasing;
  if (theme === 'light' && lum > 0.45) {
    casing = GRAPHITE_TOKENS.dark.canvas;
  } else if (theme === 'dark' && lum < 0.12) {
    casing = GRAPHITE_TOKENS.dark.text;
  }
  return {
    stroke: strokeHex,
    casing,
    dotStroke: casing,
    halo: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.28)`,
  };
}
