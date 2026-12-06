import type { User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { firstName, resolveDisplayName } from "./display";

const user = (over: Partial<User>) => ({ id: "u", email: "a@b.co", user_metadata: {}, ...over }) as User;

describe("resolveDisplayName", () => {
  it("prefers the profile name, then metadata, then email", () => {
    expect(resolveDisplayName("Siti Aminah", user({ user_metadata: { full_name: "X" } }))).toBe("Siti Aminah");
    expect(resolveDisplayName(null, user({ user_metadata: { full_name: "Budi S" } }))).toBe("Budi S");
    expect(resolveDisplayName("  ", user({ user_metadata: { name: "Google Name" } }))).toBe("Google Name");
    expect(resolveDisplayName(undefined, user({}))).toBe("a@b.co");
  });
  it("derives a first name", () => {
    expect(firstName("Siti Aminah")).toBe("Siti");
  });
});
