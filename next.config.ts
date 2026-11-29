import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "assets.nintendo.com" },
      { protocol: "https", hostname: "www.nintendo.com" },
      { protocol: "https", hostname: "img-eshop.cdn.nintendo.net" },
      { protocol: "https", hostname: "images.igdb.com" },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
