import { LoadingScreen } from "@/components/LoadingScreen";

export default function LibraryLoading() {
  return (
    <LoadingScreen
      fullScreen
      label="Loading My Library..."
      detail="Syncing your saved games and catalog index"
    />
  );
}
