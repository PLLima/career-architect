import { describe, expect, it, vi } from 'vitest';
import type { StudioApiClient } from '../api/client';
import { lookupSimilarEntries, mergeEntries } from './similarEntries';

describe('mergeEntries', () => {
  const stored = {
    _id: 'proj-1',
    url: 'https://github.com/ada/engine',
    timeline: { startDate: '2024-01', endDate: '2024-06' },
    metadata: { showOnWebsite: false, priorityScore: 7 },
    name: { en: 'Engine', fr: 'Moteur' },
    briefDescription: { en: 'Old pitch.', fr: 'Ancien.' },
    detailedDescription: { en: ['Old bullet.'] },
    techStackRefs: ['skill-py', 'skill-c'],
  };

  it('lets filled-in values win per locale and keeps what the new entry leaves empty', () => {
    const merged = mergeEntries(stored, {
      _id: 'ignored',
      url: '',
      timeline: { startDate: '2024-01', endDate: null },
      metadata: { showOnWebsite: true, priorityScore: 90 },
      name: { en: 'Difference Engine', fr: '', 'pt-br': 'Máquina' },
      briefDescription: {},
      detailedDescription: { en: ['New bullet.'], fr: [''] },
      techStackRefs: ['skill-c', 'skill-rust'],
    });
    expect(merged).toEqual({
      _id: 'proj-1',
      url: 'https://github.com/ada/engine',
      timeline: { startDate: '2024-01', endDate: '2024-06' },
      metadata: { showOnWebsite: false, priorityScore: 7 },
      name: { en: 'Difference Engine', fr: 'Moteur', 'pt-br': 'Máquina' },
      briefDescription: { en: 'Old pitch.', fr: 'Ancien.' },
      detailedDescription: { en: ['New bullet.'] },
      techStackRefs: ['skill-py', 'skill-c', 'skill-rust'],
    });
    // The stored entry is not modified.
    expect(stored.name).toEqual({ en: 'Engine', fr: 'Moteur' });
  });

  it('adds fields the stored entry lacks and takes the new metadata when it has none', () => {
    const merged = mergeEntries(
      { _id: 'int-1', title: { en: 'Chess' } },
      {
        title: { en: 'Chess' },
        description: { en: 'Openings.' },
        metadata: { displayOrder: 2 },
        techStackRefs: ['skill-py'],
      },
    );
    expect(merged).toEqual({
      _id: 'int-1',
      title: { en: 'Chess' },
      description: { en: 'Openings.' },
      metadata: { displayOrder: 2 },
      techStackRefs: ['skill-py'],
    });
  });
});

describe('lookupSimilarEntries', () => {
  it('returns the matches and treats a failed lookup as none', async () => {
    const match = { item_id: 'int-1', label: 'Chess', score: 1, identical: true };
    const api = {
      findSimilarEntries: vi
        .fn()
        .mockResolvedValueOnce({ section: 'interests', matches: [match] })
        .mockRejectedValueOnce(new Error('offline')),
    } as unknown as StudioApiClient;
    await expect(lookupSimilarEntries(api, 'interests', { title: {} })).resolves.toEqual([match]);
    await expect(lookupSimilarEntries(api, 'interests', { title: {} })).resolves.toEqual([]);
    expect(api.findSimilarEntries).toHaveBeenCalledWith('interests', { title: {} });
  });
});
