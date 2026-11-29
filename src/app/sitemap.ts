import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/siteUrl";

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = getSiteUrl().toString().replace(/\/$/, "");
  return [
    {
      url: `${origin}/`,
      changeFrequency: "daily",
      priority: 1,
    },
  ];
}
