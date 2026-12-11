import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/user";
import { listLayers } from "@/features/map/queries";
import { getProject } from "@/features/projects/queries";
import { atLeast } from "@/features/projects/roles";
import { FieldManager } from "@/features/survey/components/field-manager";
import { listFields } from "@/features/survey/queries";

export const metadata: Metadata = { title: "Survey fields" };

export default async function FieldsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  await requireUser();
  const project = await getProject(projectId);
  if (!project) notFound();
  // Defining fields is an editor task (the database enforces it too).
  if (!atLeast(project.myRole, "editor")) redirect(`/projects/${projectId}`);

  const [fields, layers] = await Promise.all([listFields(projectId), listLayers(projectId)]);
  return (
    <Card>
      <CardHeader><CardTitle>Survey fields</CardTitle><CardDescription>What your team records for each feature.</CardDescription></CardHeader>
      <CardContent>
        <FieldManager projectId={projectId} role={project.myRole} layers={layers.map((l) => ({ id: l.id, name: l.name }))} initialFields={fields} />
      </CardContent>
    </Card>
  );
}
