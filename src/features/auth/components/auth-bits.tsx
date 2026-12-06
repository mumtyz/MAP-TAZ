import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";

export function AuthHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="space-y-2">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground">{description}</p>
    </div>
  );
}

/** Shown only while the Supabase environment variables are missing. */
export function ConfigNotice() {
  if (isSupabaseConfigured()) return null;
  return (
    <Alert variant="info" title="Supabase isn't connected yet">
      Copy <code className="font-mono text-xs">.env.example</code> to{" "}
      <code className="font-mono text-xs">.env.local</code>, add your project URL and key, then
      restart the dev server.
    </Alert>
  );
}

export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground" role="separator">
      <span className="h-px flex-1 bg-border" />
      <span>or</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
