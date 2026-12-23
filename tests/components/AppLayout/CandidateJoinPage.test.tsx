import { describe, test, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// ── Mocks ────────────────────────────────────────────────────────────
const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useParams: () => ({ id: 'round-1' }),
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: '/', search: '', hash: '', state: null, key: 'test' }),
}));

const getById = vi.fn();
vi.mock('../../../src/services/interview.service', () => ({
  InterviewService: { getById: (...a: unknown[]) => getById(...a) },
}));

const consentText = vi.fn();
const consentGrant = vi.fn();
const consentDecline = vi.fn();
const consentRevoke = vi.fn();
vi.mock('../../../src/services/consent.service', () => ({
  ConsentService: {
    text: (...a: unknown[]) => consentText(...a),
    grant: (...a: unknown[]) => consentGrant(...a),
    decline: (...a: unknown[]) => consentDecline(...a),
    revoke: (...a: unknown[]) => consentRevoke(...a),
  },
}));

// useHelper is swapped per test via this mutable object.
let helperState: Record<string, unknown>;
vi.mock('../../../src/hooks/useHelper', () => ({ useHelper: () => helperState }));

vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'cand-1', role: 'Candidate' } }),
}));

const getHelperToken = vi.fn();
const verifyHelperIdentity = vi.fn();
vi.mock('../../../src/services/helperBridge', () => ({
  getHelperToken: (...a: unknown[]) => getHelperToken(...a),
  verifyHelperIdentity: (...a: unknown[]) => verifyHelperIdentity(...a),
  notifyMeetingJoined: vi.fn(),
  requestHelperPermission: vi.fn().mockResolvedValue(true),
  openSettingsPane: vi.fn(),
  detectHelperPlatform: () => 'mac',
  getHelperDownloadUrl: () => 'https://downloads.trueyy.com/helper.dmg',
}));

import { TOKENS } from '../../../src/theme';
import CandidateJoinPage from '../../../src/components/AppLayout/CandidateJoinPage';

const interview = {
  id: 'round-1', title: 'Frontend Engineer', status: 'ACTIVE',
  company: { name: 'Demo Corp', logo_url: null },
  provider_metadata: { join_url: 'https://meet.google.com/x' },
  interview_session_participants: [{ id: 'p1', candidate_id: 'cand-1' }],
};

function setHelper(over: Record<string, unknown> = {}) {
  helperState = {
    installed: false, checking: false, status: null,
    join: vi.fn().mockResolvedValue({ ok: true }),
    leave: vi.fn(), refresh: vi.fn(), health: null,
    ...over,
  };
}

function consentResponse(consented: boolean) {
  return { success: true, data: { version: '1.0', body: 'terms', consented, consent_id: consented ? 'c1' : null } };
}

beforeEach(() => {
  vi.clearAllMocks();
  setHelper();
  getHelperToken.mockResolvedValue('helper-token');
  verifyHelperIdentity.mockResolvedValue('ok');
  getById.mockResolvedValue({ success: true, data: interview });
  // The auto-bind effect reads the access token from localStorage.
  localStorage.setItem('access_token', 'test-token');
});

describe('CandidateJoinPage — consent gate + stepper', () => {
  test('shows the consent step first, blocking the setup flow', async () => {
    consentText.mockResolvedValue(consentResponse(false));
    setHelper({ installed: true, status: { screen_recording_ok: true, microphone_ok: true, keyboard_ok: true } });
    render(<CandidateJoinPage />);

    // Consent card renders; the stepper's Consent step is present.
    expect(await screen.findByText('Review & agree to monitoring')).toBeInTheDocument();
    expect(screen.getByText('Consent')).toBeInTheDocument();
    // Even though the helper is installed + permissions granted, the setup
    // steps must NOT render until consent is given.
    expect(screen.queryByText('Grant permissions')).not.toBeInTheDocument();
    expect(screen.queryByText(/open meeting/i)).not.toBeInTheDocument();
  });

  test('agreeing records consent and advances past the consent card', async () => {
    consentText.mockResolvedValue(consentResponse(false));
    consentGrant.mockResolvedValue({ success: true });
    // Helper not installed → after consent, lands on the Install step.
    setHelper({ installed: false });
    render(<CandidateJoinPage />);

    await userEvent.click(await screen.findByRole('button', { name: /agree & continue/i }));

    expect(consentGrant).toHaveBeenCalledWith('round-1', '1.0');
    await waitFor(() => expect(screen.queryByText('Review & agree to monitoring')).not.toBeInTheDocument());
    expect(await screen.findByText('Install Trueyy Helper')).toBeInTheDocument();
  });

  test('moving to Install focuses its heading and announces the step', async () => {
    consentText.mockResolvedValue(consentResponse(false));
    consentGrant.mockResolvedValue({ success: true });
    setHelper({ installed: false });
    render(<CandidateJoinPage />);

    // No focus theft on first load.
    const consentHeading = await screen.findByRole('heading', { name: 'Review & agree to monitoring' });
    expect(document.activeElement).not.toBe(consentHeading);
    expect(screen.getByRole('status')).toHaveTextContent('Step 1 of 4: Consent');

    await userEvent.click(await screen.findByRole('button', { name: /agree & continue/i }));

    const heading = await screen.findByRole('heading', { name: 'Install Trueyy Helper' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByRole('status')).toHaveTextContent('Step 2 of 4: Install');
  });

  test('returning candidate landing on a later step does not move focus', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    setHelper({ installed: true, status: { screen_recording_ok: false, microphone_ok: false, keyboard_ok: false } });
    render(<CandidateJoinPage />);
    const heading = await screen.findByRole('heading', { name: 'Grant permissions' });
    expect(heading).not.toHaveFocus();
    expect(screen.getByText('Step 3 of 4: Permissions')).toHaveAttribute('role', 'status');
  });

  test('declining shows the declined recovery card', async () => {
    consentText.mockResolvedValue(consentResponse(false));
    consentDecline.mockResolvedValue({ success: true });
    render(<CandidateJoinPage />);

    await userEvent.click(await screen.findByRole('button', { name: /decline/i }));

    expect(consentDecline).toHaveBeenCalledWith('round-1');
    expect(await screen.findByText('Monitoring declined')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /i changed my mind/i })).toBeInTheDocument();
  });

  test('declining moves focus to the declined heading; changing your mind returns to consent', async () => {
    consentText.mockResolvedValue(consentResponse(false));
    consentDecline.mockResolvedValue({ success: true });
    render(<CandidateJoinPage />);

    await userEvent.click(await screen.findByRole('button', { name: /decline/i }));
    const declined = await screen.findByRole('heading', { name: 'Monitoring declined', level: 2 });
    await waitFor(() => expect(declined).toHaveFocus());

    await userEvent.click(screen.getByRole('button', { name: /i changed my mind/i }));
    const consentHeading = await screen.findByRole('heading', { name: 'Review & agree to monitoring' });
    await waitFor(() => expect(consentHeading).toHaveFocus());
  });

  test('with consent already given + helper missing → Install step', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    setHelper({ installed: false });
    render(<CandidateJoinPage />);
    expect(await screen.findByText('Install Trueyy Helper')).toBeInTheDocument();
  });

  test('consent given + helper installed + permissions missing → Permissions step', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    setHelper({ installed: true, status: { screen_recording_ok: false, microphone_ok: false, keyboard_ok: false } });
    render(<CandidateJoinPage />);
    expect(await screen.findByText('Grant permissions')).toBeInTheDocument();
    expect(screen.getByText('Screen Recording')).toBeInTheDocument();
    expect(screen.getByText('Microphone')).toBeInTheDocument();
  });

  test('everything ready → Join step, with the withdraw link', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    setHelper({ installed: true, status: { screen_recording_ok: true, microphone_ok: true, keyboard_ok: true } });
    render(<CandidateJoinPage />);
    expect(await screen.findByRole('button', { name: /open meeting/i })).toBeInTheDocument();
    // Withdraw stays available while monitoring is active.
    expect(screen.getByRole('button', { name: /withdraw monitoring consent/i })).toBeInTheDocument();
  });

  test('the "meeting opened" status uses AA-contrast success text', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    setHelper({ installed: true, status: { screen_recording_ok: true, microphone_ok: true, keyboard_ok: true } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<CandidateJoinPage />);
    await userEvent.click(await screen.findByRole('button', { name: /open meeting/i }));
    expect(await screen.findByText(/meeting opened — keep this tab open/i)).toHaveStyle({ color: TOKENS.successText });
    open.mockRestore();
  });

  test('a transient null Helper status on the Join step keeps the step and focus', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    const granted = { screen_recording_ok: true, microphone_ok: true, keyboard_ok: true };
    setHelper({ installed: true, status: granted });
    const { rerender } = render(<CandidateJoinPage />);

    const openBtn = await screen.findByRole('button', { name: /open meeting/i });
    openBtn.focus();
    expect(screen.getByText('Step 4 of 4: Join')).toBeInTheDocument();

    // One failed /status poll (e.g. daemon restarting after self-update).
    setHelper({ installed: true, status: null });
    rerender(<CandidateJoinPage />);
    expect(screen.queryByText('Grant permissions')).not.toBeInTheDocument();
    expect(screen.queryByText(/Step 3 of 4/)).not.toBeInTheDocument();
    expect(openBtn).toHaveFocus();

    // Status comes back.
    setHelper({ installed: true, status: granted });
    rerender(<CandidateJoinPage />);
    expect(screen.getByText('Step 4 of 4: Join')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open meeting/i })).toHaveFocus();
  });

  describe('Helper stops responding after joining', () => {
    const bound = { session_id: 'round-1', screen_recording_ok: true, microphone_ok: true, keyboard_ok: true };

    test('stops claiming monitoring is active, moves focus, and keeps withdraw available', async () => {
      consentText.mockResolvedValue(consentResponse(true));
      setHelper({ installed: true, status: bound });
      const { rerender } = render(<CandidateJoinPage />);
      expect(await screen.findByText(/monitoring is active/i)).toBeInTheDocument();

      setHelper({ installed: true, status: null, unresponsive: true });
      rerender(<CandidateJoinPage />);
      const heading = await screen.findByRole('heading', { name: 'Trueyy Helper isn’t responding' });
      await waitFor(() => expect(heading).toHaveFocus());
      expect(screen.queryByText(/monitoring is active|monitoring runs in the background/i)).not.toBeInTheDocument();
      expect(screen.getByText('Step 2 of 4: Install')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /withdraw monitoring consent/i })).toBeInTheDocument();

      setHelper({ installed: true, status: bound, unresponsive: false });
      rerender(<CandidateJoinPage />);
      expect(await screen.findByText(/monitoring is active/i)).toBeInTheDocument();
    });

    test('does not re-join while unreachable, then re-joins once the Helper is back without a session', async () => {
      consentText.mockResolvedValue(consentResponse(true));
      const join = vi.fn().mockResolvedValue({ ok: false, error: 'Failed to fetch' });
      setHelper({ installed: true, status: bound, join });
      const { rerender } = render(<CandidateJoinPage />);
      await screen.findByRole('button', { name: /open meeting/i });

      setHelper({ installed: true, status: null, join });
      rerender(<CandidateJoinPage />);
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(join).not.toHaveBeenCalled();
      expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();

      join.mockResolvedValue({ ok: true });
      setHelper({ installed: true, status: { ...bound, session_id: null }, join });
      rerender(<CandidateJoinPage />);
      await waitFor(() => expect(join).toHaveBeenCalledTimes(1));
      expect(join).toHaveBeenCalledWith(expect.objectContaining({ session_id: 'round-1', token: 'helper-token' }));
    });
  });

  test('the step announcement stays empty until the first Helper check resolves', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    setHelper({ installed: false, checking: true });
    const { rerender } = render(<CandidateJoinPage />);
    await screen.findByText('Install Trueyy Helper');
    const live = screen.getAllByRole('status').find((el) => el.textContent === '' || /Step/.test(el.textContent ?? ''));
    expect(live).toBeDefined();
    expect(live!).toHaveTextContent(/^$/);

    setHelper({ installed: true, checking: false, status: { screen_recording_ok: true, microphone_ok: true, keyboard_ok: true } });
    rerender(<CandidateJoinPage />);
    expect(await screen.findByText('Step 4 of 4: Join')).toBeInTheDocument();
  });

  test('withdrawing on the Join step opens the confirm dialog then revokes', async () => {
    consentText.mockResolvedValue(consentResponse(true));
    consentRevoke.mockResolvedValue({ success: true });
    setHelper({ installed: true, status: { screen_recording_ok: true, microphone_ok: true, keyboard_ok: true } });
    render(<CandidateJoinPage />);

    await userEvent.click(await screen.findByRole('button', { name: /withdraw monitoring consent/i }));
    // Confirm dialog.
    expect(await screen.findByText('Withdraw monitoring consent?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^withdraw consent$/i }));

    expect(consentRevoke).toHaveBeenCalledWith('round-1');
    const stopped = await screen.findByRole('heading', { name: 'Monitoring stopped', level: 2 });
    // Focus lands on the outcome heading, not the removed withdraw button.
    await waitFor(() => expect(stopped).toHaveFocus());
  });
});
