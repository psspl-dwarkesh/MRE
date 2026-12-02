import { Suspense } from "react";
import { CaseView } from "@/components/CaseView";

export const metadata = { title: "Investigation" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<p className="muted">Loading case…</p>}>
      <CaseView invId={id} />
    </Suspense>
  );
}
