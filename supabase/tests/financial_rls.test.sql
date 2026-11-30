\set ON_ERROR_STOP on

-- Run only against an isolated/local Supabase database as a database owner.
-- Every fixture and mutation is wrapped in a transaction and rolled back.
BEGIN;

DO $$
DECLARE
  target record;
  policy_count integer;
  operation_count integer;
BEGIN
  FOR target IN
    SELECT *
    FROM (
      VALUES
        ('profiles'),
        ('transactions'),
        ('impulse_items'),
        ('fixed_expenses'),
        ('custom_buckets'),
        ('future_contributions')
    ) AS expected(table_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class AS relation
      JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'public'
        AND relation.relname = target.table_name
        AND relation.relrowsecurity
    ) THEN
      RAISE EXCEPTION 'RLS is not enabled on public.%', target.table_name;
    END IF;

    SELECT count(*), count(DISTINCT command)
      INTO policy_count, operation_count
    FROM (
      SELECT policy.cmd AS command
      FROM pg_catalog.pg_policies AS policy
      WHERE policy.schemaname = 'public'
        AND policy.tablename = target.table_name
        AND policy.roles = ARRAY['authenticated']::name[]
        AND policy.cmd IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
    ) AS matching_policies;

    IF policy_count <> 4 OR operation_count <> 4 THEN
      RAISE EXCEPTION
        'Expected four authenticated operation policies on public.%, found %',
        target.table_name,
        policy_count;
    END IF;

    IF has_table_privilege('anon', format('public.%I', target.table_name), 'SELECT')
       OR has_table_privilege('anon', format('public.%I', target.table_name), 'INSERT')
       OR has_table_privilege('anon', format('public.%I', target.table_name), 'UPDATE')
       OR has_table_privilege('anon', format('public.%I', target.table_name), 'DELETE') THEN
      RAISE EXCEPTION 'anon still has DML privileges on public.%', target.table_name;
    END IF;
  END LOOP;
END
$$;

-- Stable JWT subjects are sufficient for testing auth.uid(). Constraint triggers
-- are disabled only while privileged fixtures are seeded, avoiding coupling this
-- RLS test to a specific version of the internal auth.users schema.
SET LOCAL session_replication_role = replica;

DELETE FROM public.future_contributions
WHERE user_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002'
);
DELETE FROM public.custom_buckets
WHERE user_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002'
);
DELETE FROM public.impulse_items
WHERE user_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002'
);
DELETE FROM public.transactions
WHERE user_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002'
);
DELETE FROM public.fixed_expenses
WHERE user_id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002'
);
DELETE FROM public.profiles
WHERE id IN (
  '10000000-0000-0000-0000-000000000001',
  '10000000-0000-0000-0000-000000000002'
);

INSERT INTO public.profiles (id, display_name)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'RLS user A'),
  ('10000000-0000-0000-0000-000000000002', 'RLS user B');

INSERT INTO public.transactions (id, user_id, amount, description, category)
VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 10, 'A transaction', 'free'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 20, 'B transaction', 'free');

INSERT INTO public.impulse_items (id, user_id, title, amount, unlocks_at)
VALUES
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'A impulse', 10, now()),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'B impulse', 20, now());

INSERT INTO public.fixed_expenses (id, user_id, title, amount)
VALUES
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'A fixed expense', 10),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'B fixed expense', 20);

INSERT INTO public.custom_buckets (id, user_id, name, key_name)
VALUES
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'A bucket', 'custom'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'B bucket', 'custom');

INSERT INTO public.future_contributions (id, user_id, amount, description)
VALUES
  ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 10, 'A contribution'),
  ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 20, 'B contribution');

SET LOCAL session_replication_role = origin;

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

-- User A sees and updates every own row, but cannot see or update B's rows.
DO $$
DECLARE
  target record;
  own_rows integer;
  foreign_rows integer;
  updated_rows integer;
BEGIN
  FOR target IN
    SELECT *
    FROM (
      VALUES
        ('profiles', 'id'),
        ('transactions', 'user_id'),
        ('impulse_items', 'user_id'),
        ('fixed_expenses', 'user_id'),
        ('custom_buckets', 'user_id'),
        ('future_contributions', 'user_id')
    ) AS expected(table_name, owner_column)
  LOOP
    EXECUTE format(
      'SELECT count(*) FROM public.%I WHERE %I = $1',
      target.table_name,
      target.owner_column
    )
      INTO own_rows
      USING '10000000-0000-0000-0000-000000000001'::uuid;

    IF own_rows < 1 THEN
      RAISE EXCEPTION 'User A cannot read own rows from public.%', target.table_name;
    END IF;

    EXECUTE format(
      'SELECT count(*) FROM public.%I WHERE %I = $1',
      target.table_name,
      target.owner_column
    )
      INTO foreign_rows
      USING '10000000-0000-0000-0000-000000000002'::uuid;

    IF foreign_rows <> 0 THEN
      RAISE EXCEPTION 'User A can read user B rows from public.%', target.table_name;
    END IF;

    EXECUTE format(
      'UPDATE public.%I SET %I = %I WHERE %I = $1',
      target.table_name,
      target.owner_column,
      target.owner_column,
      target.owner_column
    )
      USING '10000000-0000-0000-0000-000000000001'::uuid;
    GET DIAGNOSTICS updated_rows = ROW_COUNT;

    IF updated_rows < 1 THEN
      RAISE EXCEPTION 'User A cannot update own rows from public.%', target.table_name;
    END IF;

    EXECUTE format(
      'UPDATE public.%I SET %I = %I WHERE %I = $1',
      target.table_name,
      target.owner_column,
      target.owner_column,
      target.owner_column
    )
      USING '10000000-0000-0000-0000-000000000002'::uuid;
    GET DIAGNOSTICS updated_rows = ROW_COUNT;

    IF updated_rows <> 0 THEN
      RAISE EXCEPTION 'User A updated user B rows in public.%', target.table_name;
    END IF;
  END LOOP;
END
$$;

RESET ROLE;

-- Free B's profile key so INSERT ownership can be tested instead of hitting a
-- primary-key conflict. It is restored before B's own-access assertion.
DELETE FROM public.profiles
WHERE id = '10000000-0000-0000-0000-000000000002';

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

-- Every attempt by A to insert data attributed to B must fail with RLS 42501.
DO $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES ('10000000-0000-0000-0000-000000000002', 'forbidden');
  RAISE EXCEPTION 'User A inserted a profile for user B';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END
$$;

DO $$
BEGIN
  INSERT INTO public.transactions (user_id, amount, description, category)
  VALUES ('10000000-0000-0000-0000-000000000002', 1, 'forbidden', 'free');
  RAISE EXCEPTION 'User A inserted a transaction for user B';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END
$$;

DO $$
BEGIN
  INSERT INTO public.impulse_items (user_id, title, amount, unlocks_at)
  VALUES ('10000000-0000-0000-0000-000000000002', 'forbidden', 1, now());
  RAISE EXCEPTION 'User A inserted an impulse item for user B';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END
$$;

DO $$
BEGIN
  INSERT INTO public.fixed_expenses (user_id, title, amount)
  VALUES ('10000000-0000-0000-0000-000000000002', 'forbidden', 1);
  RAISE EXCEPTION 'User A inserted a fixed expense for user B';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END
$$;

DO $$
BEGIN
  INSERT INTO public.custom_buckets (user_id, name, key_name)
  VALUES ('10000000-0000-0000-0000-000000000002', 'forbidden', 'custom');
  RAISE EXCEPTION 'User A inserted a custom bucket for user B';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END
$$;

DO $$
BEGIN
  INSERT INTO public.future_contributions (user_id, amount, description)
  VALUES ('10000000-0000-0000-0000-000000000002', 1, 'forbidden');
  RAISE EXCEPTION 'User A inserted a future contribution for user B';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END
$$;

-- A can delete and recreate its own profile, proving own DELETE/INSERT paths.
DELETE FROM public.profiles
WHERE id = '10000000-0000-0000-0000-000000000001';

INSERT INTO public.profiles (id, display_name)
VALUES ('10000000-0000-0000-0000-000000000001', 'RLS user A recreated');

RESET ROLE;

INSERT INTO public.profiles (id, display_name)
VALUES ('10000000-0000-0000-0000-000000000002', 'RLS user B restored');

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

-- User B still sees every own row after all denied operations by A.
DO $$
DECLARE
  target record;
  own_rows integer;
BEGIN
  FOR target IN
    SELECT *
    FROM (
      VALUES
        ('profiles', 'id'),
        ('transactions', 'user_id'),
        ('impulse_items', 'user_id'),
        ('fixed_expenses', 'user_id'),
        ('custom_buckets', 'user_id'),
        ('future_contributions', 'user_id')
    ) AS expected(table_name, owner_column)
  LOOP
    EXECUTE format(
      'SELECT count(*) FROM public.%I WHERE %I = $1',
      target.table_name,
      target.owner_column
    )
      INTO own_rows
      USING '10000000-0000-0000-0000-000000000002'::uuid;

    IF own_rows < 1 THEN
      RAISE EXCEPTION 'User B cannot read own rows from public.%', target.table_name;
    END IF;
  END LOOP;
END
$$;

RESET ROLE;
SELECT 'financial RLS tests passed' AS result;
ROLLBACK;
