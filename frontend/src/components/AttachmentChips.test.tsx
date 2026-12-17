import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AttachmentChips, type AttachmentChipItem } from './AttachmentChips';

const ITEMS: AttachmentChipItem[] = [
  { id: 'a', name: 'offer.png', category: 'image', status: 'ready', previewUrl: 'data:image/png;base64,AA' },
  { id: 'b', name: 'scan.jpg', category: 'image', status: 'processing' },
  { id: 'c', name: 'cv.pdf', category: 'pdf', status: 'ready', size: 98_400 },
  { id: 'd', name: 'README.md', category: 'markdown', status: 'queued', size: 27_700 },
  { id: 'e', name: 'engine.ts', category: 'code', status: 'done', detail: 'Added to description' },
  { id: 'f', name: 'results.csv', category: 'text', status: 'error', detail: 'Could not read file' },
  { id: 'g', name: 'notes', category: 'text', status: 'ready' },
  { id: 'h', name: 'blob', category: 'image', status: 'error' },
];

describe('AttachmentChips', () => {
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
    expect(screen.getByTestId('attachment-chip-e')).toHaveTextContent('Added to description');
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

  it('renders nothing without items and uses defaults for unnamed statuses', () => {
    const { container, rerender } = render(
      <AttachmentChips items={[]} label="Attachments" onRemove={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <AttachmentChips
        items={[
          { id: 'x', name: 'job.pdf', category: 'pdf', status: 'processing' },
          { id: 'y', name: 'done.pdf', category: 'pdf', status: 'done' },
          { id: 'z', name: 'IMG', category: 'image', status: 'ready' },
        ]}
        label="Attachments"
        onRemove={vi.fn()}
      />,
    );
    expect(screen.getByTestId('attachment-chip-x')).toHaveTextContent('Processing…');
    expect(screen.getByTestId('attachment-chip-y')).toHaveTextContent('Added');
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
});
