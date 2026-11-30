import { useState, useEffect } from 'react'
import type { User, Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export function useAuth() {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!supabase) {
      // Mock / Demo mode when Supabase credentials are missing
      setUser(null)
      setSession(null)
      setLoading(false)
      return
    }

    // Fetch initial session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      setLoading(false)
    })

    // Listen to Auth State changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      setUser(session?.user ?? null)
      setLoading(false)
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  // Send Magic Link (OTP Email)
  async function signInWithMagicLink(email: string) {
    if (!supabase) {
      console.info('[useAuth] Supabase not configured — simulating Magic Link sent to:', email)
      return { success: true }
    }

    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: window.location.origin,
      },
    })

    if (error) {
      console.error('[useAuth] Magic Link error:', error.message)
      return { success: false, error: error.message }
    }

    return { success: true }
  }

  // Google OAuth Login
  async function signInWithGoogle() {
    if (!supabase) {
      console.info('[useAuth] Supabase not configured — simulating Google Auth login')
      return { success: true }
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    })

    if (error) {
      console.error('[useAuth] Google Auth error:', error.message)
      return { success: false, error: error.message }
    }

    return { success: true }
  }

  // Logout
  async function signOut() {
    if (!supabase) {
      setUser(null)
      setSession(null)
      return { success: true }
    }

    const { error } = await supabase.auth.signOut()
    if (error) {
      console.error('[useAuth] SignOut error:', error.message)
      return { success: false, error: error.message }
    }

    setUser(null)
    setSession(null)
    return { success: true }
  }

  return {
    user,
    session,
    loading,
    isAuthenticated: Boolean(user),
    signInWithMagicLink,
    signInWithGoogle,
    signOut,
  }
}
