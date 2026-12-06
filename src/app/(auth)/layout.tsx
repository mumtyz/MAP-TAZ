import Link from "next/link";
import { ContourField } from "@/components/brand/contour-field";
import { Logo } from "@/components/brand/logo";
import { BRAND } from "@/config/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:block">
        <ContourField className="absolute inset-0 h-full w-full text-primary-foreground/30" />
        <div className="relative flex h-full flex-col justify-between p-10">
          <Link href="/" aria-label={`${BRAND.name} home`}>
            <Logo />
          </Link>
          <p className="text-3xl font-semibold leading-tight tracking-tight xl:text-4xl" aria-label={BRAND.tagline}>
            {BRAND.tagline.split(". ").map((part, i, all) => (
              <span key={part} className="block" aria-hidden="true">
                {i < all.length - 1 ? `${part}.` : part}
              </span>
            ))}
          </p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-[calc(1.5rem+env(safe-area-inset-top))] sm:px-10">
        <Link href="/" className="text-primary lg:hidden" aria-label={`${BRAND.name} home`}>
          <Logo />
        </Link>
        <main className="flex flex-1 items-center">
          <div className="w-full max-w-sm space-y-6 py-10 lg:ml-[12%]">{children}</div>
        </main>
      </div>
    </div>
  );
}
