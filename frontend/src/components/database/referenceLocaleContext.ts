import { createContext, useContext } from 'react';
import type { ProfileLocale } from '../../api/profileTypes';

/**
 * The profile's default language (`metadata.defaultLanguage`), used by the
 * localized field editors to show translation references. Defaults to English
 * outside a provider.
 */
export const ReferenceLocaleContext = createContext<ProfileLocale>('en');

export function useReferenceLocale(): ProfileLocale {
  return useContext(ReferenceLocaleContext);
}
