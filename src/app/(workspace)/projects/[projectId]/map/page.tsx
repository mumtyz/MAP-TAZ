import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getConfiguredBasemaps } from "@/config/basemaps";
import { requireUser } from "@/lib/auth/user";
import { MapLoader } from "@/features/map/components/map-loader";
import { getProjectExtent, listLayers } from "@/features/map/queries";
import { getProject } from "@/features/projects/queries";
import { listFields } from "@/features/survey/queries";

export const metadata: Metadata = { title: "Map" };

export default async function MapPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const user = await requireUser();
  const project = await getProject(projectId);
  if (!project) notFound();

  const [layers, extent, fields] = await Promise.all([listLayers(projectId), getProjectExtent(projectId), listFields(projectId)]);
  const { basemaps, error } = getConfiguredBasemaps();

  return (
    <MapLoader
      project={{ id: project.id, name: project.name, defaultBasemap: project.defaultBasemap, role: project.myRole }}
      userId={user.id} initialLayers={layers} initialFields={fields} initialExtent={extent} basemaps={basemaps} basemapError={error}
    />
  );
}
