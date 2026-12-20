import { useEffect } from 'react';
import { openViaTauriIfAvailable } from '../utils/pdfLinks';

/**
 * Opens every external link of the app in the system browser. The desktop
 * webviews ignore `target="_blank"`, so a plain link would do nothing there;
 * in a regular browser tab links keep their normal behavior. Links whose own
 * handler already called `preventDefault()` are left alone.
 */
export function useExternalLinks(): void {
  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      const isMiddleClick = event.type === 'auxclick' && event.button === 1;
      if (event.defaultPrevented || (event.type === 'auxclick' && !isMiddleClick)) {
        return;
      }
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const href = link?.getAttribute('href') ?? '';
      if (href && openViaTauriIfAvailable(href)) {
        event.preventDefault();
      }
    };
    document.addEventListener('click', handleClick);
    document.addEventListener('auxclick', handleClick);
    return () => {
      document.removeEventListener('click', handleClick);
      document.removeEventListener('auxclick', handleClick);
    };
  }, []);
}
