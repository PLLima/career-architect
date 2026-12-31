import { vi } from 'vitest';
import { StudioApiClient } from '../api/client';
import type { ProfessionalProfile } from '../api/profileTypes';
import type { EarlierResume, HealthResponse } from '../api/types';

const SMALL_PROFILE: ProfessionalProfile = {
  _id: 'prof-1',
  name: 'Ada Lovelace',
  contact: {
    email: 'ada@example.com',
    phone: '+33 6 00 00 00 00',
    website: 'https://ada.dev',
    linkedin: 'https://linkedin.com/in/ada',
    github: 'https://github.com/ada',
  },
  location: { en: 'Paris Area, France' },
  metadata: { profilePicturePath: 'ProfilePhoto.jpg', defaultLanguage: 'en' },
  i18n_strings: {
    tagline: { en: 'Systems & ML Engineer' },
    about: { en: 'Building reliable software.' },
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
};

const NO_EARLIER_RESUME: EarlierResume = {
  saved_at: '',
  entries: [],
  removed: [],
  added: [],
  summary_languages: [],
  summary_kept: false,
};

/** A client whose health check, profile and clarification check answer at once. */
export function createMockApi(
  overrides?: Partial<HealthResponse>,
  profile: ProfessionalProfile = SMALL_PROFILE,
): StudioApiClient {
  const api = new StudioApiClient('http://127.0.0.1:8000');
  const health: HealthResponse = {
    status: 'ok',
    probed: true,
    active_provider: 'gemini',
    gemini_configured: true,
    gemini_model: 'gemini-helium',
    ollama_model: 'qwen3.5:4b',
    ollama_num_threads: 4,
    tesseract_available: true,
    reasoner_model: 'gemini-helium',
    coder_model: 'gemini-helium',
    reasoner_think: true,
    coder_think: false,
    ollama_num_ctx: 4096,
    pdflatex_available: true,
    cloudinary_configured: true,
    github_deploy_configured: true,
    components: [
      { id: 'mongodb', name: 'MongoDB', status: 'ok', detail: 'Connected.', required: true },
      { id: 'gemini', name: 'Gemini API', status: 'ok', detail: 'Verified.', required: false },
      { id: 'ollama', name: 'Local Ollama', status: 'ok', detail: 'Running.', required: false },
      { id: 'pdflatex', name: 'pdflatex', status: 'ok', detail: 'Found.', required: true },
      { id: 'tesseract', name: 'Tesseract OCR', status: 'ok', detail: 'Found.', required: false },
      { id: 'cloudinary', name: 'Cloudinary', status: 'ok', detail: 'Connected.', required: false },
      { id: 'github_deploy', name: 'pllima.com Auto-Deploy', status: 'ok', detail: 'Verified.', required: false },
    ],
    ...overrides,
  };
  vi.spyOn(api, 'fetchHealth').mockResolvedValue(health);
  vi.spyOn(api, 'fetchOverview').mockResolvedValue({ your_turn: 0, waiting: 0, last_look_at: '' });
  vi.spyOn(api, 'fetchEarlierResume').mockResolvedValue(NO_EARLIER_RESUME);
  vi.spyOn(api, 'fetchStartingResumes').mockResolvedValue({ resumes: [] });
  vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
  vi.spyOn(api, 'fetchProfile').mockResolvedValue({
    profile,
    counts: {
      focusAreas: 4,
      skills: 51,
      languages: 3,
      experiences: 7,
      education: 6,
      projects: 15,
      volunteering: 2,
      achievements: 7,
      interests: 3,
      resumes: 8,
      coverLetters: 4,
      applications: 0,
    },
  });
  return api;
}
