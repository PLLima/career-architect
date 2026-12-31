import type { LucideIcon } from 'lucide-react';
import { TONES, type Tone } from './tones';

interface PillProps {
  icon?: LucideIcon;
  tone?: Tone;
  /** Language of the words, when it is not that of the interface. */
  lang?: string;
  children: string;
}

/** One state of an entry in a word or two, with an icon next to its color. */
export function Pill({ icon: Icon, tone = 'neutral', lang, children }: PillProps) {
  return (
    <span
      lang={lang}
      className={`inline-flex cursor-text select-text items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONES[tone].pill}`}
    >
      {Icon && <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />}
      {children}
    </span>
  );
}
