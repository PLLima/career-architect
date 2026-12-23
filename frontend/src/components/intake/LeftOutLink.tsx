import { Link2 } from 'lucide-react';
import { checkLink } from '../../utils/contactChecks';
import { OpenLinkButton } from '../ui/OpenLinkButton';

interface LeftOutLinkProps {
  /** What the assistant wrote as the entry's link. */
  link: string;
  onUse: (link: string) => void;
}

/** A drafted link nothing confirms: the user looks at it and decides. */
export function LeftOutLink({ link, onUse }: LeftOutLinkProps) {
  const { value: address } = checkLink(link);
  return (
    <div
      data-testid="intake-left-out-link"
      className="space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-warning"
    >
      <p className="cursor-text select-text">
        {address
          ? 'The assistant wrote a link that is not in the text of your notes and files, so it was left out. Check it before you use it.'
          : 'The link of this entry is not a web address, so it was left out.'}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 cursor-text select-text break-all font-mono text-[11px]">
          {link}
        </span>
        {address && (
          <span className="flex flex-wrap gap-2">
            <OpenLinkButton href={address} label="Open Link" />
            <button
              type="button"
              onClick={() => onUse(address)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-600/40 bg-surface-panel px-2.5 py-1 text-[11px] font-semibold text-warning transition hover:border-amber-600"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              Use This Link
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
