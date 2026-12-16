import { describe, expect, it } from 'vitest';
import {
  compactLinkLabel,
  isHttpUrl,
  normalizeDisplayHref,
} from './displayLinks';

describe('displayLinks', () => {
  it('detects absolute http(s) URLs only', () => {
    expect(isHttpUrl('https://res.cloudinary.com/demo/image/upload/a.jpg')).toBe(
      true,
    );
    expect(isHttpUrl('  HTTP://example.com ')).toBe(true);
    expect(isHttpUrl('ProfilePhoto.jpg')).toBe(false);
    expect(isHttpUrl('pllima.com')).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
  });

  it('normalizes bare domains into https links', () => {
    expect(normalizeDisplayHref('pllima.com')).toBe('https://pllima.com');
    expect(normalizeDisplayHref(' http://a.dev ')).toBe('http://a.dev');
    expect(normalizeDisplayHref('   ')).toBe('');
  });

  it('builds compact labels for short and long URLs', () => {
    expect(compactLinkLabel('https://www.pllima.com/')).toBe('pllima.com');
    expect(compactLinkLabel('linkedin.com/in/pedro-lubaszewski')).toBe(
      'linkedin.com/in/pedro-lubaszewski',
    );
    expect(
      compactLinkLabel(
        'https://res.cloudinary.com/xyq78jfk/image/upload/profile-photo-default.jpg',
      ),
    ).toBe('res.cloudinary.com/…/profile-photo-default.jpg');
    const longSingleSegment = `https://example.com/${'a'.repeat(60)}`;
    expect(compactLinkLabel(longSingleSegment)).toBe(
      `example.com/${'a'.repeat(60)}`,
    );
  });
});
