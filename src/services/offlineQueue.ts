import { createIdempotencyKey } from './idempotency.ts'
import {
  isSpendingSubcategory,
  type SpendingSubcategory,
} from '../domain/spendingSubcategory.ts'

export type OfflineFinancialCommandType =
  | 'log_transaction'
  | 'impulse_quarantine'

export type OfflineQueueState = 'pending' | 'syncing' | 'synced' | 'failed'
export type OfflineFailureKind = 'temporary' | 'validation'

export interface LogTransactionCommandPayload {
  readonly amount: number
  readonly description: string
  readonly category: 'survival' | 'future' | 'free' | 'extra_income'
  readonly type: 'expense' | 'income'
  readonly contribution_type: 'monthly_quota' | 'adhoc_deposit' | 'month_end_savings'
  readonly subcategory?: SpendingSubcategory
}

export interface ImpulseQuarantineCommandPayload {
  readonly amount: number
  readonly description: string
  readonly quarantine_hours: number
}

export type OfflineFinancialCommandPayload =
  | LogTransactionCommandPayload
  | ImpulseQuarantineCommandPayload

export interface OfflineQueueFailure {
  kind: OfflineFailureKind
  code?: string
  message: string
  retryExhausted: boolean
}

/**
 * A queued command is an immutable creation intent. Delivery metadata may
 * change, but userId, key, command type and payload must never be rewritten.
 */
export interface OfflineQueueEntry {
  readonly id: string
  readonly userId: string
  readonly idempotencyKey: string
  readonly commandType: OfflineFinancialCommandType
  readonly payload: OfflineFinancialCommandPayload
  state: OfflineQueueState
  attemptCount: number
  readonly createdAt: string
  updatedAt: string
  nextAttemptAt: number
  leaseOwner?: string
  leaseExpiresAt?: number
  failure?: OfflineQueueFailure
  result?: unknown
  syncedAt?: string
}

export interface EnqueueFinancialCommandInput {
  userId: string
  idempotencyKey?: string
  commandType: OfflineFinancialCommandType
  payload: OfflineFinancialCommandPayload
}

export interface ClaimOptions {
  ownerId: string
  now: number
  leaseDurationMs: number
  maxAttempts: number
}

export interface OfflineQueueStore {
  add(entry: OfflineQueueEntry): Promise<OfflineQueueEntry>
  get(id: string): Promise<OfflineQueueEntry | undefined>
  listForUser(userId: string): Promise<OfflineQueueEntry[]>
  claim(id: string, options: ClaimOptions): Promise<OfflineQueueEntry | undefined>
  markSynced(
    id: string,
    ownerId: string,
    result: unknown,
    now: number,
  ): Promise<OfflineQueueEntry | undefined>
  markFailed(
    id: string,
    ownerId: string,
    failure: OfflineQueueFailure,
    nextAttemptAt: number,
    now: number,
  ): Promise<OfflineQueueEntry | undefined>
  resetRetryableFailures(userId: string, now: number): Promise<number>
}

export interface OfflineQueueSummary {
  pending: number
  syncing: number
  synced: number
  failedTemporary: number
  failedValidation: number
  retryExhausted: number
  active: number
  nextRetryAt?: number
}

export interface OfflineQueueProcessResult {
  syncedCount: number
  temporaryFailureCount: number
  validationFailureCount: number
  skippedCount: number
}

export interface OfflineQueueOptions {
  keyFactory?: () => string
  ownerId?: string
  now?: () => number
  requestTimeoutMs?: number
  leaseDurationMs?: number
  maxAttempts?: number
  baseBackoffMs?: number
  maxBackoffMs?: number
}

export class OfflineCommandExecutionError extends Error {
  readonly kind: OfflineFailureKind
  readonly code?: string

  constructor(
    kind: OfflineFailureKind,
    message: string,
    code?: string,
  ) {
    super(message)
    this.name = 'OfflineCommandExecutionError'
    this.kind = kind
    this.code = code
  }
}

export class OfflineCommandConflictError extends Error {
  constructor() {
    super('A mesma chave já identifica outro comando financeiro.')
    this.name = 'OfflineCommandConflictError'
  }
}

const DEFAULT_REQUEST_TIMEOUT_MS = 12_000
const DEFAULT_LEASE_DURATION_MS = 30_000
const DEFAULT_MAX_ATTEMPTS = 5
const DEFAULT_BASE_BACKOFF_MS = 1_000
const DEFAULT_MAX_BACKOFF_MS = 60_000

function cloneValue<T>(value: T): T {
  if (value === undefined) return value
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value)) as T
}

function cleanDescription(value: string): string {
  return value.trim()
}

function normalizePayload(
  commandType: OfflineFinancialCommandType,
  payload: OfflineFinancialCommandPayload,
): OfflineFinancialCommandPayload {
  const amount = Number(payload.amount)
  const description = cleanDescription(payload.description)
  if (!Number.isFinite(amount) || amount <= 0 || !description) {
    throw new OfflineCommandExecutionError(
      'validation',
      'Confirme um valor positivo e uma descrição.',
      'invalid_payload',
    )
  }

  if (commandType === 'impulse_quarantine') {
    const quarantineHours = Number(
      (payload as ImpulseQuarantineCommandPayload).quarantine_hours,
    )
    if (!Number.isInteger(quarantineHours) || quarantineHours < 1 || quarantineHours > 720) {
      throw new OfflineCommandExecutionError(
        'validation',
        'Confirme o tempo de quarentena.',
        'invalid_quarantine_duration',
      )
    }

    // Explicit allow-list: audio blobs, transcripts and auth data cannot leak
    // into the durable command even if a caller passes extra properties.
    return {
      amount,
      description,
      quarantine_hours: quarantineHours,
    }
  }

  const transaction = payload as LogTransactionCommandPayload
  const categories = ['survival', 'future', 'free', 'extra_income'] as const
  const types = ['expense', 'income'] as const
  const contributionTypes = [
    'monthly_quota',
    'adhoc_deposit',
    'month_end_savings',
  ] as const
  if (
    !categories.includes(transaction.category)
    || !types.includes(transaction.type)
    || !contributionTypes.includes(transaction.contribution_type)
  ) {
    throw new OfflineCommandExecutionError(
      'validation',
      'Confirme a categoria e o tipo do registro.',
      'invalid_transaction_context',
    )
  }

  if (
    transaction.subcategory !== undefined
    && !isSpendingSubcategory(transaction.subcategory)
  ) {
    throw new OfflineCommandExecutionError(
      'validation',
      'Subcategoria inválida.',
      'invalid_subcategory',
    )
  }

  return {
    amount,
    description,
    category: transaction.category,
    type: transaction.type,
    contribution_type: transaction.contribution_type,
    ...(transaction.subcategory !== undefined
      ? { subcategory: transaction.subcategory }
      : {}),
  }
}

function immutableIntentMatches(
  existing: OfflineQueueEntry,
  candidate: OfflineQueueEntry,
): boolean {
  return existing.userId === candidate.userId
    && existing.idempotencyKey === candidate.idempotencyKey
    && existing.commandType === candidate.commandType
    && JSON.stringify(existing.payload) === JSON.stringify(candidate.payload)
}

function entryId(userId: string, idempotencyKey: string): string {
  return `${userId}::${idempotencyKey}`
}

function canClaim(entry: OfflineQueueEntry, options: ClaimOptions): boolean {
  if (entry.attemptCount >= options.maxAttempts) return false
  if (entry.state === 'synced') return false
  if (entry.state === 'failed' && entry.failure?.kind === 'validation') return false
  if (entry.state === 'syncing') {
    return (entry.leaseExpiresAt ?? 0) <= options.now
  }
  return entry.nextAttemptAt <= options.now
}

function makeSummary(entries: OfflineQueueEntry[], now: number): OfflineQueueSummary {
  const summary: OfflineQueueSummary = {
    pending: 0,
    syncing: 0,
    synced: 0,
    failedTemporary: 0,
    failedValidation: 0,
    retryExhausted: 0,
    active: 0,
  }
  let nextRetryAt: number | undefined

  for (const entry of entries) {
    if (entry.state === 'pending') {
      summary.pending += 1
      nextRetryAt = Math.min(nextRetryAt ?? entry.nextAttemptAt, entry.nextAttemptAt)
    } else if (entry.state === 'syncing') {
      summary.syncing += 1
      const leaseExpiry = entry.leaseExpiresAt ?? now
      nextRetryAt = Math.min(nextRetryAt ?? leaseExpiry, leaseExpiry)
    } else if (entry.state === 'synced') {
      summary.synced += 1
    } else if (entry.failure?.kind === 'validation') {
      summary.failedValidation += 1
    } else {
      summary.failedTemporary += 1
      if (entry.failure?.retryExhausted) {
        summary.retryExhausted += 1
      } else {
        nextRetryAt = Math.min(nextRetryAt ?? entry.nextAttemptAt, entry.nextAttemptAt)
      }
    }
  }

  summary.active = summary.pending
    + summary.syncing
    + summary.failedTemporary
    + summary.failedValidation
  summary.nextRetryAt = nextRetryAt
  return summary
}

function asExecutionError(error: unknown): OfflineCommandExecutionError {
  if (error instanceof OfflineCommandExecutionError) return error
  return new OfflineCommandExecutionError(
    'temporary',
    'A conexão oscilou. O registro continua guardado para uma nova tentativa.',
    'unexpected_delivery_error',
  )
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new OfflineCommandExecutionError(
        'temporary',
        'A conexão demorou mais que o esperado. O registro continua guardado.',
        'timeout',
      ))
    }, timeoutMs)

    promise.then(
      (value) => {
        clearTimeout(timeoutId)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timeoutId)
        reject(error)
      },
    )
  })
}

export class OfflineFinancialCommandQueue {
  private readonly store: OfflineQueueStore
  private readonly keyFactory: () => string
  private readonly ownerId: string
  private readonly now: () => number
  private readonly requestTimeoutMs: number
  private readonly leaseDurationMs: number
  private readonly maxAttempts: number
  private readonly baseBackoffMs: number
  private readonly maxBackoffMs: number

  constructor(
    store: OfflineQueueStore,
    options: OfflineQueueOptions = {},
  ) {
    this.store = store
    this.keyFactory = options.keyFactory ?? createIdempotencyKey
    this.ownerId = options.ownerId ?? `worker_${createIdempotencyKey()}`
    this.now = options.now ?? Date.now
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS
    this.leaseDurationMs = options.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS
    this.maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
  }

  async enqueue(input: EnqueueFinancialCommandInput): Promise<OfflineQueueEntry> {
    const userId = input.userId.trim()
    if (!userId) {
      throw new OfflineCommandExecutionError(
        'validation',
        'Entre novamente para guardar este registro com segurança.',
        'missing_user',
      )
    }

    // The key exists before the entry object is created or persisted.
    const idempotencyKey = (input.idempotencyKey ?? this.keyFactory()).trim()
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new OfflineCommandExecutionError(
        'validation',
        'Não foi possível criar uma identificação segura para o registro.',
        'invalid_idempotency_key',
      )
    }

    const payload = normalizePayload(input.commandType, input.payload)
    const now = this.now()
    const timestamp = new Date(now).toISOString()
    const candidate: OfflineQueueEntry = {
      id: entryId(userId, idempotencyKey),
      userId,
      idempotencyKey,
      commandType: input.commandType,
      payload,
      state: 'pending',
      attemptCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      nextAttemptAt: now,
    }
    const persisted = await this.store.add(candidate)

    if (!immutableIntentMatches(persisted, candidate)) {
      throw new OfflineCommandConflictError()
    }
    return cloneValue(persisted)
  }

  async get(id: string): Promise<OfflineQueueEntry | undefined> {
    return this.store.get(id)
  }

  async listForUser(userId: string): Promise<OfflineQueueEntry[]> {
    const entries = await this.store.listForUser(userId)
    return entries.sort((left, right) => (
      left.createdAt.localeCompare(right.createdAt)
      || left.id.localeCompare(right.id)
    ))
  }

  async summary(userId: string): Promise<OfflineQueueSummary> {
    return makeSummary(await this.listForUser(userId), this.now())
  }

  async retryFailed(userId: string): Promise<number> {
    return this.store.resetRetryableFailures(userId, this.now())
  }

  async process(
    userId: string,
    execute: (entry: OfflineQueueEntry) => Promise<unknown>,
    entryIds?: readonly string[],
  ): Promise<OfflineQueueProcessResult> {
    const allowedIds = entryIds ? new Set(entryIds) : null
    const entries = (await this.listForUser(userId))
      .filter((entry) => !allowedIds || allowedIds.has(entry.id))
    const result: OfflineQueueProcessResult = {
      syncedCount: 0,
      temporaryFailureCount: 0,
      validationFailureCount: 0,
      skippedCount: 0,
    }

    for (const entry of entries) {
      const claimed = await this.store.claim(entry.id, {
        ownerId: this.ownerId,
        now: this.now(),
        leaseDurationMs: this.leaseDurationMs,
        maxAttempts: this.maxAttempts,
      })
      if (!claimed) {
        result.skippedCount += 1
        continue
      }

      try {
        const serverResult = await withTimeout(
          execute(cloneValue(claimed)),
          this.requestTimeoutMs,
        )
        const synced = await this.store.markSynced(
          claimed.id,
          this.ownerId,
          serverResult,
          this.now(),
        )
        if (synced?.state === 'synced') result.syncedCount += 1
      } catch (error) {
        const executionError = asExecutionError(error)
        const exhausted = claimed.attemptCount >= this.maxAttempts
        const failure: OfflineQueueFailure = {
          kind: executionError.kind,
          code: executionError.code,
          message: executionError.message,
          retryExhausted: executionError.kind === 'temporary' && exhausted,
        }
        const backoff = Math.min(
          this.baseBackoffMs * (2 ** Math.max(0, claimed.attemptCount - 1)),
          this.maxBackoffMs,
        )
        await this.store.markFailed(
          claimed.id,
          this.ownerId,
          failure,
          executionError.kind === 'temporary'
            ? this.now() + backoff
            : Number.POSITIVE_INFINITY,
          this.now(),
        )
        if (executionError.kind === 'validation') {
          result.validationFailureCount += 1
        } else {
          result.temporaryFailureCount += 1
        }
      }
    }

    return result
  }
}

/**
 * Small atomic store used by the behavioral tests. Production always uses
 * IndexedDbOfflineQueueStore below.
 */
export class MemoryOfflineQueueStore implements OfflineQueueStore {
  private readonly entries = new Map<string, OfflineQueueEntry>()

  async add(entry: OfflineQueueEntry): Promise<OfflineQueueEntry> {
    const existing = this.entries.get(entry.id)
    if (existing) return cloneValue(existing)
    this.entries.set(entry.id, cloneValue(entry))
    return cloneValue(entry)
  }

  async get(id: string): Promise<OfflineQueueEntry | undefined> {
    const entry = this.entries.get(id)
    return entry ? cloneValue(entry) : undefined
  }

  async listForUser(userId: string): Promise<OfflineQueueEntry[]> {
    return [...this.entries.values()]
      .filter((entry) => entry.userId === userId)
      .map(cloneValue)
  }

  async claim(
    id: string,
    options: ClaimOptions,
  ): Promise<OfflineQueueEntry | undefined> {
    const entry = this.entries.get(id)
    if (!entry || !canClaim(entry, options)) return undefined
    const updated: OfflineQueueEntry = {
      ...entry,
      state: 'syncing',
      attemptCount: entry.attemptCount + 1,
      updatedAt: new Date(options.now).toISOString(),
      leaseOwner: options.ownerId,
      leaseExpiresAt: options.now + options.leaseDurationMs,
    }
    this.entries.set(id, updated)
    return cloneValue(updated)
  }

  async markSynced(
    id: string,
    ownerId: string,
    result: unknown,
    now: number,
  ): Promise<OfflineQueueEntry | undefined> {
    const entry = this.entries.get(id)
    if (!entry) return undefined
    if (entry.state === 'synced') return cloneValue(entry)
    if (entry.state !== 'syncing' || entry.leaseOwner !== ownerId) return undefined
    const timestamp = new Date(now).toISOString()
    const updated: OfflineQueueEntry = {
      ...entry,
      state: 'synced',
      updatedAt: timestamp,
      syncedAt: timestamp,
      result: cloneValue(result),
      failure: undefined,
      leaseOwner: undefined,
      leaseExpiresAt: undefined,
      nextAttemptAt: Number.POSITIVE_INFINITY,
    }
    this.entries.set(id, updated)
    return cloneValue(updated)
  }

  async markFailed(
    id: string,
    ownerId: string,
    failure: OfflineQueueFailure,
    nextAttemptAt: number,
    now: number,
  ): Promise<OfflineQueueEntry | undefined> {
    const entry = this.entries.get(id)
    if (!entry || entry.state !== 'syncing' || entry.leaseOwner !== ownerId) {
      return undefined
    }
    const updated: OfflineQueueEntry = {
      ...entry,
      state: 'failed',
      updatedAt: new Date(now).toISOString(),
      nextAttemptAt,
      failure,
      leaseOwner: undefined,
      leaseExpiresAt: undefined,
    }
    this.entries.set(id, updated)
    return cloneValue(updated)
  }

  async resetRetryableFailures(userId: string, now: number): Promise<number> {
    let resetCount = 0
    for (const [id, entry] of this.entries) {
      if (
        entry.userId === userId
        && entry.state === 'failed'
        && entry.failure?.kind === 'temporary'
      ) {
        this.entries.set(id, {
          ...entry,
          state: 'pending',
          attemptCount: 0,
          updatedAt: new Date(now).toISOString(),
          nextAttemptAt: now,
          failure: undefined,
        })
        resetCount += 1
      }
    }
    return resetCount
  }
}

const DATABASE_NAME = 'tdah-finance-offline'
const DATABASE_VERSION = 1
const COMMAND_STORE_NAME = 'financial-commands'
const USER_INDEX_NAME = 'by-user'

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'))
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(
      transaction.error ?? new Error('IndexedDB transaction was aborted.'),
    )
    transaction.onerror = () => reject(
      transaction.error ?? new Error('IndexedDB transaction failed.'),
    )
  })
}

export class IndexedDbOfflineQueueStore implements OfflineQueueStore {
  private databasePromise?: Promise<IDBDatabase>

  private openDatabase(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB não está disponível neste navegador.'))
    }

    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      let blocked = false
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains(COMMAND_STORE_NAME)) {
          const store = database.createObjectStore(COMMAND_STORE_NAME, {
            keyPath: 'id',
          })
          store.createIndex(USER_INDEX_NAME, 'userId', { unique: false })
        }
      }
      request.onsuccess = () => {
        if (blocked) {
          request.result.close()
          return
        }
        request.result.onversionchange = () => request.result.close()
        resolve(request.result)
      }
      request.onerror = () => reject(
        request.error ?? new Error('Não foi possível abrir a fila offline.'),
      )
      request.onblocked = () => {
        blocked = true
        reject(new Error('Outra aba está atualizando a fila offline.'))
      }
    })
    this.databasePromise = opening.catch((error: unknown) => {
      this.databasePromise = undefined
      throw error
    })
    return this.databasePromise
  }

  private async updateAtomically(
    id: string,
    update: (entry: OfflineQueueEntry | undefined) => OfflineQueueEntry | undefined,
  ): Promise<OfflineQueueEntry | undefined> {
    const database = await this.openDatabase()
    const transaction = database.transaction(COMMAND_STORE_NAME, 'readwrite')
    const store = transaction.objectStore(COMMAND_STORE_NAME)
    const current = await requestResult(
      store.get(id) as IDBRequest<OfflineQueueEntry | undefined>,
    )
    const updated = update(current)
    if (updated) store.put(updated)
    await transactionDone(transaction)
    return updated ? cloneValue(updated) : undefined
  }

  async add(entry: OfflineQueueEntry): Promise<OfflineQueueEntry> {
    const persisted = await this.updateAtomically(entry.id, (current) => (
      current ?? cloneValue(entry)
    ))
    if (!persisted) throw new Error('Não foi possível guardar o comando offline.')
    return persisted
  }

  async get(id: string): Promise<OfflineQueueEntry | undefined> {
    const database = await this.openDatabase()
    const transaction = database.transaction(COMMAND_STORE_NAME, 'readonly')
    const request = transaction.objectStore(COMMAND_STORE_NAME).get(id) as IDBRequest<OfflineQueueEntry | undefined>
    const entry = await requestResult(request)
    await transactionDone(transaction)
    return entry ? cloneValue(entry) : undefined
  }

  async listForUser(userId: string): Promise<OfflineQueueEntry[]> {
    const database = await this.openDatabase()
    const transaction = database.transaction(COMMAND_STORE_NAME, 'readonly')
    const request = transaction
      .objectStore(COMMAND_STORE_NAME)
      .index(USER_INDEX_NAME)
      .getAll(IDBKeyRange.only(userId)) as IDBRequest<OfflineQueueEntry[]>
    const entries = await requestResult(request)
    await transactionDone(transaction)
    return entries.map(cloneValue)
  }

  async claim(
    id: string,
    options: ClaimOptions,
  ): Promise<OfflineQueueEntry | undefined> {
    return this.updateAtomically(id, (entry) => {
      if (!entry || !canClaim(entry, options)) return undefined
      return {
        ...entry,
        state: 'syncing',
        attemptCount: entry.attemptCount + 1,
        updatedAt: new Date(options.now).toISOString(),
        leaseOwner: options.ownerId,
        leaseExpiresAt: options.now + options.leaseDurationMs,
      }
    })
  }

  async markSynced(
    id: string,
    ownerId: string,
    result: unknown,
    now: number,
  ): Promise<OfflineQueueEntry | undefined> {
    return this.updateAtomically(id, (entry) => {
      if (!entry) return undefined
      if (entry.state === 'synced') return entry
      if (entry.state !== 'syncing' || entry.leaseOwner !== ownerId) return undefined
      const timestamp = new Date(now).toISOString()
      return {
        ...entry,
        state: 'synced',
        updatedAt: timestamp,
        syncedAt: timestamp,
        result: cloneValue(result),
        failure: undefined,
        leaseOwner: undefined,
        leaseExpiresAt: undefined,
        nextAttemptAt: Number.POSITIVE_INFINITY,
      }
    })
  }

  async markFailed(
    id: string,
    ownerId: string,
    failure: OfflineQueueFailure,
    nextAttemptAt: number,
    now: number,
  ): Promise<OfflineQueueEntry | undefined> {
    return this.updateAtomically(id, (entry) => {
      if (!entry || entry.state !== 'syncing' || entry.leaseOwner !== ownerId) {
        return undefined
      }
      return {
        ...entry,
        state: 'failed',
        updatedAt: new Date(now).toISOString(),
        nextAttemptAt,
        failure,
        leaseOwner: undefined,
        leaseExpiresAt: undefined,
      }
    })
  }

  async resetRetryableFailures(userId: string, now: number): Promise<number> {
    const database = await this.openDatabase()
    const transaction = database.transaction(COMMAND_STORE_NAME, 'readwrite')
    const store = transaction.objectStore(COMMAND_STORE_NAME)
    const request = store.index(USER_INDEX_NAME).getAll(IDBKeyRange.only(userId)) as IDBRequest<OfflineQueueEntry[]>
    const entries = await requestResult(request)
    let resetCount = 0
    for (const entry of entries) {
      if (entry.state === 'failed' && entry.failure?.kind === 'temporary') {
        store.put({
          ...entry,
          state: 'pending',
          attemptCount: 0,
          updatedAt: new Date(now).toISOString(),
          nextAttemptAt: now,
          failure: undefined,
        })
        resetCount += 1
      }
    }
    await transactionDone(transaction)
    return resetCount
  }
}
