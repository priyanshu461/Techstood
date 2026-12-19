-- TechStood Migration: Printable PDF Permission Flag + Reward Points Ledger (Zero-Farming Security)
-- Safe to run multiple times (idempotent).

-- 1. Admin/Teacher-controlled printable PDF permission (default false = View Only / Print Locked)
ALTER TABLE public.recorded_lessons
  ADD COLUMN IF NOT EXISTS allow_print boolean NOT NULL DEFAULT false;

-- 2. Dynamic student Reward Points ledger
-- Rates: +5 class_complete, +2 pdf_read, +30 test_complete | 100 pts = ₹1 off (min ₹350 order)
CREATE TABLE IF NOT EXISTS public.reward_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action_type text NOT NULL
    CHECK (action_type IN ('class_complete', 'pdf_read', 'test_complete', 'purchase_redeem')),
  ref_id text NOT NULL,
  points integer NOT NULL,
  label text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, action_type, ref_id)
);

CREATE INDEX IF NOT EXISTS idx_reward_ledger_user_created
  ON public.reward_ledger (user_id, created_at DESC);

ALTER TABLE public.reward_ledger ENABLE ROW LEVEL SECURITY;

-- Students can read ONLY their own rewards; ALL writes go strictly through Express backend (service_role)
DROP POLICY IF EXISTS "reward_ledger_select_own" ON public.reward_ledger;
CREATE POLICY "reward_ledger_select_own"
  ON public.reward_ledger FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.current_user_role() = 'admin'
  );
