import { render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProfessionalCoreUpdateRequest, ProfessionalProfile } from '../../api/profileTypes';
import { announcementRegion } from '../../utils/announce';
import { accessibilityProblems } from '../../test/axe';
import { SavedChangesNotice } from './SavedChangesNotice';
import {
  PHOTO_CHANGE,
  PHOTO_REMOVED,
  changeLocation,
  coreChange,
  groupChanges,
  nextSteps,
  savedText,
  sectionChange,
  taglineAboutChange,
} from './savedChanges';

const PROFILE = {
  _id: 'p1',
  name: 'Ada Lovelace',
  contact: { email: 'contact@ada.example', phone: '', website: 'ada.example', linkedin: '', github: '' },
  location: { en: 'London' },
  metadata: { profilePicturePath: '', defaultLanguage: 'en', resumeMaxPages: 1 },
  i18n_strings: { tagline: { en: 'Analyst' }, about: { en: 'Engines.' } },
} as unknown as ProfessionalProfile;

const sameCore = (): ProfessionalCoreUpdateRequest =>
  ({
    name: PROFILE.name,
    contact: { ...PROFILE.contact },
    location: PROFILE.location,
    metadata: { ...PROFILE.metadata },
    i18n_strings: { tagline: { en: 'Analyst' }, about: { en: 'Engines.' } },
  }) as unknown as ProfessionalCoreUpdateRequest;

describe('saved changes', () => {
  it('sends section changes where the export shows them', () => {
    expect(sectionChange('projects', 'added', {})).toMatchObject({ linkedin: true, github: true });
    expect(sectionChange('focusAreas', 'added', {})).toMatchObject({
      linkedin: true,
      github: false,
      rebuild: null,
    });
    expect(sectionChange('interests', 'removed', {})).toMatchObject({ linkedin: false });
    expect(sectionChange('skills', 'updated', { category: 'soft_skill' }).rebuild).toEqual({
      affectGeneralist: false,
      affectMasterCv: true,
    });
  });

  it('flags LinkedIn for a Profile Core save only when its headline or about can change', () => {
    expect(coreChange(PROFILE, sameCore())).toMatchObject({ linkedin: false, rebuild: null });
    const tagline = sameCore();
    tagline.i18n_strings = { ...tagline.i18n_strings, tagline: { en: 'Engineer' } };
    // The tagline is on LinkedIn, not in the documents.
    expect(coreChange(PROFILE, tagline)).toMatchObject({ linkedin: true, rebuild: null });
    const phone = sameCore();
    phone.contact = { ...phone.contact, phone: '+44 20 0000 0000' };
    expect(coreChange(PROFILE, phone)).toMatchObject({
      linkedin: false,
      rebuild: { affectGeneralist: false, affectMasterCv: true },
    });
    const github = sameCore();
    github.contact = { ...github.contact, github: 'github.com/ada' };
    expect(coreChange(PROFILE, github).linkedin).toBe(true);
    const omittedOptional = {
      ...PROFILE,
      contact: { email: 'contact@ada.example' },
    } as unknown as ProfessionalProfile;
    const clearedOptional = sameCore();
    clearedOptional.contact = { email: 'contact@ada.example', phone: '', website: '', linkedin: '', github: '' };
    expect(coreChange(omittedOptional, clearedOptional)).toMatchObject({
      linkedin: false,
      rebuild: null,
    });
  });

  it('opens each change where it lives and reads it out', () => {
    expect(changeLocation(sectionChange('languages', 'added', {}))).toBe('languages');
    expect(changeLocation(coreChange(PROFILE, sameCore()))).toBe('core');
    expect(changeLocation(taglineAboutChange(null))).toBe('core');
    expect(changeLocation(PHOTO_CHANGE)).toBe('media');
    expect(changeLocation(PHOTO_REMOVED)).toBe('media');
    expect(savedText([PHOTO_CHANGE])).toBe('Updated your profile photo.');
    expect(savedText([PHOTO_REMOVED])).toBe('Removed your profile photo.');
    expect(savedText([sectionChange('education', 'removed', {})])).toBe(
      'Deleted an entry from Education.',
    );
    expect(savedText([PHOTO_CHANGE, sectionChange('skills', 'added', {})])).toBe(
      'Saved 2 changes to your Career Database.',
    );
  });

  it('says changes of one kind once, with how many there were', () => {
    const skill = sectionChange('skills', 'updated', {}, { createdSkillsCount: 1 });
    const removal = sectionChange('projects', 'removed', {}, { note: 'Removed 2 links.' });
    const groups = groupChanges([skill, skill, removal, skill, removal]);
    expect(groups.map(({ count, createdSkillsCount }) => [count, createdSkillsCount])).toEqual([
      [3, 3],
      [1, 0],
      [1, 0],
    ]);
    expect(savedText([skill, skill, skill])).toBe('Updated 3 entries in Skills.');
    expect(savedText([PHOTO_CHANGE, PHOTO_CHANGE])).toBe('Updated your profile photo.');
    const added = sectionChange('projects', 'added', {});
    expect(savedText([added, added])).toBe('Saved 2 new entries to Projects.');
  });

  it('says what can be recreated once for all changes', () => {
    expect(nextSteps([sectionChange('volunteering', 'added', {})]).rebuildText).toBe(
      'Your Master CV can be recreated with this change; the one-page Generalist Online Resume leaves it out.',
    );
    const generalistOnly = {
      ...PHOTO_CHANGE,
      rebuild: { affectGeneralist: true, affectMasterCv: false },
    };
    expect(nextSteps([generalistOnly]).rebuildText).toBe(
      'Your Generalist Online Resume can be recreated with this change.',
    );
    expect(nextSteps([sectionChange('focusAreas', 'added', {})])).toMatchObject({
      rebuildText: null,
      linkedinText: null,
      linkedin: true,
    });
  });
});

describe('SavedChangesNotice', () => {
  it('is announced, labelled and free of known accessibility problems', async () => {
    render(
      <main>
        <div {...announcementRegion} />
        <SavedChangesNotice
          testId="notice"
          changes={[sectionChange('projects', 'added', {}, { createdSkillsCount: 2 })]}
          onDismiss={vi.fn()}
          onRequestBaselineRebuild={vi.fn()}
          onOpen={vi.fn()}
        />
      </main>,
    );
    const notice = screen.getByRole('region', { name: 'Saved changes' });
    expect(notice).toHaveTextContent(
      'Saved a new entry to Projects in your Career Database and linked 2 new skills.',
    );
    await waitFor(() =>
      expect(document.getElementById(announcementRegion.id)).toHaveTextContent(
        'Saved a new entry to Projects.',
      ),
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('lists each kind of change once', () => {
    const skill = sectionChange('skills', 'updated', {});
    const { rerender } = render(
      <SavedChangesNotice
        testId="notice"
        changes={Array.from({ length: 34 }, () => skill)}
        onDismiss={vi.fn()}
        onRequestBaselineRebuild={vi.fn()}
        onOpen={vi.fn()}
      />,
    );
    const notice = screen.getByTestId('notice');
    expect(notice).toHaveTextContent('Updated 34 entries in Skills in your Career Database.');
    expect(within(notice).queryByRole('list')).not.toBeInTheDocument();
    rerender(
      <SavedChangesNotice
        testId="notice"
        changes={[skill, skill, sectionChange('projects', 'added', {})]}
        onDismiss={vi.fn()}
        onRequestBaselineRebuild={vi.fn()}
        onOpen={vi.fn()}
      />,
    );
    expect(
      within(screen.getByTestId('notice'))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Updated 2 entries in Skills', 'New entry in Projects']);
  });

  it('shows no empty row of buttons when nothing is left to do', () => {
    render(
      <SavedChangesNotice
        testId="notice"
        changes={[coreChange(PROFILE, sameCore())]}
        onDismiss={vi.fn()}
        onRequestBaselineRebuild={vi.fn()}
        onOpen={vi.fn()}
      />,
    );
    const notice = screen.getByTestId('notice');
    expect(notice).toHaveTextContent('Updated your Profile Core in your Career Database.');
    expect(within(notice).getAllByRole('button')).toHaveLength(1);
  });
});
