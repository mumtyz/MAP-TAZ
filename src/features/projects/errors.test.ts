import { describe, expect, it } from "vitest";
import { GENERIC_ERROR, dbErrorCode, friendlyError } from "./errors";

describe("friendlyError", () => {
  it("maps known codes and falls back for unknown or inherited keys", () => {
    expect(friendlyError("already_member")).toMatch(/already a member/);
    expect(friendlyError("something_new")).toBe(GENERIC_ERROR);
    expect(friendlyError("constructor")).toBe(GENERIC_ERROR);
    expect(friendlyError(undefined, "custom")).toBe("custom");
  });
});

describe("Phase 4 error codes", () => {
  // Every code the Phase 4 migration raises with RAISE EXCEPTION '<code>' must have a message.
  const raised = ["missing_required", "invalid_property", "field_limit", "invalid_options", "invalid_track", "invalid_time", "invalid_path", "photo_limit", "feature_not_found", "forbidden_source", "layer_not_found", "invalid_geometry", "invalid_coordinates", "geometry_too_large", "geometry_type_mismatch", "unsupported_geometry", "immutable_column"];
  it.each(raised)("%s has its own message", (code) => {
    expect(friendlyError(code)).not.toBe(GENERIC_ERROR);
    expect(dbErrorCode({ message: code, code: "P0001" })).toBe(code);
  });
  it("has messages for the app-level Phase 4 codes too", () => {
    for (const code of ["edit_conflict", "field_key_taken"]) expect(friendlyError(code)).not.toBe(GENERIC_ERROR);
  });
  it("never leaks raw database text", () => {
    expect(dbErrorCode({ message: 'duplicate key value violates unique constraint "x"', code: "XX000" })).toBe("unknown");
  });
});
