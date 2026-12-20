import { describe, expect, it } from 'vitest';
import { README_IMAGE_HOSTS, renderReadmePreview } from './readmePreview';

/** The preview as markup, to check what reaches the page. */
function previewHtml(markdown: string, loadImages = false): string {
  const box = document.createElement('div');
  box.append(...renderReadmePreview(markdown, loadImages).nodes);
  return box.innerHTML;
}

describe('renderReadmePreview', () => {
  it('renders GitHub Markdown and the README’s own layout HTML', () => {
    const html = previewHtml(
      [
        '<div align="center"><h1>Hi there</h1></div>',
        '',
        '## About **me**',
        '',
        '- one',
        '- [x] done',
        '',
        '| Project | Stack |',
        '| :--- | :--- |',
        '| Engine | Rust |',
        '',
        '[Site](https://ada.example) · [Mail](mailto:contact@ada.example) · `code`',
      ].join('\n'),
    );
    expect(html).toContain('<div align="center"><h1>Hi there</h1></div>');
    expect(html).toContain('<h2>About <strong>me</strong></h2>');
    expect(html).toContain('<td align="left">Engine</td>');
    expect(html).toContain('<input checked="" disabled="" type="checkbox">');
    expect(html).toContain(
      '<a href="https://ada.example" target="_blank" rel="noreferrer noopener">Site</a>',
    );
    expect(html).toContain('href="mailto:contact@ada.example"');
    expect(html).toContain('<code>code</code>');
  });

  it('drops scripts, styles, frames, forms, handlers and unsafe or local links', () => {
    const html = previewHtml(
      [
        '<script>alert(1)</script><style>p{}</style><iframe src="https://evil.example"></iframe>',
        '<form><input type="text" name="q"><button>Go</button></form>',
        '<p style="color:red" onclick="alert(1)" class="x" id="y">Text</p>',
        '<table background="https://track.example/t.png"><tr><td>Cell</td></tr></table>',
        '',
        '[Bad](javascript:alert(1)) [Docs](./docs/setup.md) [Top](#top)',
      ].join('\n'),
    );
    for (const banned of ['script', 'style', 'iframe', 'form', 'button', 'onclick', 'class=', 'id=', 'background', 'javascript:', 'type="text"']) {
      expect(html).not.toContain(banned);
    }
    expect(html).toContain('<p>Text</p>');
    expect(html).toContain('<a>Bad</a>');
    expect(html).toContain('<a>Docs</a>');
    expect(html).toContain('<a>Top</a>');
  });

  it('fetches no image until asked, and then only the badges', () => {
    const markdown = [
      '![Python](https://img.shields.io/badge/Python-3776AB)',
      '<img src="https://track.example/pixel.png" alt="Stats" srcset="https://track.example/2x.png 2x">',
      '<img src="data:image/png;base64,AAAA">',
      '![Banner](images/banner.png)',
    ].join('\n\n');
    const held = renderReadmePreview(markdown, false);
    expect(held).toMatchObject({ loadableImages: 1, otherImages: 3 });
    const heldHtml = previewHtml(markdown);
    expect(heldHtml).not.toContain('<img');
    expect(heldHtml).toContain('<span class="readme-image">Python</span>');
    expect(heldHtml).toContain('<span class="readme-image">Stats</span>');
    expect(heldHtml).toContain('<span class="readme-image">Image</span>');

    const loaded = previewHtml(markdown, true);
    expect(loaded.match(/<img/g)).toHaveLength(1);
    expect(loaded).toContain('src="https://img.shields.io/badge/Python-3776AB"');
    expect(loaded).toContain('referrerpolicy="no-referrer"');
    expect(loaded).not.toContain('track.example');
    // The desktop window allows images from these hosts only (see tauri.conf.json).
    expect(README_IMAGE_HOSTS).toEqual(['img.shields.io']);
  });
});
