/**
 * Injects Cloudinary responsive sizing & modern format (AVIF/WebP) transforms on
 * Nintendo US eShop `/image/upload/...` URLs when no transform is already present,
 * shrinking ~1.6MB `/hero` images down to ~20KB thumbnails.
 */
export function getOptimizedCoverUrl(
  rawUrl: string | null | undefined,
  width = 560
): string | null {
  if (!rawUrl) return null;
  if (
    rawUrl.includes("assets.nintendo.com/image/upload/") &&
    !/\/image\/upload\/[^/]*(?:f_auto|q_auto|w_\d)/.test(rawUrl)
  ) {
    return rawUrl.replace(
      "/image/upload/",
      `/image/upload/f_auto,q_auto,w_${width}/`
    );
  }
  return rawUrl;
}
