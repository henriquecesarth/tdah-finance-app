-- ─────────────────────────────────────────────────────────────
-- TDAH Finance — PostgreSQL Performance Indexes (Supabase)
-- ─────────────────────────────────────────────────────────────

-- 1. Aceleração de busca de transações por usuário ordenadas por data
CREATE INDEX IF NOT EXISTS idx_transactions_user_created 
ON public.transactions (user_id, created_at DESC);

-- 2. Filtro rápido por categoria de pote (Sobrevivência, Futuro, Livre)
CREATE INDEX IF NOT EXISTS idx_transactions_user_category 
ON public.transactions (user_id, category);

-- 3. Aceleração de itens na Quarentena de Impulsos por status (pending/bought/cancelled)
CREATE INDEX IF NOT EXISTS idx_impulse_user_status 
ON public.impulse_items (user_id, status);

-- 4. Busca instantânea de despesas fixas do Pote Sobrevivência por usuário
CREATE INDEX IF NOT EXISTS idx_fixed_expenses_user 
ON public.fixed_expenses (user_id);
