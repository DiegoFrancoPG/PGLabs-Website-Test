import { describe, it, expect } from "vitest";
import {
  answerErrors,
  cleanAnswers,
  questionsSchema,
  responsesCsv,
  summarize,
  surveyPutSchema,
  type SurveyQuestion,
  type SurveyResponse,
} from "@/lib/survey";

/*
 * D-31: the program survey's rules on the application side (the database
 * applies the same ones, tests/integration/survey.test.ts), its totals and
 * its CSV.
 */

const QUESTIONS: SurveyQuestion[] = questionsSchema.parse([
  { id: "role", kind: "single_choice", prompt: "Which best describes your role?", required: true, display: "dropdown",
    options: ["Frontline / direct client work", "Manager / supervisor", "Other"] },
  { id: "clear", kind: "scale", prompt: "I have a clear sense of what AI tools can and can't do.", required: true,
    min: 1, max: 6, min_label: "Strongly disagree", max_label: "Strongly agree" },
  { id: "sensitive", kind: "single_choice", prompt: "I understand what is too sensitive", required: true,
    options: ["Always", "Sometimes", "Seldom", "Never"] },
  { id: "confusing", kind: "long_text", prompt: "Was anything confusing? If so, what?", required: false },
]);

function response(name: string, answers: Record<string, string | number>): SurveyResponse {
  return {
    enrollment_id: crypto.randomUUID(),
    learner_name: name,
    learner_email: `${name.toLowerCase()}@example.test`,
    organization_id: null,
    organization_name: "NSCSS",
    submitted_at: "2026-12-10T18:00:00Z",
    questions: QUESTIONS,
    answers,
  };
}

describe("writing a survey", () => {
  it("accepts the three kinds of question the PG Labs survey uses", () => {
    expect(surveyPutSchema.safeParse({ title: "Post-training survey", questions: QUESTIONS, required: true }).success).toBe(true);
  });

  it("refuses what the database would refuse", () => {
    const bad = [
      [],
      [{ id: "x", kind: "scale", prompt: "p", required: true, min: 4, max: 4 }],
      [{ id: "x", kind: "single_choice", prompt: "p", required: true, options: ["only"] }],
      [{ id: "x", kind: "single_choice", prompt: "p", required: true, options: ["a", "a"] }],
      [{ id: "Bad Id", kind: "long_text", prompt: "p", required: true }],
      [{ id: "a", kind: "long_text", prompt: "p", required: true }, { id: "a", kind: "long_text", prompt: "q", required: true }],
      [{ id: "a", kind: "checkboxes", prompt: "p", required: true }],
    ];
    for (const questions of bad) expect(questionsSchema.safeParse(questions).success).toBe(false);
  });
});

describe("answering", () => {
  it("names every required question left blank", () => {
    expect(Object.keys(answerErrors(QUESTIONS, {})).sort()).toEqual(["clear", "role", "sensitive"]);
    expect(answerErrors(QUESTIONS, { role: "Other", clear: 3, sensitive: "Always", confusing: "   " })).toEqual({});
  });

  it("accepts only an option, and only a whole number in range", () => {
    const base = { role: "Other", clear: 3, sensitive: "Always" };
    expect(answerErrors(QUESTIONS, { ...base, role: "CEO" })).toHaveProperty("role");
    expect(answerErrors(QUESTIONS, { ...base, clear: 7 })).toHaveProperty("clear");
    expect(answerErrors(QUESTIONS, { ...base, clear: 0 })).toHaveProperty("clear");
    expect(answerErrors(QUESTIONS, { ...base, clear: 2.5 })).toHaveProperty("clear");
  });

  it("sends texts trimmed and leaves blank ones out", () => {
    expect(cleanAnswers(QUESTIONS, { role: "Other", clear: 6, confusing: "  Not really.  " })).toEqual({
      role: "Other",
      clear: 6,
      confusing: "Not really.",
    });
    expect(cleanAnswers(QUESTIONS, { role: "Other", confusing: "  " })).toEqual({ role: "Other" });
  });
});

describe("reading the results", () => {
  const responses = [
    response("Amber", { role: "Other", clear: 5, sensitive: "Always", confusing: "The PII part." }),
    response("Ben", { role: "Manager / supervisor", clear: 6, sensitive: "Always" }),
    response("Cora", { role: "Other", clear: 4, sensitive: "Sometimes" }),
  ];

  it("counts each option and each point of a scale, with its average", () => {
    const [role, clear, sensitive, confusing] = summarize(QUESTIONS, responses);
    expect("counts" in role && role.counts).toEqual([
      { option: "Frontline / direct client work", count: 0 },
      { option: "Manager / supervisor", count: 1 },
      { option: "Other", count: 2 },
    ]);
    expect("average" in clear && clear.average).toBe(5);
    expect("counts" in clear && clear.counts.map((c) => c.count)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(sensitive.answered).toBe(3);
    expect("texts" in confusing && confusing.texts).toEqual([{ name: "Amber", text: "The PII part." }]);
  });

  it("exports one named row per response, a column per question, defended against formulas", () => {
    const csv = responsesCsv(QUESTIONS, [response("=Mallory", { role: "Other", clear: 2, sensitive: "Never", confusing: "+1, then -1" })]);
    const lines = csv.replace(/^﻿/, "").trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "submitted_at,learner_name,learner_email,organization,Which best describes your role?,I have a clear sense of what AI tools can and can't do.,I understand what is too sensitive,\"Was anything confusing? If so, what?\""
    );
    expect(lines[1]).toContain("'=Mallory");
    expect(lines[1]).toContain(`"'+1, then -1"`);
    expect(lines[1]).toContain(",2,");
  });
});
