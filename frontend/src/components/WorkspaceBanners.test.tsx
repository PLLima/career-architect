import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WorkspaceBanners } from './WorkspaceBanners';

const ignore = () => undefined;
const PROBLEM = 'GitHub returned HTTP 503 for the repository of the website.';

/** The notice after a resume for the website was published, alone or with others. */
function renderSaved(asBatch: boolean, triggered: boolean, problem?: string) {
  render(
    <WorkspaceBanners
      activeSlot="baseline:en"
      batchSaveSummary={
        asBatch
          ? {
              items: (['baseline:en', 'baseline:fr'] as const).map((slotKey) => ({
                slotKey,
                label: slotKey.slice(-2).toUpperCase(),
                uploadedToCloudinary: true,
              })),
              deployTriggered: triggered,
              deployProblem: problem,
            }
          : null
      }
      singleSaveResult={{
        record_id: '1',
        pdf_url: 'https://example.com/resume.pdf',
        uploaded_to_cloudinary: true,
        portfolio_deploy_triggered: triggered,
        portfolio_deploy_problem: problem,
      }}
      localExportSummary={null}
      onDismissLocalExport={ignore}
      onOpenSavedDocuments={ignore}
      onOpenApplication={ignore}
    />,
  );
  return screen.getByRole('status');
}

describe('WorkspaceBanners', () => {
  it.each([true, false])('says that the website update started (batch: %s)', (asBatch) => {
    const notice = renderSaved(asBatch, true);
    expect(notice).toHaveTextContent('Website update started');
    expect(notice).not.toHaveTextContent('The website was not updated.');
  });

  it.each([true, false])('says why the website was not updated (batch: %s)', (asBatch) => {
    const notice = renderSaved(asBatch, false, PROBLEM);
    expect(notice).toHaveTextContent(`The website was not updated. ${PROBLEM}`);
    expect(notice).not.toHaveTextContent('Website update started');
  });
});
