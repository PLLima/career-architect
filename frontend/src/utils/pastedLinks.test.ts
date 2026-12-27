import { describe, expect, it } from 'vitest';
import pages from '../../../tests/page_examples.json';
import {
  type LinkState,
  isReadingLink,
  linkRows,
  linksIn,
  repositoryOf,
  unreadLinksHint,
} from './pastedLinks';
import { quotedPages, withoutQuotedPages } from './quotedPages';

describe('the pages quoted in a text', () => {
  it.each(pages)('finds what the service wrote for $url', ({ quote, ...page }) => {
    expect(quotedPages(quote)).toEqual([page]);
    expect(withoutQuotedPages(quote)).toBe('');
  });

  it('keeps several pages apart, with what somebody wrote around them', () => {
    const text = `Mine\n\n${pages.map(({ quote }) => quote).join('\n\n')}\n\nAlso mine`;
    expect(quotedPages(text).map(({ url }) => url)).toEqual(pages.map(({ url }) => url));
    expect(withoutQuotedPages(text).split(/\n+/)).toEqual(['Mine', 'Also mine']);
    expect(quotedPages('[Page: https://a.example]\nNo end')).toEqual([]);
  });
});

describe('the links in a text', () => {
  it.each([
    ['See https://a.example/jobs/42.', 'https://a.example/jobs/42'],
    ['(https://a.example/jobs)', 'https://a.example/jobs'],
    ['https://a.example/wiki/Rust_(language), too', 'https://a.example/wiki/Rust_(language)'],
    ['[the job](https://a.example/jobs?id=1&x=2)!', 'https://a.example/jobs?id=1&x=2'],
    ['[https://a.example/a](https://a.example/a)', 'https://a.example/a'],
    ['**https://a.example/a**', 'https://a.example/a'],
    ['<https://a.example/a>', 'https://a.example/a'],
    ['"https://a.example/a"', 'https://a.example/a'],
    ['www.a.example/jobs', 'https://www.a.example/jobs'],
    ['HTTPS://A.example/Jobs', 'HTTPS://A.example/Jobs'],
    ['https://a.example/emploi/ingénieur…', 'https://a.example/emploi/ingénieur'],
  ])('finds the one in %s', (text, link) => {
    expect(linksIn(text)).toEqual([link]);
  });

  it('are taken once each, and not from a page that was read', () => {
    expect(linksIn('https://a.example/1 https://a.example/2\nhttps://a.example/1')).toEqual([
      'https://a.example/1',
      'https://a.example/2',
    ]);
    expect(linksIn('No link: me@a.example, http://, a.example, ftp://a.example')).toEqual([]);
    expect(linksIn('[Page: https://a.example]\nsee https://b.example\n[End of page]')).toEqual([]);
  });

  it('lead to a repository only when they are its own page', () => {
    expect(repositoryOf('https://github.com/ada/engine')).toBe('ada/engine');
    expect(repositoryOf('https://www.GitHub.com/ada/engine.git')).toBe('ada/engine');
    expect(repositoryOf('https://github.com/ada/engine/?tab=readme#start')).toBe('ada/engine');
    for (const link of [
      'https://github.com/ada',
      'https://github.com/ada/engine/issues/3',
      'https://github.com/orgs/ada',
      'https://gist.github.com/ada/1',
      'https://github.com.a.example/ada/engine',
    ]) {
      expect(repositoryOf(link)).toBeUndefined();
    }
  });
});

describe('the links that are offered', () => {
  const link = (number: number) => `https://a.example/${number}`;
  const page = { url: link(1), title: 'A job', text: 'Rust', isCut: false };
  const read: LinkState = { phase: 'read', page };
  const urls = (found: ReturnType<typeof linkRows>) => found.rows.map(({ url }) => url);

  it('are at most five at a time, next to those that were read', () => {
    const text = [1, 2, 3, 4, 5, 6, 7].map(link).join('\n');
    const first = linkRows(text, new Map());
    expect(urls(first)).toEqual([1, 2, 3, 4, 5].map(link));
    expect(first.waiting).toBe(2);
    const next = linkRows(text, new Map([[link(2), read]]));
    expect(urls(next)).toEqual([1, 2, 3, 4, 5, 6].map(link));
    expect(next.waiting).toBe(1);
  });

  it('stay as long as their page is used, also when the link is taken out of the text', () => {
    const failed: LinkState = { phase: 'failed', problem: 'No.' };
    const states = new Map<string, LinkState>([
      [link(1), read],
      [link(2), failed],
    ]);
    expect(linkRows('', states).rows).toMatchObject([{ url: link(1), isTyped: false }]);
    expect(linkRows(link(2), states).rows).toMatchObject([
      { url: link(2), state: failed, isTyped: true },
      { url: link(1) },
    ]);
  });

  it('are not read twice when the field quotes their page', () => {
    const [{ quote, ...page }] = pages;
    const { url } = page;
    expect(linkRows(`${url}\n\n${quote}`, new Map()).rows).toEqual([
      { url, state: { phase: 'inText', page }, isTyped: true, repository: undefined },
    ]);
    // Without the link itself, there is nothing to offer.
    expect(linkRows(quote, new Map()).rows).toEqual([]);
  });

  it('name a repository only where it can be imported', () => {
    const text = 'https://github.com/ada/engine';
    expect(linkRows(text, new Map()).rows[0].repository).toBeUndefined();
    const options = { importsRepositories: true };
    expect(linkRows(text, new Map(), options).rows[0].repository).toBe('ada/engine');
    const imported = new Map<string, LinkState>([[text, { phase: 'imported' }]]);
    expect(linkRows(text, imported, options).rows[0].repository).toBeUndefined();
  });

  it('are counted when a document is about to be written without them', () => {
    const hint = (text: string, states = new Map<string, LinkState>()) =>
      unreadLinksHint(linkRows(text, states));
    expect(hint('Rust')).toBe('');
    expect(hint(link(1), new Map([[link(1), read]]))).toBe('');
    expect(hint(link(1))).toBe('1 link was not read, so only its address is used.');
    expect(hint(link(1), new Map([[link(1), { phase: 'failed', problem: 'No.' }]]))).toMatch(/^1 /);
    expect(hint([1, 2, 3, 4, 5, 6].map(link).join(' '))).toBe(
      '6 links were not read, so only their addresses are used.',
    );
  });

  it('are waited for while a page is being read', () => {
    const reader = { read: () => {}, stop: () => {} };
    expect(isReadingLink({ ...reader, states: new Map([[link(1), read]]) })).toBe(false);
    expect(isReadingLink({ ...reader, states: new Map([[link(1), { phase: 'reading' }]]) })).toBe(
      true,
    );
  });
});
