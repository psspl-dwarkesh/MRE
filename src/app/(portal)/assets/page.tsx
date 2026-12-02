import { Suspense } from "react";
import { AssetPerformance } from "@/components/AssetPerformance";

export const metadata = { title: "Asset Performance" };

export default function Page() {
  return (
    <Suspense fallback={<p className="muted">Loading workspace…</p>}>
      <AssetPerformance />
    </Suspense>
  );
}
