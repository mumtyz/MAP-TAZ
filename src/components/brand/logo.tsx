import { BRAND } from "@/config/brand";
import { cn } from "@/lib/utils";

/** A surveyed line ending in a stake marker. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-semibold tracking-tight", className)}>
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
        <path
          d="M4 22 L11 13 L16 17 L23 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="23" cy="6" r="3.2" className="fill-accent" />
      </svg>
      <span>{BRAND.name}</span>
    </span>
  );
}
