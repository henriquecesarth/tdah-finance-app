-- ══════════════════════════════════════════════════════════════
-- TDAH Finance — Supabase Schema Migration (Fase 5)
-- Execute este script no SQL Editor do seu projeto Supabase:
-- https://supabase.com/dashboard/project/_/sql/new
-- ══════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────
-- Extensions
-- ─────────────────────────────────────────────────────────────

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ─────────────────────────────────────────────────────────────
-- Tabela: profiles
-- Guarda o perfil de renda, meta de reserva e status do onboarding.
-- ─────────────────────────────────────────────────────────────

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
  updated_at           TIMESTAMPTZ    NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme TEXT DEFAULT 'cottagecore';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS display_name TEXT DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS income_type TEXT DEFAULT 'fixed' CHECK (income_type IN ('fixed', 'variable_hourly', 'sporadic'));
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS monthly_hours INTEGER DEFAULT 220;

-- ─────────────────────────────────────────────────────────────
-- Tabela: fixed_expenses (Pote Sobrevivência)
-- Despesas recorrentes mensais (aluguel, luz, internet, etc).
-- ─────────────────────────────────────────────────────────────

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

-- ─────────────────────────────────────────────────────────────
-- Tabela: transactions
-- Armazena todos os gastos/receitas registrados pelo usuário.
-- ─────────────────────────────────────────────────────────────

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

-- ─────────────────────────────────────────────────────────────
-- Tabela: impulse_items
-- Fila de quarentena 48h para compras por impulso.
-- ─────────────────────────────────────────────────────────────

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
-- Permissões de Tabela (GRANTs)
-- ─────────────────────────────────────────────────────────────

GRANT ALL ON public.profiles TO authenticated, anon;
GRANT ALL ON public.fixed_expenses TO authenticated, anon;
GRANT ALL ON public.transactions TO authenticated, anon;
GRANT ALL ON public.impulse_items TO authenticated, anon;

-- ─────────────────────────────────────────────────────────────
-- Row Level Security (RLS)
-- ─────────────────────────────────────────────────────────────

ALTER TABLE public.profiles       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.impulse_items  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuários gerenciam o próprio perfil" ON public.profiles;
CREATE POLICY "Usuários gerenciam o próprio perfil" ON public.profiles
  FOR ALL TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Usuários gerenciam suas contas fixas" ON public.fixed_expenses;
CREATE POLICY "Usuários gerenciam suas contas fixas" ON public.fixed_expenses
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuários gerenciam suas transações" ON public.transactions;
CREATE POLICY "Usuários gerenciam suas transações" ON public.transactions
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Usuários gerenciam seus itens em quarentena" ON public.impulse_items;
CREATE POLICY "Usuários gerenciam seus itens em quarentena" ON public.impulse_items
  FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

