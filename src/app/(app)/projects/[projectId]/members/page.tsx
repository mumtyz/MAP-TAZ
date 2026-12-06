import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/user";
import { friendlyError } from "@/features/projects/errors";
import { noticeText } from "@/features/projects/notices";
import { getProject, listInvitations, listMembers } from "@/features/projects/queries";
import { PROJECT_ROLES, ROLE_LABELS, ROLE_SUMMARY, assignableRoles, atLeast } from "@/features/projects/roles";
import { InviteForm } from "@/features/projects/components/invite-form";
import { MembersList } from "@/features/projects/components/members-list";
import { PendingInvitations } from "@/features/projects/components/pending-invitations";

export default async function MembersPage({
  params, searchParams,
}: { params: Promise<{ projectId: string }>; searchParams: Promise<{ notice?: string; error?: string }> }) {
  const [{ projectId }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const project = await getProject(projectId);
  if (!project) notFound();

  const isAdmin = atLeast(project.myRole, "admin");
  const [members, invitations] = await Promise.all([
    listMembers(projectId),
    isAdmin ? listInvitations(projectId) : Promise.resolve([]),
  ]);
  const notice = noticeText(sp.notice);
  const error = sp.error ? friendlyError(sp.error) : undefined;

  return (
    <div className="space-y-8">
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}

      <section aria-labelledby="members-heading" className="space-y-3">
        <h2 id="members-heading" className="text-lg font-semibold">Members ({members.length})</h2>
        <MembersList projectId={projectId} members={members} myRole={project.myRole} myUserId={user.id} />
      </section>

      {isAdmin ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Invite someone</CardTitle>
              <CardDescription>
                They must sign in with the invited email address. Email delivery isn&rsquo;t set up yet, so you&rsquo;ll get a link to send yourself.
              </CardDescription>
            </CardHeader>
            <CardContent><InviteForm projectId={projectId} roles={assignableRoles(project.myRole)} /></CardContent>
          </Card>

          <section aria-labelledby="pending-heading" className="space-y-3">
            <h2 id="pending-heading" className="text-lg font-semibold">Pending invitations</h2>
            <PendingInvitations projectId={projectId} items={invitations} myRole={project.myRole} />
          </section>
        </>
      ) : null}

      <section aria-labelledby="roles-heading" className="space-y-3">
        <h2 id="roles-heading" className="text-lg font-semibold">What each role can do</h2>
        <dl className="divide-y rounded-lg border bg-card">
          {[...PROJECT_ROLES].reverse().map((r) => (
            <div key={r} className="grid gap-1 p-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <dt className="font-medium">{ROLE_LABELS[r]}</dt>
              <dd className="text-sm text-muted-foreground">{ROLE_SUMMARY[r]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
