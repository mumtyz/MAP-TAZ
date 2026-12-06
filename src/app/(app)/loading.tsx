export default function Loading() {
  return (
    <div className="mx-auto max-w-5xl space-y-4" role="status" aria-label="Loading">
      <div className="h-9 w-64 rounded-md bg-muted motion-safe:animate-pulse" />
      <div className="h-32 rounded-lg bg-muted motion-safe:animate-pulse" />
    </div>
  );
}
