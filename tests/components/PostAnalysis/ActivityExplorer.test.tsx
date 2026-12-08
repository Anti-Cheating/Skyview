import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';

// jsdom has no IntersectionObserver — the infinite-scroll sentinel needs it.
class MockIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

// Stub the heavy Monitoring feed components — ActivityExplorer only wires
// data into them; their internals are exercised elsewhere.
vi.mock('../../../src/components/Monitoring/PulseAlertBanner', () => ({ default: () => <div /> }));
vi.mock('../../../src/components/Monitoring/AnalyticsPanel', () => ({
  WindowCard: () => <div />,
  TranscriptFeed: () => <div />,
  ImageAnalysisCard: () => <div />,
  ScreenshotLightbox: () => <div />,
}));

const get = vi.fn();
vi.mock('../../../src/services/api.service', () => ({
  ApiService: { get: (...a: unknown[]) => get(...a) },
}));

import ActivityExplorer from '../../../src/components/PostAnalysis/ActivityExplorer';

// These pages contain components that call useLocation()/useSearchParams(),
// so they need a router in the tree. A MemoryRouter is the lightest way to
// provide one without mocking react-router-dom wholesale — which would then
// have to be kept in step with every hook the tree happens to use.
const renderWithRouter: typeof render = ((ui, options) =>
  render(<MemoryRouter>{ui}</MemoryRouter>, options)) as typeof render;


beforeEach(() => {
  get.mockResolvedValue({ data: { results: [], total: 0 } });
});

describe('ActivityExplorer', () => {
  test('renders the four monitoring tabs', () => {
    renderWithRouter(<ActivityExplorer sessionId="s1" participantId="pt1" />);
    expect(screen.getByText('Alerts')).toBeInTheDocument();
    expect(screen.getByText('Risk Timeline')).toBeInTheDocument();
    expect(screen.getByText('Image Analysis')).toBeInTheDocument();
    expect(screen.getByText('Transcript')).toBeInTheDocument();
  });

  test('shows an empty state for the default feed and switches tabs', async () => {
    renderWithRouter(<ActivityExplorer sessionId="s1" participantId="pt1" />);
    expect(await screen.findByText('No alerts recorded for this interview.')).toBeInTheDocument();

    await userEvent.click(screen.getByText('Risk Timeline'));
    expect(await screen.findByText('No risk windows recorded for this interview.')).toBeInTheDocument();
  });
});
