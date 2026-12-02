import type { Metadata } from "next";
import { IotGate } from "@/components/iot/kit";
import { ProcessingScreen } from "@/components/iot/ProcessingScreen";

export const metadata: Metadata = { title: "Processing & performance" };

export default function ProcessingPage() {
  return (
    <IotGate>
      <ProcessingScreen />
    </IotGate>
  );
}
