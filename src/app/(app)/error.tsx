"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md space-y-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-muted-foreground">
        The page couldn&rsquo;t load. Try again, and if it keeps happening, sign out and back in.
      </p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
