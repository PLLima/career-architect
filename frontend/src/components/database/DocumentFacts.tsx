import { CalendarDays, FileText, Languages, MapPin } from 'lucide-react';
import type { ArchivedDocument } from '../../api/profileTypes';
import { languageName } from '../../utils/languageNames';
import { Fact } from '../ui/Fact';
import { cleanName, documentDay, documentType } from './documentBrowse';

/** Whom a saved document is for, what it is, and since when it is here. */
export function DocumentFacts({ doc }: { doc: ArchivedDocument }) {
  const company = cleanName(doc.target_company);
  const country = cleanName(doc.target_country);
  const type = documentType(doc);
  const day = documentDay(doc);
  return (
    <>
      {company && <span className="font-medium text-text-secondary">{company}</span>}
      {country && <Fact icon={MapPin}>{country}</Fact>}
      {type && <Fact icon={FileText}>{type}</Fact>}
      {doc.target_language && (
        <Fact icon={Languages}>{languageName(doc.target_language)}</Fact>
      )}
      {day && <Fact icon={CalendarDays}>{`Saved ${day}`}</Fact>}
    </>
  );
}
