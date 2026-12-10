import { z } from "zod";
import { callRpc } from "@/lib/rpc";
import {
  answersSchema,
  questionSchema,
  responseSchema,
  surveySchema,
  type Answers,
  type surveyPutSchema,
} from "@/lib/survey";

/*
 * The program survey (D-31, M45). The learner's side reads and submits their
 * own; an admin writes the survey and reads every response, by name.
 */

export const learnerSurveySchema = z.object({
  enrollment_id: z.string().uuid(),
  survey: surveySchema.nullable(),
  available: z.boolean(),
  program_completed: z.boolean(),
  response: z
    .object({
      answers: answersSchema,
      questions: z.array(questionSchema),
      submitted_at: z.string(),
    })
    .nullable(),
});

export type LearnerSurvey = z.infer<typeof learnerSurveySchema>;

export const submitResultSchema = z.object({
  enrollment_id: z.string().uuid(),
  submitted_at: z.string(),
  program_completed: z.boolean(),
  certificate_id: z.string().uuid().nullable(),
});

export async function getSurvey(enrollmentId: string): Promise<LearnerSurvey> {
  return learnerSurveySchema.parse(await callRpc("get_survey", { enrollment_id: enrollmentId }));
}

export async function submitSurvey(enrollmentId: string, answers: Answers, requestId: string) {
  return submitResultSchema.parse(
    await callRpc("submit_survey", { request_id: requestId, enrollment_id: enrollmentId, answers })
  );
}

export async function getProgramSurvey(programId: string) {
  return z
    .object({ survey: surveySchema.nullable() })
    .parse(await callRpc("get_program_survey", { program_id: programId }));
}

export async function putProgramSurvey(programId: string, input: z.infer<typeof surveyPutSchema>) {
  return surveySchema.parse(await callRpc("put_program_survey", { program_id: programId, ...input }));
}

export async function deleteProgramSurvey(programId: string) {
  return callRpc("delete_program_survey", { program_id: programId });
}

export const surveyResponsesSchema = z.object({
  survey: surveySchema.nullable(),
  items: z.array(responseSchema),
});

export async function listSurveyResponses(programId: string, organizationId?: string) {
  return surveyResponsesSchema.parse(
    await callRpc("list_survey_responses", {
      program_id: programId,
      ...(organizationId ? { organization_id: organizationId } : {}),
    })
  );
}
