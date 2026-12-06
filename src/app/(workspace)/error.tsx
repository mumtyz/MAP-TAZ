"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function WorkspaceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col justify-center gap-4 px-5">
      <h1 className="text-2xl font-semibold tracking-tight">The map couldn&rsquo;t load</h1>
      <p className="text-muted-foreground">Try again. If it keeps happening, check that your browser supports WebGL.</p>
      <div className="flex gap-3"><Button onClick={reset}>Try again</Button><Button asChild variant="outline"><Link href="/dashboard">Dashboard</Link></Button></div>
    </main>
  );
}
