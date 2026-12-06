import Link from "next/link";
import { ContourField } from "@/components/brand/contour-field";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/config/brand";

export default function LandingPage() {
  return (
    <div className="relative min-h-dvh overflow-hidden">
      <ContourField className="absolute inset-y-0 right-0 h-full w-full text-primary/20 lg:w-[62%]" />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 pb-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-8">
        <Link href="/" className="text-primary" aria-label={`${BRAND.name} home`}>
          <Logo />
        </Link>
        <Button asChild variant="outline" size="sm">
          <Link href="/login">Sign in</Link>
        </Button>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-16 pt-14 sm:px-8 sm:pt-24 lg:pt-32">
        <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
          <span className="block">Capture once.</span>
          <span className="block">Organize automatically.</span>
          <span className="block">Analyze anywhere.</span>
        </h1>
        <p className="mt-6 max-w-[44ch] text-lg text-muted-foreground">{BRAND.description}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href="/register">Create an account</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
        <p className="mt-10 max-w-[48ch] text-sm text-muted-foreground">
          Early build: accounts and sign-in work today. Mapping, GPS survey tools and GIS import and
          export are being added in stages.
        </p>
      </main>
    </div>
  );
}
