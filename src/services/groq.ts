/**
 * Compatibilidade temporária para consumidores antigos.
 * A implementação real usa exclusivamente a Edge Function via aiService.
 */
export { AIServiceError as GroqServiceError } from './aiEdgeClient'
export { parseTransactionWithAI as parseTransactionFromText } from './aiService'
