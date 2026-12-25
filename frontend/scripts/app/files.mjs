/** The files that MANUAL_TESTS.md asks to have ready, invented. */
export const NOTES_FILE = {
  name: 'notes.md',
  mimeType: 'text/markdown',
  buffer: Buffer.from('I built a small rocket simulator.'),
};
export const WRONG_FILE = {
  name: 'archive.zip',
  mimeType: 'application/zip',
  buffer: Buffer.from('PK'),
};
/** One white dot. */
export const SCREENSHOT = {
  name: 'posting.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
    'base64',
  ),
};
/** A page with one line of text that can be selected. */
export const PDF_FILE = (() => {
  const text = 'BT /F1 12 Tf 72 720 Td (Certificate of the rocket course.) Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R' +
      '/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${text.length}>>stream\n${text}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let body = '%PDF-1.4\n';
  const places = objects.map((object, index) => {
    const place = body.length;
    body += `${index + 1} 0 obj${object}endobj\n`;
    return `${String(place).padStart(10, '0')} 00000 n \n`;
  });
  const size = objects.length + 1;
  const table = `xref\n0 ${size}\n0000000000 65535 f \n${places.join('')}`;
  const end = `trailer<</Size ${size}/Root 1 0 R>>\nstartxref\n${body.length}\n%%EOF\n`;
  return {
    name: 'certificate.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(`${body}${table}${end}`),
  };
})();
