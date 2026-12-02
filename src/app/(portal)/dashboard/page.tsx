import type { Metadata } from "next";
import { Suspense } from "react";
import { IotGate, ScreenSkeleton } from "@/components/iot/kit";
import { DashboardScreen } from "@/components/iot/DashboardScreen";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <IotGate>
        <DashboardScreen />
      </IotGate>
    </Suspense>
  );
}
