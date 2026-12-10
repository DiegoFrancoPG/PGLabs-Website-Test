import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { verifiedUser } from "@/lib/auth";
import { getMe } from "@/features/identity/me";
import { RpcError } from "@/lib/rpc";
import { listPrograms, getVersion } from "@/features/content/content";
import { AppShell } from "@/components/layout/AppShell";
import { OpenDraft } from "@/components/admin/OpenDraft";
import { EditProgram } from "@/components/admin/EditProgram";
import { ProgramCoverPicker } from "@/components/admin/ProgramCoverPicker";
import { Alert } from "@/components/pglearn/ui/alert";
import { Badge } from "@/components/pglearn/ui/badge";
import { Button } from "@/components/pglearn/ui/button";
import { Card } from "@/components/pglearn/ui/card";
import { pageContainer } from "@/components/pglearn/layout";

/*
 * A program and its versions.
 *
 * The published version is reachable from `latest_published_version_id`. The
 * draft is reached through clone_version, which returns an existing draft
 * rather than making a second one — see the migration for why the contract
 * leaves no other way to find it.
 */

export const metadata: Metadata = { title: "Program" };

export default async function ProgramPage({
  params,
}: {
  params: Promise<{ programId: string }>;
}) {
  const { programId } = await params;
  if (!(await verifiedUser())) redirect(`/login?next=/admin/programs/${programId}`);

  /*
   * Established, not inferred. list_programs deliberately answers a MANAGER
   * too — they need to know what they may assign — so a refusal is not a
   * reliable signal that somebody is an administrator.
   */
  if (!(await getMe()).platform_admin) return <NoAccess />;

  let programs;
  try {
    programs = await listPrograms();
  } catch (err) {
    if (err instanceof RpcError && err.code === "FORBIDDEN") return <NoAccess />;
    throw err;
  }

  const program = programs.items.find((candidate) => candidate.id === programId);
  if (!program) return <NoAccess />;

  const published = program.latest_published_version_id
    ? await getVersion(program.latest_published_version_id)
    : null;

  return (
    <AppShell active="admin">
      <main className={`${pageContainer} py-12 [&>*]:max-w-4xl`}>
        <p className="text-ui-body">
          <Link href="/admin/programs" className="pglearn-link">
            Programs
          </Link>
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-ui-title text-ui-foreground">{program.title}</h1>
          {program.archived && <Badge variant="outline">Archived</Badge>}
        </div>
        {program.summary && <p className="mt-2 text-ui-body text-ui-muted-foreground">{program.summary}</p>}
        <div className="mt-4">
          <EditProgram programId={program.id} title={program.title} summary={program.summary} />
        </div>

        <section className="mt-10">
          <h2 className="text-ui-eyebrow uppercase text-ui-foreground">Cover</h2>
          <Card className="mt-3 p-5">
            <ProgramCoverPicker programId={program.id} cover={program.cover_image} />
          </Card>
        </section>

        <section className="mt-10">
          <h2 className="text-ui-eyebrow uppercase text-ui-foreground">Survey</h2>
          <Card className="mt-3 p-5">
            <p className="text-ui-body">
              A survey at the end of the program, answered by name. Its questions and its results
              are here; it applies to every version, so it needs no new draft.
            </p>
            <div className="mt-4">
              <Button variant="outline" size="sm" asChild>
                <Link href={`/admin/programs/${program.id}/survey`}>Survey and results</Link>
              </Button>
            </div>
          </Card>
        </section>

        <section className="mt-10">
          <h2 className="text-ui-eyebrow uppercase text-ui-foreground">Draft</h2>
          <Card className="mt-3 p-5">
            <p className="text-ui-body">
              Authoring happens in a draft. Publishing freezes it, and everybody already learning
              stays on the version they started.
            </p>
            <div className="mt-4">
              <OpenDraft programId={program.id} />
            </div>
          </Card>
        </section>

        <section className="mt-10">
          <h2 className="text-ui-eyebrow uppercase text-ui-foreground">Published</h2>
          {published ? (
            <Card className="mt-3 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-heading font-heading text-ui-heading text-ui-foreground">
                    Version {published.version.version_number}
                  </h3>
                  <p className="mt-1 text-ui-body text-ui-muted-foreground">
                    {published.modules.length} module
                    {published.modules.length === 1 ? "" : "s"}, {published.classes.length} class
                    {published.classes.length === 1 ? "" : "es"}
                  </p>
                </div>
                <Badge variant="azure">Published</Badge>
              </div>
              <div className="mt-4">
                {/* spec/04: "Preview published" — read-only, and creating no progress. */}
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/admin/programs/${program.id}/versions/${published.version.id}`}>
                    Preview
                  </Link>
                </Button>
              </div>
            </Card>
          ) : (
            <Card className="mt-3 p-5">
              <p className="text-ui-body">
                Nothing has been published yet. Learners cannot be assigned this program until a
                version is.
              </p>
            </Card>
          )}
        </section>
      </main>
    </AppShell>
  );
}

function NoAccess() {
  return (
    <main className={`${pageContainer} py-16 [&>*]:max-w-2xl`}>
      <h1 className="font-heading text-ui-title text-ui-foreground">This program is not available</h1>
      <Alert variant="info" className="mt-6">
        It may not exist, or program authoring may not be yours to do.
      </Alert>
      <p className="mt-8 text-ui-body">
        <Link href="/learn" className="pglearn-link">
          Back to your learning
        </Link>
      </p>
    </main>
  );
}
