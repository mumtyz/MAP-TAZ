import { notFound } from "next/navigation";
import Link from "next/link";
import { Map as MapIcon } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatRelativeTime } from "@/lib/format";
import { noticeText } from "@/features/projects/notices";
import { getProject, listActivity } from "@/features/projects/queries";
import { BASEMAP_OPTIONS, CRS_OPTIONS } from "@/features/projects/options";
import { ActivityList } from "@/features/projects/components/activity-list";

export default async function ProjectOverviewPage({
  params, searchParams,
}: { params: Promise<{ projectId: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [{ projectId }, sp] = await Promise.all([params, searchParams]);
  const project = await getProject(projectId);
  if (!project) notFound();
  const activity = await listActivity({ projectId, limit: 10 });
  const notice = noticeText(sp.notice);
  const crs = CRS_OPTIONS.find((o) => o.id === project.defaultCrs)?.label ?? project.defaultCrs;
  const basemap = BASEMAP_OPTIONS.find((o) => o.id === project.defaultBasemap)?.label ?? "Not set";

  const details: [string, React.ReactNode][] = [
    ["Owner", project.ownerName ?? "Unknown"],
    ["Members", project.memberCount],
    ["Created", formatDate(project.createdAt)],
    ["Last updated", formatRelativeTime(project.updatedAt)],
    ["Default coordinate system", crs],
    ["Default basemap", basemap],
  ];

  return (
    <div className="space-y-6">
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {project.archivedAt ? (
        <Alert variant="info" title="This project is archived">Admins can restore it from Settings.</Alert>
      ) : null}

      <Button asChild size="lg"><Link href={`/projects/${projectId}/map`}><MapIcon aria-hidden="true" />Open map</Link></Button>

      <Card>
        <CardContent className="space-y-6">
          <p className="max-w-[70ch] whitespace-pre-line text-sm leading-relaxed">
            {project.description ?? <span className="text-muted-foreground">No description yet.</span>}
          </p>
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {details.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">{k}</dt>
                <dd className="mt-0.5 text-sm font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Activity</CardTitle></CardHeader>
        <CardContent><ActivityList items={activity} /></CardContent>
      </Card>
    </div>
  );
}
