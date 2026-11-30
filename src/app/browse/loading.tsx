import { LoadingScreen } from "@/components/LoadingScreen";

export default function BrowseLoading() {
  return (
    <LoadingScreen
      fullScreen
      label="Loading Switch catalog browser..."
      detail="Applying filters, verified pricing, and sorted pages"
    />
  );
}
