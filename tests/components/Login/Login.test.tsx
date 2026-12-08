import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: '/login' }),
  Link: ({ to, children, ...rest }: any) => (
    <a href={typeof to === 'string' ? to : '#'} {...rest}>{children}</a>
  ),
}));

const login = vi.fn();
const loginWithPasskey = vi.fn();
const completeMfaWithPasskey = vi.fn();
vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ login, loginWithPasskey, completeMfaWithPasskey, googleLogin: vi.fn() }),
}));

// Passkey plumbing. The browser ceremony is faked so a pending request can be
// cancelled the way the library does it: a new ceremony, or cancelCeremony(),
// rejects the one still waiting with an AbortError.
const passkeySignInOptions = vi.fn();
vi.mock('../../../src/services/auth.service', () => ({
  AuthService: { passkeySignInOptions: (...a: unknown[]) => passkeySignInOptions(...a) },
}));

const conditionalUiSupported = vi.fn();
vi.mock('../../../src/utils/webauthn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/utils/webauthn')>()),
  passkeysSupported: () => true,
  conditionalUiSupported: () => conditionalUiSupported(),
}));

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
let pendingReject: ((e: Error) => void) | null = null;
const cancelCeremony = vi.fn(() => {
  pendingReject?.(abortError());
  pendingReject = null;
});
const startAuthentication = vi.fn();
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: (...a: unknown[]) => startAuthentication(...a),
  WebAuthnAbortService: { cancelCeremony: () => cancelCeremony() },
}));

/** A ceremony that waits until it is cancelled, like an idle autofill request. */
const pendingCeremony = () =>
  new Promise((_resolve, reject) => {
    pendingReject?.(abortError());
    pendingReject = reject;
  });

// GoogleAuthButton auto-hides without a client id, but the hook is still
// called before the early return — stub it so it doesn't need a provider.
vi.mock('@react-oauth/google', () => ({ useGoogleLogin: () => vi.fn() }));

import Login from '../../../src/components/Login/Login';

beforeEach(() => {
  vi.clearAllMocks();
  pendingReject = null;
  conditionalUiSupported.mockResolvedValue(false);
  passkeySignInOptions.mockResolvedValue({ options: { challenge: 'c1' }, flowId: 'flow-1' });
});

describe('Login', () => {
  test('renders the sign-in form', () => {
    render(<Login />);
    expect(screen.getByText('Welcome back.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeInTheDocument();
  });

  test('submit stays disabled until email + password are filled', async () => {
    render(<Login />);
    const submit = screen.getByRole('button', { name: /^sign in$/i });
    expect(submit).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/email/i), 'jane@acme.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'secret');
    expect(submit).toBeEnabled();
  });

  test('invalid email shows an inline field error and blocks submit', async () => {
    render(<Login />);
    await userEvent.type(screen.getByLabelText(/email/i), 'nope');
    expect(await screen.findByText(/valid email address/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^sign in$/i })).toBeDisabled();
  });

  test('valid credentials call login()', async () => {
    login.mockResolvedValue(undefined);
    render(<Login />);

    await userEvent.type(screen.getByLabelText(/email/i), 'jane@acme.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() =>
      expect(login).toHaveBeenCalledWith({ email: 'jane@acme.com', password: 'secret123' }),
    );
  });

  test('401 shows the invalid-credentials error', async () => {
    login.mockRejectedValue({ status: 401 });
    render(<Login />);

    await userEvent.type(screen.getByLabelText(/email/i), 'jane@acme.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'wrongpass');
    await userEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByText('Invalid email or password')).toBeInTheDocument();
  });

  test('unverified email (403) routes to check-inbox', async () => {
    login.mockRejectedValue({ status: 403, data: { code: 'EMAIL_NOT_VERIFIED' } });
    render(<Login />);

    await userEvent.type(screen.getByLabelText(/email/i), 'Jane@Acme.com');
    await userEvent.type(screen.getByLabelText(/^password/i), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: /^sign in$/i }));

    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/check-inbox?email=jane%40acme.com'),
    );
  });

  test('Login shows the idle message once and clears it', () => {
    sessionStorage.setItem('trueyy_signout_reason', 'SESSION_IDLE');
    const first = render(<Login />);
    expect(screen.getByText('You were signed out after a period of inactivity.')).toBeInTheDocument();
    expect(sessionStorage.getItem('trueyy_signout_reason')).toBeNull();
    first.unmount();
    render(<Login />);
    expect(screen.queryByText('You were signed out after a period of inactivity.')).not.toBeInTheDocument();
  });

  test('Login maps ended and expired reasons to their copy', () => {
    sessionStorage.setItem('trueyy_signout_reason', 'SESSION_ENDED');
    const a = render(<Login />);
    expect(screen.getByText('Your session was ended. Please sign in again.')).toBeInTheDocument();
    a.unmount();
    sessionStorage.setItem('trueyy_signout_reason', 'SESSION_EXPIRED');
    render(<Login />);
    expect(screen.getByText('Your session reached its maximum length. Please sign in again.')).toBeInTheDocument();
  });

  describe('passkeys', () => {
    const FAILED = "Passkey sign-in didn't work. Try again or use another way to sign in.";

    test('passkey button signs in and navigates like password login', async () => {
      const credential = { id: 'cred-1' };
      startAuthentication.mockResolvedValue(credential);
      loginWithPasskey.mockResolvedValue(undefined);
      render(<Login />);

      await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));

      await waitFor(() => expect(loginWithPasskey).toHaveBeenCalledWith('flow-1', credential));
      expect(startAuthentication).toHaveBeenCalledWith({
        optionsJSON: { challenge: 'c1' },
        useBrowserAutofill: false,
      });
      // Same as a password sign-in: AuthRoute redirects once the user is set.
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    });

    test('conditional UI starts on mount when supported and is aborted on unmount (no unhandled rejection)', async () => {
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      try {
        conditionalUiSupported.mockResolvedValue(true);
        startAuthentication.mockImplementation(pendingCeremony);
        const view = render(<Login />);

        expect(screen.getByLabelText(/email/i)).toHaveAttribute('autocomplete', 'username webauthn');
        await waitFor(() =>
          expect(startAuthentication).toHaveBeenCalledWith({
            optionsJSON: { challenge: 'c1' },
            useBrowserAutofill: true,
          }),
        );

        view.unmount();
        expect(cancelCeremony).toHaveBeenCalled();
        // Let the aborted promise settle.
        await new Promise((r) => setTimeout(r, 0));
        expect(unhandled).not.toHaveBeenCalled();
        expect(loginWithPasskey).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', unhandled);
      }
    });

    test('pressing the button while conditional UI is pending aborts it first and prompts once', async () => {
      conditionalUiSupported.mockResolvedValue(true);
      const credential = { id: 'cred-2' };
      startAuthentication.mockImplementation((opts: { useBrowserAutofill?: boolean }) =>
        opts.useBrowserAutofill ? pendingCeremony() : Promise.resolve(credential),
      );
      passkeySignInOptions
        .mockResolvedValueOnce({ options: { challenge: 'auto' }, flowId: 'flow-auto' })
        .mockResolvedValueOnce({ options: { challenge: 'modal' }, flowId: 'flow-modal' });
      loginWithPasskey.mockResolvedValue(undefined);
      render(<Login />);
      await waitFor(() => expect(startAuthentication).toHaveBeenCalledTimes(1));

      await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));

      await waitFor(() => expect(loginWithPasskey).toHaveBeenCalledWith('flow-modal', credential));
      // The autofill request was cancelled before the new one was fetched.
      expect(cancelCeremony).toHaveBeenCalled();
      expect(cancelCeremony.mock.invocationCallOrder[0]).toBeLessThan(
        passkeySignInOptions.mock.invocationCallOrder[1],
      );
      const modal = startAuthentication.mock.calls.filter(([o]) => !o.useBrowserAutofill);
      expect(modal).toHaveLength(1);
      expect(loginWithPasskey).toHaveBeenCalledTimes(1);
      // The cancelled autofill request is a quiet cancel.
      expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    });

    test('cancel shows no error', async () => {
      startAuthentication.mockRejectedValue(
        Object.assign(new Error('The operation either timed out or was not allowed.'), {
          name: 'NotAllowedError',
        }),
      );
      render(<Login />);

      await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));

      await waitFor(() => expect(startAuthentication).toHaveBeenCalled());
      expect(loginWithPasskey).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Sign in with a passkey' })).toBeEnabled();
    });

    test('a rejected passkey shows the generic failure', async () => {
      startAuthentication.mockResolvedValue({ id: 'cred-3' });
      loginWithPasskey.mockRejectedValue({ status: 401, data: { error: 'Passkey sign-in failed' } });
      render(<Login />);

      await userEvent.click(screen.getByRole('button', { name: 'Sign in with a passkey' }));

      expect(await screen.findByText(FAILED)).toBeInTheDocument();
    });

    test('a challenge-invalid 401 from the second-step passkey sends the user back to the password step', async () => {
      login.mockResolvedValue({
        mfaRequired: true, enrolmentRequired: false, challengeToken: 't'.repeat(64),
        expiresIn: 300, passkeyAvailable: true, totpAvailable: true,
      });
      completeMfaWithPasskey.mockRejectedValue({
        status: 401,
        data: { success: false, error: 'Your sign-in session expired. Please sign in again.', code: 'MFA_CHALLENGE_INVALID' },
      });
      render(<Login />);

      await userEvent.type(screen.getByLabelText(/email/i), 'jane@acme.com');
      await userEvent.type(screen.getByLabelText(/^password/i), 'secret123');
      await userEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
      await userEvent.click(await screen.findByRole('button', { name: 'Use your passkey instead' }));

      await waitFor(() => expect(completeMfaWithPasskey).toHaveBeenCalledWith('t'.repeat(64)));
      expect(await screen.findByText(FAILED)).toBeInTheDocument();
      expect(screen.getByText('Welcome back.')).toBeInTheDocument();
    });

    test('a failed second-step passkey (400 PASSKEY_FAILED) stays on the step and shows the failure', async () => {
      login.mockResolvedValue({
        mfaRequired: true, enrolmentRequired: false, challengeToken: 't'.repeat(64),
        expiresIn: 300, passkeyAvailable: true, totpAvailable: true,
      });
      completeMfaWithPasskey.mockRejectedValue({
        status: 400,
        data: { error: 'Passkey sign-in failed', code: 'PASSKEY_FAILED' },
      });
      render(<Login />);

      await userEvent.type(screen.getByLabelText(/email/i), 'jane@acme.com');
      await userEvent.type(screen.getByLabelText(/^password/i), 'secret123');
      await userEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
      await userEvent.click(await screen.findByRole('button', { name: 'Use your passkey instead' }));

      expect(await screen.findByText(FAILED)).toBeInTheDocument();
      expect(screen.queryByText('Welcome back.')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Use your passkey instead' })).toBeEnabled();
    });

    test('any other 401 at the second step stays on the step too', async () => {
      login.mockResolvedValue({
        mfaRequired: true, enrolmentRequired: false, challengeToken: 't'.repeat(64),
        expiresIn: 300, passkeyAvailable: true, totpAvailable: true,
      });
      completeMfaWithPasskey.mockRejectedValue({ status: 401, data: { error: 'Passkey sign-in failed' } });
      render(<Login />);

      await userEvent.type(screen.getByLabelText(/email/i), 'jane@acme.com');
      await userEvent.type(screen.getByLabelText(/^password/i), 'secret123');
      await userEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
      await userEvent.click(await screen.findByRole('button', { name: 'Use your passkey instead' }));

      expect(await screen.findByText(FAILED)).toBeInTheDocument();
      expect(screen.queryByText('Welcome back.')).not.toBeInTheDocument();
    });
  });
});
