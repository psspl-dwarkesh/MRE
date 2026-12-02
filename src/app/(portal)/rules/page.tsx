import type { Metadata } from "next";
import { IotGate } from "@/components/iot/kit";
import { RulesScreen } from "@/components/iot/RulesScreen";

export const metadata: Metadata = { title: "Rule engine" };

export default function RulesPage() {
  return (
    <IotGate>
      <RulesScreen />
    </IotGate>
  );
}
