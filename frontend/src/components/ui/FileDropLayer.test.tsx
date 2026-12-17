import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  type FileDropTarget,
  type FileDropTargetId,
  dragCarriesFiles,
  useFileDropTarget,
} from '../../hooks/useFileDropTarget';
import { FileDropLayer } from './FileDropLayer';

function Target({ id, target }: { id: FileDropTargetId; target: FileDropTarget | null }) {
  useFileDropTarget(id, target);
  return <p>{id} view</p>;
}

const files = (extra: { dropEffect?: string } = {}) => ({
  dataTransfer: { types: ['Files'], files: [], getData: () => '', dropEffect: '', ...extra },
});

describe('FileDropLayer', () => {
  it('routes drops to the active target and shows where files will go', () => {
    const onStudio = vi.fn();
    const onIntake = vi.fn();
    const { rerender } = render(
      <FileDropLayer activeTarget="studio">
        <Target id="studio" target={{ hint: 'Into the job context.', onDrop: onStudio }} />
        <Target id="intake" target={{ hint: 'Into your notes.', onDrop: onIntake }} />
      </FileDropLayer>,
    );

    fireEvent.dragEnter(window, files());
    // Entering child elements nests; the overlay stays until the drag leaves the window.
    fireEvent.dragEnter(window, files());
    fireEvent.dragLeave(window, files());
    const overlay = screen.getByTestId('file-drop-overlay');
    expect(overlay).toHaveTextContent('Drop files here');
    expect(screen.getByRole('status')).toHaveTextContent('Into the job context.');
    const dragOver = files({ dropEffect: 'move' });
    fireEvent.dragOver(window, dragOver);
    expect(dragOver.dataTransfer.dropEffect).toBe('copy');

    const drop = files();
    const notCancelled = fireEvent.drop(window, drop);
    expect(notCancelled).toBe(false);
    expect(onStudio).toHaveBeenCalledWith(drop.dataTransfer);
    expect(onIntake).not.toHaveBeenCalled();
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();

    rerender(
      <FileDropLayer activeTarget="intake">
        <Target id="studio" target={{ hint: 'Into the job context.', onDrop: onStudio }} />
        <Target id="intake" target={{ hint: 'Into your notes.', onDrop: onIntake }} />
      </FileDropLayer>,
    );
    fireEvent.drop(window, files());
    expect(onIntake).toHaveBeenCalledTimes(1);
  });

  it('blocks drops where no view accepts files, so the app never navigates away', () => {
    const onDrop = vi.fn();
    const { rerender } = render(
      <FileDropLayer activeTarget={null}>
        <Target id="studio" target={{ hint: 'Into the job context.', onDrop }} />
      </FileDropLayer>,
    );
    fireEvent.dragEnter(window, files());
    expect(screen.getByTestId('file-drop-overlay')).toHaveTextContent(
      "Files can't be dropped here",
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Open Career Intake or the Document Studio/);
    const dragOver = files({ dropEffect: 'copy' });
    fireEvent.dragOver(window, dragOver);
    expect(dragOver.dataTransfer.dropEffect).toBe('none');
    expect(fireEvent.drop(window, files())).toBe(false);
    expect(onDrop).not.toHaveBeenCalled();

    // A busy view explains itself and refuses the drop too.
    rerender(
      <FileDropLayer activeTarget="studio">
        <Target id="studio" target={{ hint: 'Wait for the current generation to finish.' }} />
      </FileDropLayer>,
    );
    fireEvent.dragEnter(window, files());
    expect(screen.getByRole('status')).toHaveTextContent('Wait for the current generation');
    fireEvent(window, new Event('dragend'));
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();
    fireEvent.drop(window, files());

    // An unmounted view no longer receives drops.
    rerender(<FileDropLayer activeTarget="studio">{null}</FileDropLayer>);
    fireEvent.dragEnter(window, files());
    expect(screen.getByTestId('file-drop-overlay')).toHaveTextContent(
      "Files can't be dropped here",
    );
    fireEvent.dragLeave(window, files());
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();
  });

  it('ignores plain text drags so text can still be dragged into fields', () => {
    const onDrop = vi.fn();
    render(
      <FileDropLayer activeTarget="studio">
        <Target id="studio" target={{ hint: 'x', onDrop }} />
      </FileDropLayer>,
    );
    const text = { dataTransfer: { types: ['text/plain'], files: [], getData: () => 'hi' } };
    fireEvent.dragEnter(window, text);
    fireEvent.dragOver(window, text);
    fireEvent.dragLeave(window, text);
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();
    expect(fireEvent.drop(window, text)).toBe(true);
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('detects file drags from types or files', () => {
    expect(dragCarriesFiles(null)).toBe(false);
    expect(dragCarriesFiles({ types: ['Files'] } as unknown as DataTransfer)).toBe(true);
    expect(dragCarriesFiles({ types: ['text/uri-list'] } as unknown as DataTransfer)).toBe(true);
    expect(
      dragCarriesFiles({ files: [new File([''], 'a.png')] } as unknown as DataTransfer),
    ).toBe(true);
    expect(dragCarriesFiles({ types: ['text/plain'], files: [] } as unknown as DataTransfer)).toBe(
      false,
    );
  });
});
