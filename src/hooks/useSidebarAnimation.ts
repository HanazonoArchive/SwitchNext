"use client";

import { useEffect, useRef, useState } from "react";
import { animate } from "animejs";

/**
 * Coordinates Anime.js open/close width and height transitions for the filter sidebar.
 */
export function useSidebarAnimation(
  sidebarOpen: boolean,
  onSetSidebarOpen: (nextOpen: boolean) => void
) {
  const [closingSidebar, setClosingSidebar] = useState(false);
  const sidebarWrapRef = useRef<HTMLDivElement>(null);
  const sidebarAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const hasInteractedSidebarRef = useRef(false);
  const wasClosingSidebarRef = useRef(false);

  const toggleSidebar = () => {
    hasInteractedSidebarRef.current = true;
    const nextOpen = !sidebarOpen;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!nextOpen) {
      const el = sidebarWrapRef.current;
      onSetSidebarOpen(false);
      if (!el || reduceMotion) {
        wasClosingSidebarRef.current = false;
        setClosingSidebar(false);
        return;
      }
      sidebarAnimRef.current?.pause();
      wasClosingSidebarRef.current = true;
      setClosingSidebar(true);
      const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
      sidebarAnimRef.current = animate(
        el,
        isDesktop
          ? {
              width: [el.getBoundingClientRect().width, 0],
              opacity: [Number.parseFloat(getComputedStyle(el).opacity) || 1, 0],
              translateX: [0, -12],
              duration: 210,
              ease: "inOut(3)",
              onComplete: () => {
                wasClosingSidebarRef.current = false;
                setClosingSidebar(false);
              },
            }
          : {
              height: [el.getBoundingClientRect().height, 0],
              opacity: [Number.parseFloat(getComputedStyle(el).opacity) || 1, 0],
              duration: 210,
              ease: "inOut(3)",
              onComplete: () => {
                wasClosingSidebarRef.current = false;
                setClosingSidebar(false);
              },
            }
      );
    } else {
      sidebarAnimRef.current?.pause();
      setClosingSidebar(false);
      onSetSidebarOpen(true);
    }
  };

  useEffect(() => {
    if (!sidebarOpen || !sidebarWrapRef.current) return;
    const el = sidebarWrapRef.current;
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reduceMotion) {
      el.style.width = "";
      el.style.height = "";
      el.style.opacity = "";
      el.style.transform = "";
      wasClosingSidebarRef.current = false;
      return;
    }
    if (!hasInteractedSidebarRef.current) {
      wasClosingSidebarRef.current = false;
      return;
    }

    sidebarAnimRef.current?.pause();
    const isDesktop = window.matchMedia("(min-width: 1024px)").matches;
    const fromMidClose = wasClosingSidebarRef.current;
    wasClosingSidebarRef.current = false;

    if (isDesktop) {
      const startW = fromMidClose ? el.getBoundingClientRect().width : 0;
      const startOp = fromMidClose
        ? Number.parseFloat(getComputedStyle(el).opacity) || 0
        : 0;
      sidebarAnimRef.current = animate(el, {
        width: [startW, 256],
        opacity: [startOp, 1],
        translateX: [-12, 0],
        duration: 220,
        ease: "out(3)",
        onComplete: () => {
          el.style.width = "";
          el.style.opacity = "";
          el.style.transform = "";
        },
      });
    } else {
      const fullH = el.scrollHeight;
      const startH = fromMidClose ? el.getBoundingClientRect().height : 0;
      const startOp = fromMidClose
        ? Number.parseFloat(getComputedStyle(el).opacity) || 0
        : 0;
      sidebarAnimRef.current = animate(el, {
        height: [startH, fullH],
        opacity: [startOp, 1],
        duration: 220,
        ease: "out(3)",
        onComplete: () => {
          el.style.height = "";
          el.style.opacity = "";
        },
      });
    }
  }, [sidebarOpen]);

  return {
    sidebarWrapRef,
    closingSidebar,
    showSidebarDom: sidebarOpen || closingSidebar,
    toggleSidebar,
  };
}
