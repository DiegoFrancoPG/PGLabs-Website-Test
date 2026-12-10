import { redirect } from "next/navigation";
import { verifiedUser } from "@/lib/auth";
import { listMyEnrollments } from "@/features/learning/learning";

/*
 * A link that can go in an email to everybody in a program (D-31): it opens
 * the survey of the signed-in person's own enrollment in that program, so
 * nobody needs their enrollment id. With none, it goes to their learning.
 */
export default async function SurveyLink({ params }: { params: Promise<{ programId: string }> }) {
  const { programId } = await params;
  if (!(await verifiedUser())) redirect(`/login?next=/survey/${programId}`);
  const mine = (await listMyEnrollments()).filter((e) => e.program_id === programId);
  // Prefer an enrollment that is still running, then the most recent.
  const pick = mine.find((e) => e.state !== "cancelled") ?? mine[0];
  redirect(pick ? `/learn/${pick.id}/survey` : "/learn");
}
