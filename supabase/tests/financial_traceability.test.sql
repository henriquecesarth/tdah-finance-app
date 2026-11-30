\set ON_ERROR_STOP on

-- Run only after all migrations, against an isolated/local database.
BEGIN;

INSERT INTO public.financial_events (
  id,
  user_id,
  event_type,
  amount,
  currency,
  source_entity_type,
  destination_entity_type,
  destination_entity_id,
  request_id,
  metadata
)
VALUES
  (
    '71000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    'income_created',
    10,
    'BRL',
    'external',
    'transaction',
    '20000000-0000-0000-0000-000000000001',
    'trace-test-user-a',
    '{"category":"extra_income"}'
  ),
  (
    '71000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000002',
    'expense_created',
    20,
    'BRL',
    'bucket',
    'transaction',
    '20000000-0000-0000-0000-000000000002',
    'trace-test-user-b',
    '{"category":"free"}'
  );

DO $$
BEGIN
  UPDATE public.financial_events
  SET amount = 999
  WHERE id = '71000000-0000-0000-0000-000000000001';
  RAISE EXCEPTION 'Financial event UPDATE unexpectedly succeeded';
EXCEPTION
  WHEN SQLSTATE '55000' THEN NULL;
END
$$;

DO $$
BEGIN
  DELETE FROM public.financial_events
  WHERE id = '71000000-0000-0000-0000-000000000001';
  RAISE EXCEPTION 'Financial event DELETE unexpectedly succeeded';
EXCEPTION
  WHEN SQLSTATE '55000' THEN NULL;
END
$$;

DO $$
BEGIN
  INSERT INTO public.financial_events (
    user_id,
    event_type,
    amount,
    source_entity_type,
    request_id,
    metadata
  )
  VALUES (
    '10000000-0000-0000-0000-000000000001',
    'operation_correction',
    10,
    'transaction',
    'missing-correction-reference',
    '{}'
  );
  RAISE EXCEPTION 'Correction without corrects_event_id unexpectedly succeeded';
EXCEPTION
  WHEN check_violation THEN NULL;
END
$$;

SELECT set_config(
  'request.jwt.claims',
  '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}',
  true
);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  own_rows INTEGER;
  foreign_rows INTEGER;
BEGIN
  SELECT count(*) INTO own_rows
  FROM public.financial_events
  WHERE user_id = '10000000-0000-0000-0000-000000000001';
  IF own_rows <> 1 THEN
    RAISE EXCEPTION 'User A cannot read own financial events';
  END IF;

  SELECT count(*) INTO foreign_rows
  FROM public.financial_events
  WHERE user_id = '10000000-0000-0000-0000-000000000002';
  IF foreign_rows <> 0 THEN
    RAISE EXCEPTION 'User A can read user B financial events';
  END IF;
END
$$;

DO $$
BEGIN
  INSERT INTO public.financial_events (
    user_id,
    event_type,
    amount,
    source_entity_type,
    request_id,
    metadata
  )
  VALUES (
    '10000000-0000-0000-0000-000000000001',
    'future_contribution',
    1,
    'external',
    'forbidden-direct-insert',
    '{}'
  );
  RAISE EXCEPTION 'Authenticated direct event INSERT unexpectedly succeeded';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END
$$;

RESET ROLE;
SELECT 'financial traceability tests passed' AS result;
ROLLBACK;
