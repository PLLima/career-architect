import { useState } from 'react';
import type {
  ProfileLocale,
  ProfileSectionName,
  SkillItem,
} from '../../api/profileTypes';
import { FormDialog } from '../ui/FormDialog';
import { LocaleToggleGroup } from './LocalizedFields';
import { SectionFormFields } from './SectionModalForms';
import { PROFILE_SECTIONS, createEmptySectionItem } from './sectionMeta';
import { errorMessage } from '../../utils/errorMessage';

interface SectionItemModalProps {
  section: ProfileSectionName;
  initialItem: Record<string, unknown>;
  isEditing: boolean;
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
  isEditing,
  skills,
  saving,
  error,
  onSave,
  onCreateSkill,
  onClose,
}: SectionItemModalProps) {
  const [draft, setDraft] = useState<Record<string, unknown>>(() =>
    structuredClone(initialItem),
  );
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  const [nestedSkillOpen, setNestedSkillOpen] = useState(false);
  const [nestedSkillSaving, setNestedSkillSaving] = useState(false);
  const [nestedSkillError, setNestedSkillError] = useState<string | null>(null);

  const sectionMeta = PROFILE_SECTIONS.find((s) => s.key === section);
  const titleText = `${isEditing ? 'Edit' : 'Add'} ${sectionMeta?.singular ?? section}`;

  const setField = (key: string, value: unknown) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const setNested = (parent: string, key: string, value: unknown) => {
    setDraft((prev) => {
      const current =
        prev[parent] && typeof prev[parent] === 'object'
          ? (prev[parent] as Record<string, unknown>)
          : {};
      return { ...prev, [parent]: { ...current, [key]: value } };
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
        isChanged={JSON.stringify(draft) !== JSON.stringify(initialItem)}
        onSave={handleSave}
        onClose={onClose}
      >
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
          isEditing={false}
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
