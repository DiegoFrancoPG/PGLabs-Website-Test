import { z } from "zod";
import { deleteProgramSurvey, getProgramSurvey, putProgramSurvey } from "@/features/learning/survey";
import { surveyPutSchema } from "@/lib/survey";
import { mutateRoute, readRoute } from "@/lib/route";

/* operationIds get_program_survey, put_program_survey and delete_program_survey (D-31, M45). */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ program_id: string }> }) {
  const { program_id } = await params;
  return readRoute(request, () => getProgramSurvey(program_id));
}

export async function PUT(request: Request, { params }: { params: Promise<{ program_id: string }> }) {
  const { program_id } = await params;
  return mutateRoute(request, surveyPutSchema, ({ body }) => putProgramSurvey(program_id, body));
}

export async function DELETE(request: Request, { params }: { params: Promise<{ program_id: string }> }) {
  const { program_id } = await params;
  return mutateRoute(request, z.object({}).strict(), () => deleteProgramSurvey(program_id));
}
