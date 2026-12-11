import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const getPolicy = vi.fn();
const updatePolicy = vi.fn();
vi.mock('../../../src/services/sessions.service', () => ({
  SessionsService: {
    getPolicy: (...a: unknown[]) => getPolicy(...a),
    updatePolicy: (...a: unknown[]) => updatePolicy(...a),
  },
}));

import SessionPolicyCard from '../../../src/components/Profile/SessionPolicyCard';

const pick = async (label: RegExp, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
};

beforeEach(() => {
  vi.clearAllMocks();
  getPolicy.mockResolvedValue({ sessionIdleMinutes: null, sessionMaxHours: 168 });
  updatePolicy.mockImplementation(async (p) => p);
});

describe('SessionPolicyCard', () => {
  test('policy card shows current values and saves 15 / 8h', async () => {
    render(<SessionPolicyCard />);
    expect(await screen.findByRole('combobox', { name: /idle timeout/i })).toHaveTextContent('Off');
    expect(screen.getByRole('combobox', { name: /maximum session length/i })).toHaveTextContent('7 days');
    expect(screen.getByText(/People already past the new limit are signed out 15 minutes later/)).toBeInTheDocument();

    await pick(/idle timeout/i, '15 minutes');
    await pick(/maximum session length/i, '8 hours');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(updatePolicy).toHaveBeenCalledWith({ sessionIdleMinutes: 15, sessionMaxHours: 8 }),
    );
  });

  test('policy card shows the error from a 400', async () => {
    updatePolicy.mockRejectedValue({ message: 'Invalid idle timeout' });
    render(<SessionPolicyCard />);
    await screen.findByRole('combobox', { name: /idle timeout/i });
    await pick(/idle timeout/i, '30 minutes');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Invalid idle timeout')).toBeInTheDocument();
  });
});
