import { Suspense } from "react";
import { SourcesWorkspace } from "@/components/SourcesWorkspace";

export const metadata = { title: "Data Sources" };

export default function Page() {
  return (
    <Suspense fallback={<p className="muted">Loading sources…</p>}>
      <SourcesWorkspace />
    </Suspense>
  );
}
