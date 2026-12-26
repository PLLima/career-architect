import {
  FileText,
  Handshake,
  ListChecks,
  type LucideIcon,
  MessagesSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { Stage } from '../../api/applicationTypes';

/** The same icon wherever a stage is shown. */
export const STAGE_ICONS: Record<Stage, LucideIcon> = {
  preparation: FileText,
  documents: Send,
  assessment: ListChecks,
  interview: MessagesSquare,
  checks: ShieldCheck,
  offer: Handshake,
};
