import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AppNotFound() {
  return (
    <div className="mx-auto max-w-md space-y-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">We can&rsquo;t find that</h1>
      <p className="text-muted-foreground">
        It may have been deleted, or you may not have access to it.
      </p>
      <Button asChild><Link href="/dashboard">Back to dashboard</Link></Button>
    </div>
  );
}
