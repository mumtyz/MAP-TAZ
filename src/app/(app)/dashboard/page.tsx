import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FolderPlus, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { firstName } from "@/features/profile/display";
import { requireViewer } from "@/features/profile/viewer";
import { isMissingSchemaError, getProjectCounts, listActivity, listProjects } from "@/features/projects/queries";
import { noticeText } from "@/features/projects/notices";
import { PAGE_SIZE, SCOPE_LABELS, parsePage, parseScope, parseSearch, parseSort } from "@/features/projects/types";
import { ActivityList } from "@/features/projects/components/activity-list";
import { DashboardControls, dashboardHref } from "@/features/projects/components/dashboard-controls";
import { ProjectCard } from "@/features/projects/components/project-card";
import { SchemaMissing } from "@/features/projects/components/schema-missing";

export const metadata: Metadata = { title: "Dashboard" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const { name } = await requireViewer();
  const scope = parseScope(sp.scope);
  const sort = parseSort(sp.sort);
  const q = parseSearch(sp.q);
  const page = parsePage(sp.page);
  const notice = noticeText(sp.notice);

  let data;
  try {
    data = await Promise.all([listProjects({ scope, search: q, sort, page }), getProjectCounts(), listActivity({ limit: 8 })]);
  } catch (error) {
    if (isMissingSchemaError(error)) return <div className="mx-auto max-w-5xl"><SchemaMissing /></div>;
    throw error;
  }
  const [{ items, total }, counts, activity] = data;
  if (page > 1 && items.length === 0) redirect(dashboardHref({ scope, q, sort }));

  const nothingAtAll = counts.owned + counts.shared + counts.archived === 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const stats = [
    { scope: "owned", label: "My projects", value: counts.owned },
    { scope: "shared", label: "Shared with me", value: counts.shared },
    { scope: "archived", label: "Archived", value: counts.archived },
  ] as const;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold tracking-tight">Welcome, {firstName(name)}</h1>
          <p className="text-muted-foreground">Your survey projects and what changed in them.</p>
        </div>
        <Button asChild size="lg"><Link href="/projects/new"><Plus aria-hidden="true" />New project</Link></Button>
      </div>

      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <dl className="grid gap-4 sm:grid-cols-3">
        {stats.map((s) => (
          <Link key={s.scope} href={dashboardHref({ scope: s.scope })} className="rounded-lg border bg-card p-5 transition-colors hover:border-primary/50">
            <dt className="text-sm text-muted-foreground">{s.label}</dt>
            <dd className="mt-1 text-3xl font-semibold">{s.value}</dd>
          </Link>
        ))}
      </dl>

      {nothingAtAll && !q ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4 p-8 sm:flex-row sm:items-center">
            <span className="grid size-12 shrink-0 place-items-center rounded-md bg-muted text-primary">
              <FolderPlus className="size-6" aria-hidden="true" />
            </span>
            <div className="flex-1 space-y-1">
              <h2 className="text-lg font-semibold">Create your first project</h2>
              <p className="max-w-[60ch] text-sm text-muted-foreground">
                A project holds your layers, features and photos, and is shared with your team through roles.
              </p>
            </div>
            <Button asChild><Link href="/projects/new">Create project</Link></Button>
          </CardContent>
        </Card>
      ) : (
        <section aria-labelledby="projects-heading" className="space-y-5">
          <h2 id="projects-heading" className="sr-only">Projects</h2>
          <DashboardControls scope={scope} q={q} sort={sort} />
          {items.length === 0 ? (
            <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              {q ? <>No projects match &ldquo;{q}&rdquo; in {SCOPE_LABELS[scope].toLowerCase()}.</> : <>Nothing in {SCOPE_LABELS[scope].toLowerCase()} yet.</>}
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {items.map((p) => <li key={p.id}><ProjectCard project={p} /></li>)}
            </ul>
          )}
          {pages > 1 ? (
            <nav aria-label="Pagination" className="flex items-center justify-between gap-3 text-sm">
              {page > 1 ? <Button asChild variant="outline" size="sm"><Link href={dashboardHref({ scope, q, sort, page: page - 1 })}>Previous</Link></Button> : <span />}
              <span className="text-muted-foreground">Page {page} of {pages}</span>
              {page < pages ? <Button asChild variant="outline" size="sm"><Link href={dashboardHref({ scope, q, sort, page: page + 1 })}>Next</Link></Button> : <span />}
            </nav>
          ) : null}
        </section>
      )}

      <Card>
        <CardHeader><CardTitle>Recent activity</CardTitle></CardHeader>
        <CardContent><ActivityList items={activity} showProject /></CardContent>
      </Card>
    </div>
  );
}
