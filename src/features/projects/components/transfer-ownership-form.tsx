import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { SubmitButton } from "@/components/ui/submit-button";
import { transferOwnership } from "@/features/projects/actions";
import { ROLE_LABELS } from "@/features/projects/roles";
import type { Member } from "@/features/projects/types";

export function TransferOwnershipForm({ projectId, candidates }: { projectId: string; candidates: Member[] }) {
  if (candidates.length === 0) {
    return <p className="text-sm text-muted-foreground">Invite another member first; ownership can only be transferred to an existing member.</p>;
  }
  return (
    <form action={transferOwnership} className="space-y-4">
      <input type="hidden" name="projectId" value={projectId} />
      <Field id="newOwnerId" label="New owner">
        <Select id="newOwnerId" name="newOwnerId" required defaultValue="">
          <option value="" disabled>Choose a member…</option>
          {candidates.map((m) => (
            <option key={m.userId} value={m.userId}>{(m.name ?? m.email ?? "Member")} ({ROLE_LABELS[m.role]})</option>
          ))}
        </Select>
      </Field>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="confirm" required className="mt-1 size-4 accent-[var(--primary)]" />
        <span>I understand I will become an admin and lose the ability to delete this project or transfer it again.</span>
      </label>
      <SubmitButton variant="outline" pendingLabel="Transferring…">Transfer ownership</SubmitButton>
    </form>
  );
}
