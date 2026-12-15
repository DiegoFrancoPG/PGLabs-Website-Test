"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Award, CheckCircle2 } from "lucide-react";
import { Alert } from "@/components/pglearn/ui/alert";
import { Button } from "@/components/pglearn/ui/button";
import { Progress } from "@/components/pglearn/ui/progress";
import { answerErrors, cleanAnswers, MAX_TEXT, type Answers, type SurveyQuestion } from "@/lib/survey";
import { randomUUID } from "@/lib/uuid";

/*
 * The program survey form (D-31). One card per question; choices are large
 * targets rather than small radio buttons; a bar at the foot follows the
 * required answers and carries the one action. Every rule is checked here
 * before sending and again by the database. Like an exercise, a submitted
 * survey is final, so the form says so beside the button.
 *
 * In `preview` (an admin checking the survey) the same form is shown and
 * checked, but nothing is sent.
 */
export function SurveyForm({
  enrollmentId,
  questions,
  required,
  preview = false,
  backHref,
}: {
  enrollmentId: string;
  questions: SurveyQuestion[];
  required: boolean;
  preview?: boolean;
  backHref?: string;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ completed: boolean; certificateId: string | null } | null>(null);
  // One key for the life of the form, so a retry is a retry and not a second response.
  const [requestId] = useState(() => randomUUID());

  const requiredQuestions = questions.filter((q) => q.required);
  const answeredRequired = requiredQuestions.filter((q) => {
    const value = answers[q.id];
    return value !== undefined && !(typeof value === "string" && value.trim() === "");
  }).length;
  const percent = requiredQuestions.length ? Math.round((answeredRequired / requiredQuestions.length) * 100) : 100;

  function set(id: string, value: string | number | undefined) {
    setAnswers((current) => {
      const next = { ...current };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
    setErrors((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = answerErrors(questions, answers);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setError(
        Object.keys(found).length === 1 ? "One answer needs attention." : `${Object.keys(found).length} answers need attention.`
      );
      document.getElementById(`card-${Object.keys(found)[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById(`q-${Object.keys(found)[0]}`)?.focus({ preventScroll: true });
      return;
    }
    if (preview) {
      setError(null);
      setDone({ completed: false, certificateId: null });
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/enrollments/${enrollmentId}/survey`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": requestId },
        body: JSON.stringify({ answers: cleanAnswers(questions, answers) }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error?.message ?? "The survey could not be sent.");
      setDone({ completed: json.data.program_completed, certificateId: json.data.certificate_id });
      window.scrollTo({ top: 0, behavior: "smooth" });
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <section
        role="status"
        className="flex flex-col items-center rounded-ui border border-ui-border bg-ui-card px-6 py-12 text-center"
      >
        <span className="flex size-14 items-center justify-center rounded-full border border-ui-brand text-ui-foreground">
          <CheckCircle2 className="size-7" aria-hidden />
        </span>
        <h2 className="mt-5 font-heading text-ui-heading text-ui-foreground">
          {preview ? "These answers would be accepted" : "Thank you"}
        </h2>
        <p className="mt-2 max-w-md text-ui-body text-ui-muted-foreground">
          {preview
            ? "This is a preview, so nothing was saved."
            : done.completed
              ? "Your answers have been sent, and you have completed the course."
              : "Your answers have been sent."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {done.certificateId && (
            <Button variant="primary" asChild>
              <Link href={`/certificates/${done.certificateId}`}>
                <Award aria-hidden />
                View your certificate
              </Link>
            </Button>
          )}
          {preview ? (
            <Button
              variant="outline"
              onClick={() => {
                setDone(null);
                setAnswers({});
              }}
            >
              Try again
            </Button>
          ) : (
            backHref && (
              <Button variant={done.certificateId ? "outline" : "primary"} asChild>
                <Link href={backHref}>Back to the course</Link>
              </Button>
            )
          )}
        </div>
      </section>
    );
  }

  return (
    <form onSubmit={submit} noValidate>
      <ol className="flex flex-col gap-4">
        {questions.map((q, index) => {
          const invalid = Boolean(errors[q.id]);
          return (
            <li key={q.id}>
              <fieldset
                id={`card-${q.id}`}
                aria-describedby={invalid ? `e-${q.id}` : undefined}
                className={`min-w-0 scroll-mt-24 rounded-ui border bg-ui-card p-5 sm:p-6 ${
                  invalid ? "border-ui-destructive" : "border-ui-border"
                }`}
              >
                <legend className="sr-only">
                  Question {index + 1}: {q.prompt}
                  {q.required ? " (required)" : " (optional)"}
                </legend>
                <div aria-hidden className="flex items-start gap-3">
                  <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-ui-muted text-ui-caption font-semibold text-ui-foreground">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-ui-body font-semibold text-ui-foreground">{q.prompt}</p>
                    <p className="mt-0.5 text-ui-caption text-ui-muted-foreground">
                      {q.required ? "Required" : "Optional"}
                    </p>
                  </div>
                </div>

                <div className="mt-4 sm:pl-10">
                  {q.kind === "single_choice" && q.display === "dropdown" && (
                    <select
                      id={`q-${q.id}`}
                      value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : ""}
                      onChange={(event) => set(q.id, event.target.value || undefined)}
                      className="pglearn-field h-11 w-full"
                      aria-invalid={invalid}
                    >
                      <option value="">Choose one…</option>
                      {q.options.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  )}

                  {q.kind === "single_choice" && q.display !== "dropdown" && (
                    <div
                      role="radiogroup"
                      aria-label={q.prompt}
                      className={`grid gap-2 ${q.options.length <= 4 ? "sm:grid-cols-2" : ""}`}
                    >
                      {q.options.map((option, i) => {
                        const chosen = answers[q.id] === option;
                        return (
                          <label
                            key={option}
                            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-ui border px-4 py-2.5 text-ui-body transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ui-ring ${
                              chosen
                                ? "border-ui-primary bg-ui-wash font-semibold text-ui-foreground"
                                : "border-ui-input bg-ui-card text-ui-foreground hover:bg-ui-wash"
                            }`}
                          >
                            <input
                              id={i === 0 ? `q-${q.id}` : undefined}
                              type="radio"
                              name={q.id}
                              checked={chosen}
                              onChange={() => set(q.id, option)}
                              className="sr-only"
                            />
                            <span
                              aria-hidden
                              className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${
                                chosen ? "border-ui-primary" : "border-ui-input"
                              }`}
                            >
                              {chosen && <span className="size-2 rounded-full bg-ui-primary" />}
                            </span>
                            {option}
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {q.kind === "scale" && (
                    <div>
                      <div
                        role="radiogroup"
                        aria-label={q.prompt}
                        className="grid gap-1.5"
                        style={{ gridTemplateColumns: `repeat(${q.max - q.min + 1}, minmax(0, 1fr))` }}
                      >
                        {Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i).map((value, i) => {
                          const chosen = answers[q.id] === value;
                          return (
                            <label
                              key={value}
                              className={`tabular flex h-12 cursor-pointer items-center justify-center rounded-ui border text-ui-body font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ui-ring ${
                                chosen
                                  ? "border-ui-primary bg-ui-primary text-ui-primary-foreground"
                                  : "border-ui-input bg-ui-card text-ui-foreground hover:bg-ui-wash"
                              }`}
                            >
                              <input
                                id={i === 0 ? `q-${q.id}` : undefined}
                                type="radio"
                                name={q.id}
                                value={value}
                                checked={chosen}
                                onChange={() => set(q.id, value)}
                                className="sr-only"
                              />
                              {value}
                            </label>
                          );
                        })}
                      </div>
                      {(q.min_label || q.max_label) && (
                        <p className="mt-2 flex justify-between gap-4 text-ui-caption text-ui-muted-foreground">
                          <span>{q.min_label}</span>
                          <span className="text-right">{q.max_label}</span>
                        </p>
                      )}
                    </div>
                  )}

                  {q.kind === "long_text" && (
                    <div>
                      <textarea
                        id={`q-${q.id}`}
                        rows={4}
                        maxLength={MAX_TEXT}
                        placeholder="Type your answer"
                        value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : ""}
                        onChange={(event) => set(q.id, event.target.value)}
                        className="pglearn-field w-full resize-y p-3"
                        aria-invalid={invalid}
                      />
                    </div>
                  )}

                  {invalid && (
                    <p id={`e-${q.id}`} className="mt-2 text-ui-body text-ui-destructive">
                      {errors[q.id]}
                    </p>
                  )}
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>

      {/* The one action, kept in reach as the learner scrolls. */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-6 border-t border-ui-border bg-ui-background/95 px-4 py-4 backdrop-blur sm:mx-0 sm:rounded-ui sm:border sm:bg-ui-card sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
          <div className="min-w-0 flex-1">
            <p className="tabular text-ui-caption text-ui-muted-foreground">
              {answeredRequired} of {requiredQuestions.length} required answered
            </p>
            <Progress value={percent} className="mt-1.5" aria-label="Required questions answered" />
          </div>
          <Button type="submit" variant="primary" disabled={pending} className="sm:min-w-40">
            {pending ? "Sending…" : preview ? "Check answers" : "Send answers"}
          </Button>
        </div>
        <p className="mt-3 text-ui-caption text-ui-muted-foreground">
          {preview
            ? "Preview: answers are checked but not saved."
            : `Sent with your name to the PG Labs team. Answers cannot be changed afterwards.${
                required ? " Sending them completes the course." : ""
              }`}
        </p>
        {error && (
          <Alert variant="warning" className="mt-3" role="alert">
            {error}
          </Alert>
        )}
      </div>
    </form>
  );
}
