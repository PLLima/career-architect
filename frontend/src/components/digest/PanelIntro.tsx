import type { LucideIcon } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { secondaryButtonClass } from '../ui/dialogButtons';

interface PanelIntroProps {
  children: ReactNode;
  icon: LucideIcon;
  action: string;
  actionRef?: Ref<HTMLButtonElement>;
  onAction: () => void;
}

/** What a part of the Job Digest is for, and what a person can add to it. */
export function PanelIntro({ children, icon: Icon, action, actionRef, onAction }: PanelIntroProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <p className="min-w-0 flex-1 basis-60 cursor-text select-text text-xs leading-relaxed text-text-muted">
        {children}
      </p>
      <button ref={actionRef} type="button" onClick={onAction} className={secondaryButtonClass}>
        <Icon aria-hidden="true" className="h-3.5 w-3.5" />
        {action}
      </button>
    </div>
  );
}
