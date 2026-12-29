import {
  ClipboardList,
  Database,
  FileCode2,
  Home,
  type LucideIcon,
  MessageSquarePlus,
  Newspaper,
} from 'lucide-react';

export type AppView = 'home' | 'studio' | 'database' | 'intake' | 'applications' | 'digest';

/** The app's views in navigation order; Alt+1 opens the first, Alt+2 the second, and so on. */
export const APP_VIEWS: readonly { id: AppView; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Main Menu', icon: Home },
  { id: 'studio', label: 'Document Studio', icon: FileCode2 },
  { id: 'database', label: 'Career Database', icon: Database },
  { id: 'intake', label: 'Career Intake', icon: MessageSquarePlus },
  { id: 'applications', label: 'Applications', icon: ClipboardList },
  { id: 'digest', label: 'Job Digest', icon: Newspaper },
];
