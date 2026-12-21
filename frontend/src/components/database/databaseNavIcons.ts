import {
  Archive,
  BriefcaseBusiness,
  FolderGit2,
  Image as ImageIcon,
  type LucideIcon,
  User,
} from 'lucide-react';

/** Icons of the Career Database's parts outside its career sections, wherever they are listed. */
export const DATABASE_NAV_ICONS = {
  core: User,
  media: ImageIcon,
  documents: Archive,
  github: FolderGit2,
  linkedin: BriefcaseBusiness,
} as const satisfies Record<string, LucideIcon>;
