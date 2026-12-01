import assert from 'node:assert/strict'
import test from 'node:test'

import type { VoiceCaptureOutcome } from '../src/domain/voiceCapture.ts'
import { isVoiceDebugEnabled } from '../src/services/structuredLogger.ts'
import {
  createVoiceSessionController,
  type SpeechRecognitionErrorEventLike,
  type SpeechRecognitionEventLike,
  type SpeechRecognitionLike,
  type TimerScheduler,
} from '../src/services/voiceSessionController.ts'

class FakeSpeechRecognition implements SpeechRecognitionLike {
  lang = ''
  continuous = false
  interimResults = false
  maxAlternatives = 1

  onstart: ((ev?: unknown) => void) | null = null
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null = null
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null = null
  onend: ((ev?: unknown) => void) | null = null

  startCalls = 0
  stopCalls = 0
  abortCalls = 0
  throwOnStart = false

  start(): void {
    this.startCalls += 1
    if (this.throwOnStart) {
      throw new Error('start-failed')
    }
  }

  stop(): void {
    this.stopCalls += 1
  }

  abort(): void {
    this.abortCalls += 1
  }

  emitStart(): void {
    this.onstart?.({})
  }

  emitResult(chunks: Array<{ transcript: string; isFinal: boolean }>): void {
    const results = chunks.map((chunk) => {
      const alt = { transcript: chunk.transcript, confidence: 0.9 }
      return {
        isFinal: chunk.isFinal,
        length: 1,
        0: alt,
        item: () => alt,
      }
    })
    this.onresult?.({
      resultIndex: 0,
      results: Object.assign(results, {
        item: (idx: number) => results[idx],
      }),
    })
  }

  emitError(error: string, message = ''): void {
    this.onerror?.({ error, message })
  }

  emitEnd(): void {
    this.onend?.({})
  }
}

class FakeTimerScheduler implements TimerScheduler {
  private currentMs = 0
  private nextId = 1
  private tasks = new Map<number, { fireAt: number; callback: () => void }>()

  nowMs = (): number => this.currentMs

  setTimer = (callback: () => void, ms: number): ReturnType<typeof setTimeout> => {
    const id = this.nextId++
    this.tasks.set(id, { fireAt: this.currentMs + ms, callback })
    return id as unknown as ReturnType<typeof setTimeout>
  }

  clearTimer = (handle: ReturnType<typeof setTimeout>): void => {
    this.tasks.delete(handle as unknown as number)
  }

  advanceBy(ms: number): void {
    const target = this.currentMs + ms
    while (true) {
      let earliestId: number | null = null
      let earliestFireAt = Infinity
      for (const [id, task] of this.tasks.entries()) {
        if (task.fireAt <= target && task.fireAt < earliestFireAt) {
          earliestId = id
          earliestFireAt = task.fireAt
        }
      }
      if (earliestId === null) break
      const task = this.tasks.get(earliestId)!
      this.tasks.delete(earliestId)
      this.currentMs = task.fireAt
      task.callback()
    }
    this.currentMs = target
  }

  activeCount(): number {
    return this.tasks.size
  }
}

function setupController(options: { debug?: boolean; supported?: boolean } = {}) {
  const instances: FakeSpeechRecognition[] = []
  const scheduler = new FakeTimerScheduler()
  const outcomes: VoiceCaptureOutcome[] = []

  const controller = createVoiceSessionController({
    isSupported: () => options.supported ?? true,
    createRecognition: () => {
      const rec = new FakeSpeechRecognition()
      instances.push(rec)
      return rec
    },
    scheduler,
    debugEnabled: () => options.debug ?? false,
    onCaptureEnd: (outcome) => {
      outcomes.push(outcome)
    },
  })

  return { controller, instances, scheduler, outcomes }
}

test('stop() antes de onstart finaliza imediatamente e ignora eventos atrasados da sessão', () => {
  const { controller, instances, scheduler, outcomes } = setupController()

  controller.start()
  assert.equal(instances.length, 1)
  const rec = instances[0]
  assert.equal(rec.startCalls, 1)
  assert.equal(controller.getSnapshot().isListening, true)

  const outcome = controller.stop()
  assert.deepEqual(outcome, {
    action: 'show_error',
    message: 'Não consegui ouvir nada. Tente falar novamente ou digite o gasto.',
  })
  assert.equal(outcomes.length, 1)
  assert.deepEqual(outcomes[0], outcome)
  assert.equal(rec.stopCalls, 1)
  assert.equal(rec.abortCalls, 1)
  assert.equal(scheduler.activeCount(), 0)
  assert.equal(controller.getSnapshot().isListening, false)

  // Late events from the aborted native session must be ignored
  rec.emitStart()
  rec.emitResult([{ transcript: 'eco atrasado', isFinal: true }])
  rec.emitEnd()
  scheduler.advanceBy(10_000)

  assert.equal(outcomes.length, 1)
  assert.equal(controller.getSnapshot().isListening, false)
})

test('stop() em silêncio após onstart sai de listening sem esperar onend', () => {
  const { controller, instances, scheduler, outcomes } = setupController()

  controller.start()
  const rec = instances[0]
  rec.emitStart()
  assert.equal(controller.getSnapshot().isListening, true)

  scheduler.advanceBy(2_000)
  const outcome = controller.stop()

  assert.deepEqual(outcome, {
    action: 'show_error',
    message: 'Não consegui ouvir nada. Tente falar novamente ou digite o gasto.',
  })
  assert.equal(outcomes.length, 1)
  assert.equal(rec.stopCalls, 1)
  assert.equal(rec.abortCalls, 1)
  assert.equal(scheduler.activeCount(), 0)
  assert.equal(controller.getSnapshot().isListening, false)

  scheduler.advanceBy(10_000)
  assert.equal(outcomes.length, 1)
})

test('motor que nunca dispara onend encerra no stop() imediato e no watchdog automático de 5s', () => {
  // Subcaso A: parada manual com motor travado
  const manual = setupController()
  manual.controller.start()
  manual.instances[0].emitStart()
  const manualOutcome = manual.controller.stop()
  assert.equal(manualOutcome?.action, 'show_error')
  assert.equal(manual.outcomes.length, 1)
  assert.equal(manual.controller.getSnapshot().isListening, false)

  // Subcaso B: silêncio inicial de 5s + watchdog de 800ms sem onend
  const auto = setupController()
  auto.controller.start()
  auto.instances[0].emitStart()

  auto.scheduler.advanceBy(5_000)
  assert.equal(auto.instances[0].stopCalls, 1)
  assert.equal(auto.outcomes.length, 0)

  auto.scheduler.advanceBy(800)
  assert.equal(auto.instances[0].abortCalls, 1)
  assert.equal(auto.outcomes.length, 1)
  assert.deepEqual(auto.outcomes[0], {
    action: 'show_error',
    message: 'Nenhum som detectado. Que tal tentar de novo?',
  })
  assert.equal(auto.controller.getSnapshot().isListening, false)
})

test('toque duplo ou repetido em stop() é idempotente e não reinicia timers nem gravação', () => {
  const { controller, instances, scheduler, outcomes } = setupController()

  controller.start()
  const rec = instances[0]
  rec.emitStart()
  rec.emitResult([{ transcript: 'Café 12 reais', isFinal: false }])

  const first = controller.stop()
  const second = controller.stop()
  const third = controller.stop()

  assert.deepEqual(first, {
    action: 'process_transcript',
    transcript: 'Café 12 reais',
  })
  assert.equal(second, null)
  assert.equal(third, null)
  assert.equal(outcomes.length, 1)
  assert.equal(instances.length, 1)
  assert.equal(rec.startCalls, 1)
  assert.equal(scheduler.activeCount(), 0)
  assert.equal(controller.getSnapshot().isListening, false)
})

test('stop() com texto parcial mescla final + interim e ignora aborted/onend posteriores', () => {
  const { controller, instances, outcomes } = setupController()

  controller.start()
  const rec = instances[0]
  rec.emitStart()
  rec.emitResult([
    { transcript: 'Almoço', isFinal: true },
    { transcript: '35 reais', isFinal: false },
  ])

  const outcome = controller.stop()
  assert.deepEqual(outcome, {
    action: 'process_transcript',
    transcript: 'Almoço 35 reais',
  })
  assert.equal(controller.getSnapshot().transcript, 'Almoço 35 reais')
  assert.equal(controller.getSnapshot().interimTranscript, '')

  rec.emitError('aborted')
  rec.emitEnd()
  assert.equal(outcomes.length, 1)
})

test('stop() sem sessão ativa retorna show_error seguro e dispose() permite reiniciar em StrictMode', () => {
  const { controller, outcomes } = setupController()

  const idleOutcome = controller.stop()
  assert.deepEqual(idleOutcome, {
    action: 'show_error',
    message: 'Não consegui ouvir nada. Tente falar novamente ou digite o gasto.',
  })
  assert.equal(outcomes.length, 1)
  assert.equal(controller.stop(), null)

  // Simula unmount/remount do React 19 StrictMode
  controller.dispose()
  controller.start()
  const afterDisposeOutcome = controller.stop()
  assert.equal(afterDisposeOutcome?.action, 'show_error')
  assert.equal(outcomes.length, 2)
})

test('logs estruturados respeitam dev/?debugVoice=1 e allow-list sem vazar transcrição', () => {
  assert.equal(isVoiceDebugEnabled({ isDev: false, search: '' }), false)
  assert.equal(isVoiceDebugEnabled({ isDev: true, search: '' }), true)
  assert.equal(isVoiceDebugEnabled({ isDev: false, search: '?debugVoice=1' }), true)
  assert.equal(isVoiceDebugEnabled({ isDev: false, search: '?foo=bar' }), false)

  const originalInfo = console.info
  const emitted: string[] = []
  console.info = (msg?: unknown) => {
    emitted.push(String(msg))
  }

  try {
    const enabled = setupController({ debug: true })
    enabled.controller.start()
    enabled.instances[0].emitStart()
    enabled.instances[0].emitResult([{ transcript: 'segredo 999 reais', isFinal: true }])
    enabled.controller.stop()

    assert.ok(emitted.length >= 3)
    const operations = emitted.map((line) => {
      const parsed = JSON.parse(line) as Record<string, unknown>
      assert.deepEqual(
        Object.keys(parsed).sort(),
        ['durationMs', 'errorCode', 'operation', 'requestId', 'result'].sort(),
      )
      assert.doesNotMatch(line, /segredo|999/i)
      return parsed.operation
    })
    assert.ok(operations.includes('voice.onstart'))
    assert.ok(operations.includes('voice.onresult'))
    assert.ok(operations.includes('voice.stop'))

    emitted.length = 0
    const disabled = setupController({ debug: false })
    disabled.controller.start()
    disabled.instances[0].emitStart()
    disabled.controller.stop()
    assert.equal(emitted.length, 0)
  } finally {
    console.info = originalInfo
  }
})
