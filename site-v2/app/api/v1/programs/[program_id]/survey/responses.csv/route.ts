import { listSurveyResponses } from "@/features/learning/survey";
import { responsesCsv } from "@/lib/survey";
import { verifiedUser } from "@/lib/auth";
import { errorResponse } from "@/lib/route";
import { isUuid, jsonError, resolveRequestId } from "@/lib/http";

/*
 * operationId export_survey_responses (D-31, M45). The same responses as the
 * JSON list, one row each, with a column per question of the current survey.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ program_id: string }> }) {
  const requestId = resolveRequestId(request);
  const { program_id } = await params;
  const organizationId = new URL(request.url).searchParams.get("organization_id") ?? undefined;
  if (organizationId !== undefined && !isUuid(organizationId)) {
    return jsonError("VALIDATION_ERROR", "The request was not valid.", requestId, [
      { path: "organization_id", message: "must be a UUID" },
    ]);
  }
  if (!(await verifiedUser())) {
    return jsonError("UNAUTHENTICATED", "Sign in to continue.", requestId);
  }
  try {
    const { survey, items } = await listSurveyResponses(program_id, organizationId);
    const questions = survey?.questions ?? items[0]?.questions ?? [];
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(responsesCsv(questions, items), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pglearn-survey-${stamp}.csv"`,
        "Cache-Control": "private, no-store",
        "X-Request-Id": requestId,
      },
    });
  } catch (err) {
    return errorResponse(err, requestId);
  }
}
