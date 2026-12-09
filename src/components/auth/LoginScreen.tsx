import { useState } from 'react'
import { Mail, Sparkles, Check, ArrowRight, ShieldCheck, Heart } from 'lucide-react'
import { triggerHaptic, playSuccessChime } from '../../utils/feedback'
import { SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE } from '../../domain/authStatus'
import { GoogleLoginButton } from './GoogleLoginButton'

interface LoginScreenProps {
  onMagicLink: (email: string) => Promise<{ success: boolean; error?: string }>
  onGoogleLogin: () => Promise<{ success: boolean; error?: string }>
  onDemoAccess?: () => void
  isSupabaseConfigured?: boolean
  initialNotice?: string | null
}

export function LoginScreen({
  onMagicLink,
  onGoogleLogin,
  onDemoAccess,
  isSupabaseConfigured = true,
  initialNotice = null,
}: LoginScreenProps) {
  const [email, setEmail] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [isSent, setIsSent] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  async function handleMagicLinkSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim() || !email.includes('@')) return

    setIsSending(true)
    setErrorMessage(null)
    triggerHaptic(40)

    const res = await onMagicLink(email.trim())
    setIsSending(false)

    if (res.success) {
      setIsSent(true)
      playSuccessChime()
    } else {
      setErrorMessage(res.error ?? 'Não foi possível enviar o e-mail. Tente novamente.')
    }
  }

  return (
    <div
      className="min-h-screen flex flex-col justify-center items-center px-5 py-8 font-sans transition-colors duration-300"
      style={{ background: 'var(--color-bg)', color: 'var(--color-text-primary)' }}
    >
      {/* Background ambient glow */}
      <div
        className="fixed top-0 left-0 right-0 h-80 pointer-events-none"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 80% 50% at 50% 10%, rgba(135,169,107,0.15) 0%, transparent 70%)',
        }}
      />

      <div className="relative z-10 w-full max-w-sm mx-auto space-y-6">
        {/* Header Branding */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-theme-sage-light text-theme-sage shadow-sm mb-1">
            <Sparkles className="w-8 h-8" />
          </div>

          <h1 className="text-2xl font-bold font-display text-theme-primary tracking-tight">
            Minhas Finanças
          </h1>
          <p className="text-xs text-theme-secondary leading-relaxed px-2">
            Boas-vindas ao seu espaço seguro para cuidar do seu dinheiro sem estresse ou julgamentos. 🌿
          </p>
        </div>

        {/* Card Main */}
        <div className="p-6 rounded-card bg-theme-surface border border-theme-border shadow-card space-y-5">
          {!isSupabaseConfigured && (
            <p className="text-xs px-3 py-2.5 rounded-xl bg-theme-terra-light border border-theme-terra/30 text-theme-terra-text leading-relaxed">
              {SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE}
            </p>
          )}

          {isSupabaseConfigured && initialNotice && !errorMessage && !isSent && (
            <p className="text-xs px-3 py-2.5 rounded-xl bg-theme-terra-light border border-theme-terra/30 text-theme-terra-text leading-relaxed">
              {initialNotice}
            </p>
          )}

          {isSent ? (
            /* Magic Link Sent State */
            <div className="text-center space-y-4 py-2 animate-modal-slide-up">
              <div className="w-12 h-12 rounded-full bg-theme-sage-light text-theme-sage-text mx-auto flex items-center justify-center">
                <Check size={24} strokeWidth={3} />
              </div>
              <div>
                <h3 className="font-bold text-base text-theme-primary">E-mail enviado! ✉️</h3>
                <p className="text-xs text-theme-secondary mt-1 leading-relaxed">
                  Enviamos um link mágico para <strong className="text-theme-primary">{email}</strong>.
                  É só clicar nele no seu celular para entrar!
                </p>
              </div>

              <div className="p-3 rounded-xl bg-theme-surface-alt border border-theme-border text-[11px] text-theme-muted flex items-start gap-2 text-left">
                <Heart size={14} className="shrink-0 text-theme-rose mt-0.5" />
                <span>
                  Sem senhas para decorar: do jeitinho certo para manter sua mente leve.
                </span>
              </div>

              <button
                type="button"
                onClick={() => setIsSent(false)}
                className="text-xs font-semibold text-theme-sage hover:underline pt-2 block mx-auto"
              >
                Usar outro e-mail
              </button>
            </div>
          ) : (
            /* Magic Link Form */
            <form onSubmit={handleMagicLinkSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-theme-primary mb-1.5">
                  Entrar sem senha (Magic Link)
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-theme-muted">
                    <Mail size={18} />
                  </div>
                  <input
                    type="email"
                    required
                    disabled={!isSupabaseConfigured}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="seu.email@exemplo.com"
                    className="w-full pl-10 pr-3.5 py-3 rounded-xl border border-theme-border bg-theme-bg text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-theme-sage/40 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  />
                </div>
              </div>

              {errorMessage && (
                <p className="text-xs text-theme-danger font-medium leading-tight">
                  {errorMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={!isSupabaseConfigured || isSending || !email.trim()}
                className="w-full py-3 px-4 rounded-xl bg-theme-sage text-white font-bold text-sm hover:opacity-95 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 shadow-sm"
              >
                <span>{isSending ? 'Enviando link...' : 'Receber Link de Acesso'}</span>
                <ArrowRight size={16} />
              </button>
            </form>
          )}

          {!isSent && (
            <>
              {/* Divider */}
              <div className="relative flex items-center justify-center my-2">
                <div className="border-t border-theme-border w-full" />
                <span className="bg-theme-surface px-3 text-[11px] text-theme-muted font-medium uppercase tracking-wider">
                  ou
                </span>
              </div>

              {/* Google OAuth Button */}
              <GoogleLoginButton
                onGoogleLogin={onGoogleLogin}
                disabled={!isSupabaseConfigured}
              />
            </>
          )}
        </div>

        {/* Demo Mode Action */}
        {onDemoAccess && (
          <div className="text-center pt-2">
            <button
              type="button"
              onClick={onDemoAccess}
              className="text-xs text-theme-secondary hover:text-theme-primary transition-colors flex items-center justify-center gap-1.5 mx-auto"
            >
              <ShieldCheck size={14} className="text-theme-sage" />
              <span>Experimentar em modo demonstrativo</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
