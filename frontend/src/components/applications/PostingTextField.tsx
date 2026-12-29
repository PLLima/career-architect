import { useMemo } from 'react';
import { type LinkReader, linkRows } from '../../utils/pastedLinks';
import { syncFieldHistory } from '../../utils/fieldHistory';
import { PastedLinks } from '../PastedLinks';
import { CheckedArea, type CheckedAreaProps } from '../ui/CheckedField';
import { MAX_DESCRIPTION_CHARS } from './applicationMeta';

interface PostingTextFieldProps extends Pick<
  CheckedAreaProps,
  'label' | 'value' | 'rows' | 'placeholder' | 'onChange' | 'describedBy'
> {
  /** Reads the links in it, and writes what their pages say into it. */
  links: LinkReader;
}

/** The text of a job posting, which can come from its page. */
export function PostingTextField({ links, ...area }: PostingTextFieldProps) {
  const found = useMemo(() => linkRows(area.value, links.states), [area.value, links.states]);
  return (
    <CheckedArea
      {...area}
      max={MAX_DESCRIPTION_CHARS}
      below={(field) => (
        <PastedLinks
          found={found}
          field={field}
          needsPosting
          links={{
            ...links,
            read: (url) => {
              // So that undo takes the text away again, also in a field nobody has typed in.
              if (field.current) {
                syncFieldHistory(field.current);
              }
              links.read(url);
            },
          }}
        />
      )}
    />
  );
}
