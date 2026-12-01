/**
 * theme.ts — Design Token Central
 *
 * Single source of truth for all theme palettes.
 * CSS custom properties in index.css are derived from these values.
 * Components should use CSS variables (via Tailwind theme utilities),
 * while this file enables type-safe programmatic access to theme data.
 */

// ─────────────────────────────────────────────────────────────
// Theme identifier type
// ─────────────────────────────────────────────────────────────

export type ThemeId = 'cottagecore' | 'dark-cozy'

// ─────────────────────────────────────────────────────────────
// Theme shape
// ─────────────────────────────────────────────────────────────

export interface ThemePalette {
  id: ThemeId
  label: string
  description: string

  /** Base page background */
  colorBg: string
  /** Card / surface background */
  colorSurface: string
  /** Subtle alternate surface (e.g. inner rows) */
  colorSurfaceAlt: string
  /** Standard border */
  colorBorder: string
  /** Slightly darker border for emphasis */
  colorBorderStrong: string

  /** Primary text (headings, values) */
  colorTextPrimary: string
  /** Secondary text (labels, sublabels) */
  colorTextSecondary: string
  /** Muted text (hints, timestamps) */
  colorTextMuted: string

  /** Accent — Sage Green (Sobrevivência / primary action) */
  colorAccentSage: string
  colorAccentSageLight: string
  colorAccentSageText: string

  /** Accent — Terracota (Quarentena / caution) */
  colorAccentTerra: string
  colorAccentTerraLight: string
  colorAccentTerraText: string

  /** Accent — Rosa Seco (Livre / joy) */
  colorAccentRose: string
  colorAccentRoseLight: string
  colorAccentRoseText: string

  /** Accent — Bege Dourado (Futuro / savings) */
  colorAccentGold: string
  colorAccentGoldLight: string
  colorAccentGoldText: string

  /** Danger state (budget overrun) */
  colorDanger: string
  colorDangerLight: string

  /** FAB / primary action button */
  colorFab: string
  colorFabGradient: string

  /** Browser / PWA status bar color */
  themeColor: string

  /** Font families */
  fontSans: string
  fontDisplay: string
}

// ─────────────────────────────────────────────────────────────
// Cottagecore Theme (Padrão — Claro e Orgânico)
// ─────────────────────────────────────────────────────────────

export const COTTAGECORE_THEME: ThemePalette = {
  id: 'cottagecore',
  label: 'Cottagecore',
  description: 'Creme, sálvia e terracota — acolhedor como uma tarde no campo.',

  colorBg:           '#FDFDF9',
  colorSurface:      '#FAF6F0',
  colorSurfaceAlt:   '#F5EFE6',
  colorBorder:       '#E6E1D5',
  colorBorderStrong: '#CEC8BC',

  colorTextPrimary:   '#3A322C',
  colorTextSecondary: '#685D54',
  colorTextMuted:     '#6E645B',

  colorAccentSage:      '#5B7B44',
  colorAccentSageLight: '#EAF2E3',
  colorAccentSageText:  '#3F5D2C',

  colorAccentTerra:      '#DDA15E',
  colorAccentTerraLight: '#FBF0E3',
  colorAccentTerraText:  '#825324',

  colorAccentRose:      '#F4ACB7',
  colorAccentRoseLight: '#FDF0F3',
  colorAccentRoseText:  '#8C4A57',

  colorAccentGold:      '#C9A84C',
  colorAccentGoldLight: '#FBF5E3',
  colorAccentGoldText:  '#735616',

  colorDanger:      '#B83225',
  colorDangerLight: '#FDECEA',

  colorFab:          '#5B7B44',
  colorFabGradient:  'linear-gradient(135deg, #5B7B44 0%, #486335 100%)',
  themeColor:        '#FDFDF9',

  fontSans:    "'Nunito', ui-sans-serif, system-ui, sans-serif",
  fontDisplay: "'Lora', Georgia, 'Times New Roman', serif",
}

// ─────────────────────────────────────────────────────────────
// Dark Cozy Theme (Noturno Aconchegante)
// ─────────────────────────────────────────────────────────────

export const DARK_COZY_THEME: ThemePalette = {
  id: 'dark-cozy',
  label: 'Dark Cozy',
  description: 'Café espresso e madeira escura — relaxante e suave para os olhos.',

  colorBg:           '#1E1B18',
  colorSurface:      '#2A2521',
  colorSurfaceAlt:   '#332D28',
  colorBorder:       '#3D3630',
  colorBorderStrong: '#4E463F',

  colorTextPrimary:   '#F3EFE6',
  colorTextSecondary: '#C2B8A8',
  colorTextMuted:     '#A89E8E',

  colorAccentSage:      '#587A50',
  colorAccentSageLight: '#253322',
  colorAccentSageText:  '#A3CE97',

  colorAccentTerra:      '#C87D55',
  colorAccentTerraLight: '#382318',
  colorAccentTerraText:  '#EEAF8C',

  colorAccentRose:      '#E08D98',
  colorAccentRoseLight: '#382025',
  colorAccentRoseText:  '#F5B8C0',

  colorAccentGold:      '#E0A96D',
  colorAccentGoldLight: '#382A1B',
  colorAccentGoldText:  '#F2C896',

  colorDanger:      '#F07167',
  colorDangerLight: '#3A1E1C',

  colorFab:          '#587A50',
  colorFabGradient:  'linear-gradient(135deg, #587A50 0%, #435F3C 100%)',
  themeColor:        '#1E1B18',

  fontSans:    "'Nunito', ui-sans-serif, system-ui, sans-serif",
  fontDisplay: "'Lora', Georgia, 'Times New Roman', serif",
}

// ─────────────────────────────────────────────────────────────
// All themes registry
// ─────────────────────────────────────────────────────────────

export const THEMES: Record<ThemeId, ThemePalette> = {
  cottagecore: COTTAGECORE_THEME,
  'dark-cozy': DARK_COZY_THEME,
}

export const DEFAULT_THEME_ID: ThemeId = 'cottagecore'

export function getThemeColorMeta(theme: ThemeId): string {
  return THEMES[theme]?.themeColor ?? THEMES[DEFAULT_THEME_ID].themeColor
}
