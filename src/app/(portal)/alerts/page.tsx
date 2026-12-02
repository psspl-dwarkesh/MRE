import type { Metadata } from "next";
import { Suspense } from "react";
import { IotGate, ScreenSkeleton } from "@/components/iot/kit";
import { AlertsScreen } from "@/components/iot/AlertsScreen";

export const metadata: Metadata = { title: "Alerts" };

export default function AlertsPage() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <IotGate>
        <AlertsScreen />
      </IotGate>
    </Suspense>
  );
}
