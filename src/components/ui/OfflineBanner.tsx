import { CloudUpload, RefreshCw, Sprout, WifiOff } from 'lucide-react'
import type { OfflineQueueSummary } from '../../services/offlineQueue'

interface OfflineBannerProps {
  isOnline: boolean
  queueSummary: OfflineQueueSummary
  onRetry?: () => void
}

export function OfflineBanner({
  isOnline,
  queueSummary,
  onRetry,
}: OfflineBannerProps) {
  if (isOnline && queueSummary.active === 0) return null

  const hasValidationItem = queueSummary.failedValidation > 0
  const canRetry = queueSummary.retryExhausted > 0 && Boolean(onRetry)
  const icon = !isOnline
    ? <WifiOff size={14} className="shrink-0" />
    : queueSummary.syncing > 0
      ? <CloudUpload size={14} className="shrink-0 animate-pulse" />
      : <Sprout size={14} className="shrink-0" />
  const message = !isOnline
    ? queueSummary.active > 0
      ? `Tudo certo: ${queueSummary.active} registro${queueSummary.active > 1 ? 's ficaram' : ' ficou'} guardado${queueSummary.active > 1 ? 's' : ''} neste aparelho.`
      : 'Sem conexão agora — você pode continuar e guardar novos registros.'
    : queueSummary.syncing > 0
      ? `Sincronizando ${queueSummary.syncing} registro${queueSummary.syncing > 1 ? 's' : ''} com cuidado…`
      : hasValidationItem
        ? `${queueSummary.failedValidation} registro${queueSummary.failedValidation > 1 ? 's precisam' : ' precisa'} de uma conferência e continua guardado.`
        : `${queueSummary.active} registro${queueSummary.active > 1 ? 's continuam' : ' continua'} guardado${queueSummary.active > 1 ? 's' : ''} com segurança.`

  return (
    <div
      aria-live="polite"
      className="sticky top-0 z-50 px-4 py-2 text-center text-xs font-semibold shadow-sm flex items-center justify-center gap-2 animate-modal-slide-down transition-all"
      style={{
        background: 'var(--color-terra-light)',
        color: 'var(--color-terra-text)',
        borderBottom: '1px solid var(--color-terra)',
      }}
    >
      {icon}
      <span>{message}</span>
      {canRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="ml-1 px-2 py-1 rounded-full text-[10px] font-bold text-white inline-flex items-center gap-1 cursor-pointer"
          style={{ background: 'var(--color-terra)' }}
        >
          <RefreshCw size={10} />
          Tentar de novo
        </button>
      )}
    </div>
  )
}
