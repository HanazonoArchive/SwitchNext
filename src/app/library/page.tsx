import type { Metadata } from "next";
import { LibraryView } from "@/components/library/LibraryView";
import { getSsrFxRates } from "@/lib/ssrInitialData";

export const metadata: Metadata = {
  title: "My Library — SwitchNext",
  description:
    "Manage your Loved, Owned, and Skipped Nintendo Switch games to tune recommendations and exclude owned editions.",
};

export default async function LibraryPage() {
  const initialFxRates = await getSsrFxRates();
  return <LibraryView initialFxRates={initialFxRates} />;
}
