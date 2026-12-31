import { Spinner } from "@/components/ui/spinner";

export default function Loading() {
  return (
    <main className="ui-route-loading" aria-busy="true">
      <Spinner variant="grid" size={28} />
      <p className="ui-route-loading-label" role="status" aria-live="polite">
        Loading DriftMap…
      </p>
    </main>
  );
}
