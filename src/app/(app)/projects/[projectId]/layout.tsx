import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getProject } from "@/features/projects/queries";
import { atLeast } from "@/features/projects/roles";
import { ProjectTabs } from "@/features/projects/components/project-tabs";
import { RoleBadge } from "@/features/projects/components/role-badge";

type Params = Promise<{ projectId: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const project = await getProject((await params).projectId);
  return { title: project?.name ?? "Project" };
}

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Params }) {
  const { projectId } = await params;
  const project = await getProject(projectId);
  if (!project) notFound();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="space-y-3">
        <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" aria-hidden="true" />Dashboard
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{project.name}</h1>
          <RoleBadge role={project.myRole} />
          {project.archivedAt ? <Badge variant="warning">Archived</Badge> : null}
        </div>
      </header>
      <div>
        <ProjectTabs projectId={project.id} showSettings={atLeast(project.myRole, "admin")} showFields={atLeast(project.myRole, "editor")} />
      </div>
      {children}
    </div>
  );
}
