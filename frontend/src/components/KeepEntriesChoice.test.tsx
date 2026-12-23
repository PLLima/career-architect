import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { EarlierResume, LanguageCode } from '../api/types';
import type { EarlierResumeState } from '../hooks/useEarlierResume';
import { keepsEntries } from '../utils/earlierResume';
import type { StudioFormState } from '../utils/formValidation';
import { INITIAL_FORM } from '../utils/studioRequests';
import { KeepEntriesChoice } from './KeepEntriesChoice';

const RESUME: EarlierResume = {
  saved_at: '2026-12-23T12:00:00+00:00',
  entries: [
    { section: 'projects', title: 'UK Energy Forecasting' },
    { section: 'projects', title: 'Chess Engine' },
    { section: 'experiences', title: 'Acme Systems' },
  ],
  removed: [],
  added: [],
  summary_languages: ['en', 'fr', 'pt-br'],
  summary_kept: true,
};

const onChange = vi.fn();

function Form({
  resume = RESUME,
  status = 'ready',
  languages = ['en', 'fr'],
}: {
  resume?: EarlierResume | null;
  status?: EarlierResumeState['status'];
  languages?: LanguageCode[];
}) {
  const [form, setForm] = useState<StudioFormState>({ ...INITIAL_FORM, workflowMode: 'baseline' });
  return (
    <KeepEntriesChoice
      earlier={{ status, resume }}
      languages={languages}
      keep={keepsEntries(form, resume)}
      disabled={false}
      onChange={(keepEntries) => {
        onChange(keepEntries);
        setForm({ ...form, keepEntries });
      }}
    />
  );
}

const keep = () => screen.getByRole('radio', { name: 'Keep the same entries' });
const chooseAgain = () => screen.getByRole('radio', { name: 'Let AI choose again' });

describe('KeepEntriesChoice', () => {
  it('keeps the entries by default while none came or went, and names them', () => {
    render(<Form />);

    expect(screen.getByRole('group', { name: 'Entries' })).toBeInTheDocument();
    expect(keep()).toBeChecked();
    expect(keep()).toHaveAccessibleDescription(/saved on December 23, 2026/);
    expect(screen.getByText('3 entries kept')).toBeInTheDocument();
    expect(screen.getByText(/UK Energy Forecasting • Chess Engine/)).toHaveTextContent('Projects:');
    expect(screen.getByText('The professional summary stays as it is.')).toBeInTheDocument();
    expect(screen.queryByText(/since then/)).not.toBeInTheDocument();

    fireEvent.click(chooseAgain());

    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(chooseAgain()).toBeChecked();
    expect(screen.queryByText('3 entries kept')).not.toBeInTheDocument();
  });

  it('lets AI choose by default once entries came or went, and says what keeping means', () => {
    render(
      <Form
        resume={{
          ...RESUME,
          added: [{ section: 'projects', title: 'Drone Swarm' }],
          removed: ['Old Internship'],
        }}
      />,
    );

    expect(chooseAgain()).toBeChecked();
    expect(screen.getByText('Added since then: Drone Swarm')).toBeInTheDocument();
    expect(screen.getByText('Deleted since then: Old Internship')).toBeInTheDocument();

    fireEvent.click(keep());

    expect(keep()).toBeChecked();
    expect(screen.getByText('Added since then, and left out: Drone Swarm')).toBeInTheDocument();
    expect(
      screen.getByText('Deleted since then, and not replaced: Old Internship'),
    ).toBeInTheDocument();
  });

  it('says what happens to the professional summary', () => {
    const { rerender } = render(
      <Form resume={{ ...RESUME, summary_languages: ['en'] }} languages={['en', 'fr', 'pt-br']} />,
    );
    expect(screen.getByText(/AI translates it into FR and PT-BR\./)).toBeInTheDocument();

    rerender(<Form resume={{ ...RESUME, summary_kept: false }} />);
    expect(screen.getByText(/AI updates the professional summary/)).toBeInTheDocument();
  });

  it('offers nothing without an earlier resume, and says when it cannot be read', () => {
    const { container, rerender } = render(<Form resume={null} />);
    expect(container).toBeEmptyDOMElement();

    rerender(<Form resume={null} status="loading" />);
    expect(screen.getByText('Looking for the last resume saved…')).toBeInTheDocument();

    rerender(<Form resume={null} status="failed" />);
    expect(screen.getByText(/so AI will choose the entries/)).toBeInTheDocument();
  });

  it('leaves the date out when it is unknown', () => {
    render(<Form resume={{ ...RESUME, saved_at: '' }} />);
    expect(keep()).toHaveAccessibleDescription(/^Those of the last resume saved/);
  });
});
