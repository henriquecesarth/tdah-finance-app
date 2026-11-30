-- ══════════════════════════════════════════════════════════════
-- TDAH Finance — Supabase Schema, Security & Triggers (Fase 8)
-- Execute este script no SQL Editor do seu projeto Supabase:
-- https://supabase.com/dashboard/project/_/sql/new
-- ══════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────
-- 1. Extensões
-- ─────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─────────────────────────────────────────────────────────────
-- 2. Criação das Tabelas (se ainda não existirem)
-- ─────────────────────────────────────────────────────────────

-- Tabela: profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id                   UUID           PRIMARY KEY,
  monthly_income       NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  hourly_rate          NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  work_hours_per_month INTEGER        NOT NULL DEFAULT 220,
  monthly_hours        INTEGER        NOT NULL DEFAULT 220,
  savings_goal_percent NUMERIC(5, 2)  NOT NULL DEFAULT 10.00,
  onboarding_completed BOOLEAN        NOT NULL DEFAULT false,
  income_type          TEXT           DEFAULT 'fixed' CHECK (income_type IN ('fixed', 'variable_hourly', 'sporadic')),
  theme                TEXT           NOT NULL DEFAULT 'cottagecore',
  display_name         TEXT           DEFAULT '',
  last_active_month    TEXT           DEFAULT NULL,
  updated_at           TIMESTAMPTZ    NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme TEXT DEFAULT 'cottagecore';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS display_name TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_active_month TEXT DEFAULT NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS income_type TEXT DEFAULT 'fixed' CHECK (income_type IN ('fixed', 'variable_hourly', 'sporadic'));
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS monthly_hours INTEGER DEFAULT 220;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS enable_tithe BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS tithe_percentage NUMERIC DEFAULT 10.0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS initial_future_balance NUMERIC DEFAULT 0.00;

CREATE TABLE IF NOT EXISTS public.future_contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  amount NUMERIC NOT NULL,
  type TEXT DEFAULT 'monthly_quota' CHECK (type IN ('monthly_quota', 'adhoc_deposit', 'month_end_savings')),
  description TEXT DEFAULT 'Aporte para o Futuro',
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE public.future_contributions ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.future_contributions TO authenticated, anon;
DROP POLICY IF EXISTS "Usuários gerenciam seus próprios aportes do futuro" ON public.future_contributions;
CREATE POLICY "Usuários gerenciam seus próprios aportes do futuro" ON public.future_contributions
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
ALTER TABLE public.fixed_expenses ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'other' CHECK (category IN ('assinatura', 'streaming', 'serviço', 'other'));
ALTER TABLE public.fixed_expenses ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false;

-- Potes personalizados: os potes padrão podem ser renomeados sem alterar suas chaves internas.
CREATE TABLE IF NOT EXISTS public.custom_buckets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_name TEXT NOT NULL CHECK (key_name IN ('survival', 'free', 'future', 'tithe', 'custom')),
  icon TEXT DEFAULT '🏺',
  target_percentage NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_custom_buckets_user ON public.custom_buckets (user_id, created_at);

-- Tabela: fixed_expenses (Pote Sobrevivência)
CREATE TABLE IF NOT EXISTS public.fixed_expenses (
  id         UUID           PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id    UUID           NOT NULL,
  title      TEXT           NOT NULL,
  amount     NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  due_day    INTEGER        CHECK (due_day BETWEEN 1 AND 31),
  created_at TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fixed_expenses_user
  ON public.fixed_expenses (user_id);

-- Tabela: transactions
CREATE TABLE IF NOT EXISTS public.transactions (
  id          UUID           PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID           NOT NULL,
  amount      NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  description TEXT           NOT NULL,
  category    TEXT           NOT NULL CHECK (category IN ('survival', 'future', 'free', 'extra_income')),
  type        TEXT           NOT NULL DEFAULT 'expense' CHECK (type IN ('expense', 'income')),
  created_at  TIMESTAMPTZ    NOT NULL DEFAULT now()
);

ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'expense' CHECK (type IN ('expense', 'income'));

CREATE INDEX IF NOT EXISTS idx_transactions_user_created
  ON public.transactions (user_id, created_at DESC);

-- Tabela: impulse_items (Quarentena 48h)
CREATE TABLE IF NOT EXISTS public.impulse_items (
  id          UUID           PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID           NOT NULL,
  title       TEXT           NOT NULL,
  amount      NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  unlocks_at  TIMESTAMPTZ    NOT NULL,
  status      TEXT           NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'bought', 'cancelled')),
  created_at  TIMESTAMPTZ    NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_impulse_items_user_status
  ON public.impulse_items (user_id, status, unlocks_at ASC);

-- ─────────────────────────────────────────────────────────────
-- 3. Habilitar Row Level Security (RLS)
-- ─────────────────────────────────────────────────────────────

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.impulse_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_buckets ENABLE ROW LEVEL SECURITY;

-- ─────────────────────────────────────────────────────────────
-- 4. Remover políticas de dev antigas (se existirem)
-- ─────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "dev_allow_all_profiles" ON public.profiles;
DROP POLICY IF EXISTS "dev_allow_all_fixed_expenses" ON public.fixed_expenses;
DROP POLICY IF EXISTS "dev_allow_all_transactions" ON public.transactions;
DROP POLICY IF EXISTS "dev_allow_all_impulse_items" ON public.impulse_items;

-- ─────────────────────────────────────────────────────────────
-- 5. Políticas RLS Estritas por Usuário Autenticado
-- ─────────────────────────────────────────────────────────────

-- Conceder permissão de tabela para roles authenticated e anon
GRANT ALL ON public.profiles TO authenticated;
GRANT ALL ON public.fixed_expenses TO authenticated;
GRANT ALL ON public.transactions TO authenticated;
GRANT ALL ON public.impulse_items TO authenticated;
GRANT ALL ON public.custom_buckets TO authenticated;

GRANT ALL ON public.profiles TO anon;
GRANT ALL ON public.fixed_expenses TO anon;
GRANT ALL ON public.transactions TO anon;
GRANT ALL ON public.impulse_items TO anon;
GRANT ALL ON public.custom_buckets TO anon;

-- Tabela: profiles
DROP POLICY IF EXISTS "Usuários gerenciam o próprio perfil" ON public.profiles;
CREATE POLICY "Usuários gerenciam o próprio perfil"
  ON public.profiles
  FOR ALL
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Tabela: fixed_expenses
DROP POLICY IF EXISTS "Usuários gerenciam suas contas fixas" ON public.fixed_expenses;
CREATE POLICY "Usuários gerenciam suas contas fixas"
  ON public.fixed_expenses
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Tabela: transactions
DROP POLICY IF EXISTS "Usuários gerenciam suas transações" ON public.transactions;
CREATE POLICY "Usuários gerenciam suas transações"
  ON public.transactions
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Tabela: impulse_items
DROP POLICY IF EXISTS "Usuários gerenciam seus itens em quarentena" ON public.impulse_items;
CREATE POLICY "Usuários gerenciam seus itens em quarentena"
  ON public.impulse_items
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuários gerenciam seus próprios potes" ON public.custom_buckets;
CREATE POLICY "Usuários gerenciam seus próprios potes"
  ON public.custom_buckets
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────
-- 6. Trigger de Criação Automática de Perfil no Cadastro
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, monthly_income, hourly_rate, work_hours_per_month, savings_goal_percent, onboarding_completed, theme)
  VALUES (
    new.id,
    0.00,
    0.00,
    160,
    10.00,
    false,
    'cottagecore'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger disparado sempre que um novo registro entra na tabela auth.users
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- 5. Índices de Performance
-- ─────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_transactions_user_created 
ON public.transactions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_user_category 
ON public.transactions (user_id, category);

CREATE INDEX IF NOT EXISTS idx_impulse_user_status 
ON public.impulse_items (user_id, status);

CREATE INDEX IF NOT EXISTS idx_fixed_expenses_user 
ON public.fixed_expenses (user_id);
