import { StoreProvider } from "@/lib/store/StoreProvider";
import { IotProvider } from "@/lib/iot/IotProvider";
import { Shell } from "@/components/Shell";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <IotProvider>
        <Shell>{children}</Shell>
      </IotProvider>
    </StoreProvider>
  );
}
