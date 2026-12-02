import { StoreProvider } from "@/lib/store/StoreProvider";
import { IotProvider } from "@/lib/iot/IotProvider";
import { Shell } from "@/components/Shell";
import { OverviewVideo } from "@/components/OverviewVideo";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <IotProvider>
        <Shell>{children}</Shell>
        <OverviewVideo />
      </IotProvider>
    </StoreProvider>
  );
}
