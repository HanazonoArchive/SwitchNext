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
    {
      url: `${origin}/browse`,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: `${origin}/library`,
      changeFrequency: "weekly",
      priority: 0.6,
    },
  ];
}
