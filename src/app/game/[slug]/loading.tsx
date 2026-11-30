import { LoadingScreen } from "@/components/LoadingScreen";

export default function GameLoading() {
  return (
    <LoadingScreen
      fullScreen
      label="Loading game dossier..."
      detail="Fetching verified reviews, storefront offers, and related games"
    />
  );
}
