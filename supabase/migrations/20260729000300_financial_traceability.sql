-- ADR: operational tables preserve current application state, but they do not
-- explain every state transition and can be corrected. financial_events is the
-- minimal append-only explanation layer. It is written in the same transaction
-- as each command and never updated or deleted; corrections reference the event
-- they compensate.

CREATE TABLE public.financial_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'income_created',
      'expense_created',
      'future_contribution',
      'future_withdrawal',
      'quarantine_status_changed',
      'subscription_savings',
      'bucket_transfer',
      'operation_correction',
      'operation_reversal'
    )
  ),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL'
    CHECK (currency ~ '^[A-Z]{3}$'),
  source_entity_type TEXT,
  source_entity_id TEXT,
  destination_entity_type TEXT,
  destination_entity_id TEXT,
  request_id TEXT NOT NULL CHECK (length(request_id) BETWEEN 8 AND 128),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(metadata) = 'object'),
  corrects_event_id UUID REFERENCES public.financial_events(id) ON DELETE RESTRICT,
  CONSTRAINT financial_events_request_type_unique
    UNIQUE (user_id, request_id, event_type),
  CONSTRAINT financial_events_has_entity
    CHECK (source_entity_type IS NOT NULL OR destination_entity_type IS NOT NULL),
  CONSTRAINT financial_events_correction_reference
    CHECK (
      event_type NOT IN ('operation_correction', 'operation_reversal')
      OR corrects_event_id IS NOT NULL
    )
);

CREATE INDEX financial_events_user_occurred_idx
  ON public.financial_events (user_id, occurred_at DESC);
CREATE INDEX financial_events_corrects_idx
  ON public.financial_events (corrects_event_id)
  WHERE corrects_event_id IS NOT NULL;

ALTER TABLE public.financial_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.financial_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.financial_events TO authenticated;
GRANT SELECT, INSERT ON TABLE public.financial_events TO service_role;

CREATE POLICY financial_events_select_own
  ON public.financial_events
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.reject_financial_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION USING
    ERRCODE = '55000',
    MESSAGE = 'Financial events are append-only; use a compensating event.';
END
$$;

CREATE TRIGGER financial_events_are_append_only
  BEFORE UPDATE OR DELETE ON public.financial_events
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_financial_event_mutation();

REVOKE ALL ON FUNCTION public.reject_financial_event_mutation()
  FROM PUBLIC, anon, authenticated;

ALTER TABLE public.transactions
  ADD COLUMN voided_at TIMESTAMPTZ,
  ADD COLUMN void_reason TEXT CHECK (void_reason IN ('corrected', 'reversed')),
  ADD COLUMN replacement_transaction_id UUID
    REFERENCES public.transactions(id) ON DELETE RESTRICT;

ALTER TABLE public.transactions
  ADD CONSTRAINT transactions_void_state_consistent CHECK (
    (voided_at IS NULL AND void_reason IS NULL AND replacement_transaction_id IS NULL)
    OR
    (voided_at IS NOT NULL AND void_reason = 'reversed' AND replacement_transaction_id IS NULL)
    OR
    (voided_at IS NOT NULL AND void_reason = 'corrected' AND replacement_transaction_id IS NOT NULL)
  );

-- New financial rows must pass through execute_financial_command so their
-- operational effect and audit event commit together. DELETE remains available
-- for the explicit account-reset flow; it cannot erase financial_events.
REVOKE INSERT, UPDATE ON TABLE public.transactions FROM authenticated;
REVOKE INSERT, UPDATE ON TABLE public.future_contributions FROM authenticated;
REVOKE INSERT, UPDATE ON TABLE public.impulse_items FROM authenticated;

ALTER TABLE public.future_contributions
  DROP CONSTRAINT IF EXISTS future_contributions_type_check;
ALTER TABLE public.future_contributions
  ADD CONSTRAINT future_contributions_type_check CHECK (
    type IN ('monthly_quota', 'adhoc_deposit', 'month_end_savings', 'withdrawal')
  );

ALTER TABLE public.financial_command_receipts
  DROP CONSTRAINT IF EXISTS financial_command_receipts_command_type_check;
ALTER TABLE public.financial_command_receipts
  ADD CONSTRAINT financial_command_receipts_command_type_check CHECK (
    command_type IN (
      'log_transaction',
      'impulse_quarantine',
      'future_contribution',
      'future_withdrawal',
      'buy_impulse',
      'update_impulse_status',
      'cancel_subscription',
      'bucket_transfer',
      'correct_transaction',
      'reverse_transaction'
    )
  );

-- Existing transactions receive a deterministic provenance event. This does
-- not invent later transitions: it only records the immutable row and its
-- original timestamp so future corrections can reference it.
INSERT INTO public.financial_events (
  user_id,
  event_type,
  amount,
  currency,
  source_entity_type,
  source_entity_id,
  destination_entity_type,
  destination_entity_id,
  request_id,
  occurred_at,
  metadata
)
SELECT
  txn.user_id,
  CASE
    WHEN txn.type = 'income' OR txn.category = 'extra_income'
      THEN 'income_created'
    ELSE 'expense_created'
  END,
  txn.amount,
  'BRL',
  CASE
    WHEN txn.type = 'income' OR txn.category = 'extra_income'
      THEN 'external'
    ELSE 'bucket'
  END,
  CASE
    WHEN txn.type = 'income' OR txn.category = 'extra_income'
      THEN NULL
    ELSE txn.category
  END,
  'transaction',
  txn.id::TEXT,
  'backfill:transaction:' || txn.id::TEXT,
  txn.created_at,
  jsonb_build_object(
    'backfilled', true,
    'category', txn.category,
    'transactionType', txn.type
  )
FROM public.transactions AS txn
ON CONFLICT (user_id, request_id, event_type) DO NOTHING;

CREATE OR REPLACE FUNCTION public.execute_financial_command(
  p_idempotency_key TEXT,
  p_command_type TEXT,
  p_payload JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_receipt_id UUID;
  v_existing_type TEXT;
  v_existing_payload JSONB;
  v_existing_result JSONB;
  v_result JSONB;
  v_amount NUMERIC;
  v_original_amount NUMERIC;
  v_description TEXT;
  v_category TEXT;
  v_original_category TEXT;
  v_transaction_type TEXT;
  v_original_type TEXT;
  v_contribution_type TEXT;
  v_quarantine_hours INTEGER;
  v_target_id UUID;
  v_transaction_id UUID;
  v_replacement_transaction_id UUID;
  v_impulse_id UUID;
  v_contribution_id UUID;
  v_event_id UUID;
  v_secondary_event_id UUID;
  v_corrected_event_id UUID;
  v_expense_title TEXT;
  v_expense_archived BOOLEAN;
  v_impulse_status TEXT;
  v_new_status TEXT;
  v_source_bucket TEXT;
  v_destination_bucket TEXT;
  v_income_delta NUMERIC;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '28000',
      MESSAGE = 'Authenticated user required.';
  END IF;

  p_idempotency_key := btrim(COALESCE(p_idempotency_key, ''));
  IF length(p_idempotency_key) NOT BETWEEN 8 AND 128 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'idempotencyKey must contain between 8 and 128 characters.';
  END IF;

  IF p_command_type NOT IN (
    'log_transaction',
    'impulse_quarantine',
    'future_contribution',
    'future_withdrawal',
    'buy_impulse',
    'update_impulse_status',
    'cancel_subscription',
    'bucket_transfer',
    'correct_transaction',
    'reverse_transaction'
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Unsupported financial command.';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'Financial command payload must be an object.';
  END IF;

  CASE p_command_type
    WHEN 'log_transaction' THEN
      v_amount := NULLIF(p_payload ->> 'amount', '')::NUMERIC;
      v_description := btrim(COALESCE(p_payload ->> 'description', ''));
      v_category := p_payload ->> 'category';
      v_transaction_type := COALESCE(p_payload ->> 'type', 'expense');
      v_contribution_type := COALESCE(
        p_payload ->> 'contribution_type',
        'adhoc_deposit'
      );

      IF v_amount IS NULL
        OR v_amount::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR v_amount <= 0
        OR v_description = ''
      THEN
        RAISE EXCEPTION USING
          ERRCODE = '22023',
          MESSAGE = 'A positive amount and description are required.';
      END IF;
      IF v_transaction_type NOT IN ('expense', 'income') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid transaction type.';
      END IF;
      IF v_category NOT IN ('survival', 'future', 'free', 'extra_income') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid transaction category.';
      END IF;
      IF v_contribution_type NOT IN ('monthly_quota', 'adhoc_deposit', 'month_end_savings') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid contribution type.';
      END IF;

    WHEN 'impulse_quarantine' THEN
      v_amount := NULLIF(p_payload ->> 'amount', '')::NUMERIC;
      v_description := btrim(COALESCE(p_payload ->> 'description', ''));
      v_quarantine_hours := COALESCE(
        NULLIF(p_payload ->> 'quarantine_hours', '')::INTEGER,
        48
      );
      IF v_amount IS NULL
        OR v_amount::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR v_amount <= 0
        OR v_description = ''
      THEN
        RAISE EXCEPTION USING
          ERRCODE = '22023',
          MESSAGE = 'A positive amount and description are required.';
      END IF;
      IF v_quarantine_hours NOT BETWEEN 1 AND 720 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid quarantine duration.';
      END IF;

    WHEN 'future_contribution', 'future_withdrawal' THEN
      v_amount := NULLIF(p_payload ->> 'amount', '')::NUMERIC;
      v_description := btrim(COALESCE(p_payload ->> 'description', ''));
      v_contribution_type := COALESCE(p_payload ->> 'type', 'adhoc_deposit');
      IF v_amount IS NULL
        OR v_amount::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR v_amount <= 0
        OR v_description = ''
      THEN
        RAISE EXCEPTION USING
          ERRCODE = '22023',
          MESSAGE = 'A positive amount and description are required.';
      END IF;
      IF p_command_type = 'future_contribution'
        AND v_contribution_type NOT IN ('monthly_quota', 'adhoc_deposit', 'month_end_savings')
      THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid contribution type.';
      END IF;

    WHEN 'buy_impulse' THEN
      v_target_id := NULLIF(p_payload ->> 'item_id', '')::UUID;
      v_category := p_payload ->> 'category';
      IF v_target_id IS NULL OR v_category NOT IN ('survival', 'future', 'free') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid impulse purchase.';
      END IF;

    WHEN 'update_impulse_status' THEN
      v_target_id := NULLIF(p_payload ->> 'item_id', '')::UUID;
      v_new_status := p_payload ->> 'status';
      IF v_target_id IS NULL OR v_new_status NOT IN ('bought', 'cancelled') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid impulse status.';
      END IF;

    WHEN 'cancel_subscription' THEN
      v_target_id := NULLIF(p_payload ->> 'expense_id', '')::UUID;
      IF v_target_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid subscription.';
      END IF;

    WHEN 'bucket_transfer' THEN
      v_amount := NULLIF(p_payload ->> 'amount', '')::NUMERIC;
      v_description := btrim(COALESCE(p_payload ->> 'description', ''));
      v_source_bucket := btrim(COALESCE(p_payload ->> 'source_bucket', ''));
      v_destination_bucket := btrim(COALESCE(p_payload ->> 'destination_bucket', ''));
      IF v_amount IS NULL
        OR v_amount::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR v_amount <= 0
        OR v_description = ''
        OR v_source_bucket NOT IN ('survival', 'future', 'free', 'tithe')
        OR v_destination_bucket NOT IN ('survival', 'future', 'free', 'tithe')
        OR v_source_bucket = v_destination_bucket
      THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid bucket transfer.';
      END IF;

    WHEN 'correct_transaction' THEN
      v_target_id := NULLIF(p_payload ->> 'transaction_id', '')::UUID;
      v_amount := NULLIF(p_payload ->> 'amount', '')::NUMERIC;
      v_description := btrim(COALESCE(p_payload ->> 'description', ''));
      v_category := p_payload ->> 'category';
      v_transaction_type := COALESCE(p_payload ->> 'type', 'expense');
      IF v_target_id IS NULL
        OR v_amount IS NULL
        OR v_amount::TEXT IN ('NaN', 'Infinity', '-Infinity')
        OR v_amount <= 0
        OR v_description = ''
        OR v_category NOT IN ('survival', 'future', 'free', 'extra_income')
        OR v_transaction_type NOT IN ('expense', 'income')
      THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid correction.';
      END IF;
      IF (v_transaction_type = 'income') <> (v_category = 'extra_income') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Income category is inconsistent.';
      END IF;

    WHEN 'reverse_transaction' THEN
      v_target_id := NULLIF(p_payload ->> 'transaction_id', '')::UUID;
      IF v_target_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid reversal.';
      END IF;
  END CASE;

  INSERT INTO public.financial_command_receipts (
    user_id,
    idempotency_key,
    command_type,
    request_payload
  )
  VALUES (v_user_id, p_idempotency_key, p_command_type, p_payload)
  ON CONFLICT (user_id, idempotency_key) DO NOTHING
  RETURNING id INTO v_receipt_id;

  IF v_receipt_id IS NULL THEN
    SELECT command_type, request_payload, result
      INTO v_existing_type, v_existing_payload, v_existing_result
    FROM public.financial_command_receipts
    WHERE user_id = v_user_id
      AND idempotency_key = p_idempotency_key;

    IF v_existing_type IS DISTINCT FROM p_command_type
       OR v_existing_payload IS DISTINCT FROM p_payload THEN
      RAISE EXCEPTION USING
        ERRCODE = '22023',
        MESSAGE = 'idempotencyKey was already used for another command.';
    END IF;
    IF v_existing_result IS NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = '40001',
        MESSAGE = 'Financial command is not complete; retry the request.';
    END IF;
    RETURN v_existing_result;
  END IF;

  CASE p_command_type
    WHEN 'log_transaction' THEN
      IF v_transaction_type = 'income' OR v_category = 'extra_income' THEN
        v_transaction_type := 'income';
        v_category := 'extra_income';
      ELSE
        v_transaction_type := 'expense';
      END IF;

      INSERT INTO public.transactions (
        user_id, amount, description, category, type
      )
      VALUES (
        v_user_id, v_amount, v_description, v_category, v_transaction_type
      )
      RETURNING id INTO v_transaction_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id,
        CASE WHEN v_transaction_type = 'income' THEN 'income_created' ELSE 'expense_created' END,
        v_amount,
        'BRL',
        CASE WHEN v_transaction_type = 'income' THEN 'external' ELSE 'bucket' END,
        CASE WHEN v_transaction_type = 'income' THEN NULL ELSE v_category END,
        'transaction',
        v_transaction_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('category', v_category, 'transactionType', v_transaction_type)
      )
      RETURNING id INTO v_event_id;

      IF v_transaction_type = 'income' THEN
        INSERT INTO public.profiles AS existing_profile (id, monthly_income)
        VALUES (v_user_id, v_amount)
        ON CONFLICT (id) DO UPDATE
          SET monthly_income = COALESCE(existing_profile.monthly_income, 0)
            + EXCLUDED.monthly_income,
              updated_at = now();
      ELSIF v_category = 'future' THEN
        INSERT INTO public.future_contributions (
          user_id, amount, type, description
        )
        VALUES (
          v_user_id, v_amount, v_contribution_type, v_description
        )
        RETURNING id INTO v_contribution_id;

        INSERT INTO public.financial_events (
          user_id, event_type, amount, currency,
          source_entity_type, source_entity_id,
          destination_entity_type, destination_entity_id,
          request_id, metadata
        )
        VALUES (
          v_user_id, 'future_contribution', v_amount, 'BRL',
          'transaction', v_transaction_id::TEXT,
          'future_contribution', v_contribution_id::TEXT,
          p_idempotency_key,
          jsonb_build_object('contributionType', v_contribution_type)
        )
        RETURNING id INTO v_secondary_event_id;
      END IF;

      v_result := jsonb_strip_nulls(jsonb_build_object(
        'kind', 'transaction',
        'transactionId', v_transaction_id,
        'futureContributionId', v_contribution_id,
        'eventId', v_event_id,
        'secondaryEventId', v_secondary_event_id
      ));

    WHEN 'impulse_quarantine' THEN
      INSERT INTO public.impulse_items (
        user_id, title, amount, unlocks_at, status
      )
      VALUES (
        v_user_id,
        v_description,
        v_amount,
        now() + make_interval(hours => v_quarantine_hours),
        'pending'
      )
      RETURNING id INTO v_impulse_id;

      v_result := jsonb_build_object(
        'kind', 'impulse_item',
        'impulseItemId', v_impulse_id
      );

    WHEN 'future_contribution' THEN
      INSERT INTO public.future_contributions (
        user_id, amount, type, description
      )
      VALUES (
        v_user_id, v_amount, v_contribution_type, v_description
      )
      RETURNING id INTO v_contribution_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'future_contribution', v_amount, 'BRL',
        'external',
        'future_contribution', v_contribution_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('contributionType', v_contribution_type)
      )
      RETURNING id INTO v_event_id;

      v_result := jsonb_build_object(
        'kind', 'future_contribution',
        'futureContributionId', v_contribution_id,
        'eventId', v_event_id
      );

    WHEN 'future_withdrawal' THEN
      INSERT INTO public.future_contributions (
        user_id, amount, type, description
      )
      VALUES (
        v_user_id, -v_amount, 'withdrawal', v_description
      )
      RETURNING id INTO v_contribution_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'future_withdrawal', v_amount, 'BRL',
        'bucket', 'future',
        'external',
        p_idempotency_key,
        '{}'::JSONB
      )
      RETURNING id INTO v_event_id;

      v_result := jsonb_build_object(
        'kind', 'future_withdrawal',
        'futureContributionId', v_contribution_id,
        'eventId', v_event_id
      );

    WHEN 'buy_impulse' THEN
      SELECT title, amount, status
        INTO v_description, v_amount, v_impulse_status
      FROM public.impulse_items
      WHERE id = v_target_id AND user_id = v_user_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Impulse item not found.';
      END IF;
      IF v_impulse_status <> 'pending' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Impulse item is already resolved.';
      END IF;

      UPDATE public.impulse_items SET status = 'bought'
      WHERE id = v_target_id AND user_id = v_user_id;

      INSERT INTO public.transactions (
        user_id, amount, description, category, type
      )
      VALUES (
        v_user_id, v_amount, v_description, v_category, 'expense'
      )
      RETURNING id INTO v_transaction_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'quarantine_status_changed', v_amount, 'BRL',
        'impulse_item', v_target_id::TEXT,
        'transaction', v_transaction_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('previousStatus', 'pending', 'status', 'bought')
      )
      RETURNING id INTO v_event_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'expense_created', v_amount, 'BRL',
        'impulse_item', v_target_id::TEXT,
        'transaction', v_transaction_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('category', v_category, 'transactionType', 'expense')
      )
      RETURNING id INTO v_secondary_event_id;

      v_result := jsonb_build_object(
        'kind', 'impulse_purchase',
        'impulseItemId', v_target_id,
        'transactionId', v_transaction_id,
        'eventId', v_event_id,
        'secondaryEventId', v_secondary_event_id
      );

    WHEN 'update_impulse_status' THEN
      SELECT amount, status
        INTO v_amount, v_impulse_status
      FROM public.impulse_items
      WHERE id = v_target_id AND user_id = v_user_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Impulse item not found.';
      END IF;
      IF v_impulse_status <> 'pending' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Impulse item is already resolved.';
      END IF;

      UPDATE public.impulse_items SET status = v_new_status
      WHERE id = v_target_id AND user_id = v_user_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'quarantine_status_changed', v_amount, 'BRL',
        'impulse_item', v_target_id::TEXT,
        'impulse_item', v_target_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('previousStatus', v_impulse_status, 'status', v_new_status)
      )
      RETURNING id INTO v_event_id;

      v_result := jsonb_build_object(
        'kind', 'impulse_status_changed',
        'impulseItemId', v_target_id,
        'eventId', v_event_id
      );

    WHEN 'cancel_subscription' THEN
      SELECT title, amount, archived
        INTO v_expense_title, v_amount, v_expense_archived
      FROM public.fixed_expenses
      WHERE id = v_target_id AND user_id = v_user_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Subscription not found.';
      END IF;
      IF v_expense_archived THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Subscription is already archived.';
      END IF;

      UPDATE public.fixed_expenses SET archived = true
      WHERE id = v_target_id AND user_id = v_user_id;

      v_description := 'Economia de assinatura: ' || v_expense_title;

      INSERT INTO public.transactions (
        user_id, amount, description, category, type
      )
      VALUES (
        v_user_id, v_amount, v_description, 'future', 'expense'
      )
      RETURNING id INTO v_transaction_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'expense_created', v_amount, 'BRL',
        'fixed_expense', v_target_id::TEXT,
        'transaction', v_transaction_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('category', 'future', 'transactionType', 'expense')
      );

      INSERT INTO public.future_contributions (
        user_id, amount, type, description
      )
      VALUES (
        v_user_id, v_amount, 'adhoc_deposit', v_description
      )
      RETURNING id INTO v_contribution_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'subscription_savings', v_amount, 'BRL',
        'fixed_expense', v_target_id::TEXT,
        'future_contribution', v_contribution_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('archived', true)
      )
      RETURNING id INTO v_event_id;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'future_contribution', v_amount, 'BRL',
        'fixed_expense', v_target_id::TEXT,
        'future_contribution', v_contribution_id::TEXT,
        p_idempotency_key,
        jsonb_build_object('contributionType', 'adhoc_deposit')
      )
      RETURNING id INTO v_secondary_event_id;

      v_result := jsonb_build_object(
        'kind', 'subscription_cancelled',
        'expenseId', v_target_id,
        'transactionId', v_transaction_id,
        'futureContributionId', v_contribution_id,
        'eventId', v_event_id,
        'secondaryEventId', v_secondary_event_id
      );

    WHEN 'bucket_transfer' THEN
      IF v_source_bucket = 'future' THEN
        INSERT INTO public.future_contributions (
          user_id, amount, type, description
        )
        VALUES (
          v_user_id, -v_amount, 'withdrawal', v_description
        )
        RETURNING id INTO v_contribution_id;
      ELSIF v_destination_bucket = 'future' THEN
        INSERT INTO public.future_contributions (
          user_id, amount, type, description
        )
        VALUES (
          v_user_id, v_amount, 'adhoc_deposit', v_description
        )
        RETURNING id INTO v_contribution_id;
      END IF;

      INSERT INTO public.financial_events (
        user_id, event_type, amount, currency,
        source_entity_type, source_entity_id,
        destination_entity_type, destination_entity_id,
        request_id, metadata
      )
      VALUES (
        v_user_id, 'bucket_transfer', v_amount, 'BRL',
        'bucket', v_source_bucket,
        'bucket', v_destination_bucket,
        p_idempotency_key,
        jsonb_strip_nulls(jsonb_build_object(
          'futureContributionId', v_contribution_id
        ))
      )
      RETURNING id INTO v_event_id;

      v_result := jsonb_strip_nulls(jsonb_build_object(
        'kind', 'bucket_transfer',
        'futureContributionId', v_contribution_id,
        'eventId', v_event_id
      ));

    WHEN 'correct_transaction', 'reverse_transaction' THEN
      SELECT amount, category, type
        INTO v_original_amount, v_original_category, v_original_type
      FROM public.transactions
      WHERE id = v_target_id
        AND user_id = v_user_id
        AND voided_at IS NULL
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Active transaction not found.';
      END IF;

      SELECT id INTO v_corrected_event_id
      FROM public.financial_events
      WHERE user_id = v_user_id
        AND destination_entity_type = 'transaction'
        AND destination_entity_id = v_target_id::TEXT
        AND event_type IN ('income_created', 'expense_created')
      ORDER BY occurred_at, id
      LIMIT 1;

      IF v_corrected_event_id IS NULL THEN
        RAISE EXCEPTION USING
          ERRCODE = '55000',
          MESSAGE = 'Transaction provenance event not found.';
      END IF;

      IF p_command_type = 'correct_transaction' THEN
        INSERT INTO public.transactions (
          user_id, amount, description, category, type
        )
        VALUES (
          v_user_id, v_amount, v_description, v_category, v_transaction_type
        )
        RETURNING id INTO v_replacement_transaction_id;

        INSERT INTO public.financial_events (
          user_id, event_type, amount, currency,
          source_entity_type, source_entity_id,
          destination_entity_type, destination_entity_id,
          request_id, metadata
        )
        VALUES (
          v_user_id,
          CASE WHEN v_transaction_type = 'income' THEN 'income_created' ELSE 'expense_created' END,
          v_amount,
          'BRL',
          'correction',
          v_target_id::TEXT,
          'transaction',
          v_replacement_transaction_id::TEXT,
          p_idempotency_key,
          jsonb_build_object('category', v_category, 'transactionType', v_transaction_type)
        )
        RETURNING id INTO v_secondary_event_id;

        UPDATE public.transactions
        SET voided_at = now(),
            void_reason = 'corrected',
            replacement_transaction_id = v_replacement_transaction_id
        WHERE id = v_target_id AND user_id = v_user_id;

        v_income_delta :=
          CASE WHEN v_transaction_type = 'income' THEN v_amount ELSE 0 END
          - CASE WHEN v_original_type = 'income' THEN v_original_amount ELSE 0 END;

        IF v_original_type = 'expense' AND v_original_category = 'future' THEN
          INSERT INTO public.future_contributions (
            user_id, amount, type, description
          )
          VALUES (
            v_user_id, -v_original_amount, 'withdrawal', 'Compensação de correção'
          );
        END IF;
        IF v_transaction_type = 'expense' AND v_category = 'future' THEN
          INSERT INTO public.future_contributions (
            user_id, amount, type, description
          )
          VALUES (
            v_user_id, v_amount, 'adhoc_deposit', v_description
          );
        END IF;

        INSERT INTO public.financial_events (
          user_id, event_type, amount, currency,
          source_entity_type, source_entity_id,
          destination_entity_type, destination_entity_id,
          request_id, metadata, corrects_event_id
        )
        VALUES (
          v_user_id, 'operation_correction', v_amount, 'BRL',
          'transaction', v_target_id::TEXT,
          'transaction', v_replacement_transaction_id::TEXT,
          p_idempotency_key,
          jsonb_build_object(
            'previousCategory', v_original_category,
            'previousTransactionType', v_original_type,
            'category', v_category,
            'transactionType', v_transaction_type
          ),
          v_corrected_event_id
        )
        RETURNING id INTO v_event_id;

        v_result := jsonb_build_object(
          'kind', 'transaction_corrected',
          'transactionId', v_target_id,
          'replacementTransactionId', v_replacement_transaction_id,
          'eventId', v_event_id
        );
      ELSE
        UPDATE public.transactions
        SET voided_at = now(),
            void_reason = 'reversed'
        WHERE id = v_target_id AND user_id = v_user_id;

        v_income_delta :=
          -CASE WHEN v_original_type = 'income' THEN v_original_amount ELSE 0 END;

        IF v_original_type = 'expense' AND v_original_category = 'future' THEN
          INSERT INTO public.future_contributions (
            user_id, amount, type, description
          )
          VALUES (
            v_user_id, -v_original_amount, 'withdrawal', 'Compensação de estorno'
          );
        END IF;

        INSERT INTO public.financial_events (
          user_id, event_type, amount, currency,
          source_entity_type, source_entity_id,
          destination_entity_type,
          request_id, metadata, corrects_event_id
        )
        VALUES (
          v_user_id, 'operation_reversal', v_original_amount, 'BRL',
          'transaction', v_target_id::TEXT,
          'reversal',
          p_idempotency_key,
          jsonb_build_object(
            'category', v_original_category,
            'transactionType', v_original_type
          ),
          v_corrected_event_id
        )
        RETURNING id INTO v_event_id;

        v_result := jsonb_build_object(
          'kind', 'transaction_reversed',
          'transactionId', v_target_id,
          'eventId', v_event_id
        );
      END IF;

      IF v_income_delta <> 0 THEN
        UPDATE public.profiles
        SET monthly_income = GREATEST(
              0,
              COALESCE(monthly_income, 0) + v_income_delta
            ),
            updated_at = now()
        WHERE id = v_user_id;
      END IF;
  END CASE;

  UPDATE public.financial_command_receipts
  SET result = v_result,
      completed_at = now()
  WHERE id = v_receipt_id;

  RETURN v_result;
END
$$;

REVOKE ALL
  ON FUNCTION public.execute_financial_command(TEXT, TEXT, JSONB)
  FROM PUBLIC, anon;
GRANT EXECUTE
  ON FUNCTION public.execute_financial_command(TEXT, TEXT, JSONB)
  TO authenticated;
