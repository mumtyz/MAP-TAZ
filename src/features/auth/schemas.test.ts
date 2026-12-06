import { describe, expect, it } from "vitest";
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "./schemas";

describe("auth schemas", () => {
  it("normalises email (trim + lowercase)", () => {
    const r = forgotPasswordSchema.parse({ email: "  Field.Team@Example.COM " });
    expect(r.email).toBe("field.team@example.com");
  });

  it("rejects malformed email and empty password on login", () => {
    const r = loginSchema.safeParse({ email: "nope", password: "" });
    expect(r.success).toBe(false);
  });

  it("enforces password length bounds (8..72)", () => {
    const base = { fullName: "A B", email: "a@b.co", confirmPassword: "" };
    expect(registerSchema.safeParse({ ...base, password: "short", confirmPassword: "short" }).success).toBe(false);
    const long = "x".repeat(73);
    expect(registerSchema.safeParse({ ...base, password: long, confirmPassword: long }).success).toBe(false);
    const ok = "x".repeat(8);
    expect(registerSchema.safeParse({ ...base, password: ok, confirmPassword: ok }).success).toBe(true);
  });

  it("reports a mismatch on confirmPassword", () => {
    const r = resetPasswordSchema.safeParse({ password: "password-1", confirmPassword: "password-2" });
    expect(r.success).toBe(false);
    if (!r.success) {
      expect(r.error.issues.some((i) => i.path[0] === "confirmPassword")).toBe(true);
    }
  });

  it("requires a non-blank name", () => {
    const r = registerSchema.safeParse({
      fullName: "   ", email: "a@b.co", password: "password-1", confirmPassword: "password-1",
    });
    expect(r.success).toBe(false);
  });
});
