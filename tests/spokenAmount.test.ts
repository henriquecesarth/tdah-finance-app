import assert from 'node:assert/strict'
import test from 'node:test'

import { parseSpokenAmount } from '../src/domain/spokenAmount.ts'
import { resolveTranscriptAmount } from '../src/domain/transactionInterpretation.ts'
import { createParseTransactionHandler } from '../supabase/functions/parse-transaction/handler.ts'

async function invokeParse(text: string, amount: number, category: 'survival' | 'free' | 'extra_income' = 'survival') {
  const handler = createParseTransactionHandler({
    getApiKey: () => 'test-only-key',
    fetchGroq: (async () => Response.json({
      choices: [{
        message: {
          content: JSON.stringify({
            intent: 'log_transaction',
            type: category === 'extra_income' ? 'income' : 'expense',
            amount,
            description: 'Teste',
            category,
            is_impulse: false,
          }),
        },
      }],
    })) as typeof fetch,
  })

  const response = await handler(new Request('http://local/parse-transaction', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  }))

  return {
    status: response.status,
    body: await response.json() as Record<string, unknown>,
  }
}

test('converte valores falados por extenso e mistos para centavos em bigint', async (t) => {
  const validCases: Array<[string, bigint]> = [
    ['trinta reais', 3_000n],
    ['trinta e cinco', 3_500n],
    ['dois e cinquenta', 250n],
    ['35 reais e 50 centavos', 3_550n],
    ['cinquenta centavos', 50n],
    ['mil e duzentos', 120_000n],
    ['dois mil e quinhentos', 250_000n],
    ['cento e vinte', 12_000n],
    ['um real', 100n],
    ['novecentos e noventa e nove mil novecentos e noventa e nove', 99_999_900n],
  ]

  for (const [input, expected] of validCases) {
    await t.test(`"${input}" -> ${expected}`, () => {
      assert.equal(parseSpokenAmount(input), expected)
    })
  }
})

test('rejeita expressões não monetárias e valores acima de 999.999', async (t) => {
  const invalidCases = [
    'meia dúzia',
    'um milhão',
    'dois milhões de reais',
    '1.000.000 reais',
    'cento',
    'zero reais',
    '',
  ]

  for (const input of invalidCases) {
    await t.test(`"${input}" -> null`, () => {
      assert.equal(parseSpokenAmount(input), null)
    })
  }
})

test('escolhe o valor monetário correto e ignora quantidades, horas, datas e medidas', () => {
  assert.equal(resolveTranscriptAmount('2 cafés por 18 reais'), 1_800n)
  assert.equal(resolveTranscriptAmount('gastei 30 no mercado às 19.30'), 3_000n)
  assert.equal(resolveTranscriptAmount('No dia 15 gastei 40 reais no mercado'), 4_000n)
  assert.equal(resolveTranscriptAmount('Comprei 1.5 litro de leite por 12 reais no mercado'), 1_200n)
  assert.equal(resolveTranscriptAmount('Gastei 35 reais e 50 centavos no mercado'), 3_550n)
  assert.equal(resolveTranscriptAmount('Comprei um fone por 180 reais'), 18_000n)
})

test('pede confirmação quando há divisão, múltiplos valores ou artigo indefinido sem preço', () => {
  assert.equal(resolveTranscriptAmount('dividi 100 reais em 4'), null)
  assert.equal(resolveTranscriptAmount('Gastei 20 reais e 30 reais no mercado'), null)
  assert.equal(resolveTranscriptAmount('Comprei um fone'), null)
})

test('fluxo completo aceita extenso e desambiguação e rejeita divisão via handler', async () => {
  const spoken = await invokeParse('Gastei trinta e cinco reais no mercado', 35)
  assert.equal(spoken.status, 200)
  assert.equal(spoken.body.amount, 35)

  const colloquial = await invokeParse('Paguei dois e cinquenta no mercado', 2.5)
  assert.equal(colloquial.status, 200)
  assert.equal(colloquial.body.amount, 2.5)

  const thousandSpoken = await invokeParse('Recebi mil e duzentos de um bico', 1200, 'extra_income')
  assert.equal(thousandSpoken.status, 200)
  assert.equal(thousandSpoken.body.amount, 1200)

  const quantityAndPrice = await invokeParse('Comprei 2 cafés por 18 reais no mercado', 18)
  assert.equal(quantityAndPrice.status, 200)
  assert.equal(quantityAndPrice.body.amount, 18)

  const withTime = await invokeParse('gastei 30 no mercado às 19.30', 30)
  assert.equal(withTime.status, 200)
  assert.equal(withTime.body.amount, 30)

  const splitPurchase = await invokeParse('dividi 100 reais em 4 no mercado', 25)
  assert.equal(splitPurchase.status, 422)
  const error = splitPurchase.body.error as { code: string; fields: string[] }
  assert.equal(error.code, 'confirmation_required')
  assert.deepEqual(error.fields, ['amount'])
})

test('converte centavos coloquiais em dígitos e mistos em parseSpokenAmount', async (t) => {
  const validCases: Array<[string, bigint]> = [
    ['1 e 99', 199n],
    ['sete e 50', 750n],
    ['7 e cinquenta', 750n],
    ['7 e 50', 750n],
    ['35 e 90', 3_590n],
    ['12 e 5', 1_205n],
  ]

  for (const [input, expected] of validCases) {
    await t.test(`"${input}" -> ${expected}`, () => {
      assert.equal(parseSpokenAmount(input), expected)
    })
  }

  for (const invalid of ['12 e 100', 'vinte e 5']) {
    await t.test(`"${invalid}" -> null`, () => {
      assert.equal(parseSpokenAmount(invalid), null)
    })
  }
})

test('resolve valores mistos/dígitos em frases com marcador financeiro e rejeita ambíguos', () => {
  assert.equal(resolveTranscriptAmount('paguei 7 e 50 no café'), 750n)
  assert.equal(resolveTranscriptAmount('35 e 90 no almoço'), 3_590n)
  assert.equal(resolveTranscriptAmount('gastei 12 e 5 no pão'), 1_205n)
  assert.equal(resolveTranscriptAmount('1 e 99'), 199n)
  assert.equal(resolveTranscriptAmount('sete e 50'), 750n)
  assert.equal(resolveTranscriptAmount('7 e cinquenta'), 750n)

  assert.equal(resolveTranscriptAmount('comprei 2 e 3 coisas'), null)
  assert.equal(resolveTranscriptAmount('gastei 30 reais e 2 reais de gorjeta'), null)
  assert.equal(resolveTranscriptAmount('gastei 12 e 100 no mercado'), null)
  assert.equal(resolveTranscriptAmount('sala 7 e 50 do bloco'), null)
})

test('fluxo completo aceita centavos mistos/dígitos e pede confirmação em ambíguos', async () => {
  const cafe = await invokeParse('paguei 7 e 50 no café', 7.5)
  assert.equal(cafe.status, 200)
  assert.equal(cafe.body.amount, 7.5)

  const lunch = await invokeParse('paguei 35 e 90 no almoço', 35.9)
  assert.equal(lunch.status, 200)
  assert.equal(lunch.body.amount, 35.9)

  const lunchWithoutVerb = await invokeParse('35 e 90 no almoço', 35.9)
  assert.equal(lunchWithoutVerb.status, 422)
  const lunchWithoutVerbError = lunchWithoutVerb.body.error as { code: string; fields: string[] }
  assert.equal(lunchWithoutVerbError.code, 'confirmation_required')
  assert.equal(lunchWithoutVerbError.fields.includes('amount'), false)
  assert.deepEqual(lunchWithoutVerbError.fields, ['intent'])

  const bread = await invokeParse('gastei 12 e 5 no pão', 12.05)
  assert.equal(bread.status, 200)
  assert.equal(bread.body.amount, 12.05)

  const countable = await invokeParse('comprei 2 e 3 coisas', 2.03)
  assert.equal(countable.status, 422)
  const countableError = countable.body.error as { code: string; fields: string[] }
  assert.equal(countableError.code, 'confirmation_required')
  assert.deepEqual(countableError.fields, ['amount'])

  const twoExplicit = await invokeParse('gastei 30 reais e 2 reais de gorjeta', 32)
  assert.equal(twoExplicit.status, 422)
  const twoExplicitError = twoExplicit.body.error as { code: string; fields: string[] }
  assert.equal(twoExplicitError.code, 'confirmation_required')
  assert.deepEqual(twoExplicitError.fields, ['amount'])
})
