import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SubmitButton } from "@/components/ui/submit-button";
import { acceptInvitation } from "@/features/invitations/actions";
import { requireViewer } from "@/features/profile/viewer";
import { friendlyError } from "@/features/projects/errors";
import { getInvitationPreview, isMissingSchemaError } from "@/features/projects/queries";
import { ROLE_LABELS, ROLE_SUMMARY } from "@/features/projects/roles";
import { SchemaMissing } from "@/features/projects/components/schema-missing";

export const metadata: Metadata = { title: "Project invitation" };

const PROBLEMS = {
  invalid: "This invitation link isn't valid. Check that you copied the whole link.",
  expired: "This invitation has expired. Ask the project admin for a new one.",
  used: "This invitation has already been used.",
} as const;

export default async function AcceptInvitationPage({
  searchParams,
}: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const sp = await searchParams;
  const { user } = await requireViewer();
  const token = typeof sp.token === "string" ? sp.token.slice(0, 200) : "";

  let preview;
  try {
    preview = token ? await getInvitationPreview(token) : { projectName: null, role: null, status: "invalid" as const };
  } catch (error) {
    if (isMissingSchemaError(error)) return <div className="mx-auto max-w-xl"><SchemaMissing /></div>;
    throw error;
  }
  const error = sp.error ? friendlyError(sp.error) : undefined;

  return (
    <div className="mx-auto max-w-xl py-6">
      <Card>
        <CardHeader>
          <CardTitle>{preview.status === "valid" ? `Join “${preview.projectName}”` : "Project invitation"}</CardTitle>
          {preview.status === "valid" && preview.role ? (
            <CardDescription>You&rsquo;re invited as {ROLE_LABELS[preview.role]}. {ROLE_SUMMARY[preview.role]}</CardDescription>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? <Alert variant="error">{error}</Alert> : null}
          {preview.status === "valid" ? (
            <form action={acceptInvitation} className="space-y-4">
              <input type="hidden" name="token" value={token} />
              <p className="text-sm text-muted-foreground">
                Signed in as <span className="font-medium text-foreground">{user.email}</span>. The invitation only works for the address it was sent to.
              </p>
              <SubmitButton pendingLabel="Joining…">Accept invitation</SubmitButton>
            </form>
          ) : (
            <>
              <Alert variant="error">{PROBLEMS[preview.status]}</Alert>
              <Button asChild variant="outline"><Link href="/dashboard">Back to dashboard</Link></Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
