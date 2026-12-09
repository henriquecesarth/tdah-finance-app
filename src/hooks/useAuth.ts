import { useState, useEffect } from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import {
  classifyAuthError,
  getFriendlyAuthErrorMessage,
  SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE,
  SUPABASE_UNAVAILABLE_AUTH_MESSAGE,
} from '../domain/authStatus'

export function useAuth() {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [authNotice, setAuthNotice] = useState<string | null>(null)

  useEffect(() => {
    let isMounted = true

    if (!supabase) {
      // Mock / Demo mode when Supabase credentials are missing
      setUser(null)
      setSession(null)
      setAuthNotice(null)
      setLoading(false)
      return () => {
        isMounted = false
      }
    }

    // Fetch initial session
    supabase.auth.getSession()
      .then(({ data: { session }, error }) => {
        if (!isMounted) return
        if (error && classifyAuthError(error) === 'service_unavailable') {
          setAuthNotice(SUPABASE_UNAVAILABLE_AUTH_MESSAGE)
        }
        setSession(session)
        setUser(session?.user ?? null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!isMounted) return
        if (classifyAuthError(err) === 'service_unavailable') {
          setAuthNotice(SUPABASE_UNAVAILABLE_AUTH_MESSAGE)
        }
        setSession(null)
        setUser(null)
        setLoading(false)
      })

    // Listen to Auth State changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return
      if (session) {
        setAuthNotice(null)
      }
      setSession(session)
      setUser(session?.user ?? null)
      setLoading(false)
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [])

  // Send Magic Link (OTP Email)
  async function signInWithMagicLink(email: string) {
    if (!supabase) {
      return { success: false, error: SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE }
    }

    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: window.location.origin,
        },
      })

      if (error) {
        return { success: false, error: getFriendlyAuthErrorMessage(error, 'magic_link') }
      }

      setAuthNotice(null)
      return { success: true }
    } catch (err: unknown) {
      return { success: false, error: getFriendlyAuthErrorMessage(err, 'magic_link') }
    }
  }

  // Google OAuth Login
  async function signInWithGoogle() {
    if (!supabase) {
      return { success: false, error: SUPABASE_NOT_CONFIGURED_AUTH_MESSAGE }
    }

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      })

      if (error) {
        return { success: false, error: getFriendlyAuthErrorMessage(error, 'google') }
      }

      return { success: true }
    } catch (err: unknown) {
      return { success: false, error: getFriendlyAuthErrorMessage(err, 'google') }
    }
  }

  // Logout
  async function signOut() {
    if (!supabase) {
      setUser(null)
      setSession(null)
      return { success: true }
    }

    try {
      const { error } = await supabase.auth.signOut()
      if (error) {
        return { success: false, error: 'Não foi possível encerrar a sessão agora. Tente novamente.' }
      }

      setUser(null)
      setSession(null)
      return { success: true }
    } catch {
      return { success: false, error: 'Não foi possível encerrar a sessão agora. Tente novamente.' }
    }
  }

  return {
    user,
    session,
    loading,
    isAuthenticated: Boolean(user),
    isSupabaseConfigured: Boolean(isSupabaseConfigured),
    authNotice,
    signInWithMagicLink,
    signInWithGoogle,
    signOut,
  }
}
