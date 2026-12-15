"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/pglearn/ui/alert";
import { Button } from "@/components/pglearn/ui/button";
import { surveyPutSchema, type Survey, type SurveyQuestion } from "@/lib/survey";
import { randomUUID } from "@/lib/uuid";

/*
 * Writing a program's survey (D-31). The survey is the program's, not a
 * version's, so saving takes effect at once for every enrollment; responses
 * already given keep a copy of the questions they answered.
 */

type Kind = SurveyQuestion["kind"];

interface Draft {
  id: string;
  kind: Kind;
  prompt: string;
  required: boolean;
  display: "buttons" | "dropdown";
  options: string; // one per line
  min: number;
  max: number;
  min_label: string;
  max_label: string;
}

function toDraft(q: SurveyQuestion): Draft {
  return {
    id: q.id,
    kind: q.kind,
    prompt: q.prompt,
    required: q.required,
    display: q.kind === "single_choice" ? q.display : "buttons",
    options: q.kind === "single_choice" ? q.options.join("\n") : "",
    min: q.kind === "scale" ? q.min : 1,
    max: q.kind === "scale" ? q.max : 5,
    min_label: q.kind === "scale" ? q.min_label : "",
    max_label: q.kind === "scale" ? q.max_label : "",
  };
}

function fromDraft(d: Draft): unknown {
  const base = { id: d.id, kind: d.kind, prompt: d.prompt.trim(), required: d.required };
  if (d.kind === "single_choice") {
    return {
      ...base,
      display: d.display,
      options: d.options.split("\n").map((o) => o.trim()).filter(Boolean),
    };
  }
  if (d.kind === "scale") {
    return { ...base, min: d.min, max: d.max, min_label: d.min_label.trim(), max_label: d.max_label.trim() };
  }
  return base;
}

function newId(drafts: Draft[]): string {
  let n = drafts.length + 1;
  while (drafts.some((d) => d.id === `q${n}`)) n += 1;
  return `q${n}`;
}

export function SurveyEditor({ programId, survey }: { programId: string; survey: Survey | null }) {
  const router = useRouter();
  const [title, setTitle] = useState(survey?.title ?? "Post-training survey");
  const [intro, setIntro] = useState(survey?.intro ?? "");
  const [required, setRequired] = useState(survey?.required ?? true);
  const [drafts, setDrafts] = useState<Draft[]>(survey ? survey.questions.map(toDraft) : []);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ kind: "info" | "warning"; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function update(index: number, patch: Partial<Draft>) {
    setDrafts((all) => all.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }
  function move(index: number, by: number) {
    setDrafts((all) => {
      const next = [...all];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item);
      return next;
    });
  }
  function add() {
    setDrafts((all) => [
      ...all,
      { id: newId(all), kind: "long_text", prompt: "", required: false, display: "buttons", options: "", min: 1, max: 5, min_label: "", max_label: "" },
    ]);
  }

  async function send(method: "PUT" | "DELETE", body: unknown) {
    setPending(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/programs/${programId}/survey`, {
        method,
        headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const fields = (json?.error?.fields ?? []) as { path: string; message: string }[];
        throw new Error(
          [json?.error?.message ?? "It could not be saved.", ...fields.map((f) => `${f.path}: ${f.message}`)].join(" ")
        );
      }
      return true;
    } catch (err) {
      setMessage({ kind: "warning", text: (err as Error).message });
      return false;
    } finally {
      setPending(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = surveyPutSchema.safeParse({ title, intro, required, questions: drafts.map(fromDraft) });
    if (!parsed.success) {
      setMessage({
        kind: "warning",
        text: parsed.error.issues
          .map((i) => {
            const [, index] = i.path;
            return typeof index === "number" ? `Question ${index + 1}: ${i.message}` : i.message;
          })
          .join(" · "),
      });
      return;
    }
    if (await send("PUT", parsed.data)) {
      setMessage({ kind: "info", text: "Saved. It applies at once to everybody in this program." });
      router.refresh();
    }
  }

  async function remove() {
    if (await send("DELETE", {})) {
      setConfirmDelete(false);
      setDrafts([]);
      setMessage({ kind: "info", text: "Survey removed. Responses already given are kept." });
      router.refresh();
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <label className="flex flex-col gap-1">
        <span className="text-ui-eyebrow uppercase text-ui-muted-foreground">Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="pglearn-field" maxLength={160} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-ui-eyebrow uppercase text-ui-muted-foreground">Introduction</span>
        <textarea value={intro} onChange={(e) => setIntro(e.target.value)} rows={3} className="pglearn-field p-3" maxLength={2000} />
      </label>
      <label className="flex items-start gap-2 text-ui-body">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} className="mt-1" />
        <span>
          Required to complete the program. The certificate is issued only once it is answered; people who had
          already finished keep theirs and may still answer.
        </span>
      </label>

      <ol className="flex flex-col gap-4">
        {drafts.map((d, index) => (
          <li key={index} className="rounded-ui border border-ui-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-ui-eyebrow uppercase text-ui-muted-foreground">Question {index + 1}</span>
              <span className="flex gap-1">
                <Button type="button" variant="ghost" size="sm" disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp aria-hidden />
                  <span className="sr-only">Move up</span>
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={index === drafts.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown aria-hidden />
                  <span className="sr-only">Move down</span>
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setDrafts((all) => all.filter((_, i) => i !== index))}>
                  <Trash2 aria-hidden />
                  <span className="sr-only">Remove question {index + 1}</span>
                </Button>
              </span>
            </div>
            <textarea
              aria-label={`Question ${index + 1}`}
              value={d.prompt}
              onChange={(e) => update(index, { prompt: e.target.value })}
              rows={2}
              maxLength={500}
              className="pglearn-field mt-2 w-full p-3"
            />
            <div className="mt-3 flex flex-wrap items-center gap-4 text-ui-body">
              <label className="flex items-center gap-2">
                Type
                <select value={d.kind} onChange={(e) => update(index, { kind: e.target.value as Kind })} className="pglearn-field">
                  <option value="single_choice">One choice</option>
                  <option value="scale">Scale</option>
                  <option value="long_text">Text</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={d.required} onChange={(e) => update(index, { required: e.target.checked })} />
                Required
              </label>
              {d.kind === "single_choice" && (
                <label className="flex items-center gap-2">
                  Show as
                  <select value={d.display} onChange={(e) => update(index, { display: e.target.value as Draft["display"] })} className="pglearn-field">
                    <option value="buttons">Buttons</option>
                    <option value="dropdown">Dropdown</option>
                  </select>
                </label>
              )}
            </div>
            {d.kind === "single_choice" && (
              <label className="mt-3 flex flex-col gap-1 text-ui-body">
                Options, one per line
                <textarea value={d.options} onChange={(e) => update(index, { options: e.target.value })} rows={4} className="pglearn-field p-3" />
              </label>
            )}
            {d.kind === "scale" && (
              <div className="mt-3 grid grid-cols-2 gap-3 text-ui-body sm:grid-cols-4">
                <label className="flex flex-col gap-1">
                  From
                  <input type="number" min={0} max={10} value={d.min} onChange={(e) => update(index, { min: Number(e.target.value) })} className="pglearn-field" />
                </label>
                <label className="flex flex-col gap-1">
                  To
                  <input type="number" min={0} max={10} value={d.max} onChange={(e) => update(index, { max: Number(e.target.value) })} className="pglearn-field" />
                </label>
                <label className="flex flex-col gap-1">
                  Lowest means
                  <input value={d.min_label} onChange={(e) => update(index, { min_label: e.target.value })} maxLength={60} className="pglearn-field" />
                </label>
                <label className="flex flex-col gap-1">
                  Highest means
                  <input value={d.max_label} onChange={(e) => update(index, { max_label: e.target.value })} maxLength={60} className="pglearn-field" />
                </label>
              </div>
            )}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="outline" onClick={add} disabled={drafts.length >= 30}>
          <Plus aria-hidden />
          Add a question
        </Button>
        <Button type="submit" variant="primary" disabled={pending || drafts.length === 0}>
          {pending ? "Saving…" : "Save survey"}
        </Button>
        {survey && !confirmDelete && (
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setConfirmDelete(true)}>
            Remove survey
          </Button>
        )}
      </div>

      {confirmDelete && (
        <div role="alertdialog" aria-label="Remove the survey" className="rounded-ui border border-ui-border p-4">
          <p className="text-ui-body">
            Nobody will be asked the survey any more, and it will no longer be required to complete the program.
            Responses already given are kept.
          </p>
          <div className="mt-3 flex gap-3">
            <Button type="button" variant="primary" size="sm" disabled={pending} onClick={remove}>
              Remove survey
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {message && (
        <Alert variant={message.kind} role={message.kind === "warning" ? "alert" : "status"}>
          {message.text}
        </Alert>
      )}
    </form>
  );
}
