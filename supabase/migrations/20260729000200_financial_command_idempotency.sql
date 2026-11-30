-- ADR: financial commands can touch more than one destination table, so a
-- destination-only idempotency column is insufficient. A central receipt plus
-- one transactional RPC makes the receipt and every financial effect commit or
-- roll back together. The unique (user_id, idempotency_key) constraint is the
-- final concurrency guarantee.

CREATE TABLE IF NOT EXISTS public.financial_command_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  command_type TEXT NOT NULL CHECK (
    command_type IN (
      'log_transaction',
      'impulse_quarantine',
      'future_contribution',
      'buy_impulse',
      'cancel_subscription'
    )
  ),
  request_payload JSONB NOT NULL,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT financial_command_receipts_user_key_unique
    UNIQUE (user_id, idempotency_key),
  CONSTRAINT financial_command_receipts_key_length
    CHECK (length(idempotency_key) BETWEEN 8 AND 128)
);

ALTER TABLE public.financial_command_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.financial_command_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.financial_command_receipts
  TO service_role;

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
  v_description TEXT;
  v_category TEXT;
  v_transaction_type TEXT;
  v_contribution_type TEXT;
  v_quarantine_hours INTEGER;
  v_target_id UUID;
  v_transaction_id UUID;
  v_impulse_id UUID;
  v_contribution_id UUID;
  v_expense_title TEXT;
  v_expense_archived BOOLEAN;
  v_impulse_status TEXT;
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
    'buy_impulse',
    'cancel_subscription'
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

  -- Validate before claiming a receipt. Any later exception also rolls the
  -- receipt back because the function runs in the caller's transaction.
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
        OR v_amount::text IN ('NaN', 'Infinity', '-Infinity')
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
      IF v_contribution_type NOT IN (
        'monthly_quota',
        'adhoc_deposit',
        'month_end_savings'
      ) THEN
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
        OR v_amount::text IN ('NaN', 'Infinity', '-Infinity')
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

    WHEN 'future_contribution' THEN
      v_amount := NULLIF(p_payload ->> 'amount', '')::NUMERIC;
      v_description := btrim(COALESCE(p_payload ->> 'description', ''));
      v_contribution_type := COALESCE(p_payload ->> 'type', 'adhoc_deposit');

      IF v_amount IS NULL
        OR v_amount::text IN ('NaN', 'Infinity', '-Infinity')
        OR v_amount <= 0
        OR v_description = ''
      THEN
        RAISE EXCEPTION USING
          ERRCODE = '22023',
          MESSAGE = 'A positive amount and description are required.';
      END IF;
      IF v_contribution_type NOT IN (
        'monthly_quota',
        'adhoc_deposit',
        'month_end_savings'
      ) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid contribution type.';
      END IF;

    WHEN 'buy_impulse' THEN
      v_target_id := NULLIF(p_payload ->> 'item_id', '')::UUID;
      v_category := p_payload ->> 'category';
      IF v_target_id IS NULL OR v_category NOT IN ('survival', 'future', 'free') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid impulse purchase.';
      END IF;

    WHEN 'cancel_subscription' THEN
      v_target_id := NULLIF(p_payload ->> 'expense_id', '')::UUID;
      IF v_target_id IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid subscription.';
      END IF;
  END CASE;

  INSERT INTO public.financial_command_receipts (
    user_id,
    idempotency_key,
    command_type,
    request_payload
  )
  VALUES (
    v_user_id,
    p_idempotency_key,
    p_command_type,
    p_payload
  )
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
        user_id,
        amount,
        description,
        category,
        type
      )
      VALUES (
        v_user_id,
        v_amount,
        v_description,
        v_category,
        v_transaction_type
      )
      RETURNING id INTO v_transaction_id;

      IF v_transaction_type = 'income' THEN
        INSERT INTO public.profiles AS existing_profile (id, monthly_income)
        VALUES (v_user_id, v_amount)
        ON CONFLICT (id) DO UPDATE
          SET monthly_income = COALESCE(existing_profile.monthly_income, 0)
            + EXCLUDED.monthly_income,
              updated_at = now();
      ELSIF v_category = 'future' THEN
        INSERT INTO public.future_contributions (
          user_id,
          amount,
          type,
          description
        )
        VALUES (
          v_user_id,
          v_amount,
          v_contribution_type,
          v_description
        )
        RETURNING id INTO v_contribution_id;
      END IF;

      v_result := jsonb_strip_nulls(jsonb_build_object(
        'kind', 'transaction',
        'transactionId', v_transaction_id,
        'futureContributionId', v_contribution_id
      ));

    WHEN 'impulse_quarantine' THEN
      INSERT INTO public.impulse_items (
        user_id,
        title,
        amount,
        unlocks_at,
        status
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
        user_id,
        amount,
        type,
        description
      )
      VALUES (
        v_user_id,
        v_amount,
        v_contribution_type,
        v_description
      )
      RETURNING id INTO v_contribution_id;

      v_result := jsonb_build_object(
        'kind', 'future_contribution',
        'futureContributionId', v_contribution_id
      );

    WHEN 'buy_impulse' THEN
      SELECT title, amount, status
        INTO v_description, v_amount, v_impulse_status
      FROM public.impulse_items
      WHERE id = v_target_id
        AND user_id = v_user_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Impulse item not found.';
      END IF;
      IF v_impulse_status <> 'pending' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Impulse item is already resolved.';
      END IF;

      UPDATE public.impulse_items
      SET status = 'bought'
      WHERE id = v_target_id
        AND user_id = v_user_id;

      INSERT INTO public.transactions (
        user_id,
        amount,
        description,
        category,
        type
      )
      VALUES (
        v_user_id,
        v_amount,
        v_description,
        v_category,
        'expense'
      )
      RETURNING id INTO v_transaction_id;

      v_result := jsonb_build_object(
        'kind', 'impulse_purchase',
        'impulseItemId', v_target_id,
        'transactionId', v_transaction_id
      );

    WHEN 'cancel_subscription' THEN
      SELECT title, amount, archived
        INTO v_expense_title, v_amount, v_expense_archived
      FROM public.fixed_expenses
      WHERE id = v_target_id
        AND user_id = v_user_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Subscription not found.';
      END IF;
      IF v_expense_archived THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Subscription is already archived.';
      END IF;

      UPDATE public.fixed_expenses
      SET archived = true
      WHERE id = v_target_id
        AND user_id = v_user_id;

      v_description := 'Economia de assinatura: ' || v_expense_title;

      INSERT INTO public.transactions (
        user_id,
        amount,
        description,
        category,
        type
      )
      VALUES (
        v_user_id,
        v_amount,
        v_description,
        'future',
        'expense'
      )
      RETURNING id INTO v_transaction_id;

      INSERT INTO public.future_contributions (
        user_id,
        amount,
        type,
        description
      )
      VALUES (
        v_user_id,
        v_amount,
        'adhoc_deposit',
        v_description
      )
      RETURNING id INTO v_contribution_id;

      v_result := jsonb_build_object(
        'kind', 'subscription_cancelled',
        'expenseId', v_target_id,
        'transactionId', v_transaction_id,
        'futureContributionId', v_contribution_id
      );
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
