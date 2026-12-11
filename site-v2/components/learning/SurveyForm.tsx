"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/pglearn/ui/alert";
import { Button } from "@/components/pglearn/ui/button";
import { answerErrors, cleanAnswers, MAX_TEXT, type Answers, type SurveyQuestion } from "@/lib/survey";

/*
 * The program survey form (D-31). Every rule is checked here before sending
 * and again by the database. Like an exercise, a submitted survey is final, so
 * the form says so before the button.
 *
 * In `preview` (an admin checking the survey, D-31) the same form is shown and
 * checked, but nothing is sent.
 */
export function SurveyForm({
  enrollmentId,
  questions,
  required,
  preview = false,
}: {
  enrollmentId: string;
  questions: SurveyQuestion[];
  required: boolean;
  preview?: boolean;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ completed: boolean; certificateId: string | null } | null>(null);
  // One key for the life of the form, so a retry is a retry and not a second response.
  const [requestId] = useState(() => crypto.randomUUID());

  function set(id: string, value: string | number | undefined) {
    setAnswers((current) => {
      const next = { ...current };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
    setErrors((current) => {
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
      setError("Some answers need attention.");
      document.getElementById(`q-${Object.keys(found)[0]}`)?.focus();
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
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <Alert variant="success" className="mt-8" role="status">
        <p>
          {preview
            ? "Preview: these answers would be accepted. Nothing was saved."
            : "Thank you. Your answers have been sent."}
        </p>
        {preview && (
          <p className="mt-3">
            <button type="button" className="pglearn-link" onClick={() => { setDone(null); setAnswers({}); }}>
              Try again
            </button>
          </p>
        )}
        {done.certificateId && (
          <p className="mt-3">
            <Link href={`/certificates/${done.certificateId}`} className="pglearn-link">
              View your certificate
            </Link>
          </p>
        )}
      </Alert>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="mt-8 flex flex-col gap-8">
      {questions.map((q, index) => (
        <fieldset key={q.id} aria-describedby={errors[q.id] ? `e-${q.id}` : undefined} className="min-w-0">
          <legend className="text-ui-body font-semibold text-ui-foreground">
            {index + 1}. {q.prompt}
            {q.required ? (
              <span className="text-ui-destructive" aria-hidden>
                {" "}*
              </span>
            ) : (
              <span className="font-normal text-ui-muted-foreground"> (optional)</span>
            )}
            {q.required && <span className="sr-only"> (required)</span>}
          </legend>

          {q.kind === "single_choice" && q.display === "dropdown" && (
            <select
              id={`q-${q.id}`}
              value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : ""}
              onChange={(event) => set(q.id, event.target.value || undefined)}
              className="pglearn-field mt-3 w-full sm:max-w-md"
              aria-invalid={Boolean(errors[q.id])}
            >
              <option value="">Choose…</option>
              {q.options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          )}

          {q.kind === "single_choice" && q.display !== "dropdown" && (
            <div className="mt-3 flex flex-col gap-2">
              {q.options.map((option, i) => (
                <label key={option} className="flex items-center gap-2 text-ui-body">
                  <input
                    id={i === 0 ? `q-${q.id}` : undefined}
                    type="radio"
                    name={q.id}
                    checked={answers[q.id] === option}
                    onChange={() => set(q.id, option)}
                  />
                  {option}
                </label>
              ))}
            </div>
          )}

          {q.kind === "scale" && (
            <div className="mt-3">
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={q.prompt}>
                {Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i).map((value, i) => {
                  const chosen = answers[q.id] === value;
                  return (
                    <label
                      key={value}
                      className={`flex size-11 cursor-pointer items-center justify-center rounded-ui border text-ui-body font-semibold tabular ${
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
                <p className="mt-2 flex justify-between gap-4 text-ui-caption text-ui-muted-foreground sm:max-w-md">
                  <span>
                    {q.min} = {q.min_label}
                  </span>
                  <span>
                    {q.max} = {q.max_label}
                  </span>
                </p>
              )}
            </div>
          )}

          {q.kind === "long_text" && (
            <textarea
              id={`q-${q.id}`}
              rows={4}
              maxLength={MAX_TEXT}
              value={typeof answers[q.id] === "string" ? (answers[q.id] as string) : ""}
              onChange={(event) => set(q.id, event.target.value)}
              className="pglearn-field mt-3 w-full p-3"
              aria-invalid={Boolean(errors[q.id])}
            />
          )}

          {errors[q.id] && (
            <p id={`e-${q.id}`} className="mt-2 text-ui-body text-ui-destructive">
              {errors[q.id]}
            </p>
          )}
        </fieldset>
      ))}

      <div>
        <p className="text-ui-body text-ui-muted-foreground">
          Your answers are sent with your name to the PG Labs team and cannot be changed afterwards.
          {required ? " Sending them completes the course." : ""}
        </p>
        <Button type="submit" variant="primary" className="mt-4" disabled={pending}>
          {pending ? "Sending…" : "Send answers"}
        </Button>
        {error && (
          <Alert variant="warning" className="mt-3" role="alert">
            {error}
          </Alert>
        )}
      </div>
    </form>
  );
}
