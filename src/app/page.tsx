import { SwitchNextApp } from "@/components/SwitchNextApp";
import { getSsrInitialDiscovery } from "@/lib/ssrInitialData";

export default async function HomePage() {
  const { initialData, initialFxRates } = await getSsrInitialDiscovery();

  return (
    <SwitchNextApp
      initialData={initialData}
      initialFxRates={initialFxRates}
    />
  );
}
