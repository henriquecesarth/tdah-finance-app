import { supabase } from '../lib/supabase'
import type { ParsedTransaction } from '../types/finance'
import {
  parseTransactionViaEdgeFunction,
  type EdgeFunctionInvoker,
} from './aiEdgeClient'

export { AIServiceError, type AIServiceErrorCode } from './aiEdgeClient'

/**
 * Interpreta texto financeiro exclusivamente pela Edge Function do Supabase.
 */
export async function parseTransactionWithAI(text: string): Promise<ParsedTransaction> {
  const client = supabase
  const invoke: EdgeFunctionInvoker | null = client
    ? async (functionName, options) => {
        const { data, error } = await client.functions.invoke(functionName, options)
        return { data, error }
      }
    : null

  return parseTransactionViaEdgeFunction(text, invoke)
}
