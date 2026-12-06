import { z } from "zod";
import { emailSchema } from "@/features/auth/schemas";
import { isUuid } from "@/lib/uuid";
import { BASEMAP_IDS, CRS_IDS } from "./options";

const name = z.string().trim().min(1, "Enter a project name.").max(120, "Use 120 characters or fewer.");
const description = z.string().trim().max(2000, "Use 2,000 characters or fewer.");

export const uuidSchema = z.string().refine(isUuid, "Invalid identifier.");

export const createProjectSchema = z.object({ name, description });

export const projectSettingsSchema = z.object({
  projectId: uuidSchema,
  name,
  description,
  defaultCrs: z.enum(CRS_IDS, { error: "Choose a coordinate system from the list." }),
  defaultBasemap: z.enum(["", ...BASEMAP_IDS], { error: "Choose a basemap from the list." }),
});

export const inviteSchema = z.object({
  projectId: uuidSchema,
  email: emailSchema,
  role: z.enum(["viewer", "contributor", "editor", "admin"], { error: "Choose a role." }),
});
