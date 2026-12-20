import { Save, X } from 'lucide-react';
import { useState } from 'react';
import type {
  ProfileLocale,
  ProfileSectionName,
  SkillItem,
} from '../../api/profileTypes';
import { useDialog } from '../../hooks/useDialog';
import { ConfirmDialog } from '../ui/ConfirmDialog';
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
  zIndexClass?: string;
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
  zIndexClass = 'z-50',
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

  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Escape is easy to press by accident, so it asks before dropping edits.
  const handleEscape = () => {
    if (JSON.stringify(draft) === JSON.stringify(initialItem)) {
      onClose();
    } else {
      setConfirmDiscard(true);
    }
  };
  const dialogRef = useDialog(handleEscape, !saving);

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
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={titleText}
        data-testid="section-item-modal"
        className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/55 p-4`}
      >
        <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
            <div>
              <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
                {titleText}
              </h3>
              <p className="cursor-text select-text text-[11px] text-text-muted">
                Switch locales below to edit EN, FR, and PT-BR content side by
                side.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <LocaleToggleGroup
                value={activeLocale}
                onChange={setActiveLocale}
                ariaLabel="Modal language"
                compact
              />
              <button
                type="button"
                aria-label="Close modal"
                onClick={onClose}
                className="rounded-lg p-1.5 text-text-muted hover:bg-surface-elevated hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
          >
            {error && (
              <div role="alert" className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-danger">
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

            <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving
                  ? 'Saving...'
                  : isEditing
                    ? 'Save Changes'
                    : 'Create Entry'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {nestedSkillOpen && (
        <SectionItemModal
          section="skills"
          initialItem={createEmptySectionItem('skills')}
          isEditing={false}
          skills={skills}
          saving={nestedSkillSaving}
          error={nestedSkillError}
          zIndexClass="z-[60]"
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
