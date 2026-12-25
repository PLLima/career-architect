import { useState } from 'react';
import type {
  ProfileLocale,
  ProfileSectionName,
  SkillItem,
} from '../../api/profileTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { errorMessage } from '../../utils/errorMessage';
import { isRecord } from '../../utils/storedRecord';
import { ENTRY_DRAFT_KEY } from '../../utils/unsavedForms';
import { FormDialog } from '../ui/FormDialog';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { LocaleToggleGroup } from './LocalizedFields';
import { SectionFormFields } from './SectionModalForms';
import { PROFILE_SECTIONS, createEmptySectionItem } from './sectionMeta';

interface SectionItemModalProps {
  section: ProfileSectionName;
  /** What is saved now: an entry of the database, or an empty one. */
  initialItem: Record<string, unknown>;
  /** What the form starts with instead, such as that entry with new details merged in. */
  startItem?: Record<string, unknown>;
  /** The ID of the entry; left out for a new one. */
  itemId?: string | null;
  /** Whether unsaved changes come back after the app ended. */
  keepsDraft?: boolean;
  skills: SkillItem[];
  saving: boolean;
  error: string | null;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
  onCreateSkill?: (payload: Record<string, unknown>) => Promise<string | null>;
  onClose: () => void;
}

export function SectionItemModal({
  section,
  initialItem,
  startItem,
  itemId = null,
  keepsDraft = false,
  skills,
  saving,
  error,
  onSave,
  onCreateSkill,
  onClose,
}: SectionItemModalProps) {
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<Record<string, unknown>>({
    key: keepsDraft ? ENTRY_DRAFT_KEY : null,
    kind: section,
    id: itemId ?? '',
    usual: initialItem,
    start: startItem,
    takesAnything: true,
  });
  const isEditing = itemId !== null;
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  const [nestedSkillOpen, setNestedSkillOpen] = useState(false);
  const [nestedSkillSaving, setNestedSkillSaving] = useState(false);
  const [nestedSkillError, setNestedSkillError] = useState<string | null>(null);

  const sectionMeta = PROFILE_SECTIONS.find((s) => s.key === section);
  const titleText = `${isEditing ? 'Edit' : 'Add'} ${sectionMeta?.singular ?? section}`;

  const setField = (key: string, value: unknown) => edit({ [key]: value });

  const setNested = (parent: string, key: string, value: unknown) => {
    edit((now) => {
      const current = isRecord(now[parent]) ? now[parent] : {};
      return { [parent]: { ...current, [key]: value } };
    });
  };

  const currentTechStackRefs = Array.isArray(draft.techStackRefs)
    ? (draft.techStackRefs as string[])
    : [];

  const handleSave = () => {
    const payload = { ...draft };
    delete payload._id;
    void onSave(payload);
  };

  const handleSaveNestedSkill = async (payload: Record<string, unknown>) => {
    if (!onCreateSkill) {
      return;
    }
    setNestedSkillSaving(true);
    setNestedSkillError(null);
    try {
      const createdId = await onCreateSkill(payload);
      if (createdId && !currentTechStackRefs.includes(createdId)) {
        setField('techStackRefs', [...currentTechStackRefs, createdId]);
      }
      setNestedSkillOpen(false);
    } catch (err) {
      setNestedSkillError(
        errorMessage(err, 'Failed to create skill.'),
      );
    } finally {
      setNestedSkillSaving(false);
    }
  };

  const openNestedSkillModal =
    onCreateSkill && (section === 'experiences' || section === 'projects')
      ? () => {
          setNestedSkillError(null);
          setNestedSkillOpen(true);
        }
      : undefined;

  return (
    <>
      <FormDialog
        testId="section-item-modal"
        title={titleText}
        description="Switch languages to edit the English, French and Portuguese text."
        headerExtra={
          <LocaleToggleGroup
            value={activeLocale}
            onChange={setActiveLocale}
            ariaLabel="Modal language"
            compact
          />
        }
        saveLabel={isEditing ? 'Save Changes' : 'Create Entry'}
        isSaving={saving}
        error={error}
        isChanged={isChanged}
        onSave={handleSave}
        onClose={() => {
          forget();
          onClose();
        }}
      >
        {isRestored && <RestoredDraftNote />}
        <SectionFormFields
          section={section}
          draft={draft}
          activeLocale={activeLocale}
          skills={skills}
          onSetField={setField}
          onSetNested={setNested}
          onOpenCreateSkill={openNestedSkillModal}
        />
      </FormDialog>

      {nestedSkillOpen && (
        <SectionItemModal
          section="skills"
          initialItem={createEmptySectionItem('skills')}
          skills={skills}
          saving={nestedSkillSaving}
          error={nestedSkillError}
          onSave={handleSaveNestedSkill}
          onClose={() => setNestedSkillOpen(false)}
        />
      )}
    </>
  );
}
