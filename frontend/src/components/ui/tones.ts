/**
 * What a color says, everywhere in the app. It is never the only sign: an icon, a word or a
 * number says the same.
 */
export type Tone = 'yours' | 'theirs' | 'good' | 'bad' | 'accent' | 'neutral';

interface ToneClasses {
  /** Text, border and background of a pill, or of a notice that says the same. */
  pill: string;
  /** The left edge of a card. */
  edge: string;
  /** A dot next to a label. */
  dot: string;
}

export const TONES: Record<Tone, ToneClasses> = {
  // Something waits for the person.
  yours: {
    pill: 'border-amber-500/40 bg-amber-500/10 text-warning',
    edge: 'border-l-amber-500',
    dot: 'bg-amber-500',
  },
  // Something is under way, or waits for somebody else.
  theirs: {
    pill: 'border-sky-500/40 bg-sky-500/10 text-info',
    edge: 'border-l-sky-500',
    dot: 'bg-sky-500',
  },
  good: {
    pill: 'border-emerald-500/40 bg-emerald-500/10 text-success',
    edge: 'border-l-emerald-500',
    dot: 'bg-emerald-500',
  },
  bad: {
    pill: 'border-red-500/35 bg-red-500/10 text-danger',
    edge: 'border-l-red-500',
    dot: 'bg-red-500',
  },
  accent: {
    pill: 'border-accent/40 bg-accent/10 text-accent',
    edge: 'border-l-accent',
    dot: 'bg-accent',
  },
  neutral: {
    pill: 'border-border-subtle bg-surface-elevated text-text-secondary',
    edge: 'border-l-border-subtle',
    dot: 'bg-text-muted',
  },
};
