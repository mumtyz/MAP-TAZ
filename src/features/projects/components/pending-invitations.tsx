import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { revokeInvitation } from "@/features/projects/actions";
import { assignableRoles, type ProjectRole } from "@/features/projects/roles";
import type { PendingInvitation } from "@/features/projects/types";
import { RoleBadge } from "./role-badge";

export function PendingInvitations({ projectId, items, myRole }: { projectId: string; items: PendingInvitation[]; myRole: ProjectRole }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No pending invitations.</p>;
  const canRevoke = (role: ProjectRole) => assignableRoles(myRole).includes(role);
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {items.map((i) => {
        return (
          <li key={i.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="truncate font-medium">{i.email}</p>
              <p className="text-sm text-muted-foreground">
                {i.expired ? "Expired" : "Expires"} {formatDate(i.expiresAt)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <RoleBadge role={i.role} />
              {canRevoke(i.role) ? (
                <form action={revokeInvitation}>
                  <input type="hidden" name="projectId" value={projectId} />
                  <input type="hidden" name="invitationId" value={i.id} />
                  <Button type="submit" variant="ghost" size="sm" aria-label={`Revoke invitation for ${i.email}`}>Revoke</Button>
                </form>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
