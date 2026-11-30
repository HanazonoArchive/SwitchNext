"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { getOptimizedCoverUrl } from "@/lib/coverUrl";

export function LazyCoverImage({
  title,
  publisherName,
  coverUrl,
  wrapperClass,
  sizes,
}: {
  title: string;
  publisherName: string | null;
  coverUrl: string | null;
  wrapperClass: string;
  sizes: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [inView, setInView] = useState(false);
  const thumbRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = thumbRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      queueMicrotask(() => setInView(true));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "320px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const optimizedCoverUrl = getOptimizedCoverUrl(coverUrl, 560);
  const activeCoverUrl =
    failedSrc && failedSrc === optimizedCoverUrl && coverUrl !== optimizedCoverUrl
      ? coverUrl
      : optimizedCoverUrl;
  const showCover = Boolean(activeCoverUrl) && failedSrc !== activeCoverUrl;
  const isImageLoaded = Boolean(activeCoverUrl) && loadedSrc === activeCoverUrl;

  return (
    <div
      ref={thumbRef}
      className={`relative bg-[#0b0d11] overflow-hidden shrink-0 ${wrapperClass}`}
    >
      {showCover && activeCoverUrl ? (
        <>
          {!isImageLoaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 skeleton-shimmer"
            />
          )}
          {inView && (
            <Image
              src={activeCoverUrl}
              alt={title}
              fill
              unoptimized
              loading="lazy"
              decoding="async"
              sizes={sizes}
              onLoad={() => setLoadedSrc(activeCoverUrl)}
              onError={() => setFailedSrc(activeCoverUrl)}
              className={`object-cover group-hover:scale-[1.02] transition-all duration-300 ${
                isImageLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
        </>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center px-3 text-center bg-[#12151b]">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#68707d] truncate max-w-full">
            {publisherName || "Switch Title"}
          </span>
          <span className="mt-0.5 text-xs text-[#9ba3b0] line-clamp-2">
            {title}
          </span>
        </div>
      )}
    </div>
  );
}
