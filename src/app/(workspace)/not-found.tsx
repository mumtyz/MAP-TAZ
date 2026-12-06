import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function WorkspaceNotFound() {
  return (
    <main className="mx-auto flex h-dvh max-w-md flex-col justify-center gap-4 px-5">
      <h1 className="text-2xl font-semibold tracking-tight">We can&rsquo;t find that project</h1>
      <p className="text-muted-foreground">It may have been deleted, or you may not have access to it.</p>
      <div><Button asChild><Link href="/dashboard">Back to dashboard</Link></Button></div>
    </main>
  );
}
