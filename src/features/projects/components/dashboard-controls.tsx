import Link from "next/link";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { SCOPES, SCOPE_LABELS, SORTS, SORT_LABELS, type ProjectScope, type ProjectSort } from "@/features/projects/types";

export function dashboardHref(p: { scope?: ProjectScope; q?: string; sort?: ProjectSort; page?: number }): string {
  const qs = new URLSearchParams();
  if (p.scope && p.scope !== "all") qs.set("scope", p.scope);
  if (p.q) qs.set("q", p.q);
  if (p.sort && p.sort !== "updated") qs.set("sort", p.sort);
  if (p.page && p.page > 1) qs.set("page", String(p.page));
  const s = qs.toString();
  return s ? `/dashboard?${s}` : "/dashboard";
}

export function DashboardControls({ scope, q, sort }: { scope: ProjectScope; q: string; sort: ProjectSort }) {
  return (
    <div className="space-y-4">
      <div>
      <nav aria-label="Project filter" className="-mb-px flex gap-1 overflow-x-auto border-b">
        {SCOPES.map((s) => (
          <Link
            key={s}
            href={dashboardHref({ scope: s, q, sort })}
            aria-current={s === scope ? "page" : undefined}
            className={cn(
              "flex h-11 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors",
              s === scope ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {SCOPE_LABELS[s]}
          </Link>
        ))}
      </nav>
      </div>
      <form method="get" action="/dashboard" role="search" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem_auto]">
        <input type="hidden" name="scope" value={scope} />
        <Input type="search" name="q" defaultValue={q} placeholder="Search by name or description" aria-label="Search projects" maxLength={100} />
        <Select name="sort" defaultValue={sort} aria-label="Sort projects">
          {SORTS.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
        </Select>
        <Button type="submit" variant="secondary"><Search aria-hidden="true" />Search</Button>
      </form>
    </div>
  );
}
