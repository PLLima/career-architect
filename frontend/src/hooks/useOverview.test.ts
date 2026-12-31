import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { Overview } from '../api/profileTypes';
import { createMockApi } from '../test/mockStudioApi';
import { useOverview } from './useOverview';

const overview = (your_turn: number): Overview => ({ your_turn, waiting: 0, last_look_at: '' });

function openMenu() {
  const api = createMockApi();
  const fetchOverview = vi.spyOn(api, 'fetchOverview').mockResolvedValue(overview(3));
  const menu = renderHook(({ isShown }) => useOverview(api, isShown), {
    initialProps: { isShown: false },
  });
  const show = (isShown: boolean) => menu.rerender({ isShown });
  return { fetchOverview, show, shown: () => menu.result.current, close: menu.unmount };
}

it('asks each time the menu is shown, and keeps the last numbers until then', async () => {
  const { fetchOverview, show, shown } = openMenu();
  expect(fetchOverview).not.toHaveBeenCalled();
  show(true);
  await waitFor(() => expect(shown()).toEqual(overview(3)));
  show(false);
  fetchOverview.mockResolvedValue(overview(2));
  show(true);
  expect(shown()).toEqual(overview(3));
  await waitFor(() => expect(shown()).toEqual(overview(2)));
  expect(fetchOverview).toHaveBeenCalledTimes(2);
});

it('shows no old numbers when there is no answer', async () => {
  const { fetchOverview, show, shown } = openMenu();
  show(true);
  await waitFor(() => expect(shown()).toEqual(overview(3)));
  show(false);
  fetchOverview.mockRejectedValue(new Error('No connection.'));
  show(true);
  await waitFor(() => expect(shown()).toBeNull());
});

it('ends the request when the menu is left, and takes no late answer', async () => {
  const { fetchOverview, show, shown } = openMenu();
  let answer: (late: Overview) => void = vi.fn();
  fetchOverview.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  show(true);
  const signal = fetchOverview.mock.calls[0][0];
  show(false);
  expect(signal?.aborted).toBe(true);
  answer(overview(9));
  await Promise.resolve();
  expect(shown()).toBeNull();
});
