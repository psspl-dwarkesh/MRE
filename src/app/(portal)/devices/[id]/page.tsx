import type { Metadata } from "next";
import { IotGate } from "@/components/iot/kit";
import { DeviceScreen } from "@/components/iot/DeviceScreen";

type Params = { params: Promise<{ id: string }> };

/**
 * Next hands generateMetadata the decoded segment but the page component the
 * encoded one, so only the page decodes. A malformed escape (a literal '%')
 * stays as typed instead of throwing URIError.
 */
function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  return { title: `Device ${id}` };
}

export default async function DevicePage({ params }: Params) {
  const { id } = await params;
  return (
    <IotGate>
      <DeviceScreen id={decodeSegment(id)} />
    </IotGate>
  );
}
