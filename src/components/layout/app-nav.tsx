"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, also: ["/projects", "/invitations"] },
  { href: "/profile", label: "Profile", icon: UserRound, also: [] },
] as const;

export function AppNav({ variant }: { variant: "sidebar" | "bottom" }) {
  const pathname = usePathname();
  return (
    <ul className={cn(variant === "sidebar" ? "space-y-1" : "grid grid-cols-2")}>
      {ITEMS.map(({ href, label, icon: Icon, also }) => {
        const active = [href, ...also].some((base) => pathname === base || pathname.startsWith(`${base}/`));
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center transition-colors",
                variant === "sidebar"
                  ? "h-11 gap-3 rounded-md px-3 text-sm font-medium"
                  : "h-16 flex-col justify-center gap-1 text-xs font-medium",
                active
                  ? variant === "sidebar"
                    ? "bg-primary text-primary-foreground"
                    : "text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
