-- ============================================================================
-- THE ACTION LOG AND ITS MEASUREMENTS (the lean, deterministic learning loop).
--
-- WHY. The system records what Search Console says about a page, but never what
-- was DONE to the page, so nobody can say whether a change was followed by an
-- improvement. This adds the two tables that remember it: one row per action
-- (with its hypothesis, target and baseline) and one row per measurement of it.
-- Nothing here acts on a website; it only remembers and compares.
--
-- WHAT.
--   learning_actions       one row per action: where it came from, what kind it
--                          was (strategy_key), the target URL and queries, the
--                          hypothesis, the baseline taken when it was executed.
--   learning_measurements  one row per (action, window): 14, 28, 56 or 90 days.
--                          UNIQUE (action_id, window_days), so a measurement can
--                          never be taken twice, whoever races to take it.
--
-- ISOLATION. Every row carries project_id and is read only by that project's
-- owner (RLS); written only by service-role server code, which filters by
-- project explicitly. No query anywhere joins two projects.
--
-- ENGINE. 'seo' today. 'geo' is allowed by the check so the same tables can take
-- AI-visibility outcomes later; nothing writes it now.
--
-- Additive: two new tables, no change to an existing one. Idempotent.
-- Rollback: DROP TABLE public.learning_measurements, public.learning_actions;
-- Executed probe: supabase/migrations/__qa__/learning-actions.probe.sql
-- NOT applied to Production by this file's merge: it is applied by hand.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.learning_actions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  engine        text NOT NULL DEFAULT 'seo',
  source        text NOT NULL,
  -- The kind of action, the thing the feedback generalises over (improve_ctr, article_retarget, ...).
  strategy_key  text NOT NULL,
  target_url    text NOT NULL,
  target_queries text[] NOT NULL DEFAULT '{}',
  hypothesis    text NOT NULL DEFAULT '',
  status        text NOT NULL DEFAULT 'proposed',
  -- How an executed action came to be known as executed: 'recorded' (the customer said so)
  -- or 'detected_update' (the page changed after the proposal; weaker evidence).
  executed_via  text,
  executed_at   timestamptz,
  -- { windowEnd: 'YYYY-MM-DD', rows: [{query,page,impressions,clicks,position}] }, or null when none existed.
  baseline      jsonb,
  baseline_window_end date,
  dedupe_key    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT learning_actions_engine_known CHECK (engine IN ('seo', 'geo')),
  CONSTRAINT learning_actions_status_known CHECK (status IN ('proposed', 'executed', 'cancelled')),
  CONSTRAINT learning_actions_executed_has_date CHECK (status <> 'executed' OR executed_at IS NOT NULL),
  CONSTRAINT learning_actions_queries_bounded CHECK (cardinality(target_queries) <= 10),
  CONSTRAINT learning_actions_dedupe UNIQUE (project_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS learning_actions_open_idx
  ON public.learning_actions (project_id, status, executed_at);

CREATE TABLE IF NOT EXISTS public.learning_measurements (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  action_id     uuid NOT NULL REFERENCES public.learning_actions(id) ON DELETE CASCADE,
  project_id    uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  window_days   smallint NOT NULL,
  measured_at   timestamptz NOT NULL DEFAULT now(),
  after_window_end date,
  outcome       text NOT NULL,
  confidence    text NOT NULL,
  reasons       text[] NOT NULL DEFAULT '{}',
  result        jsonb NOT NULL DEFAULT '{}'::jsonb,

  CONSTRAINT learning_measurements_window_known CHECK (window_days IN (14, 28, 56, 90)),
  CONSTRAINT learning_measurements_outcome_known CHECK (outcome IN ('success', 'failure', 'inconclusive')),
  CONSTRAINT learning_measurements_confidence_known CHECK (confidence IN ('low', 'medium', 'high')),
  CONSTRAINT learning_measurements_once UNIQUE (action_id, window_days)
);

CREATE INDEX IF NOT EXISTS learning_measurements_project_idx
  ON public.learning_measurements (project_id, measured_at);

COMMENT ON TABLE public.learning_actions IS
  'Every action recorded for a website, with hypothesis, target and baseline. Written only by service-role server code; the project owner reads it under RLS.';
COMMENT ON TABLE public.learning_measurements IS
  'One measurement per (action, window). Unique, so it can never be taken twice. An outcome is an association, never proof of cause.';

ALTER TABLE public.learning_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_measurements ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.learning_actions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.learning_measurements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.learning_actions TO authenticated;
GRANT SELECT ON TABLE public.learning_measurements TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.learning_actions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.learning_measurements TO service_role;

DROP POLICY IF EXISTS learning_actions_owner_select ON public.learning_actions;
CREATE POLICY learning_actions_owner_select ON public.learning_actions
  FOR SELECT TO authenticated
  USING (project_id IN (SELECT p.id FROM public.projects p WHERE p.user_id = auth.uid()));

DROP POLICY IF EXISTS learning_measurements_owner_select ON public.learning_measurements;
CREATE POLICY learning_measurements_owner_select ON public.learning_measurements
  FOR SELECT TO authenticated
  USING (project_id IN (SELECT p.id FROM public.projects p WHERE p.user_id = auth.uid()));

COMMIT;
