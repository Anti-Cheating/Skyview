/**
 * ActiveSessionsCard — the signed-in user's own sessions, with sign-out.
 */

import { useCallback, useEffect, useState } from 'react';
import { Box, Alert, Button, Typography, CircularProgress } from '@mui/material';
import { DevicesOutlined as DevicesIcon } from '@mui/icons-material';
import { TOKENS } from '../../theme';
import { SessionsService } from '../../services/sessions.service';
import SessionList from '../Sessions/SessionList';
import type { SessionView } from '../../types/sessions.types';
import type { ApiError } from '../../types/api.types';

export default function ActiveSessionsCard() {
  const [sessions, setSessions] = useState<SessionView[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setSessions(await SessionsService.listMine());
    } catch (e) {
      setError((e as ApiError).message || 'Could not load sessions');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const endOne = async (id: string) => {
    setError('');
    try {
      await SessionsService.endMine(id);
      setSessions((prev) => (prev ?? []).filter((s) => s.id !== id));
    } catch (e) {
      setError((e as ApiError).message || 'Could not sign out that session');
    }
  };

  const endOthers = async () => {
    setBusy(true);
    setError('');
    try {
      await SessionsService.endOthers();
      setSessions((prev) => (prev ?? []).filter((s) => s.current));
    } catch (e) {
      setError((e as ApiError).message || 'Could not sign out other sessions');
    } finally {
      setBusy(false);
    }
  };

  const card = {
    bgcolor: '#FFFFFF',
    border: `1px solid ${TOKENS.border}`,
    borderRadius: '12px',
    p: { xs: 2, md: 3 },
  } as const;

  if (!sessions) {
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

  const hasOthers = sessions.some((s) => !s.current);

  return (
    <Box sx={card}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <DevicesIcon sx={{ fontSize: 18, color: TOKENS.textSecondary }} />
        <Typography
          component="h2"
          sx={{ m: 0, fontSize: '1rem', fontWeight: 600, color: TOKENS.textPrimary }}
        >
          Active sessions
        </Typography>
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      <SessionList sessions={sessions} onEnd={endOne} loading={busy} />

      {hasOthers && (
        <Box sx={{ mt: 2, pt: 2, borderTop: `1px solid ${TOKENS.borderLight}` }}>
          <Button
            variant="outlined"
            size="small"
            disabled={busy}
            onClick={() => void endOthers()}
            sx={{ textTransform: 'none' }}
          >
            Sign out of all other sessions
          </Button>
        </Box>
      )}
    </Box>
  );
}
