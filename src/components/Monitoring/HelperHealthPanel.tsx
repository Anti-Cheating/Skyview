/**
 * What the candidate's helper did during the interview.
 *
 * Before this existed, a helper that failed on the candidate's machine left
 * no trace anybody could reach: the log was on their laptop and deleted when
 * the session ended. The common question — "the monitoring looks empty for
 * this candidate, did it break or did they just behave?" — had no answer.
 *
 * Deliberately read-only and quiet. It reports on OUR software, not on the
 * candidate, and must not read as evidence about them.
 */
import { useEffect, useState } from 'react';
import { Box, CircularProgress } from '@mui/material';
import {
  CheckCircle as OkIcon,
  ErrorOutline as ProblemIcon,
  HelpOutline as UnknownIcon,
  DescriptionOutlined as LogIcon,
} from '@mui/icons-material';

import { TOKENS } from '../../theme';
import { Secondary, Caption } from '../layout/Typography';
import {
  HelperTelemetryService,
  EVENT_LABEL,
  isProblem,
  summarise,
  type HelperTelemetry,
} from '../../services/helperTelemetry.service';

const TONE = {
  ok: { color: TOKENS.success, Icon: OkIcon },
  problem: { color: TOKENS.error, Icon: ProblemIcon },
  unknown: { color: TOKENS.textSecondary, Icon: UnknownIcon },
} as const;

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

export default function HelperHealthPanel({ sessionId }: { sessionId: string }) {
  const [data, setData] = useState<HelperTelemetry | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    HelperTelemetryService.forSession(sessionId)
      .then((res) => {
        if (!live) return;
        // ApiResponse<T> wraps the payload in `data`.
        setData(res?.data ?? null);
      })
      .catch(() => { if (live) setFailed(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [sessionId]);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 2 }}>
        <CircularProgress size={16} />
        <Caption sx={{ color: TOKENS.textSecondary }}>Checking helper health…</Caption>
      </Box>
    );
  }

  // A failed fetch is NOT reported as a healthy helper. Saying nothing here
  // would read as "all fine", which is the one wrong answer.
  if (failed || !data) {
    return (
      <Box sx={{ p: 2 }}>
        <Caption sx={{ color: TOKENS.textSecondary }}>
          Helper health could not be loaded.
        </Caption>
      </Box>
    );
  }

  const verdict = summarise(data.events);
  const { color, Icon } = TONE[verdict.tone];

  return (
    <Box sx={{
      border: `1px solid ${TOKENS.border}`, borderRadius: '12px',
      bgcolor: TOKENS.bgCard, overflow: 'hidden',
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.5 }}>
        <Icon sx={{ fontSize: 18, color }} />
        <Box sx={{ minWidth: 0 }}>
          <Secondary sx={{ fontWeight: 600, color: TOKENS.textPrimary, fontSize: '0.85rem' }}>
            Helper health
          </Secondary>
          <Caption sx={{ display: 'block', color: TOKENS.textSecondary }}>
            {verdict.text}
          </Caption>
        </Box>
      </Box>

      {data.events.length > 0 && (
        <Box sx={{ borderTop: `1px solid ${TOKENS.border}`, px: 2, py: 1.25 }}>
          {data.events.map((e) => (
            <Box key={e.id} sx={{ display: 'flex', gap: 1.5, py: 0.5 }}>
              <Caption sx={{ color: TOKENS.textSecondary, minWidth: 44, fontVariantNumeric: 'tabular-nums' }}>
                {time(e.occurred_at)}
              </Caption>
              <Caption sx={{ color: isProblem(e.event) ? TONE.problem.color : TOKENS.textSecondary }}>
                {EVENT_LABEL[e.event] ?? e.event}
              </Caption>
            </Box>
          ))}
        </Box>
      )}

      {data.logs.length > 0 && (
        <Box sx={{
          borderTop: `1px solid ${TOKENS.border}`, px: 2, py: 1.25,
          display: 'flex', alignItems: 'center', gap: 1,
        }}>
          <LogIcon sx={{ fontSize: 16, color: TOKENS.textSecondary }} />
          <Caption sx={{ color: TOKENS.textSecondary }}>
            Session log available ({kb(data.logs[0].size_bytes)})
          </Caption>
        </Box>
      )}
    </Box>
  );
}
