import type { Metadata } from "next";
import { Suspense } from "react";
import { IotGate, ScreenSkeleton } from "@/components/iot/kit";
import { DevicesScreen } from "@/components/iot/DevicesScreen";

export const metadata: Metadata = { title: "Devices" };

export default function DevicesPage() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <IotGate>
        <DevicesScreen />
      </IotGate>
    </Suspense>
  );
}
