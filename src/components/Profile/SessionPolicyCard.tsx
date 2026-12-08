/**
 * SessionPolicyCard — company-wide idle timeout and maximum session length.
 */

import { useEffect, useState } from 'react';
import {
  Box,
  Alert,
  Button,
  Typography,
  CircularProgress,
  TextField,
  MenuItem,
} from '@mui/material';
import { TimerOutlined as TimerIcon } from '@mui/icons-material';
import { TOKENS } from '../../theme';
import { SessionsService } from '../../services/sessions.service';
import type { SessionPolicy } from '../../types/sessions.types';
import type { ApiError } from '../../types/api.types';

const IDLE_OPTIONS: { value: string; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: '15', label: '15 minutes' },
  { value: '30', label: '30 minutes' },
  { value: '60', label: '1 hour' },
];

const MAX_OPTIONS: { value: string; label: string }[] = [
  { value: '8', label: '8 hours' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
];

export default function SessionPolicyCard() {
  const [saved, setSaved] = useState<SessionPolicy | null>(null);
  const [idle, setIdle] = useState('off');
  const [max, setMax] = useState('168');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const apply = (p: SessionPolicy) => {
    setSaved(p);
    setIdle(p.sessionIdleMinutes === null ? 'off' : String(p.sessionIdleMinutes));
    setMax(String(p.sessionMaxHours));
  };

  useEffect(() => {
    let alive = true;
    SessionsService.getPolicy()
      .then((p) => alive && apply(p))
      .catch((e) => alive && setError((e as ApiError).message || 'Could not load the policy'));
    return () => {
      alive = false;
    };
  }, []);

  const save = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const next = await SessionsService.updatePolicy({
        sessionIdleMinutes: idle === 'off' ? null : (Number(idle) as SessionPolicy['sessionIdleMinutes']),
        sessionMaxHours: Number(max) as SessionPolicy['sessionMaxHours'],
      });
      apply(next);
      setNotice('Saved');
    } catch (e) {
      setError((e as ApiError).message || 'Could not update the policy');
    } finally {
      setSaving(false);
    }
  };

  const card = {
    bgcolor: '#FFFFFF',
    border: `1px solid ${TOKENS.border}`,
    borderRadius: '12px',
    p: { xs: 2, md: 3 },
  } as const;

  if (!saved) {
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

  const dirty =
    idle !== (saved.sessionIdleMinutes === null ? 'off' : String(saved.sessionIdleMinutes)) ||
    max !== String(saved.sessionMaxHours);

  return (
    <Box sx={card}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <TimerIcon sx={{ fontSize: 18, color: TOKENS.textSecondary }} />
        <Typography
          component="h2"
          sx={{ m: 0, fontSize: '1rem', fontWeight: 600, color: TOKENS.textPrimary }}
        >
          Session policy
        </Typography>
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <TextField
          select
          size="small"
          label="Idle timeout"
          value={idle}
          disabled={saving}
          onChange={(e) => {
            setIdle(e.target.value);
            setNotice('');
          }}
        >
          {IDLE_OPTIONS.map((o) => (
            <MenuItem key={o.value} value={o.value}>
              {o.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Maximum session length"
          value={max}
          disabled={saving}
          onChange={(e) => {
            setMax(e.target.value);
            setNotice('');
          }}
        >
          {MAX_OPTIONS.map((o) => (
            <MenuItem key={o.value} value={o.value}>
              {o.label}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      <Typography sx={{ mt: 2, fontSize: '0.75rem', color: TOKENS.textSecondary }}>
        Changes apply to everyone right away. People already past the new limit are signed out 15
        minutes later.
      </Typography>

      <Box sx={{ mt: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Button
          variant="contained"
          size="small"
          disabled={!dirty || saving}
          onClick={() => void save()}
          sx={{ textTransform: 'none' }}
        >
          Save
        </Button>
        {notice && (
          <Typography role="status" sx={{ fontSize: '0.8125rem', color: TOKENS.success }}>
            {notice}
          </Typography>
        )}
      </Box>
    </Box>
  );
}
