/**
 * Marks a saved video the server could not fetch: private, removed, blocked in
 * the user's country, and so on. The label is the short server-provided text
 * ("Private", "Removed"); the message is the full sentence for the tooltip.
 */
export function AvailabilityBadge({
  label,
  title,
}: {
  label?: string;
  title?: string;
}) {
  if (!label) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center rounded bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.05em] text-orange-400"
      title={title || label}
    >
      {label}
    </span>
  );
}
