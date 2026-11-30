-- Canonical per-user RLS for the financial domain.
-- This migration expects the six tables to have been created by the schema
-- migration. It intentionally does not change ownership columns or constraints.

DO $$
DECLARE
  missing_tables text;
BEGIN
  SELECT string_agg(expected.table_name, ', ' ORDER BY expected.table_name)
    INTO missing_tables
  FROM (
    VALUES
      ('profiles'),
      ('transactions'),
      ('impulse_items'),
      ('fixed_expenses'),
      ('custom_buckets'),
      ('future_contributions')
  ) AS expected(table_name)
  LEFT JOIN pg_catalog.pg_namespace AS namespace
    ON namespace.nspname = 'public'
  LEFT JOIN pg_catalog.pg_class AS relation
    ON relation.relnamespace = namespace.oid
   AND relation.relname = expected.table_name
  WHERE relation.oid IS NULL
     OR relation.relkind NOT IN ('r', 'p');

  IF missing_tables IS NOT NULL THEN
    RAISE EXCEPTION
      'Financial RLS migration requires missing public tables: %',
      missing_tables;
  END IF;
END
$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.impulse_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.future_contributions ENABLE ROW LEVEL SECURITY;

-- Remove every previous policy on these tables. This prevents an older
-- permissive FOR ALL/dev policy from being OR-combined with the canonical rules.
DO $$
DECLARE
  existing_policy record;
BEGIN
  FOR existing_policy IN
    SELECT schemaname, tablename, policyname
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'profiles',
        'transactions',
        'impulse_items',
        'fixed_expenses',
        'custom_buckets',
        'future_contributions'
      )
  LOOP
    EXECUTE format(
      'DROP POLICY %I ON %I.%I',
      existing_policy.policyname,
      existing_policy.schemaname,
      existing_policy.tablename
    );
  END LOOP;
END
$$;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.transactions FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.impulse_items FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.fixed_expenses FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.custom_buckets FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.future_contributions FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.transactions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.impulse_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fixed_expenses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.custom_buckets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.future_contributions TO authenticated;

-- Supabase service_role bypasses RLS, but explicit table privileges keep
-- legitimate server-side maintenance possible without exposing the role.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.transactions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.impulse_items TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fixed_expenses TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.custom_buckets TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.future_contributions TO service_role;

-- profiles.id is the authenticated user's auth.users.id in the current model.
CREATE POLICY profiles_select_own
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = id);

CREATE POLICY profiles_insert_own
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY profiles_update_own
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY profiles_delete_own
  ON public.profiles
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = id);

CREATE POLICY transactions_select_own
  ON public.transactions
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY transactions_insert_own
  ON public.transactions
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY transactions_update_own
  ON public.transactions
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY transactions_delete_own
  ON public.transactions
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY impulse_items_select_own
  ON public.impulse_items
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY impulse_items_insert_own
  ON public.impulse_items
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY impulse_items_update_own
  ON public.impulse_items
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY impulse_items_delete_own
  ON public.impulse_items
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY fixed_expenses_select_own
  ON public.fixed_expenses
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY fixed_expenses_insert_own
  ON public.fixed_expenses
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY fixed_expenses_update_own
  ON public.fixed_expenses
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY fixed_expenses_delete_own
  ON public.fixed_expenses
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY custom_buckets_select_own
  ON public.custom_buckets
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY custom_buckets_insert_own
  ON public.custom_buckets
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY custom_buckets_update_own
  ON public.custom_buckets
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY custom_buckets_delete_own
  ON public.custom_buckets
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY future_contributions_select_own
  ON public.future_contributions
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY future_contributions_insert_own
  ON public.future_contributions
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY future_contributions_update_own
  ON public.future_contributions
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY future_contributions_delete_own
  ON public.future_contributions
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);
