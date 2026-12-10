import { listSurveyResponses } from "@/features/learning/survey";
import { isUuid, jsonError, resolveRequestId } from "@/lib/http";
import { readRoute } from "@/lib/route";

/* operationId list_survey_responses (D-31, M45): admins only, by name. */
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ program_id: string }> }) {
  const { program_id } = await params;
  const organizationId = new URL(request.url).searchParams.get("organization_id") ?? undefined;
  if (organizationId !== undefined && !isUuid(organizationId)) {
    return jsonError("VALIDATION_ERROR", "The request was not valid.", resolveRequestId(request), [
      { path: "organization_id", message: "must be a UUID" },
    ]);
  }
  return readRoute(request, () => listSurveyResponses(program_id, organizationId));
}
