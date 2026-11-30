import { HomeView } from "@/components/home/HomeView";
import { getSsrInitialDiscovery } from "@/lib/ssrInitialData";

export default async function HomePage() {
  const { initialData, initialFxRates } = await getSsrInitialDiscovery();

  return (
    <HomeView
      initialData={initialData}
      initialFxRates={initialFxRates}
    />
  );
}
