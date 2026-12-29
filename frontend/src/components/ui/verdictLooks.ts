import { CircleCheck, CircleDashed, CircleX, type LucideIcon } from 'lucide-react';

interface VerdictLook {
  icon: LucideIcon;
  tone: string;
}

/** An icon next to the words, so that color is never the only sign. */
export const VERDICT_LOOKS = {
  met: { icon: CircleCheck, tone: 'text-success' },
  partly: { icon: CircleDashed, tone: 'text-warning' },
  missing: { icon: CircleX, tone: 'text-danger' },
} as const satisfies Record<string, VerdictLook>;
