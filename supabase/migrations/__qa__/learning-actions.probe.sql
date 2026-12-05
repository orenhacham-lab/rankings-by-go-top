-- ============================================================================
-- EXECUTED PROBE — 20261205120000_learning_actions.sql
-- Applies the migration file itself twice (idempotency) to a disposable cluster.
--   'isolation'   owner reads own rows only; other user and anon read none; no browser write; service_role can.
--   'mutated'     MUTATION CONTROL: permissive policy -> isolation checks must report the leak.
--   'restored'    migration applied again fixes it.
--   'constraints' unknown engine/status/window/outcome refused; executed without date refused;
--                 >10 queries refused; duplicate dedupe_key refused; duplicate (action, window) refused.
--   'cascade'     deleting a project deletes its actions and measurements.
-- Run:  bash scripts/qa/pg-probe.sh supabase/migrations/__qa__/learning-actions.probe.sql
-- ============================================================================
\set QUIET on
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO PUBLIC;

CREATE TABLE public.projects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, name text);
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY projects_isolation_policy ON public.projects FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
INSERT INTO public.projects VALUES
  ('a1111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'owner project'),
  ('a2222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222', 'other project');

\i supabase/migrations/20261205120000_learning_actions.sql
\i supabase/migrations/20261205120000_learning_actions.sql

SET ROLE service_role;
INSERT INTO public.learning_actions (id, project_id, source, strategy_key, target_url, status, executed_at, dedupe_key) VALUES
  ('b1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 'customer', 'improve_ctr', '/a', 'executed', now(), 'k1'),
  ('b1111111-1111-1111-1111-111111111112', 'a1111111-1111-1111-1111-111111111111', 'customer', 'improve_page', '/b', 'proposed', NULL, 'k2'),
  ('b2222222-2222-2222-2222-222222222222', 'a2222222-2222-2222-2222-222222222222', 'customer', 'improve_ctr', '/x', 'proposed', NULL, 'k1');
INSERT INTO public.learning_measurements (action_id, project_id, window_days, outcome, confidence) VALUES
  ('b1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 28, 'success', 'medium'),
  ('b2222222-2222-2222-2222-222222222222', 'a2222222-2222-2222-2222-222222222222', 28, 'inconclusive', 'low');
RESET ROLE;

CREATE TABLE results (phase text, name text, ok boolean);
CREATE FUNCTION chk(ph text, n text, c boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN INSERT INTO results VALUES (ph, n, COALESCE(c, false)); END; $$;
CREATE FUNCTION try_as(role_name text, uid text, sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', coalesce(uid, ''), true);
    EXECUTE format('SET LOCAL ROLE %I', role_name);
    EXECUTE sql INTO r;
    RESET ROLE;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'rollback:' || coalesce(r, 'null');
  EXCEPTION WHEN OTHERS THEN
    RESET ROLE;
    IF SQLERRM LIKE 'rollback:%' THEN RETURN 'ok:' || substr(SQLERRM, 10); END IF;
    RETURN 'denied:' || SQLSTATE;
  END;
END; $$;
GRANT EXECUTE ON FUNCTION try_as(text, text, text) TO PUBLIC;
GRANT ALL ON results TO PUBLIC;

CREATE FUNCTION run_checks(ph text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  V text := '11111111-1111-1111-1111-111111111111';
  A text := '22222222-2222-2222-2222-222222222222';
  broken boolean := (ph = 'mutated');
  r text;
BEGIN
  r := try_as('authenticated', V, $q$ SELECT count(*)::text FROM public.learning_actions $q$);
  PERFORM chk(ph, 'owner reads exactly their own 2 actions -> ' || r, CASE WHEN broken THEN r <> 'ok:2' ELSE r = 'ok:2' END);
  r := try_as('authenticated', A, $q$ SELECT count(*)::text FROM public.learning_actions $q$);
  PERFORM chk(ph, 'another user reads exactly their own 1 action -> ' || r, CASE WHEN broken THEN r <> 'ok:1' ELSE r = 'ok:1' END);
  r := try_as('authenticated', V, $q$ SELECT count(*)::text FROM public.learning_measurements $q$);
  PERFORM chk(ph, 'owner reads exactly their own 1 measurement -> ' || r, CASE WHEN broken THEN r <> 'ok:1' ELSE r = 'ok:1' END);
  r := try_as('anon', NULL, $q$ SELECT count(*)::text FROM public.learning_actions $q$);
  PERFORM chk(ph, 'anon reads no actions (denied) -> ' || r, r LIKE 'denied:%');
  r := try_as('anon', NULL, $q$ SELECT count(*)::text FROM public.learning_measurements $q$);
  PERFORM chk(ph, 'anon reads no measurements (denied) -> ' || r, r LIKE 'denied:%');
  r := try_as('authenticated', V, $q$ WITH i AS (INSERT INTO public.learning_actions (project_id, source, strategy_key, target_url, dedupe_key)
      VALUES ('a1111111-1111-1111-1111-111111111111', 's', 'k', '/z', 'zz') RETURNING 1) SELECT count(*)::text FROM i $q$);
  PERFORM chk(ph, 'an owner cannot write an action -> ' || r, r LIKE 'denied:%');
  r := try_as('authenticated', V, $q$ WITH i AS (INSERT INTO public.learning_measurements (action_id, project_id, window_days, outcome, confidence)
      VALUES ('b1111111-1111-1111-1111-111111111111', 'a1111111-1111-1111-1111-111111111111', 56, 'success', 'high') RETURNING 1) SELECT count(*)::text FROM i $q$);
  PERFORM chk(ph, 'an owner cannot write a measurement -> ' || r, r LIKE 'denied:%');
  r := try_as('service_role', NULL, $q$ SELECT count(*)::text FROM public.learning_actions $q$);
  PERFORM chk(ph, 'service_role reads all 3 actions -> ' || r, r = 'ok:3');
END $$;

SELECT run_checks('isolation');

DROP POLICY learning_actions_owner_select ON public.learning_actions;
CREATE POLICY learning_actions_owner_select ON public.learning_actions FOR SELECT TO authenticated USING (true);
DROP POLICY learning_measurements_owner_select ON public.learning_measurements;
CREATE POLICY learning_measurements_owner_select ON public.learning_measurements FOR SELECT TO authenticated USING (true);
SELECT run_checks('mutated');

\i supabase/migrations/20261205120000_learning_actions.sql
SELECT run_checks('restored');

DO $$
DECLARE err text;
  PROJ uuid := 'a1111111-1111-1111-1111-111111111111';
  ACT uuid := 'b1111111-1111-1111-1111-111111111111';
BEGIN
  PERFORM chk('constraints', 'idempotent: exactly one policy per table',
    (SELECT count(*) FROM pg_policies WHERE tablename IN ('learning_actions', 'learning_measurements')) = 2);
  err := NULL; BEGIN INSERT INTO public.learning_actions (project_id, source, strategy_key, target_url, dedupe_key, engine) VALUES (PROJ, 's', 'k', '/z', 'e1', 'tiktok');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'an unknown engine refused', err = '23514');
  err := NULL; BEGIN INSERT INTO public.learning_actions (project_id, source, strategy_key, target_url, dedupe_key, status) VALUES (PROJ, 's', 'k', '/z', 'e2', 'done');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'an unknown status refused', err = '23514');
  err := NULL; BEGIN INSERT INTO public.learning_actions (project_id, source, strategy_key, target_url, dedupe_key, status) VALUES (PROJ, 's', 'k', '/z', 'e3', 'executed');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'executed without a date refused', err = '23514');
  err := NULL; BEGIN INSERT INTO public.learning_actions (project_id, source, strategy_key, target_url, dedupe_key, target_queries)
    VALUES (PROJ, 's', 'k', '/z', 'e4', ARRAY['1','2','3','4','5','6','7','8','9','10','11']);
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'more than 10 target queries refused', err = '23514');
  err := NULL; BEGIN INSERT INTO public.learning_actions (project_id, source, strategy_key, target_url, dedupe_key) VALUES (PROJ, 's', 'k', '/z', 'k1');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'a duplicate dedupe_key in one project refused', err = '23505');
  err := NULL; BEGIN INSERT INTO public.learning_actions (project_id, source, strategy_key, target_url, dedupe_key) VALUES ('a2222222-2222-2222-2222-222222222222', 's', 'k', '/z', 'k2');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'the same dedupe_key in ANOTHER project is allowed', err IS NULL);
  DELETE FROM public.learning_actions WHERE project_id = 'a2222222-2222-2222-2222-222222222222' AND dedupe_key = 'k2';
  err := NULL; BEGIN INSERT INTO public.learning_measurements (action_id, project_id, window_days, outcome, confidence) VALUES (ACT, PROJ, 30, 'success', 'low');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'a 30-day window refused', err = '23514');
  err := NULL; BEGIN INSERT INTO public.learning_measurements (action_id, project_id, window_days, outcome, confidence) VALUES (ACT, PROJ, 56, 'caused', 'low');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'an outcome that is not success/failure/inconclusive refused', err = '23514');
  err := NULL; BEGIN INSERT INTO public.learning_measurements (action_id, project_id, window_days, outcome, confidence) VALUES (ACT, PROJ, 28, 'failure', 'low');
  EXCEPTION WHEN OTHERS THEN err := SQLSTATE; END;
  PERFORM chk('constraints', 'a second measurement of the same (action, window) refused', err = '23505');
  INSERT INTO public.learning_measurements (action_id, project_id, window_days, outcome, confidence) VALUES (ACT, PROJ, 28, 'failure', 'low') ON CONFLICT DO NOTHING;
  PERFORM chk('constraints', 'ON CONFLICT DO NOTHING keeps the stored measurement',
    (SELECT outcome FROM public.learning_measurements WHERE action_id = ACT AND window_days = 28) = 'success');

  DELETE FROM public.projects WHERE id = 'a2222222-2222-2222-2222-222222222222';
  PERFORM chk('cascade', 'deleting a project deletes its actions and measurements',
    NOT EXISTS (SELECT 1 FROM public.learning_actions WHERE project_id = 'a2222222-2222-2222-2222-222222222222')
    AND NOT EXISTS (SELECT 1 FROM public.learning_measurements WHERE project_id = 'a2222222-2222-2222-2222-222222222222'));
  PERFORM chk('cascade', 'and leaves the other project''s rows',
    (SELECT count(*) FROM public.learning_actions WHERE project_id = PROJ) = 2);
END $$;

\set QUIET off
SELECT phase, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS status, name FROM results
  ORDER BY array_position(ARRAY['isolation','mutated','restored','constraints','cascade'], phase), name;
SELECT count(*) FILTER (WHERE ok) || ' passed, ' || count(*) FILTER (WHERE NOT ok) || ' failed' AS summary FROM results;
