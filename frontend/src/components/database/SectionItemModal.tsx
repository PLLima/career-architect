import { Save } from 'lucide-react';
import { useId, useState } from 'react';
import type {
  ProfileLocale,
  ProfileSectionName,
  SkillItem,
} from '../../api/profileTypes';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { DialogFrame } from '../ui/DialogFrame';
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

  const formId = useId();
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Escape is easy to press by accident, so it asks before dropping edits.
  const handleEscape = () => {
    if (JSON.stringify(draft) === JSON.stringify(initialItem)) {
      onClose();
    } else {
      setConfirmDiscard(true);
    }
  };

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...draft };
    delete payload._id;
    await onSave(payload);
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
      <DialogFrame
        testId="section-item-modal"
        widthClass="max-w-3xl"
        title={titleText}
        description="Switch languages to edit the English, French and Portuguese text side by side."
        headerExtra={
          <LocaleToggleGroup
            value={activeLocale}
            onChange={setActiveLocale}
            ariaLabel="Modal language"
            compact
          />
        }
        closeLabel="Close modal"
        onClose={onClose}
        onEscape={handleEscape}
        canClose={!saving}
        footer={
          <>
            <button type="button" onClick={onClose} className={secondaryButtonClass}>
              Cancel
            </button>
            <button type="submit" form={formId} disabled={saving} className={primaryButtonClass}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Entry'}
            </button>
          </>
        }
      >
        <form
          id={formId}
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
        >
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-danger"
            >
              {error}
            </div>
          )}

          <SectionFormFields
            section={section}
            draft={draft}
            activeLocale={activeLocale}
            skills={skills}
            onSetField={setField}
            onSetNested={setNested}
            onOpenCreateSkill={openNestedSkillModal}
          />
        </form>
      </DialogFrame>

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

      {confirmDiscard && (
        <ConfirmDialog
          title="Discard your changes?"
          confirmLabel="Discard"
          onConfirm={onClose}
          onCancel={() => setConfirmDiscard(false)}
        >
          What you changed in this entry has not been saved.
        </ConfirmDialog>
      )}
    </>
  );
}
