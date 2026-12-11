import { z } from "zod";
import { uuidSchema } from "@/features/projects/schemas";
import { propertiesSchema } from "@/features/survey/schemas";
import { drawnGeometrySchema, lineStringSchema } from "./geometry";

const layerName = z.string().trim().min(1, "Enter a layer name.").max(100, "Use 100 characters or fewer.");
const optionalText = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer.`).optional().transform((v) => (v ? v : null));

export const createLayerSchema = z.object({
  projectId: uuidSchema, name: layerName, description: optionalText(1000),
  geometryType: z.enum(["Point", "LineString", "Polygon", "Mixed"]),
});
export const renameLayerSchema = z.object({ layerId: uuidSchema, name: layerName, description: optionalText(1000) });

const attributes = {
  title: optionalText(200), category: optionalText(100), description: optionalText(4000),
  surveyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-11-09.").optional(),
};
const isoInstant = z.iso.datetime({ offset: true });
/** Where a GPS-captured feature came from. The database keeps these only when source = 'gps'. */
const gpsFix = z.object({ accuracyM: z.number().min(0).max(100_000).nullable(), capturedAt: isoInstant });

export const createFeatureSchema = z.object({ layerId: uuidSchema, geometry: drawnGeometrySchema, ...attributes, properties: propertiesSchema.optional(), gps: gpsFix.optional() });
/**
 * `expectedUpdatedAt` is the `updated_at` the editor was looking at. When it is sent, the change is applied only if the feature
 * has not changed since: otherwise the whole `properties` object would silently overwrite what someone else (or an import) saved,
 * including keys this editor never saw.
 */
export const updateFeatureSchema = z.object({ featureId: uuidSchema, ...attributes, properties: propertiesSchema.optional(), expectedUpdatedAt: isoInstant.optional() });
export const updateGeometrySchema = z.object({ featureId: uuidSchema, geometry: drawnGeometrySchema });

/** A recorded GPS walk: the raw path is kept as a track; the feature's own geometry is the (simplified) line or polygon. */
const accuracySummary = z.record(z.string().min(1).max(40), z.union([z.number(), z.string().max(100), z.boolean(), z.null()])).refine((o) => Object.keys(o).length <= 30, "Too much accuracy metadata.");
export const createTrackFeatureSchema = z
  .object({
    layerId: uuidSchema, mode: z.enum(["line", "polygon"]), track: lineStringSchema, geometry: drawnGeometrySchema,
    startedAt: isoInstant, endedAt: isoInstant, accuracy: accuracySummary, ...attributes, properties: propertiesSchema.optional(),
  })
  .refine((v) => (v.mode === "line" ? v.geometry.type === "LineString" : v.geometry.type === "Polygon"), "The shape doesn't match the recording mode.");
