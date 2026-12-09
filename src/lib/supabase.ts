/**
 * supabase.ts — Supabase Client Singleton
 *
 * Reads credentials from Vite env vars.
 * Exports a single typed client instance for the entire app.
 * Returns null if credentials are not configured so services
 * can fall back gracefully to mock data.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { SpendingSubcategory } from '../domain/spendingSubcategory'

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id:                   string
          monthly_income:       number
          hourly_rate:          number
          work_hours_per_month: number
          monthly_hours?:       number
          savings_goal_percent: number
          enable_tithe?:        boolean
          tithe_percentage?:    number
          initial_future_balance?: number
          onboarding_completed: boolean
          income_type?:         string
          theme?:               string
          display_name?:        string
          last_active_month?:   string
          updated_at:           string
        }
        Insert: {
          id:                    string
          monthly_income?:       number
          hourly_rate?:          number
          work_hours_per_month?: number
          monthly_hours?:        number
          savings_goal_percent?: number
          enable_tithe?:        boolean
          tithe_percentage?:    number
          initial_future_balance?: number
          onboarding_completed?: boolean
          income_type?:          string
          theme?:                string
          display_name?:         string
          last_active_month?:    string
          updated_at?:           string
        }
        Update: {
          id?:                   string
          monthly_income?:       number
          hourly_rate?:          number
          work_hours_per_month?: number
          monthly_hours?:        number
          savings_goal_percent?: number
          enable_tithe?:        boolean
          tithe_percentage?:    number
          initial_future_balance?: number
          onboarding_completed?: boolean
          income_type?:          string
          theme?:                string
          display_name?:         string
          last_active_month?:    string
          updated_at?:           string
        }
        Relationships: []
      }
      custom_buckets: {
        Row: {
          id: string; user_id: string; name: string
          key_name: 'survival' | 'future' | 'free' | 'tithe' | 'custom'
          icon: string; target_percentage: number; created_at: string
        }
        Insert: {
          id?: string; user_id: string; name: string
          key_name: 'survival' | 'future' | 'free' | 'tithe' | 'custom'
          icon?: string; target_percentage?: number; created_at?: string
        }
        Update: {
          id?: string; user_id?: string; name?: string
          key_name?: 'survival' | 'future' | 'free' | 'tithe' | 'custom'
          icon?: string; target_percentage?: number; created_at?: string
        }
        Relationships: []
      }
      future_contributions: {
        Row: { id: string; user_id: string; amount: number; type: 'monthly_quota' | 'adhoc_deposit' | 'month_end_savings' | 'withdrawal'; description: string; created_at: string }
        Insert: { id?: string; user_id: string; amount: number; type?: 'monthly_quota' | 'adhoc_deposit' | 'month_end_savings' | 'withdrawal'; description?: string; created_at?: string }
        Update: { id?: string; user_id?: string; amount?: number; type?: 'monthly_quota' | 'adhoc_deposit' | 'month_end_savings' | 'withdrawal'; description?: string; created_at?: string }
        Relationships: []
      }
      fixed_expenses: {
        Row: {
          id:         string
          user_id:    string
          title:      string
          amount:     number
          due_day:    number | null
          category?:  'assinatura' | 'streaming' | 'serviço' | 'other'
          archived?:  boolean
          created_at: string
        }
        Insert: {
          id?:         string
          user_id:    string
          title:      string
          amount:     number
          due_day?:    number | null
          category?:   'assinatura' | 'streaming' | 'serviço' | 'other'
          archived?:   boolean
          created_at?: string
        }
        Update: {
          id?:         string
          user_id?:    string
          title?:      string
          amount?:     number
          due_day?:    number | null
          category?:   'assinatura' | 'streaming' | 'serviço' | 'other'
          archived?:   boolean
          created_at?: string
        }
        Relationships: []
      }
      fixed_expense_payments: {
        Row: {
          id: string
          user_id: string
          fixed_expense_id: string
          month_key: string
          amount: number
          paid_at: string
          voided_at: string | null
        }
        Insert: {
          id?: string
          user_id: string
          fixed_expense_id: string
          month_key: string
          amount: number
          paid_at?: string
          voided_at?: string | null
        }
        Update: {
          id?: string
          user_id?: string
          fixed_expense_id?: string
          month_key?: string
          amount?: number
          paid_at?: string
          voided_at?: string | null
        }
        Relationships: []
      }
      transactions: {
        Row: {
          id:          string
          user_id:     string
          amount:      number
          description: string
          category:    'survival' | 'future' | 'free' | 'extra_income'
          type?:       'expense' | 'income'
          subcategory?: SpendingSubcategory | null
          created_at:  string
          voided_at?: string | null
          void_reason?: 'corrected' | 'reversed' | null
          replacement_transaction_id?: string | null
        }
        Insert: {
          id?:          string
          user_id:     string
          amount:      number
          description: string
          category:    'survival' | 'future' | 'free' | 'extra_income'
          type?:       'expense' | 'income'
          subcategory?: SpendingSubcategory | null
          created_at?:  string
          voided_at?: string | null
          void_reason?: 'corrected' | 'reversed' | null
          replacement_transaction_id?: string | null
        }
        Update: {
          id?:          string
          user_id?:     string
          amount?:      number
          description?: string
          category?:    'survival' | 'future' | 'free' | 'extra_income'
          type?:       'expense' | 'income'
          subcategory?: SpendingSubcategory | null
          created_at?:  string
          voided_at?: string | null
          void_reason?: 'corrected' | 'reversed' | null
          replacement_transaction_id?: string | null
        }
        Relationships: []
      }
      financial_events: {
        Row: {
          id: string
          user_id: string
          event_type: 'income_created' | 'expense_created' | 'future_contribution' | 'future_withdrawal' | 'quarantine_status_changed' | 'subscription_savings' | 'bucket_transfer' | 'operation_correction' | 'operation_reversal' | 'fixed_bill_paid'
          amount: number
          currency: string
          source_entity_type: string | null
          source_entity_id: string | null
          destination_entity_type: string | null
          destination_entity_id: string | null
          request_id: string
          occurred_at: string
          metadata: Json
          corrects_event_id: string | null
        }
        Insert: {
          id?: string
          user_id: string
          event_type: 'income_created' | 'expense_created' | 'future_contribution' | 'future_withdrawal' | 'quarantine_status_changed' | 'subscription_savings' | 'bucket_transfer' | 'operation_correction' | 'operation_reversal' | 'fixed_bill_paid'
          amount: number
          currency?: string
          source_entity_type?: string | null
          source_entity_id?: string | null
          destination_entity_type?: string | null
          destination_entity_id?: string | null
          request_id: string
          occurred_at?: string
          metadata?: Json
          corrects_event_id?: string | null
        }
        Update: never
        Relationships: []
      }
      impulse_items: {
        Row: {
          id:         string
          user_id:    string
          title:      string
          amount:     number
          unlocks_at: string
          status:     'pending' | 'bought' | 'cancelled'
          created_at?: string
        }
        Insert: {
          id?:         string
          user_id:    string
          title:      string
          amount:     number
          unlocks_at: string
          status?:    'pending' | 'bought' | 'cancelled'
          created_at?: string
        }
        Update: {
          id?:         string
          user_id?:    string
          title?:      string
          amount?:     number
          unlocks_at?: string
          status?:    'pending' | 'bought' | 'cancelled'
          created_at?: string
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      execute_financial_command: {
        Args: {
          p_idempotency_key: string
          p_command_type: string
          p_payload: Json
        }
        Returns: Json
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

// ─────────────────────────────────────────────────────────────
// Client initialization
// ─────────────────────────────────────────────────────────────

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
// 'Publishable key' = ex-'anon key' — segura para expor no frontend.
// NUNCA use a 'secret key' (ex-'service_role') em código client-side.
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

const isConfigured =
  supabaseUrl &&
  supabaseKey &&
  !supabaseUrl.includes('SEU_PROJETO') &&
  supabaseKey !== 'sua_publishable_key_aqui'

/**
 * Typed Supabase client.
 * `null` when credentials are not configured — all services degrade gracefully.
 */
export const supabase: SupabaseClient<Database> | null = isConfigured
  ? createClient<Database>(supabaseUrl!, supabaseKey!)
  : null

export const isSupabaseConfigured = isConfigured

if (!isConfigured) {
  console.warn(
    '[Supabase] Credentials not configured. ' +
    'Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env to enable persistence.'
  )
}
