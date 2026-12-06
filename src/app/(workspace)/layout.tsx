import { requireViewer } from "@/features/profile/viewer";

/** Full-bleed layout for the map workspace: no dashboard chrome, the map is the page. */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  await requireViewer();
  return <div className="h-dvh">{children}</div>;
}
