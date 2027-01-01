import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { JobPlaces } from './JobPlaces';

describe('JobPlaces', () => {
  it('joins formatted locations with middle dots inside isolated bidi elements', () => {
    const { container } = render(
      <JobPlaces
        places={['Paris, France', 'القاهرة، مصر', '中国，上海市']}
        describedBy="job-title"
      />,
    );
    const bdis = [...container.querySelectorAll('bdi')].map((node) => node.textContent);
    expect(bdis).toEqual(['Paris, France', 'القاهرة، مصر', '中国，上海市']);
    expect(container.textContent).toBe('Paris, France · القاهرة، مصر · 中国，上海市');
  });

  it('collapses long lists to three places and toggles the rest on request', () => {
    render(
      <JobPlaces
        places={['Paris, France', 'Lyon, France', 'Berlin, Germany', 'Madrid, Spain']}
        describedBy="job-title"
      />,
    );
    expect(screen.queryByText('Madrid, Spain')).not.toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: '1 more place' });
    fireEvent.click(toggle);
    expect(screen.getByText('Madrid, Spain')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fewer places' })).toBeInTheDocument();
  });

  it('renders nothing when there are no places', () => {
    const { container } = render(<JobPlaces places={[]} describedBy="job-title" />);
    expect(container.textContent).toBe('');
  });
});
