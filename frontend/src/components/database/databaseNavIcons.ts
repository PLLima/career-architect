import {
  Archive,
  BriefcaseBusiness,
  Building2,
  FolderGit2,
  GraduationCap,
  Hammer,
  HeartHandshake,
  Image as ImageIcon,
  Languages,
  type LucideIcon,
  Palette,
  Target,
  Trophy,
  User,
  Wrench,
} from 'lucide-react';
import type { DatabaseNavKey } from './sectionMeta';

/** Icons of the Career Database's parts, the same wherever one of them is listed. */
export const DATABASE_NAV_ICONS: Record<DatabaseNavKey, LucideIcon> = {
  core: User,
  media: ImageIcon,
  experiences: Building2,
  projects: Hammer,
  education: GraduationCap,
  skills: Wrench,
  languages: Languages,
  focusAreas: Target,
  volunteering: HeartHandshake,
  achievements: Trophy,
  interests: Palette,
  documents: Archive,
  github: FolderGit2,
  linkedin: BriefcaseBusiness,
};
