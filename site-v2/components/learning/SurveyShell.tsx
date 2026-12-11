import Link from "next/link";
import { ChevronLeft, ClipboardList } from "lucide-react";

/*
 * The frame around a program survey (D-31): one centred column, the program
 * as an eyebrow, the survey's title in Lora, its introduction, and what it
 * asks of the learner (how many questions, how long, whether it is required).
 * Shared by the learner's page and the admin preview so they look the same.
 */
export function SurveyShell({
  backHref,
  backLabel,
  programTitle,
  title,
  intro,
  questionCount,
  required,
  notice,
  children,
}: {
  backHref: string;
  backLabel: string;
  programTitle: string | null;
  title: string;
  intro: string;
  questionCount: number;
  required: boolean;
  notice?: React.ReactNode;
  children: React.ReactNode;
}) {
  // About 20 seconds a question, rounded up to whole minutes.
  const minutes = Math.max(1, Math.ceil((questionCount * 20) / 60));
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
      <nav aria-label="Breadcrumb" className="text-ui-body text-ui-muted-foreground">
        <Link href={backHref} className="inline-flex items-center gap-1 hover:text-ui-foreground">
          <ChevronLeft className="size-4" aria-hidden />
          {backLabel}
        </Link>
      </nav>

      {notice && <div className="mt-6">{notice}</div>}

      <header className="mt-8 text-center">
        <span
          aria-hidden
          className="mx-auto flex size-12 items-center justify-center rounded-full border border-ui-border bg-ui-card text-ui-foreground"
        >
          <ClipboardList className="size-5" />
        </span>
        {programTitle && (
          <p className="mt-5 text-ui-eyebrow uppercase text-ui-muted-foreground">{programTitle}</p>
        )}
        <h1 className="mt-3 font-heading text-ui-title text-ui-foreground sm:text-[34px] sm:leading-[40px]">
          {title}
        </h1>
        {intro && (
          <p className="mx-auto mt-4 max-w-xl whitespace-pre-wrap text-ui-lead text-ui-muted-foreground">{intro}</p>
        )}
        <ul className="mt-6 flex flex-col items-center gap-1 text-ui-caption text-ui-muted-foreground sm:flex-row sm:flex-wrap sm:justify-center sm:gap-x-4 sm:gap-y-2">
          <li>
            {questionCount} {questionCount === 1 ? "question" : "questions"}
          </li>
          <li aria-hidden className="hidden size-1 rounded-full bg-ui-brand sm:block" />
          <li>About {minutes} {minutes === 1 ? "minute" : "minutes"}</li>
          {required && (
            <>
              <li aria-hidden className="hidden size-1 rounded-full bg-ui-brand sm:block" />
              <li>Required to complete the course</li>
            </>
          )}
        </ul>
        <div aria-hidden className="mx-auto mt-8 h-px w-16 bg-ui-brand" />
      </header>

      <div className="mt-10">{children}</div>
    </main>
  );
}
