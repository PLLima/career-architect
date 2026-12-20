import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useExternalLinks } from './useExternalLinks';

type TauriWindow = Window & { __TAURI_INTERNALS__?: { invoke: ReturnType<typeof vi.fn> } };

function Links() {
  useExternalLinks();
  return (
    <>
      <a href="https://linkedin.com/in/ada" target="_blank" rel="noreferrer">
        <span>Profile</span>
      </a>
      <a href="#main">Skip</a>
      <a href="https://example.com" onClick={(event) => event.preventDefault()}>
        Handled
      </a>
      <button type="button">Plain</button>
    </>
  );
}

describe('useExternalLinks', () => {
  afterEach(() => {
    delete (window as TauriWindow).__TAURI_INTERNALS__;
  });

  it('opens external links in the system browser from the desktop app', () => {
    const invoke = vi.fn().mockResolvedValue(undefined);
    (window as TauriWindow).__TAURI_INTERNALS__ = { invoke };
    render(<Links />);

    // `fireEvent` returns false when the default was prevented.
    expect(fireEvent.click(screen.getByText('Profile'))).toBe(false);
    expect(invoke).toHaveBeenCalledWith('open_external_url', { url: 'https://linkedin.com/in/ada' });
    fireEvent(
      screen.getByText('Profile'),
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }),
    );
    expect(invoke).toHaveBeenCalledTimes(2);

    // Right clicks, in-page anchors, handled links and buttons are left alone.
    fireEvent(
      screen.getByText('Profile'),
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 2 }),
    );
    fireEvent.click(screen.getByText('Skip'));
    fireEvent.click(screen.getByText('Handled'));
    fireEvent.click(screen.getByText('Plain'));
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('keeps normal link behavior in a browser tab', () => {
    render(<Links />);
    expect(fireEvent.click(screen.getByText('Profile'))).toBe(true);
  });
});
