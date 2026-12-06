import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AuthHeading } from "@/features/auth/components/auth-bits";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";
import { getCurrentUser } from "@/lib/auth/user";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage() {
  // A valid recovery link signs the user in (via /auth/callback) before landing here.
  const user = await getCurrentUser();

  if (!user) {
    return (
      <>
        <AuthHeading title="Link expired" description="Reset links work once and expire after a short time." />
        <Alert variant="error">This reset link is invalid or has expired.</Alert>
        <Button asChild>
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <AuthHeading title="Choose a new password" description="You'll be signed in after saving it." />
      <ResetPasswordForm />
    </>
  );
}
