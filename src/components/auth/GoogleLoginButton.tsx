import { useState } from 'react'
import { triggerHaptic } from '../../utils/feedback'
import {
  DEFAULT_GOOGLE_AUTH_ERROR_MESSAGE,
  getFriendlyAuthErrorMessage,
} from '../../domain/authStatus'

interface GoogleLoginButtonProps {
  onGoogleLogin: () => Promise<{ success: boolean; error?: string }>
  disabled?: boolean
}

export function GoogleLoginButton({ onGoogleLogin, disabled }: GoogleLoginButtonProps) {
  const [isLoading, setIsLoading] = useState(false)
  const [friendlyError, setFriendlyError] = useState<string | null>(null)

  const handleGoogleLogin = async () => {
    if (disabled || isLoading) return

    try {
      setIsLoading(true)
      setFriendlyError(null)
      triggerHaptic(40)

      const result = await onGoogleLogin()
      if (!result.success) {
        setFriendlyError(result.error ?? DEFAULT_GOOGLE_AUTH_ERROR_MESSAGE)
      }
    } catch (error: unknown) {
      setFriendlyError(getFriendlyAuthErrorMessage(error, 'google'))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="w-full space-y-2 font-sans">
      <button
        type="button"
        onClick={handleGoogleLogin}
        disabled={isLoading || Boolean(disabled)}
        className="w-full py-3 px-4 rounded-xl border border-theme-border bg-theme-surface hover:bg-theme-surface-alt active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed text-theme-primary font-bold text-xs transition-all flex items-center justify-center gap-2.5 shadow-sm cursor-pointer"
      >
        {isLoading ? (
          <span className="inline-block animate-pulse">Conectando...</span>
        ) : (
          <>
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.2 9 5 12 5z"
              />
              <path
                fill="#4285F4"
                d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.8z"
              />
              <path
                fill="#FBBC05"
                d="M5.6 14.8c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3L1.9 7.3C.7 9.7 0 10.8 0 12.5s.7 2.8 1.9 5.2l3.7-2.9z"
              />
              <path
                fill="#34A853"
                d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.2-6.4-5.2L1.9 16C3.7 19.7 7.5 23 12 23z"
              />
            </svg>
            <span>Entrar com o Google</span>
          </>
        )}
      </button>

      {friendlyError && (
        <p className="text-[11px] text-center px-3 py-2 bg-theme-terra-light border border-theme-terra/30 text-theme-terra-text rounded-xl animate-fade-in leading-relaxed">
          {friendlyError}
        </p>
      )}
    </div>
  )
}
