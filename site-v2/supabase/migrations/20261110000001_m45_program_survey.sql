-- M45 — a program survey, required to complete the program (D-31).
--
-- At the product owner's request: the NSCSS pilot ends with PG Labs'
-- post-training survey, answered inside PGLearn and required to finish.
--
-- The survey belongs to the PROGRAM, not to a version. Enrollments stay on the
-- version they started (spec/03), and the people who had already finished
-- would otherwise never be asked; a program survey reaches every enrollment of
-- the program, whichever version it is on, and an admin can correct it without
-- publishing a version. Each response keeps a copy of the questions it
-- answered, so a later edit cannot change what an answer meant.
--
-- The learner sees it as the last step of the program, once every required
-- lesson is done. While it is required, settle_completion completes the
-- enrollment, and issues the certificate, only when the response is in.
-- Completion only moves forward: an enrollment completed before the survey
-- existed keeps its certificate and may still answer.
--
-- Responses are named and read by platform admins only (not managers).

CREATE TABLE app.program_surveys (
  program_id uuid PRIMARY KEY REFERENCES app.programs(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  intro text NOT NULL DEFAULT '' CHECK (char_length(intro) <= 2000),
  questions jsonb NOT NULL,
  required boolean NOT NULL DEFAULT true,
  updated_by uuid NOT NULL REFERENCES app.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.survey_responses (
  enrollment_id uuid PRIMARY KEY REFERENCES app.enrollments(id) ON DELETE CASCADE,
  program_id uuid NOT NULL REFERENCES app.programs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app.profiles(id) ON DELETE CASCADE,
  questions jsonb NOT NULL,
  answers jsonb NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX survey_responses_program ON app.survey_responses(program_id, submitted_at);

ALTER TABLE app.program_surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.survey_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app.program_surveys, app.survey_responses FROM PUBLIC, anon, authenticated;

/*
 * The questions an admin may save: 1–30 of them, each with a unique id and one
 * of three kinds — single_choice (2–20 options, shown as a dropdown or as
 * buttons), scale (integers min..max within 0..10, with labels for the ends)
 * and long_text. Anything else is refused (22023) with the reason.
 */
CREATE FUNCTION app.validate_survey_questions(q jsonb)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE item jsonb; ids text[] := '{}'; id text; kind text; n int;
BEGIN
  IF q IS NULL OR jsonb_typeof(q) <> 'array' OR jsonb_array_length(q) NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'a survey needs 1 to 30 questions' USING ERRCODE = '22023';
  END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(q) LOOP
    IF jsonb_typeof(item) <> 'object' THEN
      RAISE EXCEPTION 'each question must be an object' USING ERRCODE = '22023';
    END IF;
    id := item ->> 'id';
    IF id IS NULL OR id !~ '^[a-z0-9_-]{1,40}$' OR id = ANY(ids) THEN
      RAISE EXCEPTION 'question ids must be unique, 1 to 40 of a-z 0-9 _ -' USING ERRCODE = '22023';
    END IF;
    ids := ids || id;
    IF char_length(COALESCE(btrim(item ->> 'prompt'), '')) NOT BETWEEN 1 AND 500 THEN
      RAISE EXCEPTION 'question % needs a prompt of 1 to 500 characters', id USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(item -> 'required') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'question % must say whether it is required', id USING ERRCODE = '22023';
    END IF;
    kind := item ->> 'kind';
    IF kind = 'single_choice' THEN
      IF jsonb_typeof(item -> 'options') <> 'array'
         OR jsonb_array_length(item -> 'options') NOT BETWEEN 2 AND 20
         OR EXISTS (SELECT 1 FROM jsonb_array_elements(item -> 'options') o
                     WHERE jsonb_typeof(o) <> 'string' OR char_length(btrim(o #>> '{}')) NOT BETWEEN 1 AND 200)
         OR (SELECT count(DISTINCT o #>> '{}') FROM jsonb_array_elements(item -> 'options') o)
            <> jsonb_array_length(item -> 'options') THEN
        RAISE EXCEPTION 'question % needs 2 to 20 distinct options of 1 to 200 characters', id USING ERRCODE = '22023';
      END IF;
      IF COALESCE(item ->> 'display', 'buttons') NOT IN ('buttons', 'dropdown') THEN
        RAISE EXCEPTION 'question % display must be buttons or dropdown', id USING ERRCODE = '22023';
      END IF;
    ELSIF kind = 'scale' THEN
      IF jsonb_typeof(item -> 'min') <> 'number' OR jsonb_typeof(item -> 'max') <> 'number'
         OR (item ->> 'min') !~ '^\d+$' OR (item ->> 'max') !~ '^\d+$'
         OR (item ->> 'min')::int < 0 OR (item ->> 'max')::int > 10
         OR (item ->> 'min')::int >= (item ->> 'max')::int THEN
        RAISE EXCEPTION 'question % needs whole numbers 0 <= min < max <= 10', id USING ERRCODE = '22023';
      END IF;
      IF char_length(COALESCE(item ->> 'min_label', '')) > 60 OR char_length(COALESCE(item ->> 'max_label', '')) > 60 THEN
        RAISE EXCEPTION 'question % labels must be at most 60 characters', id USING ERRCODE = '22023';
      END IF;
    ELSIF kind = 'long_text' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'question % has an unknown kind', id USING ERRCODE = '22023';
    END IF;
  END LOOP;
END $$;

/*
 * The answers to a set of questions, checked and normalized: an object keyed
 * by question id. A required question must be answered; a choice must be one
 * of its options; a scale a whole number in range; a text 1–5000 characters
 * after trimming (an empty optional text is left out). Unknown ids are refused.
 */
CREATE FUNCTION app.normalize_survey_answers(q jsonb, answers jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE item jsonb; id text; a jsonb; out jsonb := '{}'; txt text; k text;
BEGIN
  IF answers IS NULL OR jsonb_typeof(answers) <> 'object' THEN
    RAISE EXCEPTION 'answers must be an object' USING ERRCODE = '22023';
  END IF;
  FOR k IN SELECT jsonb_object_keys(answers) LOOP
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(q) x WHERE x ->> 'id' = k) THEN
      RAISE EXCEPTION 'unknown question %', k USING ERRCODE = '22023';
    END IF;
  END LOOP;
  FOR item IN SELECT * FROM jsonb_array_elements(q) LOOP
    id := item ->> 'id';
    a := answers -> id;
    IF a IS NULL OR a = 'null'::jsonb OR (jsonb_typeof(a) = 'string' AND btrim(a #>> '{}') = '') THEN
      IF (item ->> 'required')::boolean THEN
        RAISE EXCEPTION 'question % is required', id USING ERRCODE = '22023';
      END IF;
      CONTINUE;
    END IF;
    IF item ->> 'kind' = 'single_choice' THEN
      IF jsonb_typeof(a) <> 'string' OR NOT (item -> 'options') @> jsonb_build_array(a) THEN
        RAISE EXCEPTION 'question % must be one of its options', id USING ERRCODE = '22023';
      END IF;
      out := out || jsonb_build_object(id, a);
    ELSIF item ->> 'kind' = 'scale' THEN
      IF jsonb_typeof(a) <> 'number' OR (a #>> '{}') !~ '^\d+$'
         OR (a #>> '{}')::int NOT BETWEEN (item ->> 'min')::int AND (item ->> 'max')::int THEN
        RAISE EXCEPTION 'question % must be a whole number from % to %', id, item ->> 'min', item ->> 'max'
          USING ERRCODE = '22023';
      END IF;
      out := out || jsonb_build_object(id, (a #>> '{}')::int);
    ELSE
      IF jsonb_typeof(a) <> 'string' THEN
        RAISE EXCEPTION 'question % must be text', id USING ERRCODE = '22023';
      END IF;
      txt := app.normalize_response(a #>> '{}');
      IF char_length(txt) > 5000 THEN
        RAISE EXCEPTION 'question % must be at most 5000 characters', id USING ERRCODE = '22023';
      END IF;
      out := out || jsonb_build_object(id, txt);
    END IF;
  END LOOP;
  RETURN out;
END $$;

CREATE FUNCTION app.program_survey_json(s app.program_surveys)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('program_id', s.program_id, 'title', s.title, 'intro', s.intro,
                            'questions', s.questions, 'required', s.required,
                            'updated_at', s.updated_at);
$$;

/* Whether every required lesson of the enrollment's version is complete. */
CREATE FUNCTION app.required_lessons_done(enrollment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(bool_and(pr.completed_at IS NOT NULL), false)
    FROM app.enrollments e
    JOIN app.classes cl ON cl.version_id = e.version_id AND cl.required AND app.module_listed(cl.module_id)
    LEFT JOIN app.class_progress pr ON pr.enrollment_id = e.id AND pr.class_id = cl.id
   WHERE e.id = enrollment;
$$;

-- Admin: the program's survey, or null.
CREATE FUNCTION app.handle_get_program_survey(actor uuid, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s app.program_surveys;
BEGIN
  PERFORM app.assert_admin(actor);
  IF NOT EXISTS (SELECT 1 FROM app.programs WHERE id = (payload ->> 'program_id')::uuid) THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO s FROM app.program_surveys WHERE program_id = (payload ->> 'program_id')::uuid;
  RETURN jsonb_build_object('survey', CASE WHEN FOUND THEN app.program_survey_json(s) END);
END $$;

-- Admin: create or replace the program's survey.
CREATE FUNCTION app.handle_put_program_survey(actor uuid, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE s app.program_surveys; program uuid;
BEGIN
  PERFORM app.assert_admin(actor);
  program := (payload ->> 'program_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM app.programs WHERE id = program) THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM app.validate_survey_questions(payload -> 'questions');
  IF char_length(COALESCE(btrim(payload ->> 'title'), '')) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'title must be 1 to 160 characters' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(payload -> 'required') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'required must be true or false' USING ERRCODE = '22023';
  END IF;

  INSERT INTO app.program_surveys(program_id, title, intro, questions, required, updated_by, updated_at)
  VALUES (program, btrim(payload ->> 'title'), COALESCE(btrim(payload ->> 'intro'), ''),
          payload -> 'questions', (payload ->> 'required')::boolean, actor, now())
  ON CONFLICT (program_id) DO UPDATE SET
    title = EXCLUDED.title, intro = EXCLUDED.intro, questions = EXCLUDED.questions,
    required = EXCLUDED.required, updated_by = actor, updated_at = now()
  RETURNING * INTO s;

  INSERT INTO app.audit_events(actor_id, organization_id, action, entity_id, metadata)
  VALUES (actor, NULL, 'program_survey.saved', program,
          jsonb_build_object('questions', jsonb_array_length(s.questions), 'required', s.required));
  RETURN app.program_survey_json(s);
END $$;

-- Admin: remove the survey. Responses already given are kept.
CREATE FUNCTION app.handle_delete_program_survey(actor uuid, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE program uuid;
BEGIN
  PERFORM app.assert_admin(actor);
  program := (payload ->> 'program_id')::uuid;
  DELETE FROM app.program_surveys WHERE program_id = program;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO app.audit_events(actor_id, organization_id, action, entity_id, metadata)
  VALUES (actor, NULL, 'program_survey.deleted', program, '{}'::jsonb);
  RETURN jsonb_build_object('deleted', true, 'program_id', program);
END $$;

-- Admin: every response to the program's survey, named, newest first.
CREATE FUNCTION app.handle_list_survey_responses(actor uuid, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE program uuid; org uuid; items jsonb; s app.program_surveys;
BEGIN
  PERFORM app.assert_admin(actor);
  program := (payload ->> 'program_id')::uuid;
  IF NOT EXISTS (SELECT 1 FROM app.programs WHERE id = program) THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0002';
  END IF;
  org := NULLIF(payload ->> 'organization_id', '')::uuid;
  SELECT * INTO s FROM app.program_surveys WHERE program_id = program;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'enrollment_id', r.enrollment_id,
           'learner_name', p.display_name,
           'learner_email', p.email,
           'organization_id', e.organization_id,
           'organization_name', o.name,
           'submitted_at', r.submitted_at,
           'questions', r.questions,
           'answers', r.answers)
         ORDER BY r.submitted_at DESC, r.enrollment_id), '[]'::jsonb)
    INTO items
  FROM app.survey_responses r
  JOIN app.enrollments e ON e.id = r.enrollment_id
  JOIN app.profiles p ON p.id = r.user_id
  LEFT JOIN app.organizations o ON o.id = e.organization_id
  WHERE r.program_id = program AND (org IS NULL OR e.organization_id = org);

  RETURN jsonb_build_object('survey', CASE WHEN s.program_id IS NOT NULL THEN app.program_survey_json(s) END,
                            'items', items);
END $$;

/*
 * Learner: the survey for one of their enrollments, whether it is open to
 * them yet (every required lesson done), and their response if given. A
 * program without a survey answers survey = null.
 */
CREATE FUNCTION app.handle_get_survey(actor uuid, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE e app.enrollments; s app.program_surveys; r app.survey_responses;
BEGIN
  SELECT * INTO e FROM app.enrollments WHERE id = (payload ->> 'enrollment_id')::uuid;
  IF NOT FOUND OR NOT app.owns_enrollment(actor, e.id) THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO s FROM app.program_surveys WHERE program_id = e.program_id;
  SELECT * INTO r FROM app.survey_responses WHERE enrollment_id = e.id;
  RETURN jsonb_build_object(
    'enrollment_id', e.id,
    'survey', CASE WHEN s.program_id IS NOT NULL THEN app.program_survey_json(s) END,
    'available', app.required_lessons_done(e.id),
    'program_completed', e.completed_at IS NOT NULL,
    'response', CASE WHEN r.enrollment_id IS NOT NULL THEN
                  jsonb_build_object('answers', r.answers, 'questions', r.questions,
                                     'submitted_at', r.submitted_at) END);
END $$;

/*
 * Learner: submit the survey. Once only, like an exercise: a retry with the
 * same answers returns what was saved, different answers are refused (23514).
 * Opens once every required lesson is done; then settles completion, which
 * issues the certificate when the survey was the last thing missing.
 */
CREATE FUNCTION app.handle_submit_survey(actor uuid, payload jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE e app.enrollments; s app.program_surveys; existing app.survey_responses;
        answers jsonb; replay jsonb; any_class uuid; availability text; t timestamptz := now();
BEGIN
  SELECT * INTO e FROM app.enrollments WHERE id = (payload ->> 'enrollment_id')::uuid FOR UPDATE;
  IF NOT FOUND OR NOT app.owns_enrollment(actor, e.id) THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO s FROM app.program_surveys WHERE program_id = e.program_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found' USING ERRCODE = 'P0002'; END IF;

  replay := app.idempotency_lookup(actor, 'submit_survey', payload);
  IF replay IS NOT NULL THEN RETURN replay; END IF;

  -- A completed enrollment may still answer (it finished before the survey).
  IF e.completed_at IS NULL THEN
    availability := app.enrollment_availability(actor, e.id, t);
    IF availability <> 'available' THEN
      RAISE EXCEPTION 'access unavailable: %', availability USING ERRCODE = 'PGL22', DETAIL = availability;
    END IF;
  END IF;
  IF NOT app.required_lessons_done(e.id) THEN
    RAISE EXCEPTION 'finish every lesson before the survey' USING ERRCODE = '23514';
  END IF;

  answers := app.normalize_survey_answers(s.questions, payload -> 'answers');

  SELECT * INTO existing FROM app.survey_responses WHERE enrollment_id = e.id;
  IF FOUND THEN
    IF existing.answers <> answers THEN
      RAISE EXCEPTION 'the survey has already been submitted' USING ERRCODE = '23514';
    END IF;
  ELSE
    INSERT INTO app.survey_responses(enrollment_id, program_id, user_id, questions, answers, submitted_at)
    VALUES (e.id, e.program_id, e.user_id, s.questions, answers, t);
    UPDATE app.enrollments SET last_activity_at = t WHERE id = e.id;

    -- settle_completion's class step needs a class; any of the version's will
    -- do, as in M32 and M33: only the enrollment step can change here.
    SELECT cl.id INTO any_class FROM app.classes cl WHERE cl.version_id = e.version_id LIMIT 1;
    IF any_class IS NOT NULL THEN PERFORM app.settle_completion(e.id, any_class, t); END IF;
  END IF;

  SELECT * INTO e FROM app.enrollments WHERE id = e.id;
  RETURN app.idempotency_store(actor, 'submit_survey', payload, jsonb_build_object(
    'enrollment_id', e.id, 'submitted_at', COALESCE(existing.submitted_at, t),
    'program_completed', e.completed_at IS NOT NULL,
    'certificate_id', (SELECT c.id FROM app.certificates c WHERE c.enrollment_id = e.id)));
END $$;

-- settle_completion, exactly as M32 left it, with the survey condition added.
CREATE OR REPLACE FUNCTION app.settle_completion(enrollment uuid, class uuid, t timestamptz)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE e app.enrollments; cp app.class_progress; has_exercise boolean; exercise_done boolean;
        all_required_done boolean; p app.programs; v app.program_versions; prof app.profiles;
        cert app.certificates; survey_done boolean;
BEGIN
  SELECT * INTO e FROM app.enrollments WHERE id = enrollment FOR UPDATE;
  SELECT * INTO cp FROM app.class_progress WHERE enrollment_id = enrollment AND class_id = class;

  -- Class completion needs BOTH parts where an exercise exists (ADR-08).
  SELECT EXISTS (SELECT 1 FROM app.exercises WHERE class_id = class) INTO has_exercise;
  exercise_done := NOT has_exercise OR EXISTS (
    SELECT 1 FROM app.exercise_completions ec
    JOIN app.exercises ex ON ex.id = ec.exercise_id
    WHERE ec.enrollment_id = enrollment AND ex.class_id = class);

  IF cp.content_completed_at IS NOT NULL AND exercise_done AND cp.completed_at IS NULL THEN
    -- Timestamps only ever move null -> value; the M02 trigger enforces it too.
    UPDATE app.class_progress SET completed_at = t
     WHERE enrollment_id = enrollment AND class_id = class;
  END IF;

  -- Step 7. Over REQUIRED classes only.
  SELECT bool_and(pr.completed_at IS NOT NULL) INTO all_required_done
    FROM app.classes cl
    LEFT JOIN app.class_progress pr ON pr.enrollment_id = enrollment AND pr.class_id = cl.id
   WHERE cl.version_id = e.version_id AND cl.required AND app.module_listed(cl.module_id);

  -- M45 (D-31): a program whose survey is required completes only once the
  -- enrollment's response is in. submit_survey calls this again when it is.
  survey_done := NOT EXISTS (SELECT 1 FROM app.program_surveys s
                              WHERE s.program_id = e.program_id AND s.required)
                 OR EXISTS (SELECT 1 FROM app.survey_responses r WHERE r.enrollment_id = enrollment);

  IF COALESCE(all_required_done, false) AND survey_done AND e.completed_at IS NULL THEN
    UPDATE app.enrollments SET completed_at = t, last_activity_at = t WHERE id = enrollment;

    SELECT * INTO p FROM app.programs WHERE id = e.program_id;
    SELECT * INTO v FROM app.program_versions WHERE id = e.version_id;
    SELECT * INTO prof FROM app.profiles WHERE id = e.user_id;

    -- A snapshot: the learner's name and the program title AS THEY WERE, so a
    -- later rename cannot alter what was earned. ON CONFLICT keeps it to one.
    INSERT INTO app.certificates(enrollment_id, learner_name, program_title, version_number,
                                 issuer, completed_at)
    VALUES (enrollment, prof.display_name, p.title, v.version_number,
            COALESCE(NULLIF(current_setting('app.certificate_issuer', true), ''), 'PGLearn'), t)
    ON CONFLICT (enrollment_id) DO NOTHING
    RETURNING * INTO cert;

    -- The certificate email, queued in the same transaction (spec/03 step 7).
    -- Sending it is T21; a crash after this point loses nothing.
    IF cert.id IS NOT NULL THEN
      INSERT INTO app.notification_outbox(user_id, enrollment_id, kind, event_key,
                                          recipient_email, payload, scheduled_at)
      VALUES (e.user_id, enrollment, 'certificate', 'certificate:' || cert.id::text,
              prof.email, jsonb_build_object('certificate_id', cert.id), t)
      ON CONFLICT (event_key) DO NOTHING;
    END IF;
  END IF;
END $$;

-- The dispatcher, recreated from M41 with the six survey actions.
CREATE OR REPLACE FUNCTION public.pglearn_rpc(action text, payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid; allow_pending boolean;
BEGIN
  actor := auth.uid();
  IF actor IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '28000';
  END IF;
  IF payload IS NULL OR jsonb_typeof(payload) <> 'object' THEN
    RAISE EXCEPTION 'payload must be a JSON object' USING ERRCODE = '22023';
  END IF;
  allow_pending := app.action_allows_pending_onboarding(action);
  IF NOT app.actor_active(actor, allow_pending) THEN
    RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END IF;

  -- M31: a lesson in a module that has not been released yet cannot be
  -- opened, played, completed or downloaded, whichever action is used.
  PERFORM app.assert_class_released(actor, action, payload);

  CASE action
    WHEN 'get_me' THEN RETURN app.handle_get_me(actor, payload);
    WHEN 'update_me' THEN RETURN app.handle_update_me(actor, payload);
    WHEN 'get_invitation' THEN RETURN app.handle_get_invitation(actor, payload);
    WHEN 'accept_invitation' THEN RETURN app.handle_accept_invitation(actor, payload);
    WHEN 'list_organizations' THEN RETURN app.handle_list_organizations(actor, payload);
    WHEN 'create_organization' THEN RETURN app.handle_create_organization(actor, payload);
    WHEN 'update_organization' THEN RETURN app.handle_update_organization(actor, payload);
    WHEN 'update_membership' THEN RETURN app.handle_update_membership(actor, payload);
    WHEN 'create_invitation' THEN RETURN app.handle_create_invitation(actor, payload);
    WHEN 'resend_invitation' THEN RETURN app.handle_resend_invitation(actor, payload);
    WHEN 'list_cohorts' THEN RETURN app.handle_list_cohorts(actor, payload);
    WHEN 'create_cohort' THEN RETURN app.handle_create_cohort(actor, payload);
    WHEN 'update_cohort' THEN RETURN app.handle_update_cohort(actor, payload);
    WHEN 'list_cohort_members' THEN RETURN app.handle_list_cohort_members(actor, payload);
    WHEN 'add_cohort_members' THEN RETURN app.handle_add_cohort_members(actor, payload);
    WHEN 'remove_cohort_member' THEN RETURN app.handle_remove_cohort_member(actor, payload);
    WHEN 'list_grants' THEN RETURN app.handle_list_grants(actor, payload);
    WHEN 'create_grant' THEN RETURN app.handle_create_grant(actor, payload);
    WHEN 'update_grant' THEN RETURN app.handle_update_grant(actor, payload);
    WHEN 'list_programs' THEN RETURN app.handle_list_programs(actor, payload);
    WHEN 'create_program' THEN RETURN app.handle_create_program(actor, payload);
    WHEN 'update_program' THEN RETURN app.handle_update_program(actor, payload);
    WHEN 'clone_version' THEN RETURN app.handle_clone_version(actor, payload);
    WHEN 'get_version' THEN RETURN app.handle_get_version(actor, payload);
    WHEN 'update_version' THEN RETURN app.handle_update_version(actor, payload);
    WHEN 'create_module' THEN RETURN app.handle_create_module(actor, payload);
    WHEN 'update_module' THEN RETURN app.handle_update_module(actor, payload);
    WHEN 'create_class' THEN RETURN app.handle_create_class(actor, payload);
    WHEN 'update_class' THEN RETURN app.handle_update_class(actor, payload);
    WHEN 'delete_class' THEN RETURN app.handle_delete_class(actor, payload);
    WHEN 'put_exercise' THEN RETURN app.handle_put_exercise(actor, payload);
    WHEN 'delete_exercise' THEN RETURN app.handle_delete_exercise(actor, payload);
    WHEN 'reorder_content' THEN RETURN app.handle_reorder_content(actor, payload);
    WHEN 'authorize_upload' THEN RETURN app.handle_authorize_upload(actor, payload);
    WHEN 'finalize_upload' THEN RETURN app.handle_finalize_upload(actor, payload);
    WHEN 'authorize_download' THEN RETURN app.handle_authorize_download(actor, payload);
    WHEN 'publish_version' THEN RETURN app.handle_publish_version(actor, payload);
    WHEN 'list_offerings' THEN RETURN app.handle_list_offerings(actor, payload);
    WHEN 'create_offering' THEN RETURN app.handle_create_offering(actor, payload);
    WHEN 'update_offering' THEN RETURN app.handle_update_offering(actor, payload);
    WHEN 'enroll_cohort' THEN RETURN app.handle_enroll_cohort(actor, payload);
    WHEN 'enroll_personal' THEN RETURN app.handle_enroll_personal(actor, payload);
    WHEN 'update_enrollment' THEN RETURN app.handle_update_enrollment(actor, payload);
    WHEN 'list_my_enrollments' THEN RETURN app.handle_list_my_enrollments(actor, payload);
    WHEN 'get_enrollment' THEN RETURN app.handle_get_enrollment(actor, payload);
    WHEN 'get_learning_class' THEN RETURN app.handle_get_learning_class(actor, payload);
    WHEN 'start_playback' THEN RETURN app.handle_start_playback(actor, payload);
    WHEN 'record_progress' THEN RETURN app.handle_record_progress(actor, payload);
    WHEN 'complete_text' THEN RETURN app.handle_complete_text(actor, payload);
    WHEN 'complete_exercise' THEN RETURN app.handle_complete_exercise(actor, payload);
    WHEN 'get_exercise_completion' THEN RETURN app.handle_get_exercise_completion(actor, payload);
    WHEN 'get_certificate' THEN RETURN app.handle_get_certificate(actor, payload);
    WHEN 'get_certificate_pdf' THEN RETURN app.handle_get_certificate_pdf(actor, payload);
    WHEN 'revoke_certificate' THEN RETURN app.handle_revoke_certificate(actor, payload);
    WHEN 'report_enrollments' THEN RETURN app.handle_report_enrollments(actor, payload);
    WHEN 'export_enrollments' THEN RETURN app.handle_export_enrollments(actor, payload);
    WHEN 'ask_tutor' THEN RETURN app.handle_ask_tutor(actor, payload);
    WHEN 'get_tutor_request' THEN RETURN app.handle_get_tutor_request(actor, payload);
    WHEN 'list_tutor_history' THEN RETURN app.handle_list_tutor_history(actor, payload);
    WHEN 'list_notifications' THEN RETURN app.handle_list_notifications(actor, payload);
    WHEN 'retry_notification' THEN RETURN app.handle_retry_notification(actor, payload);
    WHEN 'list_jobs' THEN RETURN app.handle_list_jobs(actor, payload);
    WHEN 'list_organization_members' THEN RETURN app.handle_list_organization_members(actor, payload);
    WHEN 'update_member_profile' THEN RETURN app.handle_update_member_profile(actor, payload);
    WHEN 'set_module_release' THEN RETURN app.handle_set_module_release(actor, payload);
    WHEN 'delete_module' THEN RETURN app.handle_delete_module(actor, payload);
    WHEN 'set_module_hidden' THEN RETURN app.handle_set_module_hidden(actor, payload);
    WHEN 'set_organization_test' THEN RETURN app.handle_set_organization_test(actor, payload);
    WHEN 'move_to_latest_version' THEN RETURN app.handle_move_to_latest_version(actor, payload);
    WHEN 'delete_program' THEN RETURN app.handle_delete_program(actor, payload);
    WHEN 'create_test_account' THEN RETURN app.handle_create_test_account(actor, payload);
    WHEN 'update_test_account' THEN RETURN app.handle_update_test_account(actor, payload);
    WHEN 'delete_test_account' THEN RETURN app.handle_delete_test_account(actor, payload);
    WHEN 'get_program_survey' THEN RETURN app.handle_get_program_survey(actor, payload);
    WHEN 'put_program_survey' THEN RETURN app.handle_put_program_survey(actor, payload);
    WHEN 'delete_program_survey' THEN RETURN app.handle_delete_program_survey(actor, payload);
    WHEN 'list_survey_responses' THEN RETURN app.handle_list_survey_responses(actor, payload);
    WHEN 'get_survey' THEN RETURN app.handle_get_survey(actor, payload);
    WHEN 'submit_survey' THEN RETURN app.handle_submit_survey(actor, payload);
    ELSE RAISE EXCEPTION 'not permitted' USING ERRCODE = '42501';
  END CASE;
END $$;

REVOKE ALL ON FUNCTION public.pglearn_rpc(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pglearn_rpc(text, jsonb) TO authenticated;

DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_catalog.pg_proc p
           JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'app'
  LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig); END LOOP;
END $$;
