/**
 * MemberSessionsDialog — an Owner/Admin's view of one teammate's active
 * sessions, with per-session sign-out.
 */

import { useCallback, useEffect, useState } from 'react';
import { Alert, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { Secondary } from '../layout/Typography';
import { ActionButton } from '../common/ActionButton';
import { TOKENS } from '../../theme';
import SessionList from '../Sessions/SessionList';
import { SessionsService } from '../../services/sessions.service';
import type { SessionView } from '../../types/sessions.types';

export interface MemberSessionsDialogProps {
  open: boolean;
  userId: string | null;
  name: string;
  onClose: () => void;
  /** Bump to reload while open, e.g. after "Sign out everywhere" ends the sessions shown. */
  reloadKey?: number;
}

function messageOf(err: unknown, fallback: string): string {
  const e = err as { data?: { error?: string }; message?: string } | null;
  return e?.data?.error || e?.message || fallback;
}

export default function MemberSessionsDialog({ open, userId, name, onClose, reloadKey = 0 }: MemberSessionsDialogProps) {
  const [sessions, setSessions] = useState<SessionView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      setSessions(await SessionsService.listMember(id));
    } catch (err) {
      setSessions([]);
      setError(messageOf(err, 'Could not load sessions'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && userId) void load(userId);
    if (!open) {
      setSessions([]);
      setError(null);
    }
  }, [open, userId, load, reloadKey]);

  // Never rejects: SessionList calls this fire-and-forget.
  const endOne = async (sessionId: string) => {
    if (!userId) return;
    setError(null);
    try {
      await SessionsService.endMember(userId, sessionId);
      setSessions((list) => list.filter((s) => s.id !== sessionId));
    } catch (err) {
      setError(messageOf(err, 'Could not sign out this session'));
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="member-sessions-title">
      <DialogTitle id="member-sessions-title" sx={{ fontSize: '1rem', fontWeight: 600 }}>
        {`${name}'s sessions`}
      </DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {!loading && !error && sessions.length === 0 ? (
          <Secondary sx={{ color: TOKENS.textSecondary }}>No active sessions.</Secondary>
        ) : (
          <SessionList sessions={sessions} onEnd={endOne} loading={loading} />
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <ActionButton variant="secondary" onClick={onClose}>
          Close
        </ActionButton>
      </DialogActions>
    </Dialog>
  );
}
