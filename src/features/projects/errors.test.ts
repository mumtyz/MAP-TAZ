import { describe, expect, it } from "vitest";
import { GENERIC_ERROR, friendlyError } from "./errors";

describe("friendlyError", () => {
  it("maps known codes and falls back for unknown or inherited keys", () => {
    expect(friendlyError("already_member")).toMatch(/already a member/);
    expect(friendlyError("something_new")).toBe(GENERIC_ERROR);
    expect(friendlyError("constructor")).toBe(GENERIC_ERROR);
    expect(friendlyError(undefined, "custom")).toBe("custom");
  });
});
