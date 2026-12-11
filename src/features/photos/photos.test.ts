import { describe, expect, it } from "vitest";
import { PHOTO_LIMITS } from "./constants";
import { mapPhotoRow } from "./client-api";
import { extFor, photoPaths } from "./paths";
import { checkInput, encodingPlan, fitWithin, safeFilename } from "./sizing";

const P = "11111111-1111-4111-8111-111111111111"; const F = "22222222-2222-4222-8222-222222222222"; const ID = "33333333-3333-4333-8333-333333333333";

describe("photoPaths (must match photos_before_insert in the migration)", () => {
  it("builds {project}/{feature}/{id}[_thumb].{ext}", () => {
    expect(photoPaths(P, F, ID, "image/webp")).toEqual({ storagePath: `${P}/${F}/${ID}.webp`, thumbnailPath: `${P}/${F}/${ID}_thumb.webp` });
    expect(photoPaths(P, F, ID, "image/jpeg")).toEqual({ storagePath: `${P}/${F}/${ID}.jpg`, thumbnailPath: `${P}/${F}/${ID}_thumb.jpg` });
    expect(extFor("image/jpeg")).toBe("jpg");
  });
});

describe("fitWithin", () => {
  it("scales the long side down, keeps the aspect ratio and never enlarges", () => {
    expect(fitWithin(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(fitWithin(3000, 4000, 2048)).toEqual({ width: 1536, height: 2048 });
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(8000, 1, 320)).toEqual({ width: 320, height: 1 });   // never below 1 px
  });
  it("always stays within the database's 1..8000 range", () => {
    for (const [w, h] of [[8000, 8000], [1, 1], [12000, 9000], [100, 20000]]) {
      const r = fitWithin(w, h, PHOTO_LIMITS.targetLongSide);
      expect(r.width).toBeGreaterThanOrEqual(1); expect(r.height).toBeGreaterThanOrEqual(1);
      expect(Math.max(r.width, r.height)).toBeLessThanOrEqual(PHOTO_LIMITS.maxSide);
    }
  });
});

describe("encodingPlan", () => {
  it("tries lower quality before smaller sizes, getting strictly cheaper", () => {
    const plan = encodingPlan(2048);
    expect(plan[0]).toEqual({ longSide: 2048, quality: 0.82 });
    expect(plan.slice(0, 3).map((p) => p.longSide)).toEqual([2048, 2048, 2048]);
    expect(plan.at(-1)!.longSide).toBeLessThan(plan[0].longSide);
    expect(plan).toHaveLength(12);
  });
});

describe("checkInput", () => {
  it("accepts JPEG, PNG and WebP", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) expect(checkInput({ type, size: 1000 })).toEqual({ ok: true });
  });
  it("explains HEIC, other types, empty and huge files", () => {
    expect(checkInput({ type: "image/heic", size: 1000 })).toMatchObject({ ok: false, error: expect.stringMatching(/HEIC/) });
    expect(checkInput({ type: "", size: 1000, name: "IMG_0001.HEIC" })).toMatchObject({ ok: false, error: expect.stringMatching(/HEIC/) });
    expect(checkInput({ type: "application/pdf", size: 1000 })).toMatchObject({ ok: false, error: expect.stringMatching(/JPEG, PNG or WebP/) });
    expect(checkInput({ type: "image/jpeg", size: 0 })).toMatchObject({ ok: false });
    expect(checkInput({ type: "image/jpeg", size: 41_000_000 })).toMatchObject({ ok: false, error: expect.stringMatching(/40 MB/) });
  });
});

describe("safeFilename", () => {
  it("keeps the base name only and bounds the length", () => {
    expect(safeFilename("C:\\Users\\siti\\DCIM\\IMG_1.jpg")).toBe("IMG_1.jpg");
    expect(safeFilename("/storage/emulated/0/DCIM/a.jpg")).toBe("a.jpg");
    expect(safeFilename("x".repeat(400))).toHaveLength(255);
    expect(safeFilename("")).toBeNull(); expect(safeFilename(undefined)).toBeNull(); expect(safeFilename("dir/")).toBeNull();
    expect(safeFilename("a\u0000b.jpg")).toBe("ab.jpg");
  });
});

describe("mapPhotoRow", () => {
  const row = { id: ID, feature_id: F, storage_path: "a.webp", thumbnail_path: "a_thumb.webp", original_filename: null, mime_type: "image/webp", width: 800, height: 600, file_size: 1234, created_by: null, created_at: "2026-11-09T00:00:00Z" };
  it("maps a row and rejects unknown types", () => {
    expect(mapPhotoRow(row)).toMatchObject({ id: ID, mime: "image/webp", size: 1234, createdBy: null, filename: null });
    expect(mapPhotoRow({ ...row, mime_type: "image/png" })).toBeNull();
    expect(mapPhotoRow({ ...row, id: 5 })).toBeNull();
  });
});

import { canDeletePhoto } from "./permissions";
describe("canDeletePhoto (mirrors the photos delete policy)", () => {
  it("editors delete any photo; contributors only their own; viewers none", () => {
    expect(canDeletePhoto("editor", "someone", "me")).toBe(true);
    expect(canDeletePhoto("owner", null, "me")).toBe(true);
    expect(canDeletePhoto("contributor", "me", "me")).toBe(true);
    expect(canDeletePhoto("contributor", "someone", "me")).toBe(false);
    expect(canDeletePhoto("contributor", null, "me")).toBe(false);
    expect(canDeletePhoto("viewer", "me", "me")).toBe(false);
  });
});
