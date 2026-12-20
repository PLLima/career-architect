/** Marks a draft the notes did not ask for: an implied award or a stronger tagline/about. */
export function SuggestedBadge() {
  return (
    <span
      title="Your notes did not ask for this: the assistant suggests it"
      className="cursor-text select-text rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300"
    >
      Suggested
    </span>
  );
}
