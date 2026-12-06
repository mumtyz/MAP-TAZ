import Link from "next/link";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { signOut } from "@/features/auth/actions";
import { AppNav } from "./app-nav";

type AppShellProps = { name: string; email: string; children: React.ReactNode };

/**
 * Dashboard chrome: sidebar on desktop, top bar + bottom tabs on phones.
 * The map workspace (Phase 3) will use its own full-bleed layout instead.
 */
export function AppShell({ name, email, children }: AppShellProps) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="hidden flex-col border-r bg-card px-4 py-5 lg:sticky lg:top-0 lg:flex lg:h-dvh">
        <Link href="/dashboard" className="px-2 text-primary" aria-label="Dashboard">
          <Logo />
        </Link>
        <nav aria-label="Main" className="mt-8">
          <AppNav variant="sidebar" />
        </nav>
        <div className="mt-auto space-y-3 border-t pt-4">
          <div className="min-w-0 px-1">
            <p className="truncate text-sm font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{email}</p>
          </div>
          <form action={signOut}>
            <Button type="submit" variant="outline" size="sm" className="w-full">
              <LogOut aria-hidden="true" />
              Sign out
            </Button>
          </form>
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b bg-card px-4 pt-[env(safe-area-inset-top)] lg:hidden">
          <Link href="/dashboard" className="flex h-14 items-center text-primary" aria-label="Dashboard">
            <Logo />
          </Link>
          <form action={signOut}>
            <Button type="submit" variant="ghost" size="icon" aria-label="Sign out">
              <LogOut aria-hidden="true" />
            </Button>
          </form>
        </header>

        <main className="flex-1 px-4 py-6 pb-28 sm:px-8 lg:px-10 lg:py-10">{children}</main>
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <AppNav variant="bottom" />
      </nav>
    </div>
  );
}
