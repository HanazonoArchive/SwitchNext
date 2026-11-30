import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { getSiteUrl } from "@/lib/siteUrl";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteUrl = getSiteUrl();
const siteOrigin = siteUrl.toString().replace(/\/$/, "");
const ogDescription =
  "Curated Nintendo Switch & Switch 2 game discovery powered by verified eShop storefront facts, anti-slop scoring, 49 currencies, and personalized library curation.";

export const metadata: Metadata = {
  metadataBase: siteUrl,
  applicationName: "SwitchNext",
  title: "SwitchNext",
  description: ogDescription,
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-48.png", sizes: "48x48", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  openGraph: {
    title: "SwitchNext",
    description: ogDescription,
    url: "/",
    siteName: "SwitchNext",
    locale: "en_US",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "SwitchNext — Curated Nintendo Switch & Switch 2 Game Finder",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SwitchNext",
    description: ogDescription,
    images: [
      {
        url: "/og-image.png",
        alt: "SwitchNext — Curated Nintendo Switch & Switch 2 Game Finder",
      },
    ],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      noimageindex: false,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

const structuredDataJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "SwitchNext",
      alternateName: "SwitchNext Game Finder",
      url: `${siteOrigin}/`,
      image: `${siteOrigin}/og-image.png`,
    },
    {
      "@type": "Organization",
      name: "SwitchNext",
      url: `${siteOrigin}/`,
      logo: `${siteOrigin}/icons/icon-512.png`,
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body
        suppressHydrationWarning
        className="h-full overflow-hidden flex flex-col bg-[#0e1014] text-[#edeff2]"
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(structuredDataJsonLd).replace(/</g, "\\u003c"),
          }}
        />
        {children}
      </body>
    </html>
  );
}
