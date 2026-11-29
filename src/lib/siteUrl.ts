/**
 * Resolves the canonical public site URL for metadataBase, sitemap, robots, and structured data.
 */
export function getSiteUrl(): URL {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "") ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "");

  if (configured) {
    try {
      return new URL(configured);
    } catch {
      // ignore malformed override
    }
  }

  return new URL("http://localhost:3000");
}
