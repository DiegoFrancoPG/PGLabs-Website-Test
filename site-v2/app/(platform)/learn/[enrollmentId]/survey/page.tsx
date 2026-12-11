import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { verifiedUser } from "@/lib/auth";
import { RpcError } from "@/lib/rpc";
import { getEnrollment } from "@/features/learning/learning";
import { getSurvey } from "@/features/learning/survey";
import type { SurveyQuestion } from "@/lib/survey";
import { AppShell } from "@/components/layout/AppShell";
import { SurveyForm } from "@/components/learning/SurveyForm";
import { SurveyShell } from "@/components/learning/SurveyShell";
import { Alert } from "@/components/pglearn/ui/alert";
import { Button } from "@/components/pglearn/ui/button";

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

  const courseHref = `/learn/${enrollmentId}`;

  if (!state || !state.survey || !detail) {
    return (
      <AppShell active="learn">
        <main className="mx-auto w-full max-w-2xl px-4 py-16 text-center sm:px-6">
          <h1 className="font-heading text-ui-title text-ui-foreground">There is no survey here</h1>
          <p className="mt-3 text-ui-body text-ui-muted-foreground">
            This course has no survey, or it belongs to a different account.
          </p>
          <Button variant="outline" className="mt-6" asChild>
            <Link href="/learn">Back to your learning</Link>
          </Button>
        </main>
      </AppShell>
    );
  }

  const { survey, response } = state;
  return (
    <AppShell active="learn">
      <SurveyShell
        backHref={courseHref}
        backLabel="Back to the course"
        programTitle={detail.enrollment.program_title}
        title={survey.title}
        intro={response ? "" : survey.intro}
        questionCount={(response?.questions ?? survey.questions).length}
        required={survey.required && !state.program_completed && !response}
      >
        {response ? (
          <SentAnswers questions={response.questions} answers={response.answers} submittedAt={response.submitted_at} />
        ) : !state.available ? (
          <div className="rounded-ui border border-ui-border bg-ui-card px-6 py-10 text-center">
            <p className="text-ui-body font-semibold text-ui-foreground">The survey opens after the last lesson</p>
            <p className="mt-2 text-ui-body text-ui-muted-foreground">
              Finish every lesson in the course, then come back here.
            </p>
            <Button variant="outline" className="mt-6" asChild>
              <Link href={courseHref}>Back to the course</Link>
            </Button>
          </div>
        ) : (
          <SurveyForm
            enrollmentId={enrollmentId}
            questions={survey.questions}
            required={survey.required && !state.program_completed}
            backHref={courseHref}
          />
        )}
      </SurveyShell>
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
    <section>
      <Alert variant="success" className="flex items-center gap-2">
        <CheckCircle2 className="size-4 shrink-0" aria-hidden />
        Thank you. Your answers were sent on {new Date(submittedAt).toLocaleDateString("en-CA")} and cannot be changed.
      </Alert>
      <ol className="mt-4 flex flex-col gap-3">
        {questions.map((q, i) => {
          const answer = answers[q.id];
          const shown =
            answer === undefined
              ? null
              : q.kind === "scale"
                ? `${answer} of ${q.max}${q.min_label && answer === q.min ? ` · ${q.min_label}` : ""}${
                    q.max_label && answer === q.max ? ` · ${q.max_label}` : ""
                  }`
                : String(answer);
          return (
            <li key={q.id} className="rounded-ui border border-ui-border bg-ui-card p-5">
              <div className="flex items-start gap-3">
                <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-ui-muted text-ui-caption font-semibold text-ui-foreground">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-ui-body font-semibold text-ui-foreground">{q.prompt}</p>
                  <p
                    className={`mt-1.5 whitespace-pre-wrap text-ui-body ${
                      shown ? "text-ui-foreground" : "text-ui-muted-foreground"
                    }`}
                  >
                    {shown ?? "No answer"}
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
