import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SYNCED_SCROLL, useSyncedScroll } from './useSyncedScroll';

function Panes() {
  const scrollTogether = useSyncedScroll();
  return (
    <div onScrollCapture={scrollTogether}>
      <div {...SYNCED_SCROLL} data-testid="long">
        <div data-testid="inner" />
      </div>
      <div {...SYNCED_SCROLL} data-testid="short" />
    </div>
  );
}

/** Gives an element a length, which jsdom does not compute. */
function sized(testId: string, scrollHeight: number, clientHeight: number) {
  const element = screen.getByTestId(testId);
  Object.defineProperty(element, 'scrollHeight', { value: scrollHeight });
  Object.defineProperty(element, 'clientHeight', { value: clientHeight });
  return element;
}

function scrollTo(element: HTMLElement, scrollTop: number) {
  element.scrollTop = scrollTop;
  fireEvent.scroll(element);
}

describe('useSyncedScroll', () => {
  it('moves the other element to the same share of its own length', () => {
    render(<Panes />);
    const long = sized('long', 1100, 100);
    const short = sized('short', 500, 100);

    scrollTo(long, 500);
    expect(short.scrollTop).toBe(200);
    scrollTo(short, 400);
    expect(long.scrollTop).toBe(1000);
    scrollTo(short, 0);
    expect(long.scrollTop).toBe(0);
  });

  it('does not answer the scrolling it caused, but follows the user back to the same place', () => {
    render(<Panes />);
    const long = sized('long', 1100, 100);
    const short = sized('short', 500, 100);

    scrollTo(long, 503);
    // The browser reports the move made by the hook: the long text stays where the user put it.
    long.scrollTop = 504;
    fireEvent.scroll(short);
    expect(long.scrollTop).toBe(504);

    const followed = short.scrollTop;
    scrollTo(short, 0);
    scrollTo(short, followed);
    expect(long.scrollTop).toBeCloseTo(503);
  });

  it('ignores scrolling inside an element, and texts too short to scroll', () => {
    render(<Panes />);
    const long = sized('long', 1100, 100);
    const short = sized('short', 80, 100);
    long.scrollTop = 300;

    fireEvent.scroll(screen.getByTestId('inner'));
    expect(short.scrollTop).toBe(0);
    fireEvent.scroll(short);
    expect(long.scrollTop).toBe(0);
  });
});
