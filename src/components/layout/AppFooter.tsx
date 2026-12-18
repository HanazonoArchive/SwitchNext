/**
 * Subtle site-wide footer displaying the independent fan-project notice.
 */
export function AppFooter({ className = "" }: { className?: string }) {
  return (
    <footer
      className={`border-t border-[#252a34] pt-4 pb-2 text-[11px] leading-relaxed text-[#68707d] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 ${className}`.trim()}
    >
      <p>
        SwitchNext is an independent fan project and is not affiliated with,
        endorsed by, or connected to Nintendo.
      </p>
      <p className="sm:text-right">
        Game titles, artwork, and trademarks belong to their respective owners.
      </p>
    </footer>
  );
}
