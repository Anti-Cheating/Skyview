/**
 * SessionList — presentational list of sign-in sessions.
 * Props in, callbacks out; shared by the Profile card and the Team dialog.
 */

import { useState } from 'react';
import { Box, Button, Chip, Typography } from '@mui/material';
import {
  LaptopMacOutlined as WebIcon,
  DesktopWindowsOutlined as DesktopIcon,
} from '@mui/icons-material';
import { TOKENS } from '../../theme';
import type { SessionView } from '../../types/sessions.types';

export interface SessionListProps {
  sessions: SessionView[];
  onEnd: (id: string) => Promise<void>;
  loading?: boolean;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.floor(Math.max(0, now - t) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

export default function SessionList({ sessions, onEnd, loading }: SessionListProps) {
  const [busy, setBusy] = useState<string | null>(null);

  const end = async (id: string) => {
    setBusy(id);
    try {
      await onEnd(id);
    } catch {
      // The caller reports its own errors; never leak an unhandled rejection.
    } finally {
      setBusy(null);
    }
  };

  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {sessions.map((s, i) => {
        const Icon = s.client === 'desktop' ? DesktopIcon : WebIcon;
        return (
          <Box
            component="li"
            key={s.id}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              py: 1.5,
              borderTop: i === 0 ? 'none' : `1px solid ${TOKENS.borderLight}`,
            }}
          >
            <Icon sx={{ fontSize: 20, color: TOKENS.textSecondary }} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography sx={{ fontSize: '0.875rem', fontWeight: 600, color: TOKENS.textPrimary }}>
                {s.device}
              </Typography>
              <Typography sx={{ fontSize: '0.75rem', color: TOKENS.textSecondary }}>
                {s.location ?? 'Unknown location'}
              </Typography>
              <Typography sx={{ fontSize: '0.75rem', color: TOKENS.textMuted }}>
                {relativeTime(s.lastActiveAt)}
              </Typography>
            </Box>
            {s.current ? (
              <Chip label="This device" size="small" />
            ) : (
              <Button
                size="small"
                aria-label={`Sign out ${s.device}`}
                disabled={loading || busy === s.id}
                onClick={() => void end(s.id)}
                sx={{ textTransform: 'none' }}
              >
                Sign out
              </Button>
            )}
          </Box>
        );
      })}
    </Box>
  );
}
