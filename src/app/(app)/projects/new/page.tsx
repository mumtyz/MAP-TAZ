import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NewProjectForm } from "@/features/projects/components/new-project-form";
import { requireViewer } from "@/features/profile/viewer";

export const metadata: Metadata = { title: "New project" };

export default async function NewProjectPage() {
  await requireViewer();
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">New project</h1>
      <Card>
        <CardHeader>
          <CardTitle>Project details</CardTitle>
          <CardDescription>You will be the owner. You can invite your team and change these later.</CardDescription>
        </CardHeader>
        <CardContent><NewProjectForm /></CardContent>
      </Card>
    </div>
  );
}
