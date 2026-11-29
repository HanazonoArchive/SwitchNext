"use client";

import { useEffect, useRef } from "react";
import { animate } from "animejs";
import { ArrowRight, Sparkles, X } from "lucide-react";

interface OnboardingQuizProps {
  visible: boolean;
  onStartNow: () => void;
  onDismiss: () => void;
}

export function OnboardingQuiz({
  visible,
  onStartNow,
  onDismiss,
}: OnboardingQuizProps) {
  const bannerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!visible || !bannerRef.current) return;
    const anim = animate(bannerRef.current, {
      opacity: [0, 1],
      translateY: [-6, 0],
      duration: 240,
      ease: "out(3)",
    });
    return () => {
      anim.pause();
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <section
      ref={bannerRef}
      className="p-4 rounded-md bg-[#15181e] border border-[#252a34] flex flex-wrap items-center justify-between gap-4"
    >
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#9ba3b0]">
          <Sparkles className="w-3.5 h-3.5 text-[#c94a43]" />
          Calibrate to your taste
        </div>
        <p className="text-xs text-[#9ba3b0]">
          Add the Switch games you already own or loved so recommendations exclude them and adapt to you.
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onStartNow}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded bg-[#c94a43] hover:bg-[#b53e38] text-white transition-colors"
        >
          Start now <ArrowRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="p-1.5 rounded hover:bg-[#1c2028] text-[#68707d] hover:text-[#edeff2] transition-colors"
          title="Dismiss"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </section>
  );
}
