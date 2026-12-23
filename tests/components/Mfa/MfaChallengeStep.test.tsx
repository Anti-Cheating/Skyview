import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MfaChallengeStep } from '../../../src/components/Mfa/MfaChallengeStep';

/**
 * The screen every staff member meets at every sign-in once they enrol.
 * The cases below are the ones that decide whether a locked-out person
 * understands what happened: a wrong code, an exhausted budget, an expired
 * challenge, and a throttled account each need a different message.
 */

const onSubmit = vi.fn();
const onStartOver = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  onSubmit.mockReset();
  onStartOver.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

const setup = (expiresIn = 300) =>
  render(
    <MfaChallengeStep expiresIn={expiresIn} onSubmit={onSubmit} onStartOver={onStartOver} />,
  );

describe('MfaChallengeStep', () => {
  test('tells the user a recovery code also works', () => {
    setup();
    // Mentioned twice on purpose: in the hint, and again in the
    // locked-out footer. Assert on the hint specifically.
    expect(
      screen.getByText(/you can also use one of your recovery codes/i),
    ).toBeInTheDocument();
  });

  test('Verify stays disabled until something is typed', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    setup();
    const verify = screen.getByRole('button', { name: /verify/i });
    expect(verify).toBeDisabled();
    await user.type(screen.getByLabelText(/authentication code/i), '123456');
    expect(verify).toBeEnabled();
  });

  test('submits what was typed', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    onSubmit.mockResolvedValue(undefined);
    setup();
    await user.type(screen.getByLabelText(/authentication code/i), '123456');
    await user.click(screen.getByRole('button', { name: /verify/i }));
    expect(onSubmit).toHaveBeenCalledWith('123456');
  });

  test('a wrong code reports attempts left and clears the box', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    onSubmit.mockRejectedValue({
      message: 'Incorrect code',
      data: { code: 'MFA_INVALID_CODE', attemptsRemaining: 3 },
    });
    setup();
    const field = screen.getByLabelText(/authentication code/i);
    await user.type(field, '000000');
    await user.click(screen.getByRole('button', { name: /verify/i }));

    await waitFor(() => expect(screen.getByText(/incorrect code/i)).toBeInTheDocument());
    expect(screen.getByText(/3 attempts left/i)).toBeInTheDocument();
    // Cleared so the next attempt is not appended to the last one.
    expect(field).toHaveValue('');
  });

  test('an exhausted challenge says start again, not "wrong code"', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    onSubmit.mockRejectedValue({
      message: 'Too many incorrect codes.',
      data: { code: 'MFA_CHALLENGE_INVALID' },
    });
    setup();
    await user.type(screen.getByLabelText(/authentication code/i), '000000');
    await user.click(screen.getByRole('button', { name: /verify/i }));

    await waitFor(() =>
      expect(
        screen.getByText(/that sign-in attempt has expired\. please start again\./i),
      ).toBeInTheDocument(),
    );
    // Submitting again would only fail, so the control is shut off.
    expect(screen.getByRole('button', { name: /verify/i })).toBeDisabled();
  });

  test('a throttled account gets the rate-limit wording', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    onSubmit.mockRejectedValue({
      message: 'locked',
      data: { code: 'MFA_ACCOUNT_LOCKED' },
    });
    setup();
    await user.type(screen.getByLabelText(/authentication code/i), '000000');
    await user.click(screen.getByRole('button', { name: /verify/i }));
    await waitFor(() =>
      expect(screen.getByText(/too many incorrect codes/i)).toBeInTheDocument(),
    );
  });

  test('the countdown runs out and locks the form', async () => {
    vi.useRealTimers();
    setup(1);
    expect(screen.getByText(/expires in/i)).toBeInTheDocument();
    await waitFor(
      () =>
        expect(
          screen.getByText(/this sign-in attempt has expired\./i),
        ).toBeInTheDocument(),
      { timeout: 4000 },
    );
    expect(screen.getByRole('button', { name: /verify/i })).toBeDisabled();
  });

  test('offers a way back to the password form', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    setup();
    await user.click(screen.getByRole('button', { name: /back to sign in/i }));
    expect(onStartOver).toHaveBeenCalled();
  });

  test('points a doubly-locked-out user at their administrator', () => {
    setup();
    expect(screen.getByText(/ask an administrator/i)).toBeInTheDocument();
  });

  describe('passkeys', () => {
    const onPasskey = vi.fn();
    beforeEach(() => onPasskey.mockReset());

    const renderWith = (extra: { passkeyAvailable?: boolean; totpAvailable?: boolean }) =>
      render(
        <MfaChallengeStep
          expiresIn={300}
          onSubmit={onSubmit}
          onStartOver={onStartOver}
          onPasskey={onPasskey}
          {...extra}
        />,
      );

    test('second step offers passkey when passkeyAvailable; passkey-only shows "Use your passkey" + recovery code field', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      onPasskey.mockResolvedValue(undefined);

      // Authenticator app and passkey: the code stays first, passkey is the alternative.
      const both = renderWith({ passkeyAvailable: true, totpAvailable: true });
      expect(screen.getByLabelText(/authentication code/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Use your passkey instead' }));
      expect(onPasskey).toHaveBeenCalledTimes(1);
      both.unmount();

      // No passkey on the account: no passkey button.
      const none = renderWith({ passkeyAvailable: false, totpAvailable: true });
      expect(screen.queryByRole('button', { name: /use your passkey/i })).not.toBeInTheDocument();
      none.unmount();

      // Passkey only: the code field can only take a recovery code.
      renderWith({ passkeyAvailable: true, totpAvailable: false });
      expect(screen.getByRole('button', { name: 'Use your passkey' })).toBeInTheDocument();
      expect(screen.getByLabelText('Recovery code')).toBeInTheDocument();
      expect(screen.queryByLabelText(/authentication code/i)).not.toBeInTheDocument();
    });

    test('a cancelled passkey prompt is quiet; a failure shows the generic message', async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      onPasskey.mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
      renderWith({ passkeyAvailable: true, totpAvailable: true });

      await user.click(screen.getByRole('button', { name: 'Use your passkey instead' }));
      await waitFor(() => expect(onPasskey).toHaveBeenCalledTimes(1));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      onPasskey.mockRejectedValueOnce(new Error('boom'));
      await user.click(screen.getByRole('button', { name: 'Use your passkey instead' }));
      expect(
        await screen.findByText("Passkey sign-in didn't work. Try again or use another way to sign in."),
      ).toBeInTheDocument();
    });
  });
});
