import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
} from '../../api/profileTypes';
import { ProfileCoreEditor } from './ProfileCoreEditor';
import { chooseOption } from '../../test/selectMenu';
import { keptDraftOf } from '../../hooks/useKeptDraft';
import { PROFILE_DRAFT_KEY } from '../../utils/workKeys';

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
    metadata: {
      profilePicturePath: 'https://img.example.com/ada/photo.jpg',
      defaultLanguage: 'en',
    },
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
      <ProfileCoreEditor
        profile={buildProfile({
          metadata: { profilePicturePath: 'ProfilePhoto.jpg', defaultLanguage: 'en' },
        })}
        saving={false}
        onSave={vi.fn()}
      />,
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
    setInput(/^Phone/i, '+33 7 51 11 11 11');
    setInput(/^Website/i, 'adaking.dev');
    setInput(/^LinkedIn/i, 'linkedin.com/in/ada-king');
    setInput(/^GitHub/i, 'github.com/ada-king');
    setInput(/Profile Picture Path/i, 'https://img.example.com/ada/light.jpg');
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
      phone: '+33 7 51 11 11 11',
      website: 'adaking.dev',
      linkedin: 'linkedin.com/in/ada-king',
      github: 'github.com/ada-king',
    });
    expect(payload.metadata).toMatchObject({
      profilePicturePath: 'https://img.example.com/ada/light.jpg',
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
    expect(field).toHaveValue('4');
    expect(field).toHaveAccessibleDescription(/shown now. To show more projects than this, you choose which ones to hide/);
    // A wrong number stays as it was typed, and nothing is saved in its place.
    for (const wrong of ['', '80', '0', '4.5']) {
      fireEvent.change(field, { target: { value: wrong } });
      await user.click(screen.getByRole('button', { name: /Save Core Profile/i }));
      expect(field).toHaveValue(wrong);
      expect(field).toHaveAccessibleDescription(/shown now.+Enter a whole number from 1 to 50\.$/);
    }
    expect(onSave).not.toHaveBeenCalled();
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

  describe('checks of the contact details', () => {
    async function edit(contact: Partial<ProfessionalProfile['contact']> = {}) {
      const user = userEvent.setup();
      const onSave = vi
        .fn<(payload: ProfessionalCoreUpdateRequest) => Promise<boolean>>()
        .mockResolvedValue(true);
      const profile = buildProfile();
      profile.contact = { ...profile.contact, ...contact };
      render(<ProfileCoreEditor profile={profile} saving={false} onSave={onSave} />);
      await user.click(screen.getByRole('button', { name: /Edit Profile Core/i }));
      const save = () => user.click(screen.getByRole('button', { name: /Save Core Profile/i }));
      const retype = async (label: RegExp, text: string) => {
        const field = screen.getByLabelText(label);
        await user.clear(field);
        if (text) {
          await user.type(field, text);
        }
        return field;
      };
      return { user, onSave, save, retype };
    }

    it.each([
      [/^Email/, 'ada', 'complete email address'],
      [/^Email/, '', 'Enter your email address.'],
      [/Full Name/, ' ', 'Enter your name.'],
      [/^Website/, 'my site', 'complete web address'],
      [/^LinkedIn/, 'linkedin.com/company/ada', 'link to your LinkedIn profile'],
      [/^GitHub/, 'github.com/ada/engine', 'link to your GitHub profile'],
      [/Profile Picture Path/, 'photo.jpg', 'full web address of the picture'],
      [/^Phone/, '123', 'does not exist in the chosen country'],
    ])('refuses to save a wrong value in %s', async (label, text, message) => {
      const { onSave, save, retype, user } = await edit();
      const field = await retype(label, text);
      // Nobody is corrected while still typing.
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await save();
      expect(onSave).not.toHaveBeenCalled();
      expect(field).toHaveFocus();
      expect(field).toBeInvalid();
      expect(field).toHaveAccessibleDescription(expect.stringContaining(message));
      expect(screen.getByRole('alert')).toHaveTextContent(message);

      // What was wrong before is still wrong, and a correct value ends it at once.
      await user.click(screen.getByRole('button', { name: /^Cancel$/ }));
      expect(screen.getByTestId('profile-core-readonly')).toBeInTheDocument();
    });

    it('goes to the first of several errors and shows them all', async () => {
      const { save, retype, onSave } = await edit();
      await retype(/^GitHub/, 'no link');
      const email = await retype(/^Email/, 'ada@');
      await save();
      expect(email).toHaveFocus();
      expect(screen.getAllByRole('alert')).toHaveLength(2);

      await retype(/^Email/, 'ada@example.com');
      await retype(/^GitHub/, 'github.com/ada-king/');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await save();
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0][0].contact.github).toBe('github.com/ada-king');
    });

    it('never makes an address out of a single word', async () => {
      const { retype, user } = await edit();
      const github = await retype(/^GitHub/, 'github');
      await user.tab();
      expect(github).toHaveValue('github');
      expect(github).toHaveAccessibleDescription(/Enter the link to your GitHub profile/);
    });

    it('writes pasted links the way the website and the documents use them', async () => {
      const { retype, user } = await edit();
      const linkedin = await retype(/^LinkedIn/, 'https://www.linkedin.com/in/ada/?trk=x');
      await user.tab();
      expect(linkedin).toHaveValue('linkedin.com/in/ada');
      const website = await retype(/^Website/, 'https://ada.dev');
      await user.tab();
      expect(website).toHaveValue('ada.dev');
    });

    it('takes a phone number by its country', async () => {
      const { user, onSave, save, retype } = await edit({ phone: '' });
      const country = screen.getByRole('button', { name: 'Country of the phone number: Country' });
      const phone = await retype(/^Phone/, '51999991234');
      await user.tab();
      expect(phone).toHaveAccessibleDescription('Choose the country of the phone number.');

      await user.click(country);
      const search = screen.getByRole('combobox', { name: 'Search by country or code' });
      expect(search).toHaveFocus();
      await user.type(search, 'braz');
      await user.keyboard('{Enter}');
      expect(country).toHaveAccessibleName('Country of the phone number: Brazil (+55)');
      expect(country).toHaveFocus();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      await user.click(phone);
      await user.tab();
      expect(phone).toHaveValue('(51) 99999-1234');
      await save();
      expect(onSave.mock.calls[0][0].contact.phone).toBe('+55 51 99999 1234');
    });

    it('chooses the country of a pasted number, and can go without one', async () => {
      const { user, onSave, save, retype } = await edit();
      const phone = screen.getByLabelText(/^Phone/);
      expect(phone).toHaveValue('06 00 00 00 00');
      await user.clear(phone);
      expect(phone).toHaveAttribute('placeholder', '06 12 34 56 78');
      await user.paste('+44 20 7946 0000');
      expect(
        screen.getByRole('button', { name: 'Country of the phone number: United Kingdom (+44)' }),
      ).toBeInTheDocument();
      expect(phone).toHaveValue('20 7946 0000');
      expect(screen.getByRole('status')).toHaveTextContent('Country: United Kingdom (+44)');
      await user.tab();
      expect(phone).toHaveValue('020 7946 0000');

      await retype(/^Phone/, '');
      await save();
      expect(onSave.mock.calls[0][0].contact.phone).toBe('');
    });

    it('keeps the country while a pasted number is corrected', async () => {
      const { user, onSave, save } = await edit({ phone: '' });
      const phone = screen.getByLabelText(/^Phone/);
      const country = screen.getByRole('button', { name: /^Country of the phone number/ });
      await user.click(phone);
      await user.paste('+55 06 72 43 46 11');
      expect(country).toHaveAccessibleName('Country of the phone number: Brazil (+55)');
      expect(phone).toHaveValue('06 72 43 46 11');
      await user.tab();
      expect(phone).toHaveAccessibleDescription(/does not exist in the chosen country/);

      // Every step of the correction, down to an empty field and up again.
      for (const key of [...Array<string>(14).fill('{Backspace}'), ...'51999991234']) {
        await user.type(phone, key);
        expect(country).toHaveAccessibleName('Country of the phone number: Brazil (+55)');
      }
      await user.tab();
      expect(phone).toHaveValue('(51) 99999-1234');
      await save();
      expect(onSave.mock.calls[0][0].contact.phone).toBe('+55 51 99999 1234');
    });

    it('understands a pasted 00 code, but not two zeros typed by mistake', async () => {
      const { user } = await edit({ phone: '' });
      const phone = screen.getByLabelText(/^Phone/);
      const country = screen.getByRole('button', { name: /^Country of the phone number/ });
      await user.type(phone, '0061');
      expect(country).toHaveAccessibleName('Country of the phone number: Country');
      await user.clear(phone);
      await user.paste('0033 6 12 34 56 78');
      expect(country).toHaveAccessibleName('Country of the phone number: France (+33)');
      await user.tab();
      expect(phone).toHaveValue('06 12 34 56 78');
    });

    it('allows clearing or omitting optional website, LinkedIn and GitHub links', async () => {
      const { save, retype, onSave } = await edit();
      await retype(/^Website/, '');
      await retype(/^LinkedIn/, '');
      await retype(/^GitHub/, '');
      await save();
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0][0].contact.website).toBe('');
      expect(onSave.mock.calls[0][0].contact.linkedin).toBe('');
      expect(onSave.mock.calls[0][0].contact.github).toBe('');
    });

    it('renders omitted website, LinkedIn and GitHub contact keys as Not set', () => {
      const minimal = buildProfile({
        contact: { email: 'ada@example.com' },
      });
      render(<ProfileCoreEditor profile={minimal} saving={false} onSave={vi.fn()} />);
      expect(screen.getAllByText('Not set')).toHaveLength(4);
    });

    it('keeps a stored number it cannot read, and asks to correct it', async () => {
      const { save, onSave } = await edit({ phone: '555 0100' });
      expect(screen.getByLabelText(/^Phone/)).toHaveValue('555 0100');
      await save();
      expect(onSave).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('Choose the country');
    });
  });

  it('keeps what was typed when it is left, and while the profile is loaded again', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(true);
    const editor = (profile = buildProfile()) => (
      <ProfileCoreEditor profile={profile} saving={false} onSave={onSave} />
    );
    const first = render(editor());
    await user.click(screen.getByRole('button', { name: 'Edit Profile Core' }));
    await user.type(screen.getByLabelText('Full Name *'), ' King');
    // The photo changed meanwhile: the form keeps the name, and does not bring the old photo back.
    const moved = buildProfile({
      metadata: { profilePicturePath: 'https://img.example.com/new.jpg', defaultLanguage: 'en' },
    });
    first.rerender(editor(moved));
    expect(screen.getByLabelText('Full Name *')).toHaveValue('Ada Lovelace King');
    first.unmount();

    const second = render(editor(moved));
    expect(screen.getByText(/^Your changes from last time are back/)).toHaveRole('status');
    expect(screen.getByLabelText('Full Name *')).toHaveValue('Ada Lovelace King');
    expect(screen.getByLabelText('Profile Picture Path')).toHaveValue(
      'https://img.example.com/new.jpg',
    );
    await user.click(screen.getByRole('button', { name: 'Save Core Profile' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ada Lovelace King' }));
    expect(await screen.findByTestId('profile-core-readonly')).toBeInTheDocument();
    second.unmount();

    render(editor());
    expect(screen.getByTestId('profile-core-readonly')).toBeInTheDocument();
  });

  it('keeps the form open when the changes could not be saved, and drops them on Cancel', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(false);
    render(<ProfileCoreEditor profile={buildProfile()} saving={false} onSave={onSave} />);
    await user.click(screen.getByRole('button', { name: 'Edit Profile Core' }));
    await user.type(screen.getByLabelText('Full Name *'), ' King');
    await user.click(screen.getByRole('button', { name: 'Save Core Profile' }));
    expect(screen.getByLabelText('Full Name *')).toHaveValue('Ada Lovelace King');
    expect(keptDraftOf(PROFILE_DRAFT_KEY)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(keptDraftOf(PROFILE_DRAFT_KEY)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Edit Profile Core' }));
    expect(screen.getByLabelText('Full Name *')).toHaveValue('Ada Lovelace');
  });
});
