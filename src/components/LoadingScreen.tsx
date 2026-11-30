interface LoadingScreenProps {
  label?: string;
  detail?: string;
  fullScreen?: boolean;
  compact?: boolean;
}

/**
 * Full-page or panel-level dark `#0e1014` loading view with an accent red (`#c94a43`)
 * spinner and contextual status text describing the content being loaded.
 */
export function LoadingScreen({
  label = "Loading contents...",
  detail,
  fullScreen = false,
  compact = false,
}: LoadingScreenProps) {
  const layoutClass = fullScreen
    ? "min-h-screen w-full px-6 py-16"
    : compact
      ? "min-h-[180px] w-full px-4 py-10 rounded-md border border-[#252a34] bg-[#0e1014]"
      : "min-h-[340px] w-full px-6 py-16 rounded-md border border-[#252a34] bg-[#0e1014]";

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={`${layoutClass} bg-[#0e1014] flex flex-col items-center justify-center gap-3.5 text-center`}
    >
      <span
        aria-hidden="true"
        className="w-9 h-9 rounded-full border-[3px] border-[#252a34] border-t-[#c94a43] animate-spin shrink-0"
      />
      <div className="space-y-1 max-w-md">
        <p className="text-sm font-medium text-[#edeff2]">{label}</p>
        {detail && <p className="text-xs text-[#9ba3b0]">{detail}</p>}
      </div>
    </div>
  );
}

/**
 * Compact inline red spinner for secondary asynchronous sub-panels such as eShop DLC checks.
 */
export function InlineLoadingRow({
  label = "Loading...",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded border border-[#252a34] bg-[#0e1014] px-3.5 py-3 flex items-center gap-2.5 text-xs text-[#9ba3b0]"
    >
      <span
        aria-hidden="true"
        className="w-4 h-4 rounded-full border-2 border-[#252a34] border-t-[#c94a43] animate-spin shrink-0"
      />
      <span>{label}</span>
    </div>
  );
}
