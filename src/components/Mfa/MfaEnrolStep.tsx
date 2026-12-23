/**
 * Mandated enrolment, shown at sign-in when the user's company requires 2FA
 * and they have not set it up yet.
 *
 * Authorised by the challenge token, so this runs with no session at all. The
 * final step both activates the factor and completes the sign-in, which keeps
 * the "no partially-valid token anywhere" property intact.
 */
import { useEffect, useState } from 'react';
import { Box, Alert, Typography, Link, Stack, CircularProgress } from '@mui/material';
import { ActionButton } from '../common/ActionButton';
import { CodeField } from './CodeField';
import { RecoveryCodeList } from './RecoveryCodeList';
import { MfaService } from '../../services/mfa.service';
import type { ApiError } from '../../types/api.types';
import type { EnrolmentOffer } from '../../types/mfa.types';

export interface MfaEnrolStepProps {
  challengeToken: string;
  onConfirm: (code: string) => Promise<{ recoveryCodes: string[] }>;
  /** Called once the user has acknowledged their recovery codes. */
  onDone: () => void;
  onStartOver: () => void;
}

export function MfaEnrolStep({
  challengeToken,
  onConfirm,
  onDone,
  onStartOver,
}: MfaEnrolStepProps) {
  const [offer, setOffer] = useState<EnrolmentOffer | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [showSecret, setShowSecret] = useState(false);

  useEffect(() => {
    let cancelled = false;
    MfaService.startLoginEnrolment(challengeToken)
      .then((o) => {
        if (!cancelled) setOffer(o);
      })
      .catch((err: ApiError) => {
        if (!cancelled) setError(err.message || 'Could not start setup');
      });
    return () => {
      cancelled = true;
    };
  }, [challengeToken]);

  const submit = async () => {
    if (code.length !== 6 || loading) return;
    setError('');
    setLoading(true);
    try {
      const { recoveryCodes: codes } = await onConfirm(code);
      setRecoveryCodes(codes);
    } catch (err) {
      const apiError = err as ApiError & { data?: { code?: string } };
      if (apiError.data?.code === 'MFA_CHALLENGE_INVALID') {
        setError('That sign-in attempt has expired. Please start again.');
      } else {
        setError(apiError.message || 'Incorrect code');
      }
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  // Codes are visible exactly once. Nothing else may render until the user
  // confirms they have them.
  if (recoveryCodes) {
    return (
      <Box>
        <Typography variant="h6" sx={{ mb: 0.5, fontWeight: 600 }}>
          Two-factor is on
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
          Save your recovery codes before you continue.
        </Typography>
        <RecoveryCodeList codes={recoveryCodes} />
        <ActionButton fullWidth sx={{ mt: 2 }} onClick={onDone}>
          I have saved them, continue
        </ActionButton>
      </Box>
    );
  }

  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 0.5, fontWeight: 600 }}>
        Set up two-factor authentication
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
        Your organisation requires two-factor authentication. Scan this with an
        authenticator app such as Google Authenticator, 1Password or Authy, then
        enter the 6-digit code it shows.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {!offer ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 5 }}>
          <CircularProgress size={28} />
        </Box>
      ) : (
        <Stack spacing={2}>
          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
            <Box
              component="img"
              src={offer.qrDataUrl}
              alt="QR code for setting up two-factor authentication"
              sx={{
                width: 188,
                height: 188,
                borderRadius: 1,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: '#fff',
                p: 1,
              }}
            />
          </Box>

          <Typography variant="caption" align="center" color="text.secondary">
            <Link
              component="button"
              type="button"
              underline="hover"
              onClick={() => setShowSecret((v) => !v)}
            >
              {showSecret ? 'Hide setup key' : "Can't scan the code?"}
            </Link>
          </Typography>

          {showSecret && (
            <Box
              sx={{
                p: 1.5,
                borderRadius: 1,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'action.hover',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: 13,
                wordBreak: 'break-all',
                userSelect: 'all',
              }}
            >
              {new URL(offer.otpauthUri).searchParams.get('secret')}
            </Box>
          )}

          <CodeField
            value={code}
            onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
            disabled={loading}
            error={!!error}
            onEnter={submit}
            label="6-digit code"
            helperText="From your authenticator app"
          />

          <ActionButton
            fullWidth
            onClick={submit}
            disabled={loading || code.length !== 6}
            loading={loading}
          >
            Turn on two-factor
          </ActionButton>

          <Typography variant="body2" align="center" color="text.secondary">
            <Link component="button" type="button" onClick={onStartOver} underline="hover">
              Back to sign in
            </Link>
          </Typography>
        </Stack>
      )}
    </Box>
  );
}
