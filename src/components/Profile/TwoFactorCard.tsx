/**
 * TwoFactorCard — the signed-in user's own two-factor setting.
 *
 * Lives on /profile beside Personal and Company rather than on its own
 * route: it is one account setting, and a whole nav entry for a single
 * toggle was more chrome than the thing deserved.
 *
 * Setup runs as three numbered steps in a dialog instead of a wall of
 * explanation. The security reasoning that used to be on the page is in
 * these comments, where it belongs:
 *
 *  - The password is re-asked even though the user is signed in, so a
 *    stolen session cannot attach an attacker's authenticator.
 *  - Confirming revokes every session, this one included, so an account
 *    that was already compromised evicts the intruder.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Box,
  Alert,
  Typography,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  CircularProgress,
} from '@mui/material';
import {
  CheckCircle as CheckCircleIcon,
  PhonelinkLock as PhoneLockIcon,
  KeyOutlined as KeyIcon,
} from '@mui/icons-material';
import { FormField } from '../common/FormField';
import { ActionButton } from '../common/ActionButton';
import { CodeField } from '../Mfa/CodeField';
import { RecoveryCodeList } from '../Mfa/RecoveryCodeList';
import { TOKENS } from '../../theme';
import { useAuth } from '../../contexts/AuthContext';
import { MfaService } from '../../services/mfa.service';
import { AuthService } from '../../services/auth.service';
import type { EnrolmentOffer, MfaStatus } from '../../types/mfa.types';
import type { ApiError } from '../../types/api.types';

/** One row of the setup checklist. */
function Step({
  n,
  title,
  active,
  done,
  children,
}: {
  n: number;
  title: string;
  active: boolean;
  done: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Box sx={{ display: 'flex', gap: 1.5, opacity: active || done ? 1 : 0.45 }}>
      <Box
        sx={{
          flexShrink: 0,
          width: 22,
          height: 22,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          fontSize: '0.7rem',
          fontWeight: 700,
          mt: 0.15,
          bgcolor: done ? TOKENS.brand : active ? TOKENS.textPrimary : TOKENS.borderLight,
          color: done || active ? '#FFFFFF' : TOKENS.textMuted,
        }}
      >
        {done ? '✓' : n}
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          sx={{ fontSize: '0.875rem', fontWeight: 600, color: TOKENS.textPrimary }}
        >
          {title}
        </Typography>
        {active && children ? <Box sx={{ mt: 1.25 }}>{children}</Box> : null}
      </Box>
    </Box>
  );
}

export interface TwoFactorCardProps {
  /** Bumped by the parent when the company policy changes, to re-read status. */
  refreshKey?: number;
}

export default function TwoFactorCard({ refreshKey = 0 }: TwoFactorCardProps) {
  const { user } = useAuth();

  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [error, setError] = useState('');

  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [offer, setOffer] = useState<EnrolmentOffer | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const [offOpen, setOffOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await MfaService.getStatus());
    } catch (e) {
      setError((e as ApiError).message || 'Could not load two-factor status');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const fail = (e: unknown, fallback: string) =>
    setError((e as ApiError).message || fallback);

  const step1 = async () => {
    setBusy(true);
    setError('');
    try {
      setOffer(await MfaService.setup(password));
    } catch (e) {
      fail(e, 'Could not start setup');
    } finally {
      setBusy(false);
    }
  };

  const step2 = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await MfaService.confirm(code);
      setCodes(r.recoveryCodes);
    } catch (e) {
      fail(e, 'Incorrect code');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  // Confirming revoked this session server-side, so sign out cleanly rather
  // than let the next request fail with an unexplained 401.
  const finish = async () => {
    setCodes(null);
    setOpen(false);
    await AuthService.logout();
  };

  const turnOff = async () => {
    setBusy(true);
    setError('');
    try {
      await MfaService.disable(password, code);
      setOffOpen(false);
      await AuthService.logout();
    } catch (e) {
      fail(e, 'Could not turn off two-factor');
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setOpen(false);
    setOffOpen(false);
    setOffer(null);
    setPassword('');
    setCode('');
    setShowKey(false);
    setError('');
    setCodes(null);
  };

  /**
   * Closing the dialog at the recovery-codes step still has to sign out:
   * confirm() already revoked every session server-side, so leaving the
   * client believing it is signed in means the next request 401s out of
   * nowhere. Reopening would also have shown the stale codes.
   */
  const closeSetup = () => {
    if (codes) {
      void finish();
      return;
    }
    reset();
  };

  const card = {
    bgcolor: '#FFFFFF',
    border: `1px solid ${TOKENS.border}`,
    borderRadius: '12px',
    p: { xs: 2, md: 3 },
  } as const;

  // Failure has to beat the loading state here. With the spinner first, a
  // rejected /mfa/status left the card spinning forever and the error we
  // carefully caught was never rendered anywhere.
  if (!status) {
    return (
      <Box sx={{ ...card, minHeight: 140, display: 'grid', placeItems: 'center' }}>
        {error ? (
          <Alert severity="error" sx={{ borderRadius: '10px', width: '100%' }}>
            {error}
          </Alert>
        ) : (
          <CircularProgress size={22} thickness={5} sx={{ color: TOKENS.brand }} />
        )}
      </Box>
    );
  }

  const secret = offer
    ? new URL(offer.otpauthUri).searchParams.get('secret')
    : null;

  return (
    <Box sx={card}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <PhoneLockIcon sx={{ fontSize: 18, color: TOKENS.textSecondary }} />
        <Typography
          component="h2"
          sx={{ m: 0, fontSize: '1rem', fontWeight: 600, color: TOKENS.textPrimary }}
        >
          Two-factor authentication
        </Typography>
        {status.enrolled ? (
          <Chip
            size="small"
            label="On"
            icon={<CheckCircleIcon sx={{ fontSize: 14 }} />}
            sx={{
              height: 20,
              fontSize: '0.7rem',
              fontWeight: 600,
              bgcolor: TOKENS.brandBg,
              color: TOKENS.success,
              '& .MuiChip-icon': { color: TOKENS.success, ml: 0.5 },
            }}
          />
        ) : (
          <Chip
            size="small"
            label="Off"
            sx={{
              height: 20,
              fontSize: '0.7rem',
              fontWeight: 600,
              bgcolor: TOKENS.borderLight,
              color: TOKENS.textSecondary,
            }}
          />
        )}
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      {status.enrolled ? (
        <>
          {/* One line about recovery codes, not two. It turns into a warning
              when the count is low rather than adding a second element that
              repeats the same number. */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1.5 }}>
            <KeyIcon
              sx={{ fontSize: 15, color: status.recoveryCodesLow ? '#92400E' : TOKENS.textMuted }}
            />
            <Typography
              sx={{
                fontSize: '0.8125rem',
                color: status.recoveryCodesLow ? '#92400E' : TOKENS.textSecondary,
                fontWeight: status.recoveryCodesLow ? 600 : 400,
              }}
            >
              {status.recoveryCodesRemaining} recovery code
              {status.recoveryCodesRemaining === 1 ? '' : 's'} left
            </Typography>
          </Box>
          <ActionButton
            variant="secondary"
            onClick={() => {
              setPassword('');
              setCode('');
              setOffOpen(true);
            }}
            disabled={status.companyRequires}
          >
            Turn off
          </ActionButton>
          {status.companyRequires && (
            <Typography sx={{ fontSize: '0.75rem', color: TOKENS.textSecondary, mt: 1 }}>
              Required by your organisation.
            </Typography>
          )}
        </>
      ) : (
        <ActionButton onClick={() => setOpen(true)}>Set up</ActionButton>
      )}

      {/* ── Setup: three steps ── */}
      <Dialog open={open} onClose={busy ? undefined : closeSetup} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600 }}>
          Set up two-factor
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, pt: 0.5 }}>
            {/* Inside the dialog, not the card: the card sits under the
                modal backdrop, so an error there is invisible exactly when
                the user needs it. */}
            {error && (
              <Alert severity="error" sx={{ borderRadius: '10px' }} onClose={() => setError('')}>
                {error}
              </Alert>
            )}
            <Step n={1} title="Confirm your password" active={!offer && !codes} done={!!offer || !!codes}>
              <FormField
                label=""
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e: React.KeyboardEvent) => e.key === 'Enter' && void step1()}
              />
            </Step>

            <Step n={2} title="Scan and enter the code" active={!!offer && !codes} done={!!codes}>
              {offer && (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                  <Box
                    component="img"
                    src={offer.qrDataUrl}
                    alt="Two-factor QR code"
                    sx={{
                      width: 160,
                      height: 160,
                      alignSelf: 'center',
                      bgcolor: '#FFFFFF',
                      border: `1px solid ${TOKENS.border}`,
                      borderRadius: '10px',
                      p: 0.5,
                    }}
                  />
                  <Button
                    size="small"
                    onClick={() => setShowKey((v) => !v)}
                    sx={{ fontSize: '0.7rem', alignSelf: 'center', textTransform: 'none' }}
                  >
                    {showKey ? 'Hide key' : "Can't scan?"}
                  </Button>
                  {showKey && secret && (
                    <Box
                      sx={{
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        fontSize: '0.75rem',
                        wordBreak: 'break-all',
                        userSelect: 'all',
                        bgcolor: TOKENS.borderLight,
                        borderRadius: '8px',
                        p: 1,
                      }}
                    >
                      {secret}
                    </Box>
                  )}
                  <CodeField
                    value={code}
                    onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                    label="6-digit code"
                    autoFocus
                    onEnter={step2}
                  />
                </Box>
              )}
            </Step>

            <Step n={3} title="Save your recovery codes" active={!!codes} done={false}>
              {codes && (
                <RecoveryCodeList codes={codes} accountLabel={user?.email ?? 'trueyy'} />
              )}
            </Step>
          </Box>
        </DialogContent>
        <DialogActions>
          {codes ? (
            <ActionButton onClick={() => void finish()}>Done, sign me in again</ActionButton>
          ) : (
            <>
              <Button onClick={closeSetup} disabled={busy} sx={{ textTransform: 'none' }}>
                Cancel
              </Button>
              {!offer ? (
                <ActionButton onClick={() => void step1()} disabled={busy || !password} loading={busy}>
                  Continue
                </ActionButton>
              ) : (
                <ActionButton
                  onClick={() => void step2()}
                  disabled={busy || code.length !== 6}
                  loading={busy}
                >
                  Turn on
                </ActionButton>
              )}
            </>
          )}
        </DialogActions>
      </Dialog>

      {/* ── Turn off ── */}
      <Dialog open={offOpen} onClose={busy ? undefined : reset} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600 }}>Turn off two-factor</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 0.5 }}>
            {error && (
              <Alert severity="error" sx={{ borderRadius: '10px' }} onClose={() => setError('')}>
                {error}
              </Alert>
            )}
            <Alert severity="warning" sx={{ borderRadius: '10px' }}>
              Your password alone will protect this account.
            </Alert>
            <FormField
              label="Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <CodeField value={code} onChange={setCode} label="Code or recovery code" />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={reset} disabled={busy} sx={{ textTransform: 'none' }}>
            Cancel
          </Button>
          <ActionButton
            variant="secondary"
            onClick={() => void turnOff()}
            disabled={busy || !password || !code}
            loading={busy}
          >
            Turn off
          </ActionButton>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
