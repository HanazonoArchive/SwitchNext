"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface OverlayScrollAreaProps {
  children: ReactNode;
  className?: string;
  scrollClassName?: string;
}

/**
 * Scrollable container whose scrollbar floats on top of content edges
 * without reserving layout width or showing native browser scrollbars.
 */
export function OverlayScrollArea({
  children,
  className = "",
  scrollClassName = "",
}: OverlayScrollAreaProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const hoveredRef = useRef(false);
  const dragStateRef = useRef<{ startY: number; startTop: number } | null>(null);

  useEffect(() => {
    const scroller = scrollRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !thumb) return;

    const showTemporarily = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
      thumb.style.opacity = "1";
      hideTimerRef.current = window.setTimeout(() => {
        if (!hoveredRef.current && !dragStateRef.current) {
          thumb.style.opacity = "0";
        }
      }, 950);
    };

    const syncThumb = () => {
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      if (scrollHeight <= clientHeight + 2) {
        thumb.style.display = "none";
        return;
      }
      thumb.style.display = "block";
      const trackPad = 6;
      const trackH = Math.max(24, clientHeight - trackPad * 2);
      const ratio = clientHeight / scrollHeight;
      const thumbH = Math.max(30, Math.round(trackH * ratio));
      const maxScroll = scrollHeight - clientHeight;
      const maxOffset = Math.max(0, trackH - thumbH);
      const offsetY =
        maxScroll > 0 ? trackPad + (scrollTop / maxScroll) * maxOffset : trackPad;

      thumb.style.height = `${thumbH}px`;
      thumb.style.transform = `translate3d(0, ${offsetY}px, 0)`;
    };

    const onScroll = () => {
      syncThumb();
      showTemporarily();
    };

    const ro = new ResizeObserver(() => {
      syncThumb();
    });
    ro.observe(scroller);
    Array.from(scroller.children).forEach((child) => ro.observe(child));

    const mo = new MutationObserver(() => {
      Array.from(scroller.children).forEach((child) => ro.observe(child));
      syncThumb();
    });
    mo.observe(scroller, { childList: true, subtree: true });

    syncThumb();
    window.addEventListener("resize", syncThumb, { passive: true });
    scroller.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      window.removeEventListener("resize", syncThumb);
      scroller.removeEventListener("scroll", onScroll);
      mo.disconnect();
      ro.disconnect();
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const scroller = scrollRef.current;
    const thumb = thumbRef.current;
    if (!scroller || !thumb) return;
    e.preventDefault();
    e.stopPropagation();

    dragStateRef.current = {
      startY: e.clientY,
      startTop: scroller.scrollTop,
    };
    const startClientY = e.clientY;
    const startScrollTop = scroller.scrollTop;

    const onMove = (ev: PointerEvent) => {
      const { scrollHeight, clientHeight } = scroller;
      const thumbH = thumb.getBoundingClientRect().height || 36;
      const maxThumbTravel = Math.max(1, clientHeight - 12 - thumbH);
      const maxScroll = Math.max(1, scrollHeight - clientHeight);
      const deltaY = ev.clientY - startClientY;
      scroller.scrollTop = startScrollTop + (deltaY / maxThumbTravel) * maxScroll;
    };

    const onUp = () => {
      dragStateRef.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!hoveredRef.current && thumbRef.current) {
        thumbRef.current.style.opacity = "0";
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      onMouseEnter={() => {
        hoveredRef.current = true;
        if (thumbRef.current && thumbRef.current.style.display !== "none") {
          thumbRef.current.style.opacity = "0.85";
        }
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        if (!dragStateRef.current && thumbRef.current) {
          thumbRef.current.style.opacity = "0";
        }
      }}
    >
      <div
        ref={scrollRef}
        className={`overlay-scroll-host h-full w-full overflow-y-auto ${scrollClassName}`}
      >
        {children}
      </div>
      <div
        ref={thumbRef}
        onPointerDown={handleThumbPointerDown}
        aria-hidden="true"
        style={{ display: "none", opacity: 0 }}
        className="absolute top-0 right-1 z-30 w-1.5 rounded-full bg-[#68707d]/65 hover:bg-[#9ba3b0]/90 cursor-pointer transition-opacity duration-200"
      />
    </div>
  );
}
