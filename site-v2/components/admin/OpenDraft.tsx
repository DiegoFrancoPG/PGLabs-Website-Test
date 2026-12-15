"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/pglearn/ui/alert";
import { Button } from "@/components/pglearn/ui/button";
import { randomUUID } from "@/lib/uuid";

/*
 * Opens this program's draft, creating one if there is none.
 *
 * The button says "Open draft" rather than "New version" because that is what
 * it does either way: the endpoint returns an existing draft rather than
 * making a second one, so an author who navigated away comes back to their own
 * work rather than to an empty one.
 *
 * T27: when the program HAS a published version, the new draft is a copy of it
 * — modules, classes, exercises and media, each at a new identity. The copying
 * of the files happens while this request is in flight, so the button can stay
 * "Opening…" a little longer for a program with a lot of video.
 */
export function OpenDraft({ programId }: { programId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/v1/programs/${programId}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
        body: "{}",
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json?.error?.message ?? "The draft could not be opened.");
      router.push(`/admin/programs/${programId}/versions/${json.data.id}`);
    } catch (err) {
      setError((err as Error).message);
      setPending(false);
    }
  }

  return (
    <>
      <Button type="button" variant="primary" size="sm" onClick={open} disabled={pending}>
        {pending ? "Opening…" : "Open draft"}
      </Button>
      {error && (
        <Alert variant="warning" className="mt-3" role="alert">
          {error}
        </Alert>
      )}
    </>
  );
}
