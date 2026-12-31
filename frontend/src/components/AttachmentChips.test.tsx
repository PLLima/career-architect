import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AttachmentChips, type AttachmentChipItem } from './AttachmentChips';

const ITEMS: AttachmentChipItem[] = [
  { id: 'a', name: 'offer.png', category: 'image', status: 'attached', previewUrl: 'data:image/png;base64,AA' },
  { id: 'b', name: 'scan.jpg', category: 'image', status: 'processing' },
  { id: 'c', name: 'cv.pdf', category: 'pdf', status: 'attached', size: 98_400 },
  { id: 'd', name: 'README.md', category: 'markdown', status: 'queued', size: 27_700 },
  { id: 'e', name: 'engine.ts', category: 'code', status: 'processed', detail: 'Added to context' },
  { id: 'f', name: 'results.csv', category: 'text', status: 'error', detail: 'Could not read file' },
  { id: 'g', name: 'notes', category: 'text', status: 'attached' },
  { id: 'h', name: 'blob', category: 'image', status: 'error' },
];

describe('AttachmentChips', () => {
  it('says below the files what is too long for a chip, and reads it out', () => {
    const note = '“cv.pdf” is long: only its first 16,000 of 45,120 characters are used.';
    const props = { label: 'Imports', onRemove: vi.fn() };
    const { rerender } = render(<AttachmentChips items={ITEMS} {...props} />);
    const status = screen.getByRole('status');
    expect(status).toBeEmptyDOMElement();
    rerender(
      <AttachmentChips
        items={ITEMS.map((item) => (item.id === 'c' ? { ...item, note } : item))}
        {...props}
      />,
    );
    expect(status).toHaveTextContent(note);
  });

  it('renders image thumbnails and typed file cards with their queue status', () => {
    const onRemove = vi.fn();
    render(
      <AttachmentChips items={ITEMS} label="Imports" onRemove={onRemove} processingLabel="Extracting…" />,
    );
    const list = screen.getByRole('list', { name: 'Imports' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(ITEMS.length);

    expect(screen.getByRole('img', { name: 'offer.png' })).toHaveAttribute(
      'src',
      'data:image/png;base64,AA',
    );
    expect(screen.getByTestId('attachment-chip-b')).toHaveTextContent('Extracting…');
    expect(screen.getByTestId('attachment-chip-c')).toHaveTextContent('PDF • 98.4 kB');
    expect(screen.getByTestId('attachment-chip-d')).toHaveTextContent('Queued');
    expect(screen.getByTestId('attachment-chip-d')).toHaveTextContent('MD');
    expect(screen.getByTestId('attachment-chip-e')).toHaveTextContent('Added to context');
    expect(screen.getByTestId('attachment-chip-e')).toHaveTextContent('TS');
    expect(screen.getByTestId('attachment-chip-f')).toHaveTextContent('Could not read file');
    expect(screen.getByTestId('attachment-chip-f')).toHaveClass('border-red-500/60');
    expect(screen.getByTestId('attachment-chip-g')).toHaveTextContent('TXT');
    expect(screen.getByTestId('attachment-chip-h')).toHaveTextContent('Failed');
    expect(screen.getByTestId('attachment-chip-h')).toHaveAttribute('title', 'blob — Failed');

    fireEvent.click(screen.getByRole('button', { name: 'Remove cv.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss results.csv' }));
    expect(onRemove.mock.calls).toEqual([['c'], ['f']]);
  });

  it('enlarges an attached image so the right file can be checked', () => {
    render(<AttachmentChips items={ITEMS} label="Imports" onRemove={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge offer.png' }));
    expect(
      within(screen.getByRole('dialog', { name: 'offer.png' })).getByAltText('offer.png'),
    ).toHaveAttribute('src', 'data:image/png;base64,AA');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Images without a preview have nothing to enlarge.
    expect(screen.queryByRole('button', { name: 'Enlarge scan.jpg' })).not.toBeInTheDocument();
  });

  it('renders nothing without items and uses defaults for unnamed statuses', () => {
    const { container, rerender } = render(
      <AttachmentChips items={[]} label="Attachments" onRemove={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <AttachmentChips
        items={[
          { id: 'x', name: 'job.pdf', category: 'pdf', status: 'processing' },
          { id: 'y', name: 'done.pdf', category: 'pdf', status: 'processed' },
          { id: 'w', name: 'slow.md', category: 'markdown', status: 'attaching' },
          { id: 'z', name: 'IMG', category: 'image', status: 'attached' },
        ]}
        label="Attachments"
        onRemove={vi.fn()}
      />,
    );
    expect(screen.getByTestId('attachment-chip-x')).toHaveTextContent('Processing…');
    expect(screen.getByTestId('attachment-chip-y')).toHaveTextContent('Ready');
    expect(screen.getByTestId('attachment-chip-w')).toHaveTextContent('Attaching…');
    expect(screen.getByTestId('attachment-chip-z')).toHaveAttribute('title', 'IMG — IMAGE');
  });

  it('hides the remove button of items marked as not removable', () => {
    render(
      <AttachmentChips
        items={[
          { id: 'p', name: 'busy.pdf', category: 'pdf', status: 'processing', removable: false },
          { id: 'q', name: 'busy.png', category: 'image', status: 'processing', removable: false },
          { id: 'r', name: 'next.png', category: 'image', status: 'queued' },
        ]}
        label="Attachments"
        onRemove={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /busy/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove next.png' })).toBeInTheDocument();
  });

  it('offers Retry on failed items when a retry handler is given', () => {
    const onRetry = vi.fn();
    const failed: AttachmentChipItem[] = [
      { id: 'i', name: 'shot.png', category: 'image', status: 'error', detail: 'Quota exceeded' },
      { id: 'j', name: 'notes.md', category: 'markdown', status: 'error' },
      { id: 'k', name: 'ok.md', category: 'markdown', status: 'attached' },
    ];
    const { rerender } = render(
      <AttachmentChips items={failed} label="Attachments" onRemove={vi.fn()} onRetry={onRetry} />,
    );
    expect(screen.getByTestId('attachment-chip-i')).toHaveTextContent('Failed');
    // Its strip is red already.
    expect(screen.getByText('Failed', { selector: '.absolute > span' }).previousSibling).not.toHaveClass(
      'text-danger',
    );
    expect(screen.getByTestId('attachment-chip-i')).toHaveAttribute('title', 'shot.png — Quota exceeded');
    // A finger can hit each of them: 32 px next to a name, and 24 px on a picture.
    for (const verb of ['Retry', 'Dismiss']) {
      expect(screen.getByRole('button', { name: `${verb} notes.md` })).toHaveClass('h-8', 'w-8');
      expect(screen.getByRole('button', { name: `${verb} shot.png` })).toHaveClass('h-6', 'w-6');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Retry shot.png' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry notes.md' }));
    expect(onRetry.mock.calls).toEqual([['i'], ['j']]);
    expect(screen.queryByRole('button', { name: 'Retry ok.md' })).not.toBeInTheDocument();

    rerender(<AttachmentChips items={failed} label="Attachments" onRemove={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Retry/ })).not.toBeInTheDocument();
  });
});
