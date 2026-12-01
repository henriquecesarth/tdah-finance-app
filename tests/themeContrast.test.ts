import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  COTTAGECORE_THEME,
  DARK_COZY_THEME,
  getThemeColorMeta,
  type ThemePalette,
} from '../src/theme.ts'

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '')
  assert.equal(clean.length, 6, `Cor hexadecimal inválida: ${hex}`)

  const [r, g, b] = [0, 2, 4].map((offset) => {
    const channel = parseInt(clean.slice(offset, offset + 2), 16) / 255
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const l1 = relativeLuminance(foregroundHex)
  const l2 = relativeLuminance(backgroundHex)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

function assertWcagAA(palette: ThemePalette) {
  const backgrounds: Array<[string, string]> = [
    ['colorBg', palette.colorBg],
    ['colorSurface', palette.colorSurface],
    ['colorSurfaceAlt', palette.colorSurfaceAlt],
    ['colorAccentSageLight', palette.colorAccentSageLight],
    ['colorAccentTerraLight', palette.colorAccentTerraLight],
    ['colorAccentRoseLight', palette.colorAccentRoseLight],
    ['colorAccentGoldLight', palette.colorAccentGoldLight],
    ['colorDangerLight', palette.colorDangerLight],
  ]

  const neutralTextTokens: Array<[string, string]> = [
    ['colorTextPrimary', palette.colorTextPrimary],
    ['colorTextSecondary', palette.colorTextSecondary],
    ['colorTextMuted', palette.colorTextMuted],
  ]

  for (const [fgName, fg] of neutralTextTokens) {
    for (const [bgName, bg] of backgrounds) {
      const ratio = contrastRatio(fg, bg)
      assert.ok(
        ratio >= 4.5,
        `${palette.id}: ${fgName} (${fg}) sobre ${bgName} (${bg}) tem contraste ${ratio.toFixed(2)}:1 (< 4.5:1)`,
      )
    }
  }

  const semanticPairs: Array<[string, string, string, string]> = [
    ['colorAccentSageText', palette.colorAccentSageText, 'colorAccentSageLight', palette.colorAccentSageLight],
    ['colorAccentSageText', palette.colorAccentSageText, 'colorSurface', palette.colorSurface],
    ['colorAccentSageText', palette.colorAccentSageText, 'colorBg', palette.colorBg],
    ['colorAccentTerraText', palette.colorAccentTerraText, 'colorAccentTerraLight', palette.colorAccentTerraLight],
    ['colorAccentTerraText', palette.colorAccentTerraText, 'colorSurface', palette.colorSurface],
    ['colorAccentTerraText', palette.colorAccentTerraText, 'colorBg', palette.colorBg],
    ['colorAccentRoseText', palette.colorAccentRoseText, 'colorAccentRoseLight', palette.colorAccentRoseLight],
    ['colorAccentRoseText', palette.colorAccentRoseText, 'colorSurface', palette.colorSurface],
    ['colorAccentRoseText', palette.colorAccentRoseText, 'colorBg', palette.colorBg],
    ['colorAccentGoldText', palette.colorAccentGoldText, 'colorAccentGoldLight', palette.colorAccentGoldLight],
    ['colorAccentGoldText', palette.colorAccentGoldText, 'colorSurface', palette.colorSurface],
    ['colorAccentGoldText', palette.colorAccentGoldText, 'colorBg', palette.colorBg],
    ['colorDanger', palette.colorDanger, 'colorDangerLight', palette.colorDangerLight],
    ['colorDanger', palette.colorDanger, 'colorSurface', palette.colorSurface],
    ['colorDanger', palette.colorDanger, 'colorBg', palette.colorBg],
    ['colorDanger', palette.colorDanger, 'colorAccentTerraLight', palette.colorAccentTerraLight],
    ['colorDanger', palette.colorDanger, 'colorAccentRoseLight', palette.colorAccentRoseLight],
    ['#FFFFFF', '#FFFFFF', 'colorAccentSage', palette.colorAccentSage],
    ['#FFFFFF', '#FFFFFF', 'colorFab', palette.colorFab],
  ]

  for (const [fgName, fg, bgName, bg] of semanticPairs) {
    const ratio = contrastRatio(fg, bg)
    assert.ok(
      ratio >= 4.5,
      `${palette.id}: ${fgName} (${fg}) sobre ${bgName} (${bg}) tem contraste ${ratio.toFixed(2)}:1 (< 4.5:1)`,
    )
  }
}

function extractCssThemeTokens(css: string, marker: string): Record<string, string> {
  const start = css.indexOf(marker)
  assert.notEqual(start, -1, `Bloco não encontrado no CSS: ${marker}`)
  const openBrace = css.indexOf('{', start)
  const closeBrace = css.indexOf('}', openBrace)
  const body = css.slice(openBrace + 1, closeBrace)
  const tokens: Record<string, string> = {}

  for (const match of body.matchAll(/(--color-[a-z-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*;/g)) {
    tokens[match[1]] = match[2].toUpperCase()
  }

  return tokens
}

function assertCssSync(cssTokens: Record<string, string>, palette: ThemePalette) {
  const expected: Record<string, string> = {
    '--color-bg': palette.colorBg,
    '--color-surface': palette.colorSurface,
    '--color-surface-alt': palette.colorSurfaceAlt,
    '--color-border': palette.colorBorder,
    '--color-border-strong': palette.colorBorderStrong,
    '--color-text-primary': palette.colorTextPrimary,
    '--color-text-secondary': palette.colorTextSecondary,
    '--color-text-muted': palette.colorTextMuted,
    '--color-sage': palette.colorAccentSage,
    '--color-sage-light': palette.colorAccentSageLight,
    '--color-sage-text': palette.colorAccentSageText,
    '--color-terra': palette.colorAccentTerra,
    '--color-terra-light': palette.colorAccentTerraLight,
    '--color-terra-text': palette.colorAccentTerraText,
    '--color-rose': palette.colorAccentRose,
    '--color-rose-light': palette.colorAccentRoseLight,
    '--color-rose-text': palette.colorAccentRoseText,
    '--color-gold': palette.colorAccentGold,
    '--color-gold-light': palette.colorAccentGoldLight,
    '--color-gold-text': palette.colorAccentGoldText,
    '--color-danger': palette.colorDanger,
    '--color-danger-light': palette.colorDangerLight,
    '--color-fab': palette.colorFab,
  }

  for (const [cssVar, hex] of Object.entries(expected)) {
    assert.equal(
      cssTokens[cssVar],
      hex.toUpperCase(),
      `Token ${cssVar} fora de sincronia para o tema ${palette.id}`,
    )
  }
}

test('temas Cottagecore e Dark Cozy atendem WCAG AA (>= 4.5:1) em todos os pares de texto', () => {
  assertWcagAA(COTTAGECORE_THEME)
  assertWcagAA(DARK_COZY_THEME)
})

test('index.css mantém os tokens sincronizados com theme.ts e expõe folga para BottomNav + FAB', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const cottageTokens = extractCssThemeTokens(css, '[data-theme="cottagecore"]')
  const darkTokens = extractCssThemeTokens(css, '[data-theme="dark-cozy"]')

  assertCssSync(cottageTokens, COTTAGECORE_THEME)
  assertCssSync(darkTokens, DARK_COZY_THEME)
  assert.match(css, /\.pb-app-shell/)
  assert.match(css, /--app-bottom-clearance/)
  assert.match(css, /scroll-padding-bottom/)
})

test('getThemeColorMeta retorna a cor de status bar de cada tema', () => {
  assert.equal(getThemeColorMeta('cottagecore'), '#FDFDF9')
  assert.equal(getThemeColorMeta('dark-cozy'), '#1E1B18')
})
