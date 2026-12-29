import { useState } from 'react';
import { type UnsavedForms, discardForms, unsavedForms } from '../utils/unsavedForms';
import { RestoredWorkNotice } from './RestoredWorkNotice';

type Place = UnsavedForms['place'];

interface UnsavedFormsNoticesProps {
  /** The places whose notice was dismissed. */
  dismissed: readonly Place[];
  onDismiss: (place: Place) => void;
  onOpen: (forms: UnsavedForms) => void;
}

/** Says which forms still wait to be saved, each time the Main Menu opens. */
export function UnsavedFormsNotices({ dismissed, onDismiss, onOpen }: UnsavedFormsNoticesProps) {
  const [waiting, setWaiting] = useState(unsavedForms);
  return waiting
    .filter(({ place }) => !dismissed.includes(place))
    .map((forms) => (
      <RestoredWorkNotice
        key={forms.place}
        isForm
        parts={forms.subjects}
        place={forms.place}
        goesOn={forms.goesOn}
        staying="What you saved before stays as it is."
        onOpen={() => onOpen(forms)}
        onDiscard={() => {
          discardForms(forms);
          setWaiting(unsavedForms());
        }}
        onDismiss={() => onDismiss(forms.place)}
      />
    ));
}
