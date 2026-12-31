import { Layers, Target } from 'lucide-react';
import { Pill } from './ui/Pill';

const TAGS = {
  target: { icon: Target, tone: 'good', label: 'TARGET MATCH' },
  secondary: { icon: Layers, tone: 'neutral', label: 'SECONDARY ENTRY' },
} as const;

/** Why an entry is in a plan. The words are those of the plan itself, where they can be edited. */
export function BlueprintTag({ variant }: { variant: keyof typeof TAGS }) {
  const { icon, tone, label } = TAGS[variant];
  return (
    <Pill icon={icon} tone={tone}>
      {label}
    </Pill>
  );
}
