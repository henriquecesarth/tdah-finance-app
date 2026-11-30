import { supabase, type Json } from '../lib/supabase'
import {
  IndexedDbOfflineQueueStore,
  OfflineCommandExecutionError,
  OfflineFinancialCommandQueue,
  type EnqueueFinancialCommandInput,
  type OfflineQueueEntry,
  type OfflineQueueProcessResult,
  type OfflineQueueSummary,
} from './offlineQueue'
import { withStructuredOperationLog } from './structuredLogger'

const QUEUE_EVENT_NAME = 'tdah-financial-queue-change'
const QUEUE_CHANNEL_NAME = 'tdah-financial-queue'

const queue = new OfflineFinancialCommandQueue(
  new IndexedDbOfflineQueueStore(),
)

interface SupabaseCommandError {
  code?: string
  message?: string
  status?: number
}

function notifyQueueChanged(): void {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(QUEUE_EVENT_NAME))
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(QUEUE_CHANNEL_NAME)
      channel.postMessage({ type: 'queue-changed' })
      channel.close()
    }
  } catch {
    // Notifications are advisory; IndexedDB remains the source of truth.
  }
}

export function subscribeToOfflineQueue(listener: () => void): () => void {
  const handleWindowEvent = () => listener()
  let channel: BroadcastChannel | null = null
  try {
    channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(QUEUE_CHANNEL_NAME)
      : null
  } catch {
    channel = null
  }
  const handleChannelMessage = () => listener()

  if (typeof window !== 'undefined') {
    window.addEventListener(QUEUE_EVENT_NAME, handleWindowEvent)
  }
  channel?.addEventListener('message', handleChannelMessage)

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(QUEUE_EVENT_NAME, handleWindowEvent)
    }
    channel?.removeEventListener('message', handleChannelMessage)
    channel?.close()
  }
}

function classifySupabaseError(
  error: SupabaseCommandError,
): OfflineCommandExecutionError {
  const code = error.code ?? ''
  const message = error.message ?? ''
  const status = error.status
  const normalizedMessage = message.toLowerCase()
  const isValidation = code.startsWith('22')
    || code.startsWith('23')
    || code === 'P0002'
  const isTemporary = code === '40001'
    || code.startsWith('08')
    || code.startsWith('53')
    || code === '57P01'
    || status === 408
    || status === 429
    || (typeof status === 'number' && status >= 500)
    || /timeout|timed out|network|fetch|connection|offline/.test(normalizedMessage)

  if (isValidation) {
    return new OfflineCommandExecutionError(
      'validation',
      'Este registro precisa de uma conferência antes de ser enviado.',
      code || 'server_validation',
    )
  }
  if (isTemporary) {
    return new OfflineCommandExecutionError(
      'temporary',
      'A conexão oscilou. O registro continua guardado para uma nova tentativa.',
      code || 'temporary_server_error',
    )
  }
  // Unknown delivery failures remain retryable so an ambiguous response can
  // never make the client discard a possibly accepted financial command.
  return new OfflineCommandExecutionError(
    'temporary',
    'Não recebemos a confirmação ainda. O registro continua guardado.',
    code || 'unconfirmed_server_error',
  )
}

async function executeOnServer(entry: OfflineQueueEntry): Promise<unknown> {
  if (!supabase) {
    throw new OfflineCommandExecutionError(
      'temporary',
      'A sincronização estará disponível quando a conta estiver conectada.',
      'supabase_unavailable',
    )
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (
    sessionError
    || !sessionData.session
    || sessionData.session.user.id !== entry.userId
  ) {
    throw new OfflineCommandExecutionError(
      'temporary',
      'Entre novamente na mesma conta para continuar a sincronização.',
      'auth_session_unavailable',
    )
  }

  const activeSupabase = supabase
  const { data, error } = await withStructuredOperationLog(
    entry.idempotencyKey,
    entry.commandType,
    async () => await activeSupabase.rpc(
      'execute_financial_command',
      {
        p_idempotency_key: entry.idempotencyKey,
        p_command_type: entry.commandType,
        p_payload: entry.payload as unknown as Json,
      },
    ),
    (response) => ({
      result: response.error ? 'error' : 'success',
      errorCode: response.error?.code ?? null,
    }),
  )
  if (error) throw classifySupabaseError(error)
  return data
}

export async function enqueueOfflineFinancialCommand(
  input: EnqueueFinancialCommandInput,
): Promise<OfflineQueueEntry> {
  const entry = await queue.enqueue(input)
  notifyQueueChanged()
  return entry
}

export async function getOfflineQueueEntry(
  id: string,
): Promise<OfflineQueueEntry | undefined> {
  return queue.get(id)
}

export async function getOfflineQueueSummary(
  userId: string,
): Promise<OfflineQueueSummary> {
  return queue.summary(userId)
}

export async function flushOfflineQueue(
  userId: string,
  entryIds?: readonly string[],
): Promise<OfflineQueueProcessResult> {
  const result = await queue.process(userId, executeOnServer, entryIds)
  if (
    result.syncedCount > 0
    || result.temporaryFailureCount > 0
    || result.validationFailureCount > 0
  ) {
    notifyQueueChanged()
  }
  return result
}

export async function retryFailedOfflineCommands(
  userId: string,
): Promise<number> {
  const resetCount = await queue.retryFailed(userId)
  notifyQueueChanged()
  return resetCount
}
