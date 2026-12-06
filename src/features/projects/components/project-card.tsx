import Link from "next/link";
import { Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatRelativeTime } from "@/lib/format";
import type { ProjectSummary } from "@/features/projects/types";
import { RoleBadge } from "./role-badge";

export function ProjectCard({ project }: { project: ProjectSummary }) {
  return (
    <Link
      href={`/projects/${project.id}`}
      className="group flex h-full flex-col gap-3 rounded-lg border bg-card p-5 transition-colors hover:border-primary/50"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg font-semibold leading-snug tracking-tight group-hover:text-primary">{project.name}</h3>
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
          {project.archivedAt ? <Badge variant="warning">Archived</Badge> : null}
          <RoleBadge role={project.myRole} />
        </div>
      </div>
      <p className="line-clamp-2 min-h-10 text-sm text-muted-foreground">
        {project.description ?? "No description."}
      </p>
      <dl className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">Members</dt>
          <Users className="size-3.5" aria-hidden="true" />
          <dd>{project.memberCount} {project.memberCount === 1 ? "member" : "members"}</dd>
        </div>
        <div><dt className="sr-only">Owner</dt><dd>Owner: {project.ownerName ?? "Unknown"}</dd></div>
        <div className="ml-auto">
          <dt className="sr-only">Last updated</dt>
          <dd>Updated <time dateTime={project.updatedAt}>{formatRelativeTime(project.updatedAt)}</time></dd>
        </div>
      </dl>
    </Link>
  );
}
