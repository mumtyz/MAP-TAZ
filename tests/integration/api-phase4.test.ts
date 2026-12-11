/**
 * Phase 4 against a real PostgREST + Postgres (see run_api.sh).
 * The server actions are the real ones: only the Supabase client and the session are swapped, so each call reaches the
 * database as a given user, through the same RLS and the same request shapes the app uses.
 * PostgrestClient is what supabase-js uses underneath for .from() and .rpc().
 */
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { PostgrestClient } from "@supabase/postgrest-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";

const ctx = vi.hoisted(() => ({ client: null as unknown, userId: "", removed: [] as string[][] }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT ${url}`); } }));   // like Next: redirect() does not return
vi.mock("@/lib/auth/user", () => ({ requireUser: async () => ({ id: ctx.userId }), getCurrentUser: async () => ({ id: ctx.userId, email: "u@example.com" }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ctx.client }));

import { createFeature, createFeatureFromTrack, createLayer, deleteFeature, deleteLayer, updateFeatureAttributes, type ActionResult } from "@/features/map/actions";
import { fetchFeatureDetail } from "@/features/map/client-api";
import { draftMetrics } from "@/features/map/measure";
import { buildTrackInput, createRecorder, pushFix, recorderStats, type GpsFix } from "@/features/gps/fixes";
import { photoPaths } from "@/features/photos/paths";
import { deletePhoto, listPhotos } from "@/features/photos/client-api";
import { listPhotoPaths } from "@/features/photos/server";
import { friendlyError } from "@/features/projects/errors";
import { deleteProject } from "@/features/projects/actions";
import { createField, deleteField, updateField } from "@/features/survey/actions";
import { formToProperties, fieldsForLayer } from "@/features/survey/fields";
import { listFields } from "@/features/survey/queries";

const URL_ = process.env.QTAG_API_URL;
const SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const b64 = (o: object | Buffer) => Buffer.from(o instanceof Buffer ? o : JSON.stringify(o)).toString("base64url");
function jwt(sub: string) {
  const head = b64({ alg: "HS256", typ: "JWT" }); const body = b64({ sub, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 });
  return `${head}.${body}.${b64(createHmac("sha256", SECRET).update(`${head}.${body}`).digest())}`;
}
const psql = (sql: string) => execFileSync("su", ["postgres", "-c", "psql -qAt -v ON_ERROR_STOP=1 qtag_test"], { input: sql, encoding: "utf8" });

/** A client that records which storage objects the app asked to remove (there is no Storage service here). */
function clientFor(userId: string): SupabaseClient {
  const c = new PostgrestClient(URL_!, { headers: { Authorization: `Bearer ${jwt(userId)}` } });
  const storage = { from: () => ({ remove: async (paths: string[]) => { ctx.removed.push(paths); return { data: [], error: null }; } }) };
  return Object.assign(c, { storage }) as unknown as SupabaseClient;
}

const ids = { S: randomUUID(), A: randomUUID(), E: randomUUID(), C: randomUUID(), D: randomUUID(), V: randomUUID() };
type U = keyof typeof ids;
const as = (u: U): SupabaseClient => { ctx.userId = ids[u]; const c = clientFor(ids[u]); ctx.client = c; return c; };
function must<T>(r: ActionResult<T>): T { if (!r.ok) throw new Error(`action failed: ${r.code} ${r.error}`); return r.data; }
function mustFail<T>(r: ActionResult<T>): { code: string; error: string } { if (r.ok) throw new Error("expected the action to fail"); return r; }

const pt = (lng = 110.8243, lat = -7.5561) => ({ type: "Point" as const, coordinates: [lng, lat] as [number, number] });
let projectId = ""; let ptsLayer = ""; let roadLayer = ""; let areaLayer = "";

describe.skipIf(!URL_)("Phase 4 through the real server actions", () => {
  beforeAll(async () => {
    psql(Object.entries(ids).map(([k, id]) => `insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values ('${id}', '${k.toLowerCase()}@example.com', now(), '{"full_name":"User ${k}"}');`).join("\n"));
    const r = await as("S").rpc("create_project", { p_name: "API project" });
    projectId = r.data as string;
    psql([["A", "admin"], ["E", "editor"], ["C", "contributor"], ["D", "contributor"], ["V", "viewer"]]
      .map(([k, role]) => `insert into public.project_members (project_id, user_id, role) values ('${projectId}', '${ids[k as U]}', '${role}');`).join("\n"));
    as("E");
    ptsLayer = must(await createLayer({ projectId, name: "Trees", geometryType: "Point" })).id;
    roadLayer = must(await createLayer({ projectId, name: "Roads", geometryType: "LineString" })).id;
    areaLayer = must(await createLayer({ projectId, name: "Plots", geometryType: "Polygon" })).id;
  });

  // --------------------------------------------------------------------------------------------- fields
  describe("survey fields", () => {
    it("editors define fields; keys must be unique; choices are validated before the database is reached", async () => {
      as("E");
      const species = must(await createField({ projectId, layerId: null, name: "Species", key: "species", type: "text", options: [], required: false }));
      expect(species).toMatchObject({ key: "species", type: "text", order: 0 });
      must(await createField({ projectId, layerId: null, name: "Condition", key: "condition", type: "select", options: ["good", "fair", "poor"], required: false }));
      must(await createField({ projectId, layerId: null, name: "Trunks", key: "trunks", type: "integer", options: [], required: false }));
      must(await createField({ projectId, layerId: roadLayer, name: "Surface", key: "surface", type: "select", options: ["asphalt", "gravel"], required: true }));
      expect(mustFail(await createField({ projectId, layerId: null, name: "Again", key: "species", type: "text", options: [], required: false })).code).toBe("field_key_taken");
      expect(mustFail(await createField({ projectId, layerId: null, name: "Bad", key: "bad", type: "select", options: ["a", "a"], required: false })).error).toMatch(/different/);
      expect(mustFail(await createField({ projectId, layerId: null, name: "Bad", key: "Bad Key", type: "text", options: [], required: false })).error).toMatch(/lowercase/);
      expect((await listFields(projectId)).map((f) => f.key)).toEqual(["species", "condition", "trunks", "surface"]);
    });
    it("contributors and viewers cannot define fields but can read them", async () => {
      for (const u of ["C", "V"] as const) {
        as(u);
        mustFail(await createField({ projectId, layerId: null, name: "Nope", key: "nope", type: "text", options: [], required: false }));
        expect(await listFields(projectId)).toHaveLength(4);
      }
    });
    it("a field can be renamed and given choices; only admins delete", async () => {
      as("E");
      const cond = (await listFields(projectId)).find((f) => f.key === "condition")!;
      expect(must(await updateField({ fieldId: cond.id, name: "Tree condition", options: ["good", "fair", "poor", "dead"], required: false, type: "select" }))).toMatchObject({ name: "Tree condition", options: ["good", "fair", "poor", "dead"] });
      expect(mustFail(await updateField({ fieldId: cond.id, name: "x", options: [], required: false, type: "select" })).error).toMatch(/at least one choice/);
      expect(mustFail(await deleteField(cond.id)).code).toBe("forbidden");
      as("A");
      must(await createField({ projectId, layerId: null, name: "Temp", key: "temp", type: "text", options: [], required: false }));
      const temp = (await listFields(projectId)).find((f) => f.key === "temp")!;
      must(await deleteField(temp.id));
      expect((await listFields(projectId)).some((f) => f.key === "temp")).toBe(false);
    });
  });

  // --------------------------------------------------------------------------------------------- feature properties
  describe("feature properties", () => {
    let treeId = "";
    it("the form pipeline's output is accepted by the database and read back", async () => {
      as("C");
      const fields = fieldsForLayer(await listFields(projectId), ptsLayer);
      const { values, errors } = formToProperties(fields, { species: "Teak", condition: "good", trunks: "2" });
      expect(errors).toEqual({});
      treeId = must(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "Tree 1", category: "", description: "", properties: { ...values, imported_id: "A-7" } })).id;
      const d = await fetchFeatureDetail(as("C"), treeId);
      expect(d).toMatchObject({ source: "manual", gpsAccuracyM: null, track: null, properties: { species: "Teak", condition: "good", trunks: 2, imported_id: "A-7" } });
    });
    it("values the database rejects come back as plain messages", async () => {
      as("C");
      const r = mustFail(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "", category: "", description: "", properties: { trunks: 2.5 } }));
      expect(r.code).toBe("invalid_property"); expect(r.error).toBe(friendlyError("invalid_property"));
      expect(mustFail(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "", category: "", description: "", properties: { condition: "excellent" } })).code).toBe("invalid_property");
    });
    it("a layer's required field is enforced on create, and not for other layers", async () => {
      as("E");
      const road = { type: "LineString" as const, coordinates: [[110, -7], [110.001, -7]] as [number, number][] };
      expect(mustFail(await createFeature({ layerId: roadLayer, geometry: road, title: "", category: "", description: "", properties: {} })).code).toBe("missing_required");
      must(await createFeature({ layerId: roadLayer, geometry: road, title: "", category: "", description: "", properties: { surface: "gravel" } }));
      must(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "no surface needed", category: "", description: "", properties: {} }));
    });
    it("editing details does not re-check survey values unless they are sent (legacy features stay editable)", async () => {
      as("E");
      must(await createField({ projectId, layerId: ptsLayer, name: "Owner", key: "owner_name", type: "text", options: [], required: true }));
      as("C");
      must(await updateFeatureAttributes({ featureId: treeId, title: "Tree 1 (renamed)", category: "", description: "" }));   // the form sends no properties when untouched
      expect(mustFail(await updateFeatureAttributes({ featureId: treeId, title: "x", category: "", description: "", properties: { species: "Pine" } })).code).toBe("missing_required");
      must(await updateFeatureAttributes({ featureId: treeId, title: "x", category: "", description: "", properties: { species: "Pine", owner_name: "Perhutani", imported_id: "A-7" } }));
      expect((await fetchFeatureDetail(as("C"), treeId))?.properties).toMatchObject({ species: "Pine", owner_name: "Perhutani", imported_id: "A-7" });
    });
    it("an edit made from a stale copy is refused instead of overwriting what someone else saved", async () => {
      const stale = (await fetchFeatureDetail(as("E"), treeId))!;
      as("C");   // meanwhile someone else saves, adding a key the first editor has never seen
      must(await updateFeatureAttributes({ featureId: treeId, title: "x", category: "", description: "", properties: { species: "Pine", owner_name: "Perhutani", imported_id: "A-7", added_later: "kept" } }));
      as("E");
      const r = mustFail(await updateFeatureAttributes({ featureId: treeId, title: "x", category: "", description: "", properties: { species: "Oak", owner_name: "y" }, expectedUpdatedAt: stale.updatedAt }));
      expect(r.code).toBe("edit_conflict"); expect(r.error).toBe(friendlyError("edit_conflict"));
      expect((await fetchFeatureDetail(as("E"), treeId))?.properties).toMatchObject({ species: "Pine", added_later: "kept" });   // nothing was overwritten
      const fresh = (await fetchFeatureDetail(as("E"), treeId))!;
      must(await updateFeatureAttributes({ featureId: treeId, title: "x", category: "", description: "", properties: { ...fresh.properties, species: "Oak" }, expectedUpdatedAt: fresh.updatedAt }));
      expect((await fetchFeatureDetail(as("E"), treeId))?.properties).toMatchObject({ species: "Oak", added_later: "kept" });
      // the same copy cannot be used twice: saving changed updated_at
      expect(mustFail(await updateFeatureAttributes({ featureId: treeId, title: "x", category: "", description: "", properties: {}, expectedUpdatedAt: fresh.updatedAt })).code).toBe("edit_conflict");
      // a feature that does not exist (or is not visible) is "forbidden", not a conflict
      expect(mustFail(await updateFeatureAttributes({ featureId: randomUUID(), title: "x", category: "", description: "", expectedUpdatedAt: fresh.updatedAt })).code).toBe("forbidden");
    });
    it("a contributor can only change their own feature; a viewer cannot create", async () => {
      as("D");
      mustFail(await updateFeatureAttributes({ featureId: treeId, title: "hijack", category: "", description: "", properties: {} }));
      as("V");
      mustFail(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "", category: "", description: "", properties: { owner_name: "x" } }));
    });
  });

  // --------------------------------------------------------------------------------------------- GPS
  describe("GPS capture", () => {
    const T0 = Date.now() - 20 * 60_000;
    const walk = (n: number, lngStep = 0, latStep = 0.00002): GpsFix[] => Array.from({ length: n }, (_, i) => ({ lng: 110 + i * lngStep, lat: -7 - i * latStep, accuracy: 4 + (i % 3), t: T0 + i * 1000 }));
    const record = (fixes: GpsFix[]) => { const r = createRecorder(); for (const f of fixes) pushFix(r, f); return r; };

    it("a GPS point keeps its accuracy and capture time", async () => {
      as("C");
      const capturedAt = new Date(Date.now() - 3000).toISOString();
      const id = must(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "GPS tree", category: "", description: "", properties: { owner_name: "x" }, gps: { accuracyM: 6.4, capturedAt } })).id;
      const d = (await fetchFeatureDetail(as("C"), id))!;
      expect(d).toMatchObject({ source: "gps", gpsAccuracyM: 6.4, track: null });
      expect(Date.parse(d.capturedAt!)).toBe(Date.parse(capturedAt));
    });
    it("a recorded line is saved with its track, and the database's figures agree with the live estimate", async () => {
      as("C");
      const rec = record(walk(30));
      const built = buildTrackInput(rec, "line");
      if (!built.ok) throw new Error(built.error);
      const id = must(await createFeatureFromTrack({ layerId: roadLayer, ...built.input, title: "Walked road", category: "", description: "", properties: { surface: "asphalt" } })).id;
      const d = (await fetchFeatureDetail(as("C"), id))!;
      expect(d.source).toBe("gps");
      expect(d.track).toMatchObject({ mode: "line", points: 30, durationS: 29 });
      expect(d.track!.accuracy).toMatchObject({ fixes: 30, simplified_points: 2 });
      const live = recorderStats(rec).distanceM;
      // The live figure is a sphere estimate, the saved one is on the WGS 84 spheroid. Near the equator one degree of latitude is
      // 110.6 km on the spheroid and 111.2 km on a sphere, so a north-south walk differs by up to about 0.6 % (the saved value is lower).
      const gap = (live - d.track!.distanceM) / d.track!.distanceM;
      expect(gap).toBeGreaterThan(0); expect(gap).toBeLessThan(0.01);
      expect(d.lengthM).toBeGreaterThan(0);
    });
    it("a recorded area becomes a polygon whose database area matches the preview", async () => {
      as("C");
      const corners = [[110, -7], [110.0006, -7], [110.0006, -7.0006], [110, -7.0006], [110.00001, -7.00003]];
      const rec = record(corners.map(([lng, lat], i) => ({ lng, lat, accuracy: 5, t: T0 + i * 60_000 })));
      const built = buildTrackInput(rec, "polygon");
      if (!built.ok) throw new Error(built.error);
      const id = must(await createFeatureFromTrack({ layerId: areaLayer, ...built.input, title: "Plot", category: "", description: "", properties: {} })).id;
      const d = (await fetchFeatureDetail(as("C"), id))!;
      expect(d).toMatchObject({ geometryType: "Polygon", source: "gps", track: { mode: "polygon", points: 5 } });
      const preview = draftMetrics(built.input.geometry).areaM2!;
      expect(Math.abs(d.areaM2! - preview) / d.areaM2!).toBeLessThan(0.01);   // turf (sphere) vs PostGIS (spheroid)
    });
    it("impossible recording times and wrong shapes come back as plain messages, and nothing is half-saved", async () => {
      as("C");
      const built = buildTrackInput(record(walk(10)), "line");
      if (!built.ok) throw new Error(built.error);
      const future = { ...built.input, startedAt: new Date(Date.now() + 3_600_000).toISOString(), endedAt: new Date(Date.now() + 7_200_000).toISOString() };
      expect(mustFail(await createFeatureFromTrack({ layerId: roadLayer, ...future, title: "", category: "", description: "", properties: { surface: "gravel" } })).code).toBe("invalid_time");
      const tracksBefore = (await as("C").from("gps_tracks").select("id")).data!.length;
      // a line recording into a Point layer: the feature half fails after the track half would have succeeded
      expect(mustFail(await createFeatureFromTrack({ layerId: ptsLayer, ...built.input, title: "", category: "", description: "", properties: {} })).code).toBe("geometry_type_mismatch");
      expect((await as("C").from("gps_tracks").select("id")).data!.length).toBe(tracksBefore);
      // zod: a polygon shape cannot be sent as a line recording
      expect(mustFail(await createFeatureFromTrack({ layerId: roadLayer, ...built.input, mode: "polygon", title: "", category: "", description: "", properties: {} })).error).toMatch(/doesn't match/);
    });
    it("viewers cannot record or capture; a track is not readable outside the project", async () => {
      const built = buildTrackInput(record(walk(10)), "line");
      if (!built.ok) throw new Error(built.error);
      as("V");
      mustFail(await createFeatureFromTrack({ layerId: roadLayer, ...built.input, title: "", category: "", description: "", properties: { surface: "gravel" } }));
      mustFail(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "", category: "", description: "", properties: { owner_name: "x" }, gps: { accuracyM: 3, capturedAt: new Date().toISOString() } }));
      const outsider = randomUUID();
      psql(`insert into auth.users (id, email, email_confirmed_at) values ('${outsider}', 'out@example.com', now());`);
      const o = clientFor(outsider);
      expect((await o.from("gps_tracks").select("id")).data).toEqual([]);
      expect((await o.from("custom_fields").select("id")).data).toEqual([]);
    });
  });

  // --------------------------------------------------------------------------------------------- photos
  describe("photos", () => {
    let featureId = ""; let otherFeature = "";
    const addPhoto = async (userId: U, feature: string) => {
      const id = randomUUID();
      const { storagePath, thumbnailPath } = photoPaths(projectId, feature, id, "image/webp");
      const r = await as(userId).from("photos").insert({ id, feature_id: feature, storage_path: storagePath, thumbnail_path: thumbnailPath, original_filename: "IMG_1.jpg", mime_type: "image/webp", width: 1600, height: 1200, file_size: 150_000 });
      return { id, storagePath, thumbnailPath, error: r.error };
    };

    it("paths built by the app are accepted by the database, and listPhotos reads them back", async () => {
      as("E");
      featureId = must(await createFeature({ layerId: ptsLayer, geometry: pt(), title: "With photos", category: "", description: "", properties: { owner_name: "x" } })).id;
      otherFeature = must(await createFeature({ layerId: ptsLayer, geometry: pt(110.9), title: "Other", category: "", description: "", properties: { owner_name: "x" } })).id;
      const a = await addPhoto("E", featureId); expect(a.error).toBeNull();
      const b = await addPhoto("E", featureId); expect(b.error).toBeNull();
      const c = await addPhoto("E", otherFeature); expect(c.error).toBeNull();
      const list = await listPhotos(as("V"), featureId);
      expect(list.map((p) => p.id).sort()).toEqual([a.id, b.id].sort());
      expect(list[0]).toMatchObject({ mime: "image/webp", width: 1600, filename: "IMG_1.jpg", size: 150_000 });
    });
    it("a path that does not belong to the row is refused", async () => {
      const id = randomUUID();
      const wrong = photoPaths(projectId, otherFeature, id, "image/webp");
      const r = await as("E").from("photos").insert({ id, feature_id: featureId, storage_path: wrong.storagePath, thumbnail_path: wrong.thumbnailPath, mime_type: "image/webp", width: 1, height: 1, file_size: 1 });
      expect(r.error?.message).toBe("invalid_path");
    });
    it("contributors delete only their own photos, viewers none; deletion also asks Storage to remove both files", async () => {
      const mine = (await as("E").from("features").select("id").eq("title", "GPS tree")).data![0].id as string;   // C's feature
      const cp = await addPhoto("C", mine); expect(cp.error).toBeNull();
      ctx.removed = [];
      expect(await deletePhoto(as("V"), (await listPhotos(as("V"), mine))[0])).toBe(false);          // row filtered by RLS
      expect(await deletePhoto(as("D"), (await listPhotos(as("D"), mine))[0])).toBe(false);          // another contributor
      expect(ctx.removed).toEqual([]);
      expect(await deletePhoto(as("C"), (await listPhotos(as("C"), mine))[0])).toBe(true);
      expect(ctx.removed).toEqual([[cp.storagePath, cp.thumbnailPath]]);
    });
    it("cleanup finds every file of a feature, a layer or a project (and only those)", async () => {
      const sb = as("E");
      expect((await listPhotoPaths(sb, { featureId })).length).toBe(4);
      expect((await listPhotoPaths(sb, { featureId: otherFeature })).length).toBe(2);
      expect((await listPhotoPaths(sb, { layerId: ptsLayer })).length).toBe(6);
      expect((await listPhotoPaths(sb, { layerId: roadLayer })).length).toBe(0);
      expect((await listPhotoPaths(sb, { projectId })).length).toBe(6);
    });
    it("deleting a feature removes its photo files; deleting a layer removes the files of every feature in it", async () => {
      as("E");
      ctx.removed = [];
      must(await deleteFeature(otherFeature));
      expect(ctx.removed.flat().length).toBe(2);
      expect((await as("E").from("photos").select("id").eq("feature_id", otherFeature)).data).toEqual([]);

      ctx.removed = [];
      mustFail(await deleteLayer(ptsLayer));   // editors cannot delete layers
      expect(ctx.removed).toEqual([]);
      as("A");
      must(await deleteLayer(ptsLayer));
      expect(ctx.removed.flat().length).toBe(4);   // the two photos still on "With photos"
      expect((await as("A").from("photos").select("id")).data).toEqual([]);
    });
  });

  // --------------------------------------------------------------------------------------------- deleting a whole project
  describe("deleting a project", () => {
    it("removes every photo file first, only for the owner, only with the right name", async () => {
      const sbS = as("S");
      const pid2 = (await sbS.rpc("create_project", { p_name: "Doomed project" })).data as string;
      psql(`insert into public.project_members (project_id, user_id, role) values ('${pid2}', '${ids.A}', 'admin');`);
      const layer = must(await createLayer({ projectId: pid2, name: "Trees", geometryType: "Point" })).id;
      const f1 = must(await createFeature({ layerId: layer, geometry: pt(), title: "one", category: "", description: "" })).id;
      const f2 = must(await createFeature({ layerId: layer, geometry: pt(110.9), title: "two", category: "", description: "" })).id;
      const made: string[] = [];
      for (const f of [f1, f1, f2]) {
        const id = randomUUID(); const { storagePath, thumbnailPath } = photoPaths(pid2, f, id, "image/webp");
        const r = await sbS.from("photos").insert({ id, feature_id: f, storage_path: storagePath, thumbnail_path: thumbnailPath, mime_type: "image/webp", width: 10, height: 10, file_size: 100 });
        expect(r.error).toBeNull(); made.push(storagePath, thumbnailPath);
      }
      const form = (name: string) => { const fd = new FormData(); fd.set("projectId", pid2); fd.set("confirmName", name); return fd; };
      const idle = { status: "idle" } as never;
      ctx.removed = [];
      // wrong name: nothing happens
      expect(await deleteProject(idle, form("Doomed"))).toMatchObject({ status: "error" });
      expect(ctx.removed).toEqual([]); expect((await sbS.from("projects").select("id").eq("id", pid2)).data).toHaveLength(1);
      // an admin is not the owner: refused, no files touched
      as("A");
      expect(await deleteProject(idle, form("Doomed project"))).toMatchObject({ status: "error" });
      expect(ctx.removed).toEqual([]); expect((await sbS.from("photos").select("id").eq("project_id", pid2)).data).toHaveLength(3);
      // the owner, with the exact name
      as("S");
      await expect(deleteProject(idle, form("Doomed project"))).rejects.toThrow("NEXT_REDIRECT /dashboard?notice=project_deleted");
      expect(ctx.removed.flat().sort()).toEqual([...made].sort());   // all six files, asked for before the project disappeared
      expect((await as("S").from("projects").select("id").eq("id", pid2)).data).toEqual([]);
      expect(psql(`select count(*) from public.photos where project_id = '${pid2}'`).trim()).toBe("0");
    });
  });
});
