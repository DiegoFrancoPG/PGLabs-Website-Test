import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { verifiedUser } from "@/lib/auth";
import { RpcError } from "@/lib/rpc";
import { getEnrollment } from "@/features/learning/learning";
import { getSurvey } from "@/features/learning/survey";
import type { SurveyQuestion } from "@/lib/survey";
import { AppShell } from "@/components/layout/AppShell";
import { SurveyForm } from "@/components/learning/SurveyForm";
import { Alert } from "@/components/pglearn/ui/alert";
import { Card } from "@/components/pglearn/ui/card";
import { pageContainer } from "@/components/pglearn/layout";

export const metadata: Metadata = { title: "Survey" };

/*
 * The program survey (D-31): the form, or the answers once sent. It opens
 * when every required lesson is done; before that the page says so.
 */
export default async function SurveyPage({ params }: { params: Promise<{ enrollmentId: string }> }) {
  const { enrollmentId } = await params;
  if (!(await verifiedUser())) redirect(`/login?next=/learn/${enrollmentId}/survey`);

  let detail;
  let state;
  try {
    [detail, state] = await Promise.all([getEnrollment(enrollmentId), getSurvey(enrollmentId)]);
  } catch (err) {
    if (err instanceof RpcError && (err.code === "NOT_FOUND" || err.code === "FORBIDDEN")) state = null;
    else throw err;
  }

  const back = (
    <nav aria-label="Breadcrumb" className="text-ui-body text-ui-muted-foreground">
      <Link href={`/learn/${enrollmentId}`} className="inline-flex items-center gap-1 hover:text-ui-foreground">
        <ChevronLeft className="size-4" aria-hidden />
        Back to the course
      </Link>
    </nav>
  );

  if (!state || !state.survey || !detail) {
    return (
      <AppShell active="learn">
        <main className={`${pageContainer} py-10 [&>*]:max-w-2xl`}>
          {back}
          <h1 className="mt-6 font-heading text-ui-title text-ui-foreground">There is no survey here</h1>
          <Alert variant="info" className="mt-6">
            This course has no survey, or it belongs to a different account.
          </Alert>
        </main>
      </AppShell>
    );
  }

  const { survey, response } = state;
  return (
    <AppShell active="learn">
      <main className={`${pageContainer} py-10 [&>*]:max-w-2xl`}>
        {back}
        <Card className="mt-6 p-6 sm:p-8">
          <p className="text-ui-eyebrow uppercase text-ui-muted-foreground">{detail.enrollment.program_title}</p>
          <h1 className="mt-2 font-heading text-ui-title text-ui-foreground">{survey.title}</h1>
          {survey.intro && <p className="mt-3 whitespace-pre-wrap text-ui-body text-ui-muted-foreground">{survey.intro}</p>}

          {response ? (
            <SentAnswers questions={response.questions} answers={response.answers} submittedAt={response.submitted_at} />
          ) : !state.available ? (
            <Alert variant="info" className="mt-8">
              The survey opens once you have finished every lesson.
            </Alert>
          ) : (
            <SurveyForm
              enrollmentId={enrollmentId}
              questions={survey.questions}
              required={survey.required && !state.program_completed}
            />
          )}
        </Card>
      </main>
    </AppShell>
  );
}

function SentAnswers({
  questions,
  answers,
  submittedAt,
}: {
  questions: SurveyQuestion[];
  answers: Record<string, string | number>;
  submittedAt: string;
}) {
  return (
    <section className="mt-8">
      <Alert variant="success">
        Thank you. Your answers were sent on {new Date(submittedAt).toLocaleDateString("en-CA")} and cannot be changed.
      </Alert>
      <dl className="mt-6 flex flex-col gap-5">
        {questions.map((q, i) => (
          <div key={q.id}>
            <dt className="text-ui-body font-semibold text-ui-foreground">
              {i + 1}. {q.prompt}
            </dt>
            <dd className="mt-1 whitespace-pre-wrap text-ui-body text-ui-muted-foreground">
              {answers[q.id] === undefined ? "No answer" : String(answers[q.id])}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
