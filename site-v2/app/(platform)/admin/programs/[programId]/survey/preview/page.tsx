import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { verifiedUser } from "@/lib/auth";
import { getMe } from "@/features/identity/me";
import { listPrograms } from "@/features/content/content";
import { getProgramSurvey } from "@/features/learning/survey";
import { AppShell } from "@/components/layout/AppShell";
import { SurveyForm } from "@/components/learning/SurveyForm";
import { Alert } from "@/components/pglearn/ui/alert";
import { Card } from "@/components/pglearn/ui/card";
import { pageContainer } from "@/components/pglearn/layout";

export const metadata: Metadata = { title: "Survey preview" };

/*
 * The program survey as a learner sees it (D-31), for an admin. The same form
 * and the same checks as /learn/{enrollment}/survey, but nothing is sent.
 */
export default async function SurveyPreviewPage({ params }: { params: Promise<{ programId: string }> }) {
  const { programId } = await params;
  if (!(await verifiedUser())) redirect(`/login?next=/admin/programs/${programId}/survey/preview`);
  if (!(await getMe()).platform_admin) redirect("/learn");

  const program = (await listPrograms()).items.find((p) => p.id === programId);
  const { survey } = await getProgramSurvey(programId);

  return (
    <AppShell active="admin">
      <main className={`${pageContainer} py-10 [&>*]:max-w-2xl`}>
        <p className="text-ui-body">
          <Link href={`/admin/programs/${programId}/survey`} className="pglearn-link">
            Back to the survey
          </Link>
        </p>
        <Alert variant="info" className="mt-4">
          Preview: this is what learners see. Answers you enter here are checked but not saved.
        </Alert>
        {!survey ? (
          <Alert variant="warning" className="mt-6">
            This program has no survey yet.
          </Alert>
        ) : (
          <Card className="mt-6 p-6 sm:p-8">
            <p className="text-ui-eyebrow uppercase text-ui-muted-foreground">{program?.title}</p>
            <h1 className="mt-2 font-heading text-ui-title text-ui-foreground">{survey.title}</h1>
            {survey.intro && (
              <p className="mt-3 whitespace-pre-wrap text-ui-body text-ui-muted-foreground">{survey.intro}</p>
            )}
            <SurveyForm enrollmentId="" questions={survey.questions} required={survey.required} preview />
          </Card>
        )}
      </main>
    </AppShell>
  );
}
