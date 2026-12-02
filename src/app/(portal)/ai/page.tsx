import type { Metadata } from "next";
import { Suspense } from "react";
import { IotGate, ScreenSkeleton } from "@/components/iot/kit";
import { AiScreen } from "@/components/iot/AiScreen";

export const metadata: Metadata = { title: "AI analytics & reports" };

export default function AiPage() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <IotGate>
        <AiScreen />
      </IotGate>
    </Suspense>
  );
}
