import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { AuthHeading, ConfigNotice, OrDivider } from "@/features/auth/components/auth-bits";
import { GoogleButton } from "@/features/auth/components/google-button";
import { LoginForm } from "@/features/auth/components/login-form";
import { safeRedirectPath } from "@/lib/auth/redirect";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  oauth: "Google sign-in couldn't start. Try again.",
  callback: "That link is invalid or has expired. Sign in, or request a new link.",
  not_configured: "Sign-in isn't set up on this server yet.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const next = safeRedirectPath(params.next);
  const error = params.error && Object.hasOwn(ERRORS, params.error) ? ERRORS[params.error] : undefined;

  const registerHref = next === "/dashboard" ? "/register" : `/register?next=${encodeURIComponent(next)}`;
  return (
    <>
      <AuthHeading title="Sign in" description="Welcome back. Use your email or your Google account." />
      <ConfigNotice />
      {error ? <Alert variant="error">{error}</Alert> : null}
      <LoginForm next={next} />
      <OrDivider />
      <GoogleButton next={next} />
      <p className="text-sm text-muted-foreground">
        New here?{" "}
        <Link href={registerHref} className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
