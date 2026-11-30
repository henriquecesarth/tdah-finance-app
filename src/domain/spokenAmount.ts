import { toCents, type MoneyCents } from './financialCore.ts'

export const MAX_SPOKEN_REAIS = 999_999

export interface SpokenAmountSpan {
  start: number
  end: number
  raw: string
  cents: MoneyCents
  hasCurrencyMarker: boolean
  isImplicitColloquialCents: boolean
}

interface TextToken {
  text: string
  start: number
  end: number
}

interface WordNumberMatch {
  value: number
  nextIndex: number
  isBareOne: boolean
}

interface MonetaryMatch {
  cents: MoneyCents
  nextIndex: number
  hasCurrencyMarker: boolean
  usesWordsOrCompound: boolean
  isBareOne: boolean
  isImplicitColloquialCents: boolean
}

const UNITS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  três: 3,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
}

const TEENS: Record<string, number> = {
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  catorze: 14,
  quatorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  dezanove: 19,
}

const TENS: Record<string, number> = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
}

const HUNDREDS: Record<string, number> = {
  duzentos: 200,
  duzentas: 200,
  trezentos: 300,
  trezentas: 300,
  quatrocentos: 400,
  quatrocentas: 400,
  quinhentos: 500,
  quinhentas: 500,
  seiscentos: 600,
  seiscentas: 600,
  setecentos: 700,
  setecentas: 700,
  oitocentos: 800,
  oitocentas: 800,
  novecentos: 900,
  novecentas: 900,
}

const LARGE_SCALE_WORDS = new Set([
  'milhao',
  'milhão',
  'milhoes',
  'milhões',
  'bilhao',
  'bilhão',
  'bilhoes',
  'bilhões',
  'trilhao',
  'trilhão',
  'trilhoes',
  'trilhões',
])

const REAL_WORDS = new Set(['real', 'reais'])
const CENTAVO_WORDS = new Set(['centavo', 'centavos'])
const TOKEN_REGEX = /r\$|[\p{L}]+|\d+(?:[.,]\d+)*/gu

function tokenize(text: string): TextToken[] {
  const lower = text.toLocaleLowerCase('pt-BR')
  const tokens: TextToken[] = []
  for (const match of lower.matchAll(TOKEN_REGEX)) {
    if (match.index === undefined) continue
    tokens.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
    })
  }
  return tokens
}

function areAdjacent(text: string, left: TextToken, right: TextToken): boolean {
  return /^\s*$/.test(text.slice(left.end, right.start))
}

function centsFromParts(reais: number, centavos: number): MoneyCents | null {
  if (!Number.isInteger(reais) || !Number.isInteger(centavos)) return null
  if (reais < 0 || reais > MAX_SPOKEN_REAIS) return null
  if (centavos < 0 || centavos > 99) return null
  const cents = toCents(`${reais}.${String(centavos).padStart(2, '0')}`)
  return cents > 0n ? cents : null
}

function parsePlainDigitInteger(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_SPOKEN_REAIS) {
    return null
  }
  return value
}

function consumeUnderHundredWords(
  text: string,
  tokens: readonly TextToken[],
  index: number,
): WordNumberMatch | null {
  const first = tokens[index]
  if (!first) return null

  const unit = UNITS[first.text]
  if (unit !== undefined) {
    return {
      value: unit,
      nextIndex: index + 1,
      isBareOne: first.text === 'um' || first.text === 'uma',
    }
  }

  const teen = TEENS[first.text]
  if (teen !== undefined) {
    return { value: teen, nextIndex: index + 1, isBareOne: false }
  }

  const ten = TENS[first.text]
  if (ten !== undefined) {
    const connector = tokens[index + 1]
    const nextToken = tokens[index + 2]
    if (
      connector
      && nextToken
      && connector.text === 'e'
      && areAdjacent(text, first, connector)
      && areAdjacent(text, connector, nextToken)
    ) {
      const unitAfter = UNITS[nextToken.text]
      if (unitAfter !== undefined) {
        return {
          value: ten + unitAfter,
          nextIndex: index + 3,
          isBareOne: false,
        }
      }
    }
    return { value: ten, nextIndex: index + 1, isBareOne: false }
  }

  return null
}

function consumeUnderThousandWords(
  text: string,
  tokens: readonly TextToken[],
  index: number,
): WordNumberMatch | null {
  const first = tokens[index]
  if (!first) return null

  if (first.text === 'cem') {
    const next = tokens[index + 1]
    if (next && next.text === 'e' && areAdjacent(text, first, next)) {
      const after = tokens[index + 2]
      if (
        after
        && areAdjacent(text, next, after)
        && consumeUnderHundredWords(text, tokens, index + 2)
      ) {
        return null
      }
    }
    return { value: 100, nextIndex: index + 1, isBareOne: false }
  }

  if (first.text === 'cento') {
    const connector = tokens[index + 1]
    const nextToken = tokens[index + 2]
    if (
      !connector
      || !nextToken
      || connector.text !== 'e'
      || !areAdjacent(text, first, connector)
      || !areAdjacent(text, connector, nextToken)
    ) {
      return null
    }
    const underHundred = consumeUnderHundredWords(text, tokens, index + 2)
    if (!underHundred) return null
    return {
      value: 100 + underHundred.value,
      nextIndex: underHundred.nextIndex,
      isBareOne: false,
    }
  }

  const hundred = HUNDREDS[first.text]
  if (hundred !== undefined) {
    const connector = tokens[index + 1]
    const nextToken = tokens[index + 2]
    if (
      connector
      && nextToken
      && connector.text === 'e'
      && areAdjacent(text, first, connector)
      && areAdjacent(text, connector, nextToken)
    ) {
      const underHundred = consumeUnderHundredWords(text, tokens, index + 2)
      if (underHundred) {
        return {
          value: hundred + underHundred.value,
          nextIndex: underHundred.nextIndex,
          isBareOne: false,
        }
      }
    }
    return { value: hundred, nextIndex: index + 1, isBareOne: false }
  }

  return consumeUnderHundredWords(text, tokens, index)
}

function consumeCardinalWords(
  text: string,
  tokens: readonly TextToken[],
  index: number,
): WordNumberMatch | null {
  const first = tokens[index]
  if (!first) return null

  let thousands = 0
  let afterMilIndex = -1
  let isBareOne = false

  if (first.text === 'mil') {
    thousands = 1
    afterMilIndex = index + 1
  } else {
    const head = consumeUnderThousandWords(text, tokens, index)
    if (!head) return null
    const maybeScale = tokens[head.nextIndex]
    if (maybeScale && areAdjacent(text, tokens[head.nextIndex - 1], maybeScale)) {
      if (LARGE_SCALE_WORDS.has(maybeScale.text)) return null
      if (maybeScale.text === 'mil') {
        thousands = head.value
        afterMilIndex = head.nextIndex + 1
      }
    }
    if (afterMilIndex === -1) {
      return head
    }
    isBareOne = false
  }

  const scaleAfterMil = tokens[afterMilIndex]
  if (
    scaleAfterMil
    && areAdjacent(text, tokens[afterMilIndex - 1], scaleAfterMil)
    && LARGE_SCALE_WORDS.has(scaleAfterMil.text)
  ) {
    return null
  }

  let total = thousands * 1000
  const afterMil = tokens[afterMilIndex]
  if (afterMil && areAdjacent(text, tokens[afterMilIndex - 1], afterMil)) {
    if (afterMil.text === 'e') {
      const nextToken = tokens[afterMilIndex + 1]
      if (nextToken && areAdjacent(text, afterMil, nextToken)) {
        const tail = consumeUnderThousandWords(text, tokens, afterMilIndex + 1)
        const tokenAfterTail = tail ? tokens[tail.nextIndex] : undefined
        const followedByCentavos = Boolean(
          tail
          && tokenAfterTail
          && areAdjacent(text, tokens[tail.nextIndex - 1], tokenAfterTail)
          && CENTAVO_WORDS.has(tokenAfterTail.text),
        )
        if (tail && !followedByCentavos) {
          total += tail.value
          return total <= MAX_SPOKEN_REAIS
            ? { value: total, nextIndex: tail.nextIndex, isBareOne }
            : null
        }
      }
    } else {
      const tail = consumeUnderThousandWords(text, tokens, afterMilIndex)
      if (tail) {
        total += tail.value
        return total <= MAX_SPOKEN_REAIS
          ? { value: total, nextIndex: tail.nextIndex, isBareOne }
          : null
      }
    }
  }

  return total <= MAX_SPOKEN_REAIS
    ? { value: total, nextIndex: afterMilIndex, isBareOne }
    : null
}

function consumeCentavosValue(
  text: string,
  tokens: readonly TextToken[],
  index: number,
): { value: number; nextIndex: number; isDigits: boolean } | null {
  const token = tokens[index]
  if (!token) return null

  if (/^\d{1,2}$/.test(token.text)) {
    const digitValue = parsePlainDigitInteger(token.text)
    if (digitValue !== null && digitValue >= 1 && digitValue <= 99) {
      return { value: digitValue, nextIndex: index + 1, isDigits: true }
    }
  }

  const wordValue = consumeUnderHundredWords(text, tokens, index)
  if (wordValue && wordValue.value >= 1 && wordValue.value <= 99) {
    return { value: wordValue.value, nextIndex: wordValue.nextIndex, isDigits: false }
  }

  return null
}

function consumeMonetaryExpressionAt(
  text: string,
  tokens: readonly TextToken[],
  index: number,
): MonetaryMatch | null {
  let cursor = index
  let hasRPrefix = false

  if (tokens[cursor]?.text === 'r$') {
    const next = tokens[cursor + 1]
    if (!next || !areAdjacent(text, tokens[cursor], next)) return null
    hasRPrefix = true
    cursor += 1
  }

  const startToken = tokens[cursor]
  if (!startToken) return null

  const wordHead = consumeCardinalWords(text, tokens, cursor)
  const digitHead = wordHead ? null : parsePlainDigitInteger(startToken.text)

  if (!wordHead && digitHead === null) return null

  const headValue = wordHead ? wordHead.value : digitHead!
  const afterHeadIndex = wordHead ? wordHead.nextIndex : cursor + 1
  const lastHeadToken = tokens[afterHeadIndex - 1]
  const isWordHead = Boolean(wordHead)
  const isBareOne = Boolean(wordHead?.isBareOne)

  const unitToken = tokens[afterHeadIndex]
  const hasAdjacentUnit = Boolean(
    unitToken && areAdjacent(text, lastHeadToken, unitToken),
  )

  // Case 1: "<N> centavo(s)"
  if (hasAdjacentUnit && CENTAVO_WORDS.has(unitToken!.text)) {
    if (headValue < 1 || headValue > 99) return null
    const cents = centsFromParts(0, headValue)
    return cents === null
      ? null
      : {
          cents,
          nextIndex: afterHeadIndex + 1,
          hasCurrencyMarker: true,
          usesWordsOrCompound: true,
          isBareOne: false,
          isImplicitColloquialCents: false,
        }
  }

  // Case 2: "<N> real/reais [e <C> [centavo(s)]]"
  if (hasAdjacentUnit && REAL_WORDS.has(unitToken!.text)) {
    let nextIndex = afterHeadIndex + 1
    let centavos = 0

    const connector = tokens[nextIndex]
    const centStart = tokens[nextIndex + 1]
    if (
      connector
      && centStart
      && connector.text === 'e'
      && areAdjacent(text, unitToken!, connector)
      && areAdjacent(text, connector, centStart)
    ) {
      const centMatch = consumeCentavosValue(text, tokens, nextIndex + 1)
      if (centMatch) {
        const afterCent = tokens[centMatch.nextIndex]
        const centLast = tokens[centMatch.nextIndex - 1]
        const adjacentAfterCent = Boolean(afterCent && areAdjacent(text, centLast, afterCent))

        // Avoid merging "20 reais e 30 reais" into 20.30
        const followedByReais = adjacentAfterCent && REAL_WORDS.has(afterCent!.text)
        const followedByMil = adjacentAfterCent && afterCent!.text === 'mil'
        if (!followedByReais && !followedByMil) {
          centavos = centMatch.value
          nextIndex = centMatch.nextIndex
          if (adjacentAfterCent && CENTAVO_WORDS.has(afterCent!.text)) {
            nextIndex += 1
          }
        }
      }
    }

    const cents = centsFromParts(headValue, centavos)
    return cents === null
      ? null
      : {
          cents,
          nextIndex,
          hasCurrencyMarker: true,
          usesWordsOrCompound: isWordHead || centavos > 0,
          isBareOne: false,
          isImplicitColloquialCents: false,
        }
  }

  // Case 3: colloquial "<reais 1..999> e <centavos 1..99> [centavos]" without "reais"
  if (
    headValue >= 1
    && headValue <= 999
    && !(isWordHead && headValue >= 100 && headValue % 100 === 0)
    && hasAdjacentUnit
    && unitToken!.text === 'e'
  ) {
    const centStart = tokens[afterHeadIndex + 1]
    if (centStart && areAdjacent(text, unitToken!, centStart)) {
      const centMatch = consumeCentavosValue(text, tokens, afterHeadIndex + 1)
      if (centMatch) {
        const afterCent = tokens[centMatch.nextIndex]
        const centLast = tokens[centMatch.nextIndex - 1]
        const adjacentAfterCent = Boolean(afterCent && areAdjacent(text, centLast, afterCent))
        const hasCentavosWord = adjacentAfterCent && CENTAVO_WORDS.has(afterCent!.text)
        const followedByReaisOrMil =
          adjacentAfterCent && (REAL_WORDS.has(afterCent!.text) || afterCent!.text === 'mil')
        const isAmbiguousWordTenUnit =
          isWordHead && TENS[lastHeadToken.text] !== undefined && !hasCentavosWord && centMatch.value < 10
        const allowsSmallCents =
          hasCentavosWord || centMatch.value >= 10 || centMatch.isDigits || !isWordHead

        if (!followedByReaisOrMil && !isAmbiguousWordTenUnit && allowsSmallCents) {
          const cents = centsFromParts(headValue, centMatch.value)
          if (cents !== null) {
            return {
              cents,
              nextIndex: centMatch.nextIndex + (hasCentavosWord ? 1 : 0),
              hasCurrencyMarker: hasRPrefix || hasCentavosWord,
              usesWordsOrCompound: true,
              isBareOne: false,
              isImplicitColloquialCents: !hasCentavosWord,
            }
          }
        }
      }
    }
  }

  // Case 4: plain cardinal ("trinta e cinco", "mil e duzentos", "cento e vinte")
  const cents = centsFromParts(headValue, 0)
  return cents === null
    ? null
    : {
        cents,
        nextIndex: afterHeadIndex,
        hasCurrencyMarker: hasRPrefix,
        usesWordsOrCompound: isWordHead,
        isBareOne,
        isImplicitColloquialCents: false,
      }
}

/**
 * Pure Portuguese spoken/mixed monetary converter.
 * Rejects values above 999,999 and non-monetary phrases, converting strictly via toCents.
 */
export function parseSpokenAmount(input: string): MoneyCents | null {
  const tokens = tokenize(input)
  if (tokens.length === 0) return null
  if (tokens.some((token) => LARGE_SCALE_WORDS.has(token.text))) return null

  const match = consumeMonetaryExpressionAt(input, tokens, 0)
  if (!match || match.nextIndex !== tokens.length) return null
  return match.cents
}

/**
 * Finds spoken or compound monetary spans inside a sentence while ignoring bare
 * indefinite articles ("um fone") and leaving plain digit-only tokens to the digit parser.
 */
export function extractSpokenAmountSpans(text: string): SpokenAmountSpan[] {
  const tokens = tokenize(text)
  const spans: SpokenAmountSpan[] = []

  let index = 0
  while (index < tokens.length) {
    const match = consumeMonetaryExpressionAt(text, tokens, index)
    if (!match) {
      index += 1
      continue
    }

    if (!match.usesWordsOrCompound || match.isBareOne) {
      index += 1
      continue
    }

    const start = tokens[index].start
    const end = tokens[match.nextIndex - 1].end
    spans.push({
      start,
      end,
      raw: text.slice(start, end),
      cents: match.cents,
      hasCurrencyMarker: match.hasCurrencyMarker,
      isImplicitColloquialCents: match.isImplicitColloquialCents,
    })
    index = match.nextIndex
  }

  return spans
}
