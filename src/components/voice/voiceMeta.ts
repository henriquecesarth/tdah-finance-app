import { Home, Sparkles, TrendingUp } from 'lucide-react'
import type { VoiceOperationKind } from '../../domain/voiceConfirmation'
import type { BucketCategory } from '../../types/finance'

export const UNDO_SECONDS = 3

export const UNSUPPORTED_VOICE_MESSAGE =
  'Reconhecimento de voz não é suportado neste navegador. Digite seu gasto abaixo rapidinho!'

export const PERMISSION_DENIED_MESSAGE =
  'O microfone está bloqueado nas configurações do navegador. Libere a permissão ou digite a transação abaixo.'

/** Maps BucketCategory to display data */
export const CATEGORY_META: Record<
  BucketCategory,
  { label: string; Icon: typeof Home; colorVar: string; bgVar: string }
> = {
  survival: {
    label:    'Sobrevivência',
    Icon:     Home,
    colorVar: 'var(--color-terra-text)',
    bgVar:    'var(--color-terra-light)',
  },
  future: {
    label:    'Futuro',
    Icon:     TrendingUp,
    colorVar: 'var(--color-gold-text)',
    bgVar:    'var(--color-gold-light)',
  },
  free: {
    label:    'Livre',
    Icon:     Sparkles,
    colorVar: 'var(--color-rose-text)',
    bgVar:    'var(--color-rose-light)',
  },
  extra_income: {
    label:    'Renda Extra',
    Icon:     TrendingUp,
    colorVar: 'var(--color-sage-text)',
    bgVar:    'var(--color-sage-light)',
  },
}

export const OPERATION_OPTIONS: Array<{ value: VoiceOperationKind; label: string }> = [
  { value: 'expense', label: 'Gasto' },
  { value: 'income', label: 'Entrada' },
  { value: 'quarantine', label: 'Quarentena 48h' },
  { value: 'decision', label: 'Posso comprar?' },
]

export const OPERATION_LABELS: Record<VoiceOperationKind, string> = {
  expense: 'Gasto',
  income: 'Entrada',
  quarantine: 'Quarentena 48h',
  decision: 'Posso comprar?',
}

export function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
