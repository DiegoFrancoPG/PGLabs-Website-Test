import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { verifiedUser } from "@/lib/auth";
import { getMe } from "@/features/identity/me";
import { RpcError } from "@/lib/rpc";
import { listPrograms } from "@/features/content/content";
import { listSurveyResponses } from "@/features/learning/survey";
import { summarize } from "@/lib/survey";
import { AppShell } from "@/components/layout/AppShell";
import { SurveyEditor } from "@/components/admin/SurveyEditor";
import { Alert } from "@/components/pglearn/ui/alert";
import { Button } from "@/components/pglearn/ui/button";
import { Card } from "@/components/pglearn/ui/card";
import { pageContainer } from "@/components/pglearn/layout";

export const metadata: Metadata = { title: "Program survey" };

/*
 * A program's survey and its results (D-31): admins only, answers by name.
 * The totals count the current questions; the CSV has one row per response.
 */
export default async function ProgramSurveyPage({ params }: { params: Promise<{ programId: string }> }) {
  const { programId } = await params;
  if (!(await verifiedUser())) redirect(`/login?next=/admin/programs/${programId}/survey`);
  if (!(await getMe()).platform_admin) return <NoAccess />;

  const program = (await listPrograms()).items.find((p) => p.id === programId);
  if (!program) return <NoAccess />;

  let data;
  try {
    data = await listSurveyResponses(programId);
  } catch (err) {
    if (err instanceof RpcError && err.code === "FORBIDDEN") {
      return (
        <Shell programId={programId} title={program.title}>
          <Alert variant="warning" className="mt-8">
            Surveys can be used once the database update M45 is applied.
          </Alert>
        </Shell>
      );
    }
    throw err;
  }

  const { survey, items } = data;
  const summaries = survey ? summarize(survey.questions, items) : [];

  return (
    <Shell programId={programId} title={program.title}>
      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-ui-eyebrow uppercase text-ui-foreground">Questions</h2>
          {survey && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/admin/programs/${programId}/survey/preview`}>Preview as a learner</Link>
            </Button>
          )}
        </div>
        <Card className="mt-3 p-5">
          <SurveyEditor programId={programId} survey={survey} />
        </Card>
      </section>

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-ui-eyebrow uppercase text-ui-foreground">
            Results · {items.length} {items.length === 1 ? "response" : "responses"}
          </h2>
          {items.length > 0 && (
            <Button variant="outline" size="sm" asChild>
              <a href={`/api/v1/programs/${programId}/survey/responses.csv`}>Download CSV</a>
            </Button>
          )}
        </div>
        {survey && (
          <p className="mt-2 text-ui-body text-ui-muted-foreground">
            Link for learners: <code className="font-mono">/survey/{programId}</code> opens each person&apos;s own survey.
          </p>
        )}

        {items.length === 0 ? (
          <Card className="mt-3 p-5">
            <p className="text-ui-body">No responses yet.</p>
          </Card>
        ) : (
          <div className="mt-3 flex flex-col gap-4">
            {summaries.map((s, i) => (
              <Card key={s.question.id} className="p-5">
                <h3 className="text-ui-body font-semibold text-ui-foreground">
                  {i + 1}. {s.question.prompt}
                </h3>
                <p className="mt-1 text-ui-caption text-ui-muted-foreground">
                  {s.answered} of {items.length} answered
                  {"average" in s && s.average !== null ? ` · average ${s.average}` : ""}
                </p>
                {"counts" in s && (
                  <ul className="mt-3 flex flex-col gap-1.5">
                    {s.counts.map((c) => {
                      const label = "option" in c ? c.option : String(c.value);
                      const share = s.answered ? Math.round((c.count / s.answered) * 100) : 0;
                      return (
                        <li key={label} className="grid grid-cols-[minmax(0,12rem)_1fr_3rem] items-center gap-3 text-ui-body">
                          <span className="truncate">{label}</span>
                          <span className="h-2 rounded-full bg-ui-muted">
                            <span className="block h-2 rounded-full bg-ui-brand" style={{ width: `${share}%` }} />
                          </span>
                          <span className="tabular text-right text-ui-muted-foreground">{c.count}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {"texts" in s && (
                  <ul className="mt-3 flex flex-col gap-3">
                    {s.texts.map((t, j) => (
                      <li key={j} className="text-ui-body">
                        <p className="whitespace-pre-wrap">{t.text}</p>
                        <p className="mt-0.5 text-ui-caption text-ui-muted-foreground">{t.name}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            ))}

            <Card className="p-5">
              <h3 className="text-ui-body font-semibold text-ui-foreground">Who answered</h3>
              <ul className="mt-3 divide-y divide-ui-border">
                {items.map((r) => (
                  <li key={r.enrollment_id} className="flex flex-wrap justify-between gap-2 py-2 text-ui-body">
                    <span>
                      {r.learner_name}
                      <span className="text-ui-muted-foreground"> · {r.organization_name ?? "Personal"}</span>
                    </span>
                    <span className="text-ui-muted-foreground">{new Date(r.submitted_at).toLocaleDateString("en-CA")}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        )}
      </section>
    </Shell>
  );
}

function Shell({ programId, title, children }: { programId: string; title: string; children: React.ReactNode }) {
  return (
    <AppShell active="admin">
      <main className={`${pageContainer} py-12 [&>*]:max-w-4xl`}>
        <p className="text-ui-body">
          <Link href={`/admin/programs/${programId}`} className="pglearn-link">
            {title}
          </Link>
        </p>
        <h1 className="mt-4 font-heading text-ui-title text-ui-foreground">Survey</h1>
        {children}
      </main>
    </AppShell>
  );
}

function NoAccess() {
  return (
    <main className={`${pageContainer} py-16 [&>*]:max-w-2xl`}>
      <h1 className="font-heading text-ui-title text-ui-foreground">This page is not available</h1>
    </main>
  );
}
