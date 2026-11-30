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
  colorTextSecondary: '#7A6F65',
  colorTextMuted:     '#B0A89E',

  colorAccentSage:      '#87A96B',
  colorAccentSageLight: '#EAF2E3',
  colorAccentSageText:  '#4A6B35',

  colorAccentTerra:      '#DDA15E',
  colorAccentTerraLight: '#FBF0E3',
  colorAccentTerraText:  '#8A5A2A',

  colorAccentRose:      '#F4ACB7',
  colorAccentRoseLight: '#FDF0F3',
  colorAccentRoseText:  '#8C4A57',

  colorAccentGold:      '#C9A84C',
  colorAccentGoldLight: '#FBF5E3',
  colorAccentGoldText:  '#7A5C1A',

  colorDanger:      '#C0392B',
  colorDangerLight: '#FDECEA',

  colorFab:          '#87A96B',
  colorFabGradient:  'linear-gradient(135deg, #87A96B 0%, #6B8E52 100%)',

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
  colorTextSecondary: '#B0A696',
  colorTextMuted:     '#7A7063',

  colorAccentSage:      '#6B8E62',
  colorAccentSageLight: '#253322',
  colorAccentSageText:  '#95C189',

  colorAccentTerra:      '#C87D55',
  colorAccentTerraLight: '#382318',
  colorAccentTerraText:  '#E59F78',

  colorAccentRose:      '#E08D98',
  colorAccentRoseLight: '#382025',
  colorAccentRoseText:  '#F5B8C0',

  colorAccentGold:      '#E0A96D',
  colorAccentGoldLight: '#382A1B',
  colorAccentGoldText:  '#F2C896',

  colorDanger:      '#E55345',
  colorDangerLight: '#3A1E1C',

  colorFab:          '#6B8E62',
  colorFabGradient:  'linear-gradient(135deg, #6B8E62 0%, #4D6946 100%)',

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
