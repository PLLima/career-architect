import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StudioApiClient } from '../../api/client';
import type {
  IntakeCommitResponse,
  IntakeDraftResponse,
  ProfessionalProfile,
  ProfileSectionCounts,
} from '../../api/profileTypes';
import type { HealthResponse } from '../../api/types';
import { MultimodalIntakeView } from './MultimodalIntakeView';

const BASE_PROFILE: ProfessionalProfile = {
  _id: 'prof-1',
  name: 'Pedro Lima',
  contact: {
    email: 'pedro@example.com',
    phone: '+33 6 00 00 00 00',
    website: 'pllima.com',
    linkedin: 'linkedin.com/in/pedro',
    github: 'github.com/PLLima',
  },
  location: { en: 'Paris, France' },
  metadata: { profilePicturePath: '', defaultLanguage: 'en' },
  i18n_strings: { tagline: { en: 'Engineer' }, about: { en: 'Bio' } },
  focusAreas: [],
  skills: [
    {
      _id: 'skill-py',
      category: 'hard_skill',
      subCategory: 'Languages',
      name: { en: 'Python', fr: 'Python', 'pt-br': 'Python' },
      proficiencyLevel: 5,
      metadata: { displayOrder: 1 },
    },
  ],
  languages: [],
  experiences: [],
  education: [],
  projects: [],
  volunteering: [],
  achievements: [],
  interests: [],
};

const BASE_COUNTS: ProfileSectionCounts = {
  focusAreas: 0,
  skills: 2,
  languages: 0,
  experiences: 0,
  education: 0,
  projects: 1,
  volunteering: 0,
  achievements: 0,
  interests: 0,
  resumes: 0,
  coverLetters: 0,
};

const SAMPLE_DRAFT: IntakeDraftResponse = {
  section: 'projects',
  item: {
    url: 'https://github.com/PLLima/orderbook',
    timeline: { startDate: '2026-05', endDate: null },
    metadata: { showOnWebsite: true, priorityScore: 90 },
    name: {
      en: 'Order Book Simulator',
      fr: 'Simulateur de carnet d’ordres',
      'pt-br': 'Simulador de Livro de Ofertas',
    },
    briefDescription: {
      en: 'Engineered in *C++* and *Python*.',
      fr: 'Développé en *C++* et *Python*.',
      'pt-br': 'Desenvolvi em *C++* e *Python*.',
    },
    detailedDescription: {
      en: ['Processed *120k ticks/sec*.'],
      fr: ['Traitement de *120k ticks/s*.'],
      'pt-br': ['Processei *120k ticks/s*.'],
    },
    techStackRefs: ['skill-py'],
  },
  matched_skill_ids: ['skill-py'],
  suggested_new_skills: [
    {
      category: 'hard_skill',
      subCategory: 'Languages',
      name: { en: 'Rust', fr: 'Rust', 'pt-br': 'Rust' },
      proficiencyLevel: 4,
    },
    {
      category: 'hard_skill',
      subCategory: 'Tools & Environments',
      name: { en: 'ZeroMQ', fr: 'ZeroMQ', 'pt-br': 'ZeroMQ' },
      proficiencyLevel: 3,
    },
  ],
  rationale: 'Detected quantitative C++/Python project.',
  provider_used: 'gemini',
  model_used: 'gemini-4-hydrogen',
  extracted_attachments_count: 0,
};

const SAMPLE_HEALTH: HealthResponse = {
  status: 'ok',
  pdflatex_available: true,
  cloudinary_configured: true,
  github_deploy_configured: false,
  reasoner_model: 'gemini-4-hydrogen',
  coder_model: 'gemini-4-hydrogen',
  reasoner_think: true,
  coder_think: false,
  ollama_model: 'qwen3.5:4b',
  ollama_coder_model: 'qwen2.5-coder:7b',
  ollama_num_ctx: 8192,
  gemini_configured: true,
  gemini_model: 'gemini-4-hydrogen',
  gemini_free_configured: true,
  gemini_free_model: 'gemini-3.5-flash-lite',
};

describe('MultimodalIntakeView', () => {
  it('drafts an entry, lets user toggle skills and edit locales, commits to DB, and offers baseline rebuild', async () => {
    const commitResp: IntakeCommitResponse = {
      section: 'projects',
      item_id: 'proj-99',
      item: SAMPLE_DRAFT.item,
      created_skill_ids: ['skill-rust'],
      profile: BASE_PROFILE,
      counts: BASE_COUNTS,
    };
    const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
    const commitCareerIntake = vi.fn().mockResolvedValue(commitResp);
    const onProfileSynced = vi.fn();
    const onRequestBaselineRebuild = vi.fn();
    const onOpenDatabase = vi.fn();
    const api = {
      draftCareerIntake,
      commitCareerIntake,
    } as unknown as StudioApiClient;

    render(
      <MultimodalIntakeView
        api={api}
        profile={BASE_PROFILE}
        provider="gemini"
        health={SAMPLE_HEALTH}
        onProviderChange={vi.fn()}
        onProfileSynced={onProfileSynced}
        onRequestBaselineRebuild={onRequestBaselineRebuild}
        onOpenDatabase={onOpenDatabase}
      />,
    );

    const textarea = screen.getByLabelText(/Career Update Notes/i);
    fireEvent.change(textarea, {
      target: { value: 'Built an Order Book Simulator in C++ and Python.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));

    await waitFor(() =>
      expect(screen.getByTestId('intake-draft-review')).toBeInTheDocument(),
    );
    expect(draftCareerIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: 'Built an Order Book Simulator in C++ and Python.',
        provider: 'gemini',
      }),
    );

    // Switch locale tab to FR and inspect localized title
    fireEvent.click(screen.getByRole('tab', { name: 'fr' }));
    const titleInput = screen.getByLabelText(/Title \/ Primary Heading/i);
    expect(titleInput).toHaveValue('Simulateur de carnet d’ordres');
    fireEvent.change(titleInput, {
      target: { value: 'Simulateur Haute Fréquence' },
    });

    // Uncheck the second suggested skill ("ZeroMQ"), keeping only "Rust"
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    fireEvent.click(checkboxes[1]);

    // Toggle Raw JSON view on and verify valid JSON editing
    fireEvent.click(screen.getByRole('button', { name: /Raw JSON/i }));
    expect(screen.getByLabelText(/Full MongoDB Item JSON/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Commit to Career Database/i }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('intake-commit-banner')).toBeInTheDocument(),
    );
    expect(commitCareerIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        section: 'projects',
        new_skills: [SAMPLE_DRAFT.suggested_new_skills[0]],
      }),
    );
    expect(onProfileSynced).toHaveBeenCalledWith(BASE_PROFILE, BASE_COUNTS);

    fireEvent.click(
      screen.getByRole('button', { name: /Recreate Generalist Resume/i }),
    );
    expect(onRequestBaselineRebuild).toHaveBeenCalledWith(
      'generalist_online_resume',
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Recreate Master CV/i }),
    );
    expect(onRequestBaselineRebuild).toHaveBeenCalledWith('master_cv');
  });

  it('shows ErrorAlertBanner with Free Tier and Local retry when Cloud Gemini returns 429', async () => {
    const draftCareerIntake = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('429 RESOURCE_EXHAUSTED: spending cap exceeded'),
      )
      .mockResolvedValueOnce({
        ...SAMPLE_DRAFT,
        model_used: 'gemini-3.5-flash-lite',
      });
    const api = { draftCareerIntake } as unknown as StudioApiClient;

    render(
      <MultimodalIntakeView
        api={api}
        profile={BASE_PROFILE}
        provider="gemini"
        health={SAMPLE_HEALTH}
        onProviderChange={vi.fn()}
        onProfileSynced={vi.fn()}
        onRequestBaselineRebuild={vi.fn()}
        onOpenDatabase={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Career Update Notes/i), {
      target: { value: 'Won Paris hackathon.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));

    await waitFor(() =>
      expect(screen.getByTestId('error-alert-banner')).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Retry with Gemini Free Tier/i }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('intake-draft-review')).toBeInTheDocument(),
    );
    expect(draftCareerIntake).toHaveBeenLastCalledWith(
      expect.objectContaining({
        provider: 'gemini',
        gemini_tier: 'free',
      }),
    );
  });
});
