import type { LucideIcon } from 'lucide-react';
import { TONES, type Tone } from './tones';

interface PillProps {
  icon?: LucideIcon;
  tone?: Tone;
  children: string;
}

/** One state of an entry in a word or two, with an icon next to its color. */
export function Pill({ icon: Icon, tone = 'neutral', children }: PillProps) {
  return (
    <span
      className={`inline-flex cursor-text select-text items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONES[tone].pill}`}
    >
      {Icon && <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />}
      {children}
    </span>
  );
}
