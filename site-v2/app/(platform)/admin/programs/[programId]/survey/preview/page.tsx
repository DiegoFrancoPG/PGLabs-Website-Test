import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { verifiedUser } from "@/lib/auth";
import { getMe } from "@/features/identity/me";
import { listPrograms } from "@/features/content/content";
import { getProgramSurvey } from "@/features/learning/survey";
import { AppShell } from "@/components/layout/AppShell";
import { SurveyForm } from "@/components/learning/SurveyForm";
import { SurveyShell } from "@/components/learning/SurveyShell";
import { Alert } from "@/components/pglearn/ui/alert";

export const metadata: Metadata = { title: "Survey preview" };

/*
 * The program survey as a learner sees it (D-31), for an admin: the same frame
 * and form as /learn/{enrollment}/survey, with the same checks, but nothing
 * is sent.
 */
export default async function SurveyPreviewPage({ params }: { params: Promise<{ programId: string }> }) {
  const { programId } = await params;
  if (!(await verifiedUser())) redirect(`/login?next=/admin/programs/${programId}/survey/preview`);
  if (!(await getMe()).platform_admin) redirect("/learn");

  const program = (await listPrograms()).items.find((p) => p.id === programId);
  const { survey } = await getProgramSurvey(programId);
  const backHref = `/admin/programs/${programId}/survey`;

  if (!survey) {
    return (
      <AppShell active="admin">
        <main className="mx-auto w-full max-w-2xl px-4 py-16 sm:px-6">
          <Alert variant="warning">This program has no survey yet.</Alert>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell active="admin">
      <SurveyShell
        backHref={backHref}
        backLabel="Back to the survey"
        programTitle={program?.title ?? null}
        title={survey.title}
        intro={survey.intro}
        questionCount={survey.questions.length}
        required={survey.required}
        notice={<Alert variant="info">Preview: this is what learners see. Answers are checked but not saved.</Alert>}
      >
        <SurveyForm enrollmentId="" questions={survey.questions} required={survey.required} preview />
      </SurveyShell>
    </AppShell>
  );
}
