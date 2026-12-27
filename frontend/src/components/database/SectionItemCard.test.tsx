import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProfileSectionName } from '../../api/profileTypes';
import { SectionItemCard } from './SectionItemCard';
import { INTEREST_WEBSITE_NOTE, createEmptySectionItem, summarizeSectionItem } from './sectionMeta';

function renderCard(section: ProfileSectionName, metadata: Record<string, unknown>) {
  const item = { ...createEmptySectionItem(section), metadata };
  const noop = vi.fn();
  render(
    <SectionItemCard
      id="entry-1"
      summary={summarizeSectionItem(section, item, 'en')}
      locale="en"
      skillById={new Map()}
      skillNameById={new Map()}
      skillUsageCount={null}
      websiteOpen
      isConfirmingDelete={false}
      onToggleWebsite={noop}
      onEdit={noop}
      onRequestDelete={noop}
      onConfirmDelete={noop}
      onCancelDelete={noop}
    />,
  );
  // The label is an element of its own inside its field.
  return screen.getByText('Website Visibility:').parentElement;
}

describe('SectionItemCard', () => {
  it.each([
    [true, 'Visible'],
    [false, 'Hidden'],
  ])('says in the website field of an interest that it changes nothing (%s)', (shown, answer) => {
    const field = renderCard('interests', { showOnWebsite: shown, displayOrder: 2 });
    expect(field?.textContent).toBe(`Website Visibility: ${answer}. ${INTEREST_WEBSITE_NOTE}`);
    expect(screen.getByText('Display Order:').parentElement?.textContent).toBe('Display Order: #2');
  });

  it.each<ProfileSectionName>([
    'experiences',
    'education',
    'projects',
    'volunteering',
    'achievements',
  ])('shows the website field of %s without a note', (section) => {
    expect(renderCard(section, { showOnWebsite: true })?.textContent).toBe('Website Visibility: Visible');
    expect(screen.queryByText(/not shown on the website/)).not.toBeInTheDocument();
  });
});
