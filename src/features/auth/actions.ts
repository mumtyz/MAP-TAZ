"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getSiteUrl } from "@/lib/site-url";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { formString, toFieldErrors } from "./form";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from "./schemas";
import type { FormState } from "./types";

const NOT_CONFIGURED: FormState = {
  status: "error",
  message:
    "Sign-in isn't set up on this server yet. Add the Supabase keys to .env.local and restart.",
};

function isRateLimited(error: { code?: string; status?: number }): boolean {
  return error.status === 429 || error.code === "over_request_rate_limit";
}

export async function signInWithPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;

  const email = formString(formData, "email");
  const parsed = loginSchema.safeParse({ email, password: formString(formData, "password") });
  if (!parsed.success) {
    return { status: "error", fieldErrors: toFieldErrors(parsed.error), values: { email } };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const message = isRateLimited(error)
      ? "Too many attempts. Wait a minute and try again."
      : error.code === "email_not_confirmed"
        ? "Confirm your email first. Check your inbox for the link."
        : "The email or password is incorrect.";
    return { status: "error", message, values: { email } };
  }

  redirect(safeRedirectPath(formString(formData, "next")));
}

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;

  const next = safeRedirectPath(formString(formData, "next"));
  const values = { fullName: formString(formData, "fullName"), email: formString(formData, "email") };
  const parsed = registerSchema.safeParse({
    ...values,
    password: formString(formData, "password"),
    confirmPassword: formString(formData, "confirmPassword"),
  });
  if (!parsed.success) {
    return { status: "error", fieldErrors: toFieldErrors(parsed.error), values };
  }

  const supabase = await createClient();
  const siteUrl = await getSiteUrl();
    console.log("[oauth] redirectTo =", `${siteUrl}/auth/callback?next=${encodeURIComponent(next)}`);
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${siteUrl}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });

  if (error) {
    const message = isRateLimited(error) || error.code === "over_email_send_rate_limit"
      ? "Too many sign-up emails were sent. Wait a few minutes and try again."
      : error.code === "weak_password"
        ? "That password is too easy to guess. Try a longer one."
        : "We couldn't create your account. Check your details and try again.";
    return { status: "error", message, values };
  }

  // With email confirmation off, Supabase returns a session immediately.
  if (data.session) redirect(next);

  // Same message whether or not the address already exists (no account enumeration).
  return {
    status: "success",
    message: `If ${parsed.data.email} can be used for a new account, a confirmation link is on its way.`,
  };
}

export async function signInWithGoogle(formData: FormData): Promise<void> {
  if (!isSupabaseConfigured()) redirect("/login?error=not_configured");

  const next = safeRedirectPath(formString(formData, "next"));
  const supabase = await createClient();
  const siteUrl = await getSiteUrl();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${siteUrl}/auth/callback?next=${encodeURIComponent(next)}` },
  });

  if (error || !data.url) redirect("/login?error=oauth");
  redirect(data.url);
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;

  const email = formString(formData, "email");
  const parsed = forgotPasswordSchema.safeParse({ email });
  if (!parsed.success) {
    return { status: "error", fieldErrors: toFieldErrors(parsed.error), values: { email } };
  }

  const supabase = await createClient();
  const siteUrl = await getSiteUrl();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${siteUrl}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
  });

  if (error && (isRateLimited(error) || error.code === "over_email_send_rate_limit")) {
    return {
      status: "error",
      message: "Too many reset emails were sent. Wait a few minutes and try again.",
      values: { email },
    };
  }

  // Never reveal whether the address has an account.
  return {
    status: "success",
    message: `If an account exists for ${parsed.data.email}, a reset link is on its way.`,
  };
}

export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  if (!isSupabaseConfigured()) return NOT_CONFIGURED;

  const parsed = resetPasswordSchema.safeParse({
    password: formString(formData, "password"),
    confirmPassword: formString(formData, "confirmPassword"),
  });
  if (!parsed.success) {
    return { status: "error", fieldErrors: toFieldErrors(parsed.error) };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { status: "error", message: "This reset link has expired. Request a new one." };
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    return {
      status: "error",
      message:
        error.code === "same_password"
          ? "Choose a password you haven't used before."
          : error.code === "weak_password"
            ? "That password is too easy to guess. Try a longer one."
            : "We couldn't update your password. Try again.",
    };
  }

  redirect("/dashboard");
}

export async function signOut(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}
