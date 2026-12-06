import { AppShell } from "@/components/layout/app-shell";
import { requireViewer } from "@/features/profile/viewer";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, name } = await requireViewer();
  return (
    <AppShell name={name} email={user.email ?? ""}>
      {children}
    </AppShell>
  );
}
