import Link from "next/link";
import { formatRelativeTime } from "@/lib/format";
import { describeActivity } from "@/features/projects/activity";
import type { ActivityItem } from "@/features/projects/types";

export function ActivityList({ items, showProject = false }: { items: ActivityItem[]; showProject?: boolean }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <ul className="divide-y">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 text-sm">
          <p className="min-w-0">
            <span className="font-medium">{a.userName ?? "Someone"}</span> {describeActivity(a.action, a.metadata)}
            {showProject ? (
              <>
                {" "}in <Link href={`/projects/${a.projectId}`} className="font-medium text-primary underline-offset-4 hover:underline">{a.projectName}</Link>
              </>
            ) : null}
          </p>
          <time dateTime={a.createdAt} className="shrink-0 text-xs text-muted-foreground">{formatRelativeTime(a.createdAt)}</time>
        </li>
      ))}
    </ul>
  );
}
