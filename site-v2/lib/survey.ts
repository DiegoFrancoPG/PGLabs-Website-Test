import { z } from "zod";
import { toCsv, type CsvColumn } from "@/lib/csv";

/*
 * A program survey (D-31, M45): the questions, the answers a learner may give,
 * and how an admin reads them back.
 *
 * The database is the authority on every rule here (app.validate_survey_questions
 * and app.normalize_survey_answers); this file repeats them so a form can say
 * what is wrong before anything is sent, and so the summaries and the CSV are
 * pure and tested without a database.
 */

const id = z.string().regex(/^[a-z0-9_-]{1,40}$/, "use 1 to 40 of a-z, 0-9, _ and -");
const prompt = z.string().trim().min(1).max(500);

export const questionSchema = z.discriminatedUnion("kind", [
  z.object({
    id,
    kind: z.literal("single_choice"),
    prompt,
    required: z.boolean(),
    display: z.enum(["buttons", "dropdown"]).default("buttons"),
    options: z
      .array(z.string().trim().min(1).max(200))
      .min(2)
      .max(20)
      .refine((options) => new Set(options).size === options.length, "options must be distinct"),
  }),
  z
    .object({
      id,
      kind: z.literal("scale"),
      prompt,
      required: z.boolean(),
      min: z.number().int().min(0).max(10),
      max: z.number().int().min(0).max(10),
      min_label: z.string().max(60).default(""),
      max_label: z.string().max(60).default(""),
    })
    .refine((q) => q.min < q.max, "min must be below max"),
  z.object({ id, kind: z.literal("long_text"), prompt, required: z.boolean() }),
]);

export type SurveyQuestion = z.infer<typeof questionSchema>;

export const questionsSchema = z
  .array(questionSchema)
  .min(1)
  .max(30)
  .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, "question ids must be unique");

export const surveyPutSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    intro: z.string().trim().max(2000).default(""),
    questions: questionsSchema,
    required: z.boolean(),
  })
  .strict();

export const surveySchema = z.object({
  program_id: z.string().uuid(),
  title: z.string(),
  intro: z.string(),
  questions: z.array(questionSchema),
  required: z.boolean(),
  updated_at: z.string(),
});

export type Survey = z.infer<typeof surveySchema>;

export type AnswerValue = string | number;
export type Answers = Record<string, AnswerValue>;

export const answersSchema = z.record(z.string(), z.union([z.string().max(20000), z.number()]));

export const surveySubmitSchema = z.object({ answers: answersSchema }).strict();

export const MAX_TEXT = 5000;

/**
 * What is wrong with a set of answers, question id to message; empty when they
 * can be sent. Mirrors app.normalize_survey_answers.
 */
export function answerErrors(questions: SurveyQuestion[], answers: Answers): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const q of questions) {
    const value = answers[q.id];
    const blank = value === undefined || (typeof value === "string" && value.trim() === "");
    if (blank) {
      if (q.required) errors[q.id] = "This question is required.";
      continue;
    }
    if (q.kind === "single_choice" && (typeof value !== "string" || !q.options.includes(value))) {
      errors[q.id] = "Choose one of the options.";
    } else if (
      q.kind === "scale" &&
      (typeof value !== "number" || !Number.isInteger(value) || value < q.min || value > q.max)
    ) {
      errors[q.id] = `Choose a number from ${q.min} to ${q.max}.`;
    } else if (q.kind === "long_text" && (typeof value !== "string" || [...value.trim()].length > MAX_TEXT)) {
      errors[q.id] = `Keep it to ${MAX_TEXT} characters.`;
    }
  }
  return errors;
}

/** The answers to send: blanks left out, texts trimmed. */
export function cleanAnswers(questions: SurveyQuestion[], answers: Answers): Answers {
  const out: Answers = {};
  for (const q of questions) {
    const value = answers[q.id];
    if (value === undefined) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed !== "") out[q.id] = trimmed;
    } else {
      out[q.id] = value;
    }
  }
  return out;
}

export const responseSchema = z.object({
  enrollment_id: z.string().uuid(),
  learner_name: z.string(),
  learner_email: z.string(),
  organization_id: z.string().uuid().nullable(),
  organization_name: z.string().nullable(),
  submitted_at: z.string(),
  questions: z.array(questionSchema),
  answers: answersSchema,
});

export type SurveyResponse = z.infer<typeof responseSchema>;

export type QuestionSummary =
  | { question: Extract<SurveyQuestion, { kind: "single_choice" }>; answered: number; counts: { option: string; count: number }[] }
  | { question: Extract<SurveyQuestion, { kind: "scale" }>; answered: number; counts: { value: number; count: number }[]; average: number | null }
  | { question: Extract<SurveyQuestion, { kind: "long_text" }>; answered: number; texts: { name: string; text: string }[] };

/**
 * Totals per question of the current survey. Responses are matched by
 * question id, so an answer to a question since removed is left out, and an
 * option since renamed is counted only under its old name if it still exists.
 */
export function summarize(questions: SurveyQuestion[], responses: SurveyResponse[]): QuestionSummary[] {
  return questions.map((question) => {
    const given = responses
      .map((r) => ({ name: r.learner_name, value: r.answers[question.id] }))
      .filter((a) => a.value !== undefined);
    if (question.kind === "single_choice") {
      return {
        question,
        answered: given.length,
        counts: question.options.map((option) => ({ option, count: given.filter((a) => a.value === option).length })),
      };
    }
    if (question.kind === "scale") {
      const numbers = given.map((a) => a.value).filter((v): v is number => typeof v === "number");
      const counts = [];
      for (let value = question.min; value <= question.max; value += 1) {
        counts.push({ value, count: numbers.filter((n) => n === value).length });
      }
      const average = numbers.length ? Math.round((numbers.reduce((s, n) => s + n, 0) / numbers.length) * 10) / 10 : null;
      return { question, answered: numbers.length, counts, average };
    }
    return {
      question,
      answered: given.length,
      texts: given.map((a) => ({ name: a.name, text: String(a.value) })),
    };
  });
}

/** One row per response, one column per question of the current survey. */
export function responsesCsv(questions: SurveyQuestion[], responses: SurveyResponse[]): string {
  const columns: CsvColumn<SurveyResponse>[] = [
    { header: "submitted_at", value: (r) => r.submitted_at },
    { header: "learner_name", value: (r) => r.learner_name, userEntered: true },
    { header: "learner_email", value: (r) => r.learner_email, userEntered: true },
    { header: "organization", value: (r) => r.organization_name, userEntered: true },
    ...questions.map(
      (q): CsvColumn<SurveyResponse> => ({
        header: q.prompt,
        value: (r) => (r.answers[q.id] === undefined ? null : r.answers[q.id]),
        userEntered: true,
      })
    ),
  ];
  return toCsv(columns, responses);
}
