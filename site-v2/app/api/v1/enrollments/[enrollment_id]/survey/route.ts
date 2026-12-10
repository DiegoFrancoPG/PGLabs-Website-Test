import { getSurvey, submitSurvey } from "@/features/learning/survey";
import { surveySubmitSchema } from "@/lib/survey";
import { mutateRoute, readRoute } from "@/lib/route";

/* operationIds get_survey and submit_survey (D-31, M45). */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ enrollment_id: string }> }) {
  const { enrollment_id } = await params;
  return readRoute(request, () => getSurvey(enrollment_id));
}

export async function POST(request: Request, { params }: { params: Promise<{ enrollment_id: string }> }) {
  const { enrollment_id } = await params;
  return mutateRoute(request, surveySubmitSchema, ({ body, requestId }) =>
    submitSurvey(enrollment_id, body.answers, requestId)
  );
}
