import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.");

// bcrypt (used by Supabase Auth) ignores everything after 72 bytes.
const newPassword = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(72, "Use 72 characters or fewer.");

const fullName = z.string().trim().min(1, "Enter your name.").max(100, "Use 100 characters or fewer.");

const passwordsMatch = {
  message: "Passwords don't match.",
  path: ["confirmPassword"],
};

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});

export const registerSchema = z
  .object({ fullName, email: emailSchema, password: newPassword, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, passwordsMatch);

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({ password: newPassword, confirmPassword: z.string() })
  .refine((d) => d.password === d.confirmPassword, passwordsMatch);

export const profileSchema = z.object({ fullName });
