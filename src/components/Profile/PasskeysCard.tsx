/**
 * PasskeysCard — the signed-in user's own passkeys.
 *
 * Adding one needs a sign-in from the last few minutes; the server answers
 * 403 REAUTH_REQUIRED otherwise and we offer to sign in again rather than
 * show a bare error. Dismissing the browser prompt is not an error.
 *
 * Recovery codes: the server issues them with the first passkey. Users who
 * only have passkeys (no authenticator app) can also generate a fresh set
 * from here, under the same recent-sign-in rule.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  TextField,
  Typography,
} from '@mui/material';
import {
  DeleteOutline as DeleteIcon,
  EditOutlined as EditIcon,
  Fingerprint as FingerprintIcon,
  KeyOutlined as KeyIcon,
} from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { ActionButton } from '../common/ActionButton';
import { RecoveryCodeList } from '../Mfa/RecoveryCodeList';
import { TOKENS } from '../../theme';
import { useAuth } from '../../contexts/AuthContext';
import { PasskeysService } from '../../services/passkeys.service';
import { MfaService } from '../../services/mfa.service';
import { passkeysSupported } from '../../utils/webauthn';
import type { PasskeyView } from '../../types/passkeys.types';
import type { MfaStatus } from '../../types/mfa.types';
import type { ApiError } from '../../types/api.types';

const isReauth = (e: unknown) => (e as ApiError)?.data?.code === 'REAUTH_REQUIRED';
const isCancel = (e: unknown) => (e as { name?: string })?.name === 'NotAllowedError';

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export default function PasskeysCard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const supported = passkeysSupported();

  const [passkeys, setPasskeys] = useState<PasskeyView[] | null>(null);
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [error, setError] = useState('');
  const [reauth, setReauth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);

  const [renaming, setRenaming] = useState<PasskeyView | null>(null);
  const [newName, setNewName] = useState('');
  const [removing, setRemoving] = useState<PasskeyView | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await MfaService.getStatus());
    } catch {
      // The recovery-code line is secondary; the passkey list still works.
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        setPasskeys(await PasskeysService.list());
      } catch (e) {
        setError((e as ApiError).message || 'Could not load passkeys');
        setPasskeys([]);
      }
    })();
    void loadStatus();
  }, [loadStatus]);

  const fail = (e: unknown, fallback: string) => {
    if (isReauth(e)) {
      setReauth(true);
      return;
    }
    setError((e as ApiError).message || fallback);
  };

  const add = async () => {
    setBusy(true);
    setError('');
    setReauth(false);
    try {
      const r = await PasskeysService.add();
      setPasskeys((p) => [...(p ?? []), r.passkey]);
      if (r.recoveryCodes?.length) setCodes(r.recoveryCodes);
      void loadStatus();
    } catch (e) {
      if (!isCancel(e)) fail(e, 'Could not add the passkey');
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    setBusy(true);
    setError('');
    setReauth(false);
    try {
      setCodes(await MfaService.regenerateRecoveryCodes());
      void loadStatus();
    } catch (e) {
      fail(e, 'Could not create new recovery codes');
    } finally {
      setBusy(false);
    }
  };

  const signInAgain = async () => {
    await logout();
    navigate('/login');
  };

  const saveName = async () => {
    if (!renaming) return;
    setBusy(true);
    setError('');
    try {
      const updated = await PasskeysService.rename(renaming.id, newName.trim());
      setPasskeys((p) => (p ?? []).map((k) => (k.id === updated.id ? updated : k)));
      setRenaming(null);
    } catch (e) {
      fail(e, 'Could not rename the passkey');
      setRenaming(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setBusy(true);
    setError('');
    try {
      await PasskeysService.remove(removing.id);
      setPasskeys((p) => (p ?? []).filter((k) => k.id !== removing.id));
      void loadStatus();
    } catch (e) {
      fail(e, 'Could not remove the passkey');
    } finally {
      setRemoving(null);
      setBusy(false);
    }
  };

  const card = {
    bgcolor: '#FFFFFF',
    border: `1px solid ${TOKENS.border}`,
    borderRadius: '12px',
    p: { xs: 2, md: 3 },
  } as const;

  if (!passkeys) {
    return (
      <Box sx={{ ...card, minHeight: 140, display: 'grid', placeItems: 'center' }}>
        <CircularProgress size={22} thickness={5} sx={{ color: TOKENS.brand }} />
      </Box>
    );
  }

  const passkeyOnly = !!status && !status.enrolled && passkeys.length > 0;

  return (
    <Box sx={card}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
        <FingerprintIcon sx={{ fontSize: 18, color: TOKENS.textSecondary }} />
        <Typography
          component="h2"
          sx={{ m: 0, fontSize: '1rem', fontWeight: 600, color: TOKENS.textPrimary }}
        >
          Passkeys
        </Typography>
      </Box>
      <Typography sx={{ fontSize: '0.8125rem', color: TOKENS.textSecondary, mb: 2 }}>
        Sign in with your fingerprint, face or screen lock instead of a password.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      {reauth && (
        <Alert
          severity="warning"
          sx={{ mb: 2, borderRadius: '10px' }}
          action={
            <Button color="inherit" size="small" onClick={() => void signInAgain()}>
              Sign in again
            </Button>
          }
        >
          For your security, sign in again to add a passkey.
        </Alert>
      )}

      {passkeys.length > 0 && (
        <Box component="ul" sx={{ listStyle: 'none', m: 0, mb: 2, p: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {passkeys.map((k) => (
            <Box
              component="li"
              key={k.id}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                p: 1.25,
                border: `1px solid ${TOKENS.borderLight}`,
                borderRadius: '10px',
              }}
            >
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography noWrap sx={{ fontSize: '0.875rem', fontWeight: 600, color: TOKENS.textPrimary }}>
                    {k.name}
                  </Typography>
                  {k.backedUp && (
                    <Chip
                      size="small"
                      label="Synced"
                      sx={{ height: 20, fontSize: '0.7rem', fontWeight: 600, bgcolor: TOKENS.brandBg, color: TOKENS.success }}
                    />
                  )}
                </Box>
                <Typography sx={{ fontSize: '0.75rem', color: TOKENS.textSecondary }}>
                  Added {fmtDate(k.createdAt)}
                  {k.lastUsedAt ? ` · Last used ${fmtDate(k.lastUsedAt)}` : ' · Never used'}
                </Typography>
              </Box>
              <IconButton
                size="small"
                aria-label={`Rename ${k.name}`}
                onClick={() => {
                  setNewName(k.name);
                  setRenaming(k);
                }}
              >
                <EditIcon sx={{ fontSize: 18 }} />
              </IconButton>
              <IconButton size="small" aria-label={`Remove ${k.name}`} onClick={() => setRemoving(k)}>
                <DeleteIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Box>
          ))}
        </Box>
      )}

      {passkeyOnly && status && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
          <KeyIcon sx={{ fontSize: 15, color: status.recoveryCodesLow ? '#92400E' : TOKENS.textMuted }} />
          <Typography
            sx={{
              fontSize: '0.8125rem',
              color: status.recoveryCodesLow ? '#92400E' : TOKENS.textSecondary,
              fontWeight: status.recoveryCodesLow ? 600 : 400,
            }}
          >
            Recovery codes: {status.recoveryCodesRemaining} left
          </Typography>
          <Button size="small" onClick={() => void generate()} disabled={busy} sx={{ textTransform: 'none' }}>
            Generate new codes
          </Button>
        </Box>
      )}

      {supported ? (
        <ActionButton onClick={() => void add()} disabled={busy} loading={busy}>
          Add a passkey
        </ActionButton>
      ) : (
        <Typography sx={{ fontSize: '0.8125rem', color: TOKENS.textSecondary }}>
          This browser doesn't support passkeys.
        </Typography>
      )}

      {/* ── Recovery codes ── shown once, so only "Done" closes it (no Escape or backdrop). */}
      <Dialog open={!!codes} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600 }}>Save your recovery codes</DialogTitle>
        <DialogContent>
          {codes && <RecoveryCodeList codes={codes} accountLabel={user?.email ?? 'trueyy'} />}
        </DialogContent>
        <DialogActions>
          <ActionButton onClick={() => setCodes(null)}>Done</ActionButton>
        </DialogActions>
      </Dialog>

      {/* ── Rename ── */}
      <Dialog open={!!renaming} onClose={busy ? undefined : () => setRenaming(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600 }}>Rename passkey</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            margin="dense"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim() && newName.trim().length <= 60) void saveName();
            }}
            slotProps={{ htmlInput: { maxLength: 60, 'aria-label': 'Passkey name' } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRenaming(null)} disabled={busy} sx={{ textTransform: 'none' }}>
            Cancel
          </Button>
          <ActionButton onClick={() => void saveName()} disabled={busy || !newName.trim()} loading={busy}>
            Save
          </ActionButton>
        </DialogActions>
      </Dialog>

      {/* ── Remove ── */}
      <Dialog open={!!removing} onClose={busy ? undefined : () => setRemoving(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600 }}>Remove passkey</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '0.875rem' }}>
            Remove this passkey? You won't be able to use it to sign in.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRemoving(null)} disabled={busy} sx={{ textTransform: 'none' }}>
            Cancel
          </Button>
          <ActionButton variant="secondary" onClick={() => void confirmRemove()} disabled={busy} loading={busy}>
            Remove
          </ActionButton>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
