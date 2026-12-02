import { Suspense } from "react";
import { IntegrationConcept } from "@/components/IntegrationConcept";

export const metadata = { title: "Integration concept" };

export default function Page() {
  return (
    <Suspense fallback={<p className="muted">Loading concept…</p>}>
      <IntegrationConcept />
    </Suspense>
  );
}
