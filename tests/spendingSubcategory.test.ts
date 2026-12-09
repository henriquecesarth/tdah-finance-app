import assert from 'node:assert/strict'
import test from 'node:test'

import {
  inferSpendingSubcategory,
  isSpendingSubcategory,
  SUBCATEGORY_META,
} from '../src/domain/spendingSubcategory.ts'

test('classifica gastos em português de forma determinística por descrição e pote', () => {
  assert.equal(
    inferSpendingSubcategory({ description: 'Compras no supermercado Assaí', category: 'survival' }),
    'groceries',
  )
  assert.equal(
    inferSpendingSubcategory({ description: 'Almoço iFood', category: 'free' }),
    'food_delivery',
  )
  assert.equal(
    inferSpendingSubcategory({ description: 'Uber para reunião', category: 'survival' }),
    'transport',
  )
  assert.equal(
    inferSpendingSubcategory({ description: 'Remédio na farmácia', category: 'survival' }),
    'health',
  )
  assert.equal(
    inferSpendingSubcategory({ description: 'Conta de luz', category: 'survival' }),
    'housing_bills',
  )
  assert.equal(
    inferSpendingSubcategory({ description: 'Cinema com amigos', category: 'free' }),
    'leisure',
  )
  assert.equal(
    inferSpendingSubcategory({ description: 'Freela design', category: 'extra_income', type: 'income' }),
    'extra_income',
  )
  assert.equal(
    inferSpendingSubcategory({ description: 'Aporte mensal', category: 'future' }),
    'savings',
  )
})

test('respeita subcategoria explícita válida e usa fallback seguro quando desconhecida', () => {
  assert.equal(
    inferSpendingSubcategory({
      description: 'Compra genérica',
      category: 'free',
      explicitSubcategory: 'education_work',
    }),
    'education_work',
  )
  assert.equal(
    inferSpendingSubcategory({
      description: 'Compra genérica',
      category: 'free',
      explicitSubcategory: 'invalida_xyz',
    }),
    'other',
  )
  assert.equal(isSpendingSubcategory('groceries'), true)
  assert.equal(isSpendingSubcategory('unknown'), false)
  assert.equal(SUBCATEGORY_META.groceries.emoji, '🛒')
})
