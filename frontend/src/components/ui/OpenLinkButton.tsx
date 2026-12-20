import { ExternalLink } from 'lucide-react';

/** The one way a card links out of the app: "Open PDF", "Open Image"... */
export function OpenLinkButton({
  href,
  label,
  subject,
}: {
  href: string;
  label: string;
  /** What it opens, for screen readers: several cards share the same label. */
  subject?: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={subject ? `${label}: ${subject}` : undefined}
      className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-[11px] font-medium text-text-primary hover:border-accent hover:text-accent"
    >
      <ExternalLink className="h-3 w-3" />
      {label}
    </a>
  );
}
