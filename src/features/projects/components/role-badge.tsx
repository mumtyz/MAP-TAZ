import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS, type ProjectRole } from "@/features/projects/roles";

export function RoleBadge({ role }: { role: ProjectRole }) {
  return <Badge variant={role === "owner" || role === "admin" ? "default" : "secondary"}>{ROLE_LABELS[role]}</Badge>;
}
