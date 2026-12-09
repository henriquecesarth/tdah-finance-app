import { useState, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { LoginScreen } from './LoginScreen'

interface AuthGuardProps {
  children: ReactNode
}

export function AuthGuard({ children }: AuthGuardProps) {
  const {
    user,
    loading,
    isSupabaseConfigured,
    authNotice,
    signInWithMagicLink,
    signInWithGoogle,
  } = useAuth()
  const [isDemoMode, setIsDemoMode] = useState(false)

  // 1. Loading state with smooth Cottagecore skeleton loader
  if (loading) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center p-5 font-sans transition-colors duration-300"
        style={{ background: 'var(--color-bg)', color: 'var(--color-text-primary)' }}
      >
        <div className="text-center space-y-4 animate-pulse">
          <div className="w-14 h-14 rounded-full bg-theme-sage-light text-theme-sage mx-auto flex items-center justify-center shadow-sm">
            <Sparkles className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-theme-primary">Minhas Finanças</h2>
            <p className="text-xs text-theme-secondary mt-1">
              Carregando seu espaço seguro... Respire fundo 🌿
            </p>
          </div>
        </div>
      </div>
    )
  }

  // 2. Unauthenticated state (Render LoginScreen)
  if (!user && !isDemoMode) {
    return (
      <LoginScreen
        onMagicLink={signInWithMagicLink}
        onGoogleLogin={signInWithGoogle}
        onDemoAccess={() => setIsDemoMode(true)}
        isSupabaseConfigured={isSupabaseConfigured}
        initialNotice={authNotice}
      />
    )
  }

  // 3. Authenticated or Demo Mode state
  return <>{children}</>
}
