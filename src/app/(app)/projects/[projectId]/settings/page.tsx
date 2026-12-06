import { notFound, redirect } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/user";
import { friendlyError } from "@/features/projects/errors";
import { noticeText } from "@/features/projects/notices";
import { getProject, listMembers } from "@/features/projects/queries";
import { atLeast } from "@/features/projects/roles";
import { ArchiveForm } from "@/features/projects/components/archive-form";
import { DeleteProjectForm } from "@/features/projects/components/delete-project-form";
import { SettingsForm } from "@/features/projects/components/settings-form";
import { TransferOwnershipForm } from "@/features/projects/components/transfer-ownership-form";

export default async function SettingsPage({
  params, searchParams,
}: { params: Promise<{ projectId: string }>; searchParams: Promise<{ notice?: string; error?: string }> }) {
  const [{ projectId }, sp] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const project = await getProject(projectId);
  if (!project) notFound();
  if (!atLeast(project.myRole, "admin")) redirect(`/projects/${projectId}`);

  const isOwner = project.myRole === "owner";
  const candidates = isOwner ? (await listMembers(projectId)).filter((m) => m.userId !== user.id) : [];
  const notice = noticeText(sp.notice);
  const error = sp.error ? friendlyError(sp.error) : undefined;

  return (
    <div className="space-y-8">
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardHeader><CardTitle>General</CardTitle><CardDescription>Name, description and map defaults.</CardDescription></CardHeader>
        <CardContent><SettingsForm project={project} /></CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{project.archivedAt ? "Restore project" : "Archive project"}</CardTitle>
          <CardDescription>
            {project.archivedAt
              ? "Restoring brings the project back to everyone's dashboard."
              : "Archived projects move out of the main list and keep all their data. You can restore them any time."}
          </CardDescription>
        </CardHeader>
        <CardContent><ArchiveForm projectId={project.id} archived={Boolean(project.archivedAt)} /></CardContent>
      </Card>

      {isOwner ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Transfer ownership</CardTitle>
              <CardDescription>Make another member the owner. You become an admin.</CardDescription>
            </CardHeader>
            <CardContent><TransferOwnershipForm projectId={project.id} candidates={candidates} /></CardContent>
          </Card>

          <Card className="border-destructive/40">
            <CardHeader>
              <CardTitle className="text-destructive">Delete project</CardTitle>
              <CardDescription>
                Permanently deletes the project, its members, invitations and activity. This can&rsquo;t be undone.
              </CardDescription>
            </CardHeader>
            <CardContent><DeleteProjectForm projectId={project.id} projectName={project.name} /></CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
