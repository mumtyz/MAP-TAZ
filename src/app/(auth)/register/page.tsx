import type { Metadata } from "next";
import Link from "next/link";
import { AuthHeading, ConfigNotice, OrDivider } from "@/features/auth/components/auth-bits";
import { GoogleButton } from "@/features/auth/components/google-button";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { RegisterForm } from "@/features/auth/components/register-form";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeRedirectPath((await searchParams).next);
  const loginHref = next === "/dashboard" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
  return (
    <>
      <AuthHeading title="Create your account" description="Sign up with your email, or continue with Google." />
      <ConfigNotice />
      <RegisterForm next={next} />
      <OrDivider />
      <GoogleButton next={next} />
      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href={loginHref} className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
