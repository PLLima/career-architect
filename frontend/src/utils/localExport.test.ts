import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioApiClient } from '../api/client';
import {
  exportArtifactsLocally,
  extractPdfFilename,
  openLocalFolderViaTauri,
} from './localExport';

type MockWindow = Window & {
  __TAURI_INTERNALS__?: {
    invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
  showDirectoryPicker?: unknown;
};

describe('localExport utilities', () => {
  afterEach(() => {
    delete (window as MockWindow).__TAURI_INTERNALS__;
    delete (window as MockWindow).showDirectoryPicker;
    vi.restoreAllMocks();
  });

  it('extracts canonical PDF filenames with safe fallbacks', () => {
    expect(
      extractPdfFilename('output/resumes/en/2026-12-13_generalist_en_resume.pdf', 'EN'),
    ).toBe('2026-12-13_generalist_en_resume.pdf');
    expect(extractPdfFilename(null, 'Cover Letter')).toBe('cover-letter.pdf');
  });

  it('uses Tauri pick_local_folder + backend export-local API and returns null on cancel', async () => {
    const api = new StudioApiClient('http://127.0.0.1:8000');
    const exportSpy = vi.spyOn(api, 'exportArtifactsToFolder').mockResolvedValue({
      destination_dir: '/home/user/Resumes',
      saved_files: ['en.pdf', 'fr.pdf'],
      count: 2,
    });

    const invokeMock = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('/home/user/Resumes')
      .mockResolvedValueOnce(undefined);
    (window as MockWindow).__TAURI_INTERNALS__ = { invoke: invokeMock };

    const items = [
      { artifactId: 'art-en', filename: 'en.pdf', label: 'EN' },
      { artifactId: 'art-fr', filename: 'fr.pdf', label: 'FR' },
    ];

    // Cancelled picker returns null without calling backend
    const cancelled = await exportArtifactsLocally({
      items,
      api,
      title: 'Save PDFs',
    });
    expect(cancelled).toBeNull();
    expect(exportSpy).not.toHaveBeenCalled();

    // Confirmed picker exports batch via backend
    const exported = await exportArtifactsLocally({
      items,
      api,
      title: 'Save PDFs',
    });
    expect(exported).toEqual({
      mode: 'tauri_folder',
      destinationDir: '/home/user/Resumes',
      savedFiles: ['en.pdf', 'fr.pdf'],
      count: 2,
      labels: ['EN', 'FR'],
    });
    expect(exportSpy).toHaveBeenCalledWith({
      artifact_ids: ['art-en', 'art-fr'],
      destination_dir: '/home/user/Resumes',
    });

    // Open Folder helper invokes open_local_folder command
    expect(await openLocalFolderViaTauri('/home/user/Resumes')).toBe(true);
    expect(invokeMock).toHaveBeenLastCalledWith('open_local_folder', {
      path: '/home/user/Resumes',
    });
  });

  it('falls back to browser download links when neither Tauri nor showDirectoryPicker is present', async () => {
    const api = new StudioApiClient('http://127.0.0.1:8000');
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const result = await exportArtifactsLocally({
      items: [{ artifactId: 'art-1', filename: 'resume.pdf', label: 'Resume' }],
      api,
      title: 'Save PDF',
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      mode: 'browser_download',
      destinationDir: 'Downloads',
      savedFiles: ['resume.pdf'],
      count: 1,
      labels: ['Resume'],
    });
  });
});
