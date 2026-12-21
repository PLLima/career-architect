import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
} from '../../api/profileTypes';
import { ProfileCoreEditor } from './ProfileCoreEditor';
import { chooseOption } from '../../test/selectMenu';

function buildProfile(
  overrides: Partial<ProfessionalProfile> = {},
): ProfessionalProfile {
  return {
    _id: 'prof-1',
    name: 'Ada Lovelace',
    contact: {
      email: 'ada@example.com',
      phone: '+33 6 00 00 00 00',
      website: 'ada.dev',
      linkedin: 'linkedin.com/in/ada',
      github: 'github.com/ada',
    },
    location: { en: 'Paris Area, France', fr: 'Région parisienne, France' },
    metadata: { profilePicturePath: 'ProfilePhoto.jpg', defaultLanguage: 'en' },
    i18n_strings: {
      tagline: { en: 'Systems Engineer', fr: 'Ingénieure systèmes' },
      about: { en: 'Builds *reliable* systems.', fr: 'Conçoit des systèmes.' },
    },
    focusAreas: [],
    skills: [],
    languages: [],
    experiences: [],
    education: [],
    projects: [],
    volunteering: [],
    achievements: [],
    interests: [],
    ...overrides,
  };
}

describe('ProfileCoreEditor', () => {
  it('stays locked by default and renders contact links read-only', () => {
    render(
      <ProfileCoreEditor
        profile={buildProfile()}
        saving={false}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByTestId('profile-core-readonly')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Full Name/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /ada\.dev/i })).toHaveAttribute(
      'href',
      'https://ada.dev',
    );
    expect(screen.getByText('Builds')).toBeInTheDocument();
    expect(screen.getByText('reliable').tagName).toBe('STRONG');
  });

  it('renders a Cloudinary profile picture URL as a compact external link', () => {
    const photoUrl =
      'https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg';
    render(
      <ProfileCoreEditor
        profile={buildProfile({
          metadata: { profilePicturePath: photoUrl, defaultLanguage: 'en' },
        })}
        saving={false}
        onSave={vi.fn()}
      />,
    );
    const link = screen.getByRole('link', {
      name: /res\.cloudinary\.com\/…\/profile-photo-default\.jpg/,
    });
    expect(link).toHaveAttribute('href', photoUrl);
    expect(link).toHaveAttribute('title', photoUrl);
  });

  it('shows the tagline with its bold text instead of the marks around it', () => {
    const profile = buildProfile();
    profile.i18n_strings = { ...profile.i18n_strings, tagline: { en: 'Builds *fast* engines' } };
    render(<ProfileCoreEditor profile={profile} saving={false} onSave={vi.fn()} />);
    expect(screen.getByText('fast').tagName).toBe('STRONG');
  });

  it('keeps a bare local profile picture filename as plain text', () => {
    render(
      <ProfileCoreEditor profile={buildProfile()} saving={false} onSave={vi.fn()} />,
    );
    expect(screen.getByText('ProfilePhoto.jpg')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /ProfilePhoto\.jpg/ }),
    ).not.toBeInTheDocument();
  });

  it('vertically centers Identity and Bio card content in read-only and edit modes', async () => {
    const user = userEvent.setup();
    render(
      <ProfileCoreEditor profile={buildProfile()} saving={false} onSave={vi.fn()} />,
    );
    const assertCentered = () => {
      for (const id of ['profile-core-identity-card', 'profile-core-bio-card']) {
        expect(screen.getByTestId(id)).toHaveClass(
          'flex',
          'flex-col',
          'justify-center',
        );
      }
    };
    assertCentered();
    await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
    assertCentered();
  });

  it('edits every Profile Core field and submits the full payload', async () => {
    const user = userEvent.setup();
    const onSave = vi
      .fn<(payload: ProfessionalCoreUpdateRequest) => Promise<boolean>>()
      .mockResolvedValue(true);
    render(
      <ProfileCoreEditor profile={buildProfile()} saving={false} onSave={onSave} />,
    );

    await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
    expect(screen.getByTestId('profile-core-editable')).toBeInTheDocument();

    const setInput = (label: RegExp, value: string) => {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    };
    setInput(/Full Name/i, 'Ada King');
    setInput(/^Email/i, 'ada.king@example.com');
    setInput(/^Phone/i, '+33 7 11 11 11 11');
    setInput(/^Website/i, 'adaking.dev');
    setInput(/^LinkedIn/i, 'linkedin.com/in/ada-king');
    setInput(/^GitHub/i, 'github.com/ada-king');
    setInput(/Profile Picture Path/i, 'ProfilePhoto_light.jpg');
    chooseOption(screen.getByLabelText(/Default Lang/i), 'FR');
    chooseOption(screen.getByLabelText(/Page Cap Override/i), '2 pages');
    setInput(/^Location/i, 'London, UK');
    setInput(/^Tagline/i, 'Platform Engineer');

    await user.click(screen.getByRole('button', { name: /Save Core Profile/i }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const payload = onSave.mock.calls[0][0];
    expect(payload.name).toBe('Ada King');
    expect(payload.contact).toEqual({
      email: 'ada.king@example.com',
      phone: '+33 7 11 11 11 11',
      website: 'adaking.dev',
      linkedin: 'linkedin.com/in/ada-king',
      github: 'github.com/ada-king',
    });
    expect(payload.metadata).toMatchObject({
      profilePicturePath: 'ProfilePhoto_light.jpg',
      defaultLanguage: 'fr',
      resumeMaxPages: 2,
    });
    expect(payload.location.en).toBe('London, UK');
    expect(payload.i18n_strings.tagline.en).toBe('Platform Engineer');
    await waitFor(() =>
      expect(screen.getByTestId('profile-core-readonly')).toBeInTheDocument(),
    );
  });

  it('cancels edits, restores the stored draft, and resets the page cap to Auto', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(false);
    render(
      <ProfileCoreEditor
        profile={buildProfile({
          metadata: {
            profilePicturePath: '',
            defaultLanguage: 'en',
            resumeMaxPages: 1,
          },
        })}
        saving={false}
        onSave={onSave}
      />,
    );
    expect(screen.getByText('1 page')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Temporary' },
    });
    chooseOption(screen.getByLabelText(/Page Cap Override/i), 'Auto (by years of experience)');
    await user.click(screen.getByRole('button', { name: /Save Core Profile/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].metadata.resumeMaxPages).toBeNull();
    expect(onSave.mock.calls[0][0].metadata.websiteMaxProjects).toBe(6);
    // A failed save keeps the editor open.
    expect(screen.getByTestId('profile-core-editable')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(screen.getByTestId('profile-core-readonly')).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  });

  it('edits how many projects the website shows', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(true);
    const profile = buildProfile({
      metadata: { profilePicturePath: '', defaultLanguage: 'en', websiteMaxProjects: 4 },
    });
    render(<ProfileCoreEditor profile={profile} saving={false} onSave={onSave} />);
    const shownNow = profile.projects.filter((project) => project.metadata.showOnWebsite).length;
    expect(screen.getByText(`4 (${shownNow} shown now)`)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
    const field = screen.getByLabelText('Projects Shown on Website (max)');
    expect(field).toHaveValue(4);
    expect(field).toHaveAccessibleDescription(/shown now. To show more projects than this, you choose which ones to hide/);
    fireEvent.change(field, { target: { value: '' } });
    expect(field).toHaveValue(null);
    fireEvent.change(field, { target: { value: '80' } });
    expect(field).toHaveValue(50);
    fireEvent.change(field, { target: { value: '0' } });
    expect(field).toHaveValue(1);
    fireEvent.change(field, { target: { value: '7' } });
    await user.click(screen.getByRole('button', { name: /Save Core Profile/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].metadata.websiteMaxProjects).toBe(7);
  });

  it('spells out the automatic page cap rule instead of the YoE abbreviation', async () => {
    const user = userEvent.setup();
    render(<ProfileCoreEditor profile={buildProfile()} saving={false} onSave={vi.fn()} />);
    expect(screen.getByText('Auto (by years of experience)')).toBeInTheDocument();
    expect(screen.queryByText(/YoE/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
    const select = screen.getByLabelText(/Page Cap Override/i);
    expect(select).toHaveAccessibleDescription(
      /allows 2 pages with 8\+ years of full-time experience/,
    );
    expect(select).toHaveTextContent('Auto (by years of experience)');
    fireEvent.click(select);
    expect(
      screen.getByRole('option', { name: 'Auto (by years of experience)' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('describes Profile Core in plain language instead of database field names', () => {
    render(<ProfileCoreEditor profile={buildProfile()} saving={false} onSave={vi.fn()} />);
    expect(
      screen.getByText(/Your name, contact details, location, multilingual tagline and bio/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/MongoDB|i18n_strings/)).not.toBeInTheDocument();
  });

  it('switches read-only locale and shows placeholders for missing values', async () => {
    const user = userEvent.setup();
    render(
      <ProfileCoreEditor
        profile={buildProfile({
          contact: { email: 'ada@example.com', website: '', linkedin: '', github: '' },
          metadata: { profilePicturePath: '', defaultLanguage: 'en', resumeMaxPages: 2 },
        })}
        saving={false}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getAllByText('Not set').length).toBeGreaterThan(0);
    expect(screen.getByText('2 pages')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'fr' }));
    expect(screen.getByText('Région parisienne, France')).toBeInTheDocument();
    expect(screen.getByText('Ingénieure systèmes')).toBeInTheDocument();
  });
});
