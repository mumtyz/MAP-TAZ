import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { formatDate } from "@/lib/format";
import { changeMemberRole, leaveProject, removeMember } from "@/features/projects/actions";
import { ROLE_LABELS, assignableRoles, canLeave, canManageMember, type ProjectRole } from "@/features/projects/roles";
import type { Member } from "@/features/projects/types";
import { RoleBadge } from "./role-badge";

type Props = { projectId: string; members: Member[]; myRole: ProjectRole; myUserId: string };

export function MembersList({ projectId, members, myRole, myUserId }: Props) {
  const roles = assignableRoles(myRole);
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {members.map((m) => {
        const isSelf = m.userId === myUserId;
        const manage = canManageMember(myRole, m.role, isSelf);
        const label = m.name ?? m.email ?? "Member";
        return (
          <li key={m.userId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-sm font-medium text-primary">
                {label.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="truncate font-medium">{label}{isSelf ? " (you)" : ""}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {m.email ?? "Email hidden"} · joined {formatDate(m.joinedAt)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {manage ? (
                <>
                  <form action={changeMemberRole} className="flex items-center gap-2">
                    <input type="hidden" name="projectId" value={projectId} />
                    <input type="hidden" name="userId" value={m.userId} />
                    <Select name="role" defaultValue={m.role} aria-label={`Role for ${label}`} className="w-40">
                      {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                    </Select>
                    <Button type="submit" variant="outline" size="sm">Update</Button>
                  </form>
                  <form action={removeMember}>
                    <input type="hidden" name="projectId" value={projectId} />
                    <input type="hidden" name="userId" value={m.userId} />
                    <Button type="submit" variant="ghost" size="sm" aria-label={`Remove ${label}`}>Remove</Button>
                  </form>
                </>
              ) : (
                <RoleBadge role={m.role} />
              )}
              {isSelf && canLeave(m.role) ? (
                <form action={leaveProject}>
                  <input type="hidden" name="projectId" value={projectId} />
                  <Button type="submit" variant="ghost" size="sm">Leave project</Button>
                </form>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
