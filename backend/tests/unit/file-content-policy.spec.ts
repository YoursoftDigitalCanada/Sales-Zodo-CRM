import { isBlockedUploadType, safeDownloadMime, safePreviewMime } from '../../src/modules/files/file-content-policy';

describe('file content policy', () => {
  it.each([
    ['page.html', 'application/octet-stream'],
    ['diagram.svg', 'image/png'],
    ['compressed.svgz', 'application/octet-stream'],
    ['notes.txt', 'text/html'],
    ['image.png', 'image/svg+xml'],
    ['script.php', 'text/plain'],
  ])('rejects active upload %s with declared MIME %s', (name, mime) => {
    expect(isBlockedUploadType(name, mime)).toBe(true);
    expect(safePreviewMime(name, mime)).toBeNull();
    expect(safeDownloadMime(name, mime)).toBe('application/octet-stream');
  });

  it('derives passive preview MIME from extension instead of trusting stored MIME', () => {
    expect(safePreviewMime('report.pdf', 'application/octet-stream')).toBe('application/pdf');
    expect(safePreviewMime('notes.txt', 'application/octet-stream')).toBe('text/plain; charset=utf-8');
    expect(safePreviewMime('image.png', 'image/png')).toBe('image/png');
    expect(safePreviewMime('archive.zip', 'application/zip')).toBeNull();
  });
});
