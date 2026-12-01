import assert from 'node:assert/strict'
import test from 'node:test'

import { TransactionInterpretationError } from '../src/domain/transactionInterpretation.ts'
import {
  buildParsedTransactionFromCompletion,
  buildVoiceCompletionPlan,
  canDismissVoiceModalOnBackdrop,
  canDismissVoiceModalOnEscape,
  formatConfirmationMessage,
  getTransactionSaveErrorMessage,
  getVoiceConfirmationCopy,
  resolveVisibleCompletionFields,
} from '../src/domain/voiceConfirmation.ts'
import { AIServiceError } from '../src/services/aiEdgeClient.ts'

test('formatConfirmationMessage monta perguntas controladas por campo', () => {
  assert.equal(
    formatConfirmationMessage(['amount']),
    'Não entendi o valor. Quanto foi?',
  )
  assert.equal(
    formatConfirmationMessage(['intent']),
    'Foi um gasto, uma entrada ou você quer saber se pode comprar?',
  )
  assert.equal(
    formatConfirmationMessage(['context']),
    'Em qual pote isso entra?',
  )
  assert.equal(
    formatConfirmationMessage(['context', 'amount']),
    'Não entendi o valor. Quanto foi? Em qual pote isso entra?',
  )
  assert.equal(
    formatConfirmationMessage([]),
    'Preciso que você confirme os dados antes de continuar.',
  )
})

test('buildVoiceCompletionPlan preserva transcrição e pede apenas os campos que faltam', () => {
  const missingAmount = buildVoiceCompletionPlan(
    'Paguei o mercado',
    new TransactionInterpretationError(
      'Não entendi o valor. Quanto foi?',
      'confirmation_required',
      ['amount'],
    ),
  )
  assert.equal(missingAmount.transcript, 'Paguei o mercado')
  assert.equal(missingAmount.inferredAmount, null)
  assert.equal(missingAmount.inferredOperation, 'expense')
  assert.equal(missingAmount.inferredCategory, 'survival')
  assert.deepEqual(
    resolveVisibleCompletionFields(missingAmount, missingAmount.inferredOperation),
    { showAmount: true, showOperation: false, showCategory: false },
  )

  const missingContext = buildVoiceCompletionPlan(
    'Gastei 45 reais com comida',
    new TransactionInterpretationError(
      'Em qual pote isso entra?',
      'confirmation_required',
      ['context'],
    ),
  )
  assert.equal(missingContext.inferredAmount, 45)
  assert.equal(missingContext.inferredOperation, 'expense')
  assert.equal(missingContext.inferredCategory, null)
  assert.deepEqual(
    resolveVisibleCompletionFields(missingContext, missingContext.inferredOperation),
    { showAmount: false, showOperation: false, showCategory: true },
  )

  const missingIntent = buildVoiceCompletionPlan(
    '50 reais',
    new TransactionInterpretationError(
      'Foi um gasto, uma entrada ou você quer saber se pode comprar?',
      'confirmation_required',
      ['intent'],
    ),
  )
  assert.equal(missingIntent.inferredAmount, 50)
  assert.equal(missingIntent.inferredOperation, null)
  assert.deepEqual(resolveVisibleCompletionFields(missingIntent, null), {
    showAmount: false,
    showOperation: true,
    showCategory: false,
  })
  assert.deepEqual(resolveVisibleCompletionFields(missingIntent, 'expense'), {
    showAmount: false,
    showOperation: true,
    showCategory: true,
  })
  assert.deepEqual(resolveVisibleCompletionFields(missingIntent, 'income'), {
    showAmount: false,
    showOperation: true,
    showCategory: false,
  })

  const demoFallback = buildVoiceCompletionPlan(
    'Gastei 35 reais na padaria',
    new AIServiceError('Modo demo', 'edge_function_not_configured'),
  )
  assert.equal(demoFallback.reason, 'service_unavailable')
  assert.equal(demoFallback.inferredAmount, 35)
  assert.equal(demoFallback.inferredOperation, 'expense')
  assert.equal(demoFallback.inferredCategory, 'free')
  assert.deepEqual(
    resolveVisibleCompletionFields(demoFallback, demoFallback.inferredOperation),
    { showAmount: false, showOperation: false, showCategory: false },
  )

  const networkFallback = buildVoiceCompletionPlan(
    'Gastei 35 reais na padaria',
    new AIServiceError('Offline/Erro', 'edge_function_unavailable'),
  )
  assert.equal(networkFallback.reason, 'service_unavailable')
  assert.equal(networkFallback.inferredAmount, 35)
  assert.equal(networkFallback.inferredOperation, 'expense')
  assert.equal(networkFallback.inferredCategory, 'free')

  const rateLimitedPlan = buildVoiceCompletionPlan(
    'Paguei o mercado',
    new AIServiceError('qualquer', 'rate_limited'),
  )
  assert.equal(rateLimitedPlan.reason, 'service_unavailable')
  assert.equal(
    rateLimitedPlan.message,
    'Muitos registros seguidos. Espere um minuto ou complete os campos abaixo.',
  )
  assert.equal(rateLimitedPlan.inferredAmount, null)
  assert.equal(rateLimitedPlan.inferredOperation, 'expense')
  assert.equal(rateLimitedPlan.inferredCategory, 'survival')
  assert.deepEqual(
    resolveVisibleCompletionFields(rateLimitedPlan, rateLimitedPlan.inferredOperation),
    { showAmount: true, showOperation: false, showCategory: false },
  )
  const completedFromRateLimit = buildParsedTransactionFromCompletion({
    transcript: 'Paguei o mercado',
    amountInput: '42,50',
    plan: rateLimitedPlan,
    selectedOperation: rateLimitedPlan.inferredOperation,
    selectedCategory: 'survival',
    idempotencyKey: 'key-rate-limit',
  })
  assert.deepEqual(completedFromRateLimit, {
    ok: true,
    transaction: {
      intent: 'log_transaction',
      type: 'expense',
      amount: 42.5,
      description: 'Paguei o mercado',
      category: 'survival',
      is_impulse: false,
      idempotencyKey: 'key-rate-limit',
    },
  })
})

test('buildParsedTransactionFromCompletion valida via domínio em centavos sem float solto', () => {
  const plan = buildVoiceCompletionPlan(
    'Paguei o mercado',
    new TransactionInterpretationError('Não entendi o valor. Quanto foi?', 'confirmation_required', ['amount']),
  )

  const expenseResult = buildParsedTransactionFromCompletion({
    transcript: 'Paguei o mercado',
    amountInput: '35,50',
    plan,
    selectedOperation: 'expense',
    selectedCategory: 'survival',
    idempotencyKey: 'key-123',
  })
  assert.deepEqual(expenseResult, {
    ok: true,
    transaction: {
      intent: 'log_transaction',
      type: 'expense',
      amount: 35.5,
      description: 'Paguei o mercado',
      category: 'survival',
      is_impulse: false,
      idempotencyKey: 'key-123',
    },
  })

  const incomeResult = buildParsedTransactionFromCompletion({
    transcript: 'Freela de design',
    amountInput: '400',
    plan,
    selectedOperation: 'income',
    selectedCategory: 'free',
    idempotencyKey: 'key-456',
  })
  assert.deepEqual(incomeResult, {
    ok: true,
    transaction: {
      intent: 'log_transaction',
      type: 'income',
      amount: 400,
      description: 'Freela de design',
      category: 'extra_income',
      is_impulse: false,
      idempotencyKey: 'key-456',
    },
  })

  const quarantineResult = buildParsedTransactionFromCompletion({
    transcript: 'Fone bluetooth',
    amountInput: '200',
    plan,
    selectedOperation: 'quarantine',
    selectedCategory: 'free',
    idempotencyKey: 'key-789',
  })
  assert.deepEqual(quarantineResult, {
    ok: true,
    transaction: {
      intent: 'impulse_quarantine',
      type: 'expense',
      amount: 200,
      description: 'Fone bluetooth',
      category: 'free',
      is_impulse: true,
      idempotencyKey: 'key-789',
    },
  })

  const decisionResult = buildParsedTransactionFromCompletion({
    transcript: 'Tênis novo',
    amountInput: '300',
    plan,
    selectedOperation: 'decision',
    selectedCategory: 'free',
    idempotencyKey: 'key-dec',
  })
  assert.deepEqual(decisionResult, {
    ok: true,
    transaction: {
      intent: 'ask_purchase_decision',
      type: 'expense',
      amount: 300,
      description: 'Tênis novo',
      category: 'free',
      is_impulse: false,
      idempotencyKey: 'key-dec',
    },
  })

  const invalidAmount = buildParsedTransactionFromCompletion({
    transcript: 'Paguei o mercado',
    amountInput: '0',
    plan,
    selectedOperation: 'expense',
    selectedCategory: 'survival',
    idempotencyKey: 'key-err',
  })
  assert.equal(invalidAmount.ok, false)

  const planNoCategory = buildVoiceCompletionPlan(
    'Gastei 45 reais com comida',
    new TransactionInterpretationError('Em qual pote isso entra?', 'confirmation_required', ['context']),
  )
  const missingCategory = buildParsedTransactionFromCompletion({
    transcript: 'Gastei 45 reais com comida',
    amountInput: '45',
    plan: planNoCategory,
    selectedOperation: 'expense',
    selectedCategory: null,
    idempotencyKey: 'key-cat',
  })
  assert.equal(missingCategory.ok, false)
})

test('textos de confirmação/snackbar, bloqueio de undo e erro ao salvar', () => {
  const expenseCopy = getVoiceConfirmationCopy({
    intent: 'log_transaction',
    type: 'expense',
    category: 'survival',
    is_impulse: false,
  })
  assert.equal(expenseCopy.confirmLabel, 'Salvar gasto')
  assert.equal(expenseCopy.snackbarText, '✅ Gasto registrado!')

  const incomeCopy = getVoiceConfirmationCopy({
    intent: 'log_transaction',
    type: 'income',
    category: 'extra_income',
    is_impulse: false,
  })
  assert.equal(incomeCopy.heading, 'Confirmar entrada')
  assert.equal(incomeCopy.confirmLabel, 'Salvar entrada')
  assert.equal(incomeCopy.snackbarText, '✅ Entrada registrada!')

  const quarantineCopy = getVoiceConfirmationCopy({
    intent: 'impulse_quarantine',
    type: 'expense',
    category: 'free',
    is_impulse: true,
  })
  assert.equal(quarantineCopy.heading, 'Confirmar quarentena')
  assert.equal(quarantineCopy.confirmLabel, 'Quarentena 48h')
  assert.equal(quarantineCopy.snackbarText, '🧺 Guardado na quarentena (48h)!')

  assert.equal(canDismissVoiceModalOnBackdrop('success'), false)
  assert.equal(canDismissVoiceModalOnEscape('success'), false)
  assert.equal(canDismissVoiceModalOnBackdrop('listening'), false)
  assert.equal(canDismissVoiceModalOnEscape('listening'), true)
  assert.equal(canDismissVoiceModalOnBackdrop('confirming'), true)
  assert.equal(canDismissVoiceModalOnEscape('completing'), true)

  assert.equal(getTransactionSaveErrorMessage({ success: true }), null)
  assert.equal(
    getTransactionSaveErrorMessage({ success: false, error: 'Entre novamente para guardar.' }),
    'Entre novamente para guardar.',
  )
  assert.equal(
    getTransactionSaveErrorMessage({ success: false }),
    'Não foi possível salvar este registro agora. Tente novamente.',
  )
})
