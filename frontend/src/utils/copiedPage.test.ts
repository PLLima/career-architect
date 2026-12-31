import { describe, expect, it } from 'vitest';
import { makeSite } from '../test/digest';
import { MAX_PAGE_BYTES, findPageError, pageIn, siteOf } from './copiedPage';

const site = (key: string, url: string, ...searches: string[]) =>
  makeSite({
    key,
    url,
    searches: searches.map((address) => ({
      label: 'Data',
      field: 'Data',
      country: '',
      url: address,
    })),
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

  const links = (...hosts: string[]) => hosts.map((host) => `<a href="${host}/1">`).join('');

  it('comes from the site that most of its links lead to', () => {
    const sites = [
      site('broken', 'no address'),
      site('network', 'https://www.network.example', 'https://www.network.example/jobs?q=data'),
      site('search', 'https://start.example', 'https://search.example/jobs'),
    ];
    const page = ['https://fr.network.example', 'https://search.example', 'http://network.example'];
    expect(siteOf(links(...page), sites)).toBe('network');
    expect(siteOf(links('https://search.example'), sites)).toBe('search');
    expect(siteOf(links('https://START.example'), sites)).toBe('search');
    expect(siteOf(links('https://other.example', '/jobs'), sites)).toBe('');
    expect(siteOf('', [])).toBe('');
  });

  it.each([
    // Two employers of one country are not the same because of its shared ending.
    [['https://jobs.north.co.uk'], ['https://www.south.co.uk', 'https://north.co.uk'], '1'],
    [['https://south.gouv.fr'], ['https://north.gouv.fr', 'https://south.gouv.fr'], '1'],
    // One site with an address for each country.
    [
      ['https://uk.work.example', 'https://uk.work.example', 'https://www.work.example'],
      ['https://fr.work.example', 'https://uk.work.example'],
      '1',
    ],
    [['https://es.work.example'], ['https://fr.work.example', 'https://uk.work.example'], '0'],
  ])('is told apart from a site with a similar address (%#)', (page, addresses, key) => {
    const sites = addresses.map((address, index) => site(String(index), address));
    expect(siteOf(links(...page), sites)).toBe(key);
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
