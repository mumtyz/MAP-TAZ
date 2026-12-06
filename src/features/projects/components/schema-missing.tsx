import { Alert } from "@/components/ui/alert";

export function SchemaMissing() {
  return (
    <Alert variant="info" title="The project database isn't set up yet">
      Apply every file in <code className="font-mono text-xs">supabase/migrations</code> to your Supabase project
      (see the README), then reload this page.
    </Alert>
  );
}
