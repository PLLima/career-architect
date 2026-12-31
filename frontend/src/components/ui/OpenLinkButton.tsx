import { ExternalLink } from 'lucide-react';

/** The one way a card links out of the app: "Open PDF", "Open Image"... */
export function OpenLinkButton({
  href,
  label,
  subject,
  large = false,
}: {
  href: string;
  label: string;
  /** What it opens, for screen readers: several cards share the same label. */
  subject?: string;
  /** As high as the main buttons of an entry, to stand next to them. */
  large?: boolean;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={subject ? `${label}: ${subject}` : undefined}
      className={`inline-flex items-center rounded-lg border border-border-subtle font-medium transition-colors ${
        large
          ? 'gap-1.5 bg-surface-panel px-3.5 py-2 text-xs text-text-secondary hover:border-accent/50 hover:text-text-primary'
          : 'gap-1 bg-surface-elevated px-2.5 py-1 text-[11px] text-text-primary hover:border-accent hover:text-accent'
      }`}
    >
      <ExternalLink aria-hidden="true" className={large ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
      {label}
    </a>
  );
}
