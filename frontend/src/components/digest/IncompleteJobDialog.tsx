import { useState } from 'react';
import type { MissingJobDetails } from '../../api/digestTypes';
import { type IncompleteJob, lacksCompany, lacksCountry } from '../../hooks/useJobActions';
import { titleOf } from '../../utils/jobNames';
import { CompanyField, PositionCountryField } from '../applications/PositionFields';
import { FormDialog } from '../ui/FormDialog';

interface IncompleteJobDialogProps {
  incomplete: IncompleteJob;
  /** Gives why it could not be added, or nothing. */
  onSave: (incomplete: IncompleteJob, missing: MissingJobDetails) => Promise<string>;
  onClose: () => void;
}

/** Asks for what the list of a job does not say, but an application needs. */
export function IncompleteJobDialog({
  incomplete,
  onSave,
  onClose,
}: IncompleteJobDialogProps) {
  const { job } = incomplete;
  const [company, setCompany] = useState('');
  const [country, setCountry] = useState('');
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const asksCompany = lacksCompany(job);
  const asksCountry = lacksCountry(job);

  const save = async () => {
    setSaving(true);
    setError('');
    const problem = await onSave(incomplete, {
      ...(asksCompany && { company: company.trim() }),
      ...(asksCountry && { country }),
    });
    setError(problem);
    setSaving(false);
  };

  return (
    <FormDialog
      title="Add to Applications"
      description={`${titleOf(job)}: the page of this job does not say everything that an application needs.`}
      widthClass="max-w-md"
      saveLabel="Add Application"
      isSaving={isSaving}
      error={error || null}
      isChanged={Boolean(company || country)}
      onSave={() => void save()}
      onClose={onClose}
    >
      {asksCompany && <CompanyField value={company} onChange={setCompany} />}
      {asksCountry && <PositionCountryField value={country} onChange={setCountry} />}
    </FormDialog>
  );
}
