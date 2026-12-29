import { describe, expect, it } from 'vitest';
import type { PreparedSearch } from '../api/digestTypes';
import { MAX_PAGE_BYTES, findPageError, pageIn, siteOf } from './copiedPage';

const search = (site: string, url: string): PreparedSearch => ({
  site,
  field: 'Data',
  country: '',
  url,
});

describe('a copied page', () => {
  it('is read with its structure and its text', () => {
    const data = new Map([
      ['text/html', '<b>Jobs</b>'],
      ['text/plain', 'Jobs'],
    ]);
    expect(pageIn({ getData: (type) => data.get(type) ?? '' })).toEqual({
      html: '<b>Jobs</b>',
      text: 'Jobs',
    });
  });

  it('comes from the site that most of its links lead to', () => {
    const searches = [
      search('Example Network', 'https://www.network.example/jobs?q=data'),
      search('Example Network', 'https://www.network.example/jobs?q=ai'),
      search('Example Search', 'https://search.example/jobs'),
      search('Broken', 'no address'),
    ];
    const links = (...hosts: string[]) => hosts.map((host) => `<a href="${host}/1">`).join('');
    expect(
      siteOf(links('https://fr.network.example', 'https://search.example', 'https://network.example'), searches),
    ).toBe('Example Network');
    expect(siteOf(links('https://search.example'), searches)).toBe('Example Search');
    expect(siteOf(links('https://other.example'), searches)).toBe('');
    expect(siteOf('', [])).toBe('');
  });

  it.each([
    [{ html: ' ', text: '\n' }, /^There is no text/],
    [{ html: '', text: 'Compiler Intern' }, /^This is only text, without the links/],
    [{ html: 'x'.repeat(MAX_PAGE_BYTES + 1), text: '' }, /^This page is larger than 5 MB/],
    // Two bytes for each of them.
    [{ html: '<p>', text: 'é'.repeat(MAX_PAGE_BYTES / 2 + 1) }, /^This page is larger than 5 MB/],
  ])('is refused before it is sent (%#)', (page, error) => {
    expect(findPageError(page)).toMatch(error);
  });

  it.each([
    { html: '<a href="https://jobs.example/1">Intern</a>', text: '' },
    { html: 'x'.repeat(MAX_PAGE_BYTES), text: 'x'.repeat(MAX_PAGE_BYTES) },
  ])('is accepted with its links and up to 5 MB (%#)', (page) => {
    expect(findPageError(page)).toBeUndefined();
  });
});
