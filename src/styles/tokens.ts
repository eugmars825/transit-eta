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
