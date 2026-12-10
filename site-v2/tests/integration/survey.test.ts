import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { hasDatabase, inRollback, sqlStateOf } from "./db";

/*
 * D-31 (M45): a program survey, answered by name and required to complete.
 */
const fixtures = JSON.parse(readFileSync(path.join(__dirname, "../fixtures.json"), "utf8"));
const {
  admin: ADMIN, amber: AMBER, ben: BEN, cora: CORA,
  enroll_amber: ENROLL_AMBER, enroll_ben: ENROLL_BEN, enroll_cora: ENROLL_CORA,
} = fixtures.ids;

async function asUser(client: Client, userId: string) {
  await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
    JSON.stringify({ sub: userId, role: "authenticated" }),
  ]);
  await client.query("SET LOCAL ROLE authenticated");
}
const rpc = (action: string, payload: object) =>
  `SELECT public.pglearn_rpc('${action}', '${JSON.stringify(payload).replace(/'/g, "''")}'::jsonb) AS out`;
const call = async (client: Client, action: string, payload: object) =>
  (await client.query(rpc(action, payload))).rows[0].out;

const QUESTIONS = [
  { id: "role", kind: "single_choice", prompt: "Which best describes your role?", required: true,
    display: "dropdown", options: ["Frontline", "Manager", "Other"] },
  { id: "clear", kind: "scale", prompt: "I have a clear sense of what AI tools can do.", required: true,
    min: 1, max: 6, min_label: "Strongly disagree", max_label: "Strongly agree" },
  { id: "confusing", kind: "long_text", prompt: "Was anything confusing?", required: false },
];
const GOOD = { role: "Manager", clear: 5, confusing: "  Nothing really.  " };

/** Ben's program, a required survey on it, and Ben with every lesson done. */
async function setUp(client: Client) {
  const { program_id: program } = (
    await client.query("SELECT program_id FROM app.enrollments WHERE id = $1", [ENROLL_BEN])
  ).rows[0];
  // The fixtures' access windows close before the database clock may be.
  await client.query("UPDATE app.enrollments SET access_ends_at = NULL WHERE id = ANY($1::uuid[])", [
    [ENROLL_BEN, ENROLL_AMBER],
  ]);
  await client.query("UPDATE app.program_grants SET ends_at = NULL");
  await client.query("UPDATE app.cohort_offerings SET access_ends_at = NULL");

  await asUser(client, ADMIN);
  await call(client, "put_program_survey", {
    program_id: program, title: "Post-training survey", intro: "Short.", questions: QUESTIONS, required: true,
  });
  await client.query("RESET ROLE");

  // Ben finishes his remaining required lessons.
  await client.query(
    `INSERT INTO app.class_progress(enrollment_id, class_id, version_id, played_ranges, position_ms, content_completed_at)
     SELECT e.id, c.id, e.version_id, '{}', 0, now() FROM app.enrollments e
       JOIN app.classes c ON c.version_id = e.version_id AND c.required
      WHERE e.id = $1
     ON CONFLICT (enrollment_id, class_id) DO UPDATE SET content_completed_at = COALESCE(app.class_progress.content_completed_at, now())`,
    [ENROLL_BEN]
  );
  await client.query(
    `INSERT INTO app.exercise_completions(enrollment_id, exercise_id, response, confirmed_at)
     SELECT $1, x.id, 'done', now() FROM app.exercises x JOIN app.classes c ON c.id = x.class_id
       JOIN app.enrollments e ON e.version_id = c.version_id WHERE e.id = $1
     ON CONFLICT DO NOTHING`,
    [ENROLL_BEN]
  );
  await client.query(
    `SELECT app.settle_completion($1, c.id, now()) FROM app.classes c
       JOIN app.enrollments e ON e.version_id = c.version_id WHERE e.id = $1 AND c.required`,
    [ENROLL_BEN]
  );
  return program as string;
}

describe.skipIf(!hasDatabase)("D-31 a program survey", () => {
  it("holds completion until the survey is in, then issues the certificate once", async () => {
    await inRollback(async (client) => {
      await setUp(client);
      const before = await client.query("SELECT completed_at FROM app.enrollments WHERE id = $1", [ENROLL_BEN]);
      expect(before.rows[0].completed_at).toBeNull();

      await asUser(client, BEN);
      const survey = await call(client, "get_survey", { enrollment_id: ENROLL_BEN });
      expect(survey.available).toBe(true);
      expect(survey.response).toBeNull();

      const key = "11111111-2222-4333-8444-555555555555";
      const result = await call(client, "submit_survey", { request_id: key, enrollment_id: ENROLL_BEN, answers: GOOD });
      expect(result.program_completed).toBe(true);
      expect(result.certificate_id).toBeTruthy();
      expect(await call(client, "submit_survey", { request_id: key, enrollment_id: ENROLL_BEN, answers: GOOD })).toEqual(result);
      expect(
        await sqlStateOf(client, rpc("submit_survey", { enrollment_id: ENROLL_BEN, answers: { role: "Other", clear: 1 } }))
      ).toBe("23514");
      await client.query("RESET ROLE");

      const saved = await client.query("SELECT answers FROM app.survey_responses WHERE enrollment_id = $1", [ENROLL_BEN]);
      expect(saved.rows[0].answers).toEqual({ role: "Manager", clear: 5, confusing: "Nothing really." });
      const certs = await client.query("SELECT count(*)::int AS n FROM app.certificates WHERE enrollment_id = $1", [ENROLL_BEN]);
      expect(certs.rows[0].n).toBe(1);
    });
  });

  it("checks every answer against its question", async () => {
    await inRollback(async (client) => {
      await setUp(client);
      await asUser(client, BEN);
      for (const answers of [
        { clear: 5 }, // a required question unanswered
        { role: "CEO", clear: 5 }, // not one of the options
        { role: "Manager", clear: 7 }, // outside the scale
        { role: "Manager", clear: 2.5 }, // not a whole number
        { role: "Manager", clear: 5, extra: "x" }, // no such question
      ]) {
        expect(await sqlStateOf(client, rpc("submit_survey", { enrollment_id: ENROLL_BEN, answers }))).toBe("22023");
      }
    });
  });

  it("opens only after every lesson, and only to the enrollment's owner", async () => {
    await inRollback(async (client) => {
      await setUp(client);
      await asUser(client, AMBER);
      expect((await call(client, "get_survey", { enrollment_id: ENROLL_AMBER })).available).toBe(false);
      expect(await sqlStateOf(client, rpc("submit_survey", { enrollment_id: ENROLL_AMBER, answers: GOOD }))).toBe("23514");
      expect(await sqlStateOf(client, rpc("submit_survey", { enrollment_id: ENROLL_BEN, answers: GOOD }))).toBe("P0002");
    });
  });

  it("lets someone who finished before the survey answer, without touching their certificate", async () => {
    await inRollback(async (client) => {
      await setUp(client);
      await asUser(client, CORA);
      const survey = await call(client, "get_survey", { enrollment_id: ENROLL_CORA });
      expect(survey.program_completed).toBe(true);
      expect(survey.available).toBe(true);
      expect((await call(client, "submit_survey", { enrollment_id: ENROLL_CORA, answers: { role: "Frontline", clear: 6 } })).program_completed).toBe(true);
      await client.query("RESET ROLE");
      const certs = await client.query("SELECT count(*)::int AS n FROM app.certificates WHERE enrollment_id = $1", [ENROLL_CORA]);
      expect(certs.rows[0].n).toBe(1);
    });
  });

  it("is written and read by admins only, and validated when saved", async () => {
    await inRollback(async (client) => {
      const program = await setUp(client);
      await asUser(client, BEN);
      expect(await sqlStateOf(client, rpc("list_survey_responses", { program_id: program }))).toBe("42501");
      expect(
        await sqlStateOf(client, rpc("put_program_survey", { program_id: program, title: "S", questions: QUESTIONS, required: true }))
      ).toBe("42501");
      await client.query("RESET ROLE");

      await asUser(client, ADMIN);
      for (const questions of [
        [],
        [{ id: "x", kind: "scale", prompt: "p", required: true, min: 3, max: 2 }],
        [{ id: "a", kind: "long_text", prompt: "p", required: true }, { id: "a", kind: "long_text", prompt: "p", required: true }],
        [{ id: "c", kind: "single_choice", prompt: "p", required: true, options: ["only one"] }],
        [{ id: "k", kind: "checkboxes", prompt: "p", required: true }],
      ]) {
        expect(
          await sqlStateOf(client, rpc("put_program_survey", { program_id: program, title: "S", questions, required: true }))
        ).toBe("22023");
      }
      const listed = await call(client, "list_survey_responses", { program_id: program });
      expect(listed.survey.title).toBe("Post-training survey");
      expect(listed.items).toEqual([]);

      // Removing the survey keeps the responses already given.
      await client.query("RESET ROLE");
      await asUser(client, BEN);
      await call(client, "submit_survey", { enrollment_id: ENROLL_BEN, answers: GOOD });
      await client.query("RESET ROLE");
      await asUser(client, ADMIN);
      await call(client, "delete_program_survey", { program_id: program });
      const after = await call(client, "list_survey_responses", { program_id: program });
      expect(after.survey).toBeNull();
      expect(after.items).toHaveLength(1);
      expect(after.items[0].learner_name).toBeTruthy();
    });
  });

  it("keeps the tables and handlers out of reach of signed-in users", async () => {
    await inRollback(async (client) => {
      const privileges = await client.query(
        `SELECT has_table_privilege('authenticated', 'app.survey_responses', 'SELECT') AS responses,
                has_table_privilege('authenticated', 'app.program_surveys', 'SELECT') AS surveys,
                has_function_privilege('authenticated', 'app.handle_submit_survey(uuid,jsonb)', 'EXECUTE') AS handler`
      );
      expect(privileges.rows[0]).toEqual({ responses: false, surveys: false, handler: false });
    });
  });
});
