/**
 * The code screen shown after a correct password.
 *
 * Holds the challenge token in component state only. It is never written to
 * localStorage: it is a short-lived handle to a half-finished sign-in, not a
 * credential, and persisting it would leave something login-shaped on disk
 * that is not a session.
 */
import { useEffect, useState } from 'react';
import { Box, Alert, Typography, Link, Stack } from '@mui/material';
import { ActionButton } from '../common/ActionButton';
import { CodeField } from './CodeField';
import type { ApiError } from '../../types/api.types';
import { isPasskeyCancel, PASSKEY_SIGNIN_FAILED } from '../../utils/webauthn';

export interface MfaChallengeStepProps {
  /** Seconds the challenge is valid for, from the login response. */
  expiresIn: number;
  onSubmit: (code: string) => Promise<void>;
  onStartOver: () => void;
  /** The account has a passkey: offer it as a way through this step. */
  passkeyAvailable?: boolean;
  /**
   * The account has the authenticator app. False means passkey-only, so the
   * code field can only take a recovery code. Defaults to true.
   */
  totpAvailable?: boolean;
  /** Runs the passkey prompt and finishes sign-in. */
  onPasskey?: () => Promise<void>;
}

export function MfaChallengeStep({
  expiresIn,
  onSubmit,
  onStartOver,
  passkeyAvailable = false,
  totpAvailable = true,
  onPasskey,
}: MfaChallengeStepProps) {
  const offerPasskey = passkeyAvailable && !!onPasskey;
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(expiresIn);

  // Count the challenge down so an expired one is explained rather than just
  // failing with a confusing error when the user finally submits.
  useEffect(() => {
    if (secondsLeft <= 0) return;
    const t = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [secondsLeft]);

  const expired = secondsLeft <= 0;

  const submit = async () => {
    if (!code.trim() || loading || expired) return;
    setError('');
    setLoading(true);
    try {
      await onSubmit(code.trim());
    } catch (err) {
      const apiError = err as ApiError & {
        data?: { code?: string; attemptsRemaining?: number };
      };
      const serverCode = apiError.data?.code;

      if (serverCode === 'MFA_CHALLENGE_INVALID') {
        setError('That sign-in attempt has expired. Please start again.');
        setSecondsLeft(0);
      } else if (serverCode === 'MFA_ACCOUNT_LOCKED') {
        setError(
          'Too many incorrect codes. For your security, try again in a little while.',
        );
      } else {
        setError(apiError.message || 'Incorrect code');
        if (typeof apiError.data?.attemptsRemaining === 'number') {
          setAttemptsLeft(apiError.data.attemptsRemaining);
        }
      }
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  const usePasskey = async () => {
    if (!onPasskey || loading || expired) return;
    setError('');
    setAttemptsLeft(null);
    setLoading(true);
    try {
      await onPasskey();
    } catch (err) {
      // Dismissing the browser prompt is a choice, not a failure.
      if (!isPasskeyCancel(err)) setError(PASSKEY_SIGNIN_FAILED);
    } finally {
      setLoading(false);
    }
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 0.5, fontWeight: 600 }}>
        Two-factor authentication
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
        {totpAvailable
          ? 'Open your authenticator app and enter the current 6-digit code. You can also use one of your recovery codes.'
          : 'Use your passkey to finish signing in, or enter one of your recovery codes.'}
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
          {attemptsLeft !== null && attemptsLeft > 0 && (
            <>
              {' '}
              {attemptsLeft} attempt{attemptsLeft === 1 ? '' : 's'} left.
            </>
          )}
        </Alert>
      )}

      <Stack spacing={2}>
        <CodeField
          value={code}
          onChange={setCode}
          disabled={loading || expired}
          autoFocus
          error={!!error}
          onEnter={submit}
          label={totpAvailable ? undefined : 'Recovery code'}
          placeholder={totpAvailable ? undefined : 'XXXXX-XXXXX'}
          helperText={
            expired
              ? 'This sign-in attempt has expired.'
              : `Expires in ${mins}:${secs}`
          }
        />

        <ActionButton
          fullWidth
          onClick={submit}
          disabled={loading || expired || !code.trim()}
          loading={loading}
        >
          Verify
        </ActionButton>

        {offerPasskey && (
          <ActionButton
            variant="secondary"
            fullWidth
            onClick={usePasskey}
            disabled={loading || expired}
          >
            {totpAvailable ? 'Use your passkey instead' : 'Use your passkey'}
          </ActionButton>
        )}

        <Typography variant="body2" align="center" color="text.secondary">
          <Link component="button" type="button" onClick={onStartOver} underline="hover">
            Back to sign in
          </Link>
        </Typography>

        <Typography variant="caption" color="text.secondary" align="center">
          Lost your phone and your recovery codes? Ask an administrator at your
          organisation to reset two-factor for your account.
        </Typography>
      </Stack>
    </Box>
  );
}
