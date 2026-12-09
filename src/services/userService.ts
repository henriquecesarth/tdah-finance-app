import { supabase } from '../lib/supabase'

function clearLocalAppCache() {
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => Boolean(key?.startsWith('tdah_')))
  keys.forEach((key) => localStorage.removeItem(key))
}

/** Permanently removes a user's financial data and returns the profile to onboarding defaults. */
export async function resetUserData(userId: string): Promise<{ success: boolean; error?: string }> {
  if (!userId) return { success: false, error: 'Usuário não identificado.' }
  if (supabase) {
    const { error: paymentDeleteError } = await supabase
      .from('fixed_expense_payments')
      .delete()
      .eq('user_id', userId)
    if (paymentDeleteError) return { success: false, error: paymentDeleteError.message }

    const deletions = await Promise.all([
      supabase.from('transactions').delete().eq('user_id', userId),
      supabase.from('impulse_items').delete().eq('user_id', userId),
      supabase.from('fixed_expenses').delete().eq('user_id', userId),
      supabase.from('custom_buckets').delete().eq('user_id', userId),
      supabase.from('future_contributions').delete().eq('user_id', userId),
    ])
    const deletionError = deletions.find((result) => result.error)?.error
    if (deletionError) return { success: false, error: deletionError.message }
    const { error } = await supabase.from('profiles').update({
      onboarding_completed: false, display_name: '', monthly_income: 0, hourly_rate: 0,
      monthly_hours: 220, work_hours_per_month: 220, income_type: 'fixed', enable_tithe: false,
      tithe_percentage: 10, savings_goal_percent: 10,
      initial_future_balance: 0,
    }).eq('id', userId)
    if (error) return { success: false, error: error.message }
  }
  clearLocalAppCache()
  return { success: true }
}
