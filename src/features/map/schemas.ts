import { z } from "zod";
import { uuidSchema } from "@/features/projects/schemas";
import { drawnGeometrySchema } from "./geometry";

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
export const createFeatureSchema = z.object({ layerId: uuidSchema, geometry: drawnGeometrySchema, ...attributes });
export const updateFeatureSchema = z.object({ featureId: uuidSchema, ...attributes });
export const updateGeometrySchema = z.object({ featureId: uuidSchema, geometry: drawnGeometrySchema });
