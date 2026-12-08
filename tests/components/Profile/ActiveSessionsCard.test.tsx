import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const listMine = vi.fn();
const endMine = vi.fn();
const endOthers = vi.fn();
vi.mock('../../../src/services/sessions.service', () => ({
  SessionsService: {
    listMine: (...a: unknown[]) => listMine(...a),
    endMine: (...a: unknown[]) => endMine(...a),
    endOthers: (...a: unknown[]) => endOthers(...a),
  },
}));

import ActiveSessionsCard from '../../../src/components/Profile/ActiveSessionsCard';

const mk = (over: Record<string, unknown>) => ({
  id: 's1',
  device: 'Chrome on macOS',
  browser: 'Chrome',
  os: 'macOS',
  location: 'Pune, India',
  ipAddress: '1.2.3.4',
  client: 'web',
  createdAt: new Date().toISOString(),
  lastActiveAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  current: false,
  ...over,
});

const current = mk({ id: 'cur', device: 'Safari on iPhone', current: true });
const other = mk({ id: 'o1', device: 'Firefox on Windows', location: null });

beforeEach(() => {
  vi.clearAllMocks();
  listMine.mockResolvedValue([current, other]);
  endMine.mockResolvedValue(undefined);
  endOthers.mockResolvedValue(1);
});

describe('ActiveSessionsCard', () => {
  test('lists sessions; current shows "This device" and no Sign out', async () => {
    render(<ActiveSessionsCard />);
    expect(await screen.findByText('Firefox on Windows')).toBeInTheDocument();
    expect(screen.getByText('This device')).toBeInTheDocument();
    expect(screen.getByText('Unknown location')).toBeInTheDocument();
    expect(screen.getAllByText('5 minutes ago')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Sign out Safari on iPhone' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out Firefox on Windows' })).toBeInTheDocument();
  });

  test('Sign out calls endMine and removes the row', async () => {
    render(<ActiveSessionsCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out Firefox on Windows' }));
    await waitFor(() => expect(endMine).toHaveBeenCalledWith('o1'));
    await waitFor(() => expect(screen.queryByText('Firefox on Windows')).not.toBeInTheDocument());
  });

  test('"Sign out of all other sessions" calls endOthers and leaves only the current one', async () => {
    render(<ActiveSessionsCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign out of all other sessions' }));
    await waitFor(() => expect(endOthers).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Firefox on Windows')).not.toBeInTheDocument());
    expect(screen.getByText('Safari on iPhone')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out of all other sessions' })).not.toBeInTheDocument();
  });

  test('hides "all other sessions" when only the current one exists', async () => {
    listMine.mockResolvedValue([current]);
    render(<ActiveSessionsCard />);
    expect(await screen.findByText('Safari on iPhone')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out of all other sessions' })).not.toBeInTheDocument();
  });

  test('shows an error when loading fails', async () => {
    listMine.mockRejectedValue({ message: 'boom' });
    render(<ActiveSessionsCard />);
    expect(await screen.findByText('boom')).toBeInTheDocument();
  });

  // axe: no violations — skipped: tests/a11y.ts arrives with PR #17, not merged yet.
});
