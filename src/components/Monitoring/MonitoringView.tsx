/**
 * MonitoringView — Skyview interviewer monitoring page (extension-type interviews)
 *
 * Renders inside AppLayout's <Outlet />. The Skyview sidebar stays open on
 * the left (handled by AppLayout). This component fills the main area:
 *   - Top header: interview title, candidate name, status, exit button
 *   - Below: AnalyticsPanel (ported from Falcon) — contains the three tabs
 *     (Pulse / Window Analysis / Screenshots) plus Start/Stop monitoring buttons
 */

import { useEffect, useRef, useState } from 'react';
import { getHelperToken } from '../../services/helperBridge';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Box,
  Typography,
  IconButton,
  CircularProgress,
  Alert,
  Chip,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from '@mui/material';
import {
  ArrowBack as ArrowBackIcon,
  FiberManualRecord as DotIcon,
  StopCircleOutlined as EndIcon,
} from '@mui/icons-material';
import { useRiskSocket, type PanelActivity } from '../../hooks/useRiskSocket';
import { useSnackbar } from '../../contexts/SnackbarContext';
import { useHelper } from '../../hooks/useHelper';
import { useActivityHeartbeat } from '../../hooks/useActivityHeartbeat';
import { InterviewService } from '../../services/interview.service';
import { ENV } from '../../config/env';
import type { InterviewSession } from '../../types/interview.types';
import { USER_ROLES, isStaffRole } from '../../config/constants';
import { useAuth } from '../../contexts/AuthContext';
import AnalyticsPanel from './AnalyticsPanel';
import HelperHealthPanel from './HelperHealthPanel';
import CandidateSetupCard from './CandidateSetupCard';
import LiveCamPlayer from './LiveCamPlayer';
import { TOKENS } from '../../theme';

const LIGHT_BG = TOKENS.bgCard;
const LIGHT_BORDER = TOKENS.border;
const BRAND = TOKENS.brand;

const ACTIVITY_TEXT: Record<PanelActivity['action'], string> = {
  transcription_on: 'turned transcription on',
  transcription_off: 'turned transcription off',
  analysis_on: 'turned analysis on',
  analysis_off: 'turned analysis off',
  camera_on: "turned the candidate's camera on",
  camera_off: "turned the candidate's camera off",
  capture: "captured the candidate's screen",
  ended: 'ended the interview',
};

export default function MonitoringView() {
  const { processId, roundId } = useParams<{ processId: string; roundId: string }>();
  const interviewId = roundId;
  const navigate = useNavigate();
  const { user } = useAuth();
  // A live interview view counts as active even with no input from the
  // viewer — for staff only; nobody else has a sign-in session to keep alive.
  useActivityHeartbeat({ alwaysActive: isStaffRole(user?.role) });
  const userRole = user?.role || USER_ROLES.CANDIDATE;

  const [interview, setInterview] = useState<InterviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activated, setActivated] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);
  const [endDialogOpen, setEndDialogOpen] = useState(false);
  const [camMaximized, setCamMaximized] = useState(false);

  const riskData = useRiskSocket(interviewId ?? null);
  const { showInfo, showError, showSuccess } = useSnackbar();

  // Someone else watching (any company employee) acted — say who. When they
  // ended the interview, everyone leaves with them.
  useEffect(() => {
    const a = riskData.panelActivity;
    if (!a) return;
    showInfo(`${a.actor.name} ${ACTIVITY_TEXT[a.action]}`);
    if (a.action === 'ended') navigate('/interviews');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riskData.panelActivity]);

  // Candidate turned a permission off / back on: pop it up as well as the Alerts row.
  useEffect(() => {
    const p = riskData.permissionAlert;
    if (!p) return;
    const off = p.alerts.filter((a) => a.type === 'permission_revoked');
    if (off.length > 0) showError(off.map((a) => a.label).join(' · '));
    else showSuccess(p.alerts.map((a) => a.label).join(' · '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riskData.permissionAlert]);
  const helper = useHelper(2000);

  // Toggle state is server-authoritative now (Bug 12 fix). Cortex
  // broadcasts modality-state on every change AND on join — so multiple
  // tabs + reconnects stay in sync. We derive transcriptionOn/analysisOn
  // from riskData.modalityState; sessionStorage is retained only as an
  // "intent" fallback used to re-emit on first connect when Cortex has
  // no prior state for this session (e.g., fresh mount after full
  // session end). The server's response to our emit immediately supersedes
  // the fallback via the next modality-state event.
  const transcriptionOn = riskData.modalityState?.transcription ?? false;
  const analysisOn = riskData.modalityState?.analysis ?? false;
  const cameraOn = riskData.modalityState?.camera ?? false;

  // Cortex is the single authority on session lifecycle. On mount we
  // flip SCHEDULED → ACTIVE; a 10s heartbeat refreshes a Redis TTL; only
  // an explicit End or the scheduled-end deadline flips ACTIVE → COMPLETED.
  useEffect(() => {
    if (!interviewId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await InterviewService.activate(interviewId);
        if (cancelled) return;
        if (res.success) {
          setActivated(true);
          setActivateError(null);
        } else {
          setActivateError(res.message || 'Unable to start session');
        }
      } catch (err: any) {
        if (cancelled) return;
        // 409: session COMPLETED/CANCELLED beyond reload-grace. 404: session
        // gone. 401: stale JWT (refresh path already tried). Anything
        // else: network / server error. In all cases Skyview can't
        // meaningfully drive this session — surface it and redirect.
        const msg =
          err?.data?.error ||
          err?.message ||
          'Unable to start session';
        console.warn('[MonitoringView] activate failed', err);
        setActivateError(msg);
      }
    })();
    return () => { cancelled = true; };
  }, [interviewId]);

  // If activate failed, hold the user on an error screen for a moment
  // then send them back to the list. This replaces the old silent-fail
  // behavior (toggles appearing functional but doing nothing).
  useEffect(() => {
    if (!activateError) return;
    const id = window.setTimeout(() => navigate('/interviews'), 3000);
    return () => window.clearTimeout(id);
  }, [activateError, navigate]);

  useEffect(() => {
    if (!interviewId || !activated) return;
    const id = window.setInterval(async () => {
      try {
        const res = await InterviewService.heartbeat(interviewId);
        // Cortex now returns the session's current status on every beat.
        // If it drifted to COMPLETED/CANCELLED (other tab's deactivate,
        // scheduled-end cleanup, admin override), bail — there's nothing
        // useful this page can do any more.
        const status = res?.data?.status;
        if (status && status !== 'ACTIVE') {
          console.info(`[MonitoringView] session ${status} — redirecting out`);
          navigate('/interviews');
        }
      } catch {/* transient failure — try again next tick */}
    }, 10_000);
    return () => window.clearInterval(id);
  }, [interviewId, activated, navigate]);

  // RULE (product decision, intentional): an interview ends ONLY when an
  // interviewer presses End Interview or its scheduled end time passes.
  // Closing the tab, Back, navigating away, dropping offline, or the last
  // viewer leaving (viewer count reaching 0) must NOT end the session or
  // stop capture. It stays ACTIVE so the interviewer (or another panelist)
  // can come back. Reviewers: no beforeunload / unmount deactivate or stop-*
  // here is by design, not a missing cleanup.

  // Re-emit intent on (re)connect if Cortex tells us the session has no
  // active modality but we locally want it on. This covers:
  //   • Tab refresh — Cortex clears its in-memory modality when the last
  //     viewer disconnects; after reload we want to restore.
  //   • Fresh tab opening mid-session — catch-up from Cortex already
  //     lands on first connect, no action needed here.
  // Intent is stored in sessionStorage (since we removed local state).
  //
  // Only ONCE per connection — on the first canonical state, and only when
  // Cortex says no other viewer kept the state alive (`fresh`). Otherwise
  // that state, like every later one, is another panelist's choice: adopt
  // it as this tab's intent. Re-emitting there switched their "off" back on
  // (e.g. after a transient reconnect while they toggled it).
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!riskData.isConnected) restoredRef.current = false;
  }, [riskData.isConnected]);
  useEffect(() => {
    if (!interviewId || !riskData.isConnected || !activated) return;
    if (!riskData.modalityState) return; // wait for canonical state
    if (restoredRef.current || !riskData.modalityState.fresh) {
      restoredRef.current = true;
      sessionStorage.setItem(`skyview:txn:${interviewId}`, riskData.modalityState.transcription ? '1' : '0');
      sessionStorage.setItem(`skyview:anl:${interviewId}`, riskData.modalityState.analysis ? '1' : '0');
      sessionStorage.setItem(`skyview:cam:${interviewId}`, riskData.modalityState.camera ? '1' : '0');
      return;
    }
    restoredRef.current = true;
    if (consentBlocked) return;
    // On by default: only an explicit "off" ('0' — toggled off or ended)
    // keeps a modality off when the session starts fresh.
    const want = (key: string) => sessionStorage.getItem(`skyview:${key}:${interviewId}`) !== '0';
    if (want('txn') && !riskData.modalityState.transcription) {
      riskData.emitStartTranscription();
    }
    if (want('anl') && !riskData.modalityState.analysis) {
      riskData.emitStartAnalysis();
    }
    if (want('cam') && !riskData.modalityState.camera) {
      riskData.emitStartCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId, riskData.isConnected, activated, riskData.modalityState]);

  // Fetch interview details
  useEffect(() => {
    if (!interviewId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await InterviewService.getById(interviewId);
        if (cancelled) return;
        if (response.success && response.data) {
          setInterview(response.data);
          // Seed candidateStatus from the persisted extension_status so the
          // checklist renders correctly even if we open this page after the
          // candidate has already finished setup. Live updates from the
          // socket will overwrite this once they arrive.
          if (response.data.extension_status) {
            riskData.setInitialCandidateStatus({
              extension_installed: !!response.data.extension_status.extension_installed,
              screen_recording: !!response.data.extension_status.screen_recording,
              mic_granted: !!response.data.extension_status.mic_granted,
              keyboard_granted: !!response.data.extension_status.keyboard_granted,
              joined: !!response.data.extension_status.joined,
              updated_at: response.data.extension_status.updated_at ?? null,
            });
          }
          // Seed the consent state from the staff payload; live consent
          // transitions arrive via the consent-status socket event.
          const hasConsent = (response.data as { has_open_consent?: boolean }).has_open_consent;
          if (hasConsent !== undefined) {
            riskData.setInitialConsentStatus(
              hasConsent ? { status: 'given', at: new Date().toISOString() } : null
            );
          }
        } else {
          setError(response.message || 'Failed to load interview');
        }
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Failed to load interview');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // riskData.setInitialCandidateStatus is a stable useCallback ref — safe to omit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId]);

  // Bind the interviewer's helper to this session once it's loaded.
  // Helper → Cortex, runs preflight, mic-only mode. Replaces the
  // Chrome-extension handshake entirely.
  //
  // Rejoin condition: NOT bound yet, OR bound but the Cortex socket has
  // dropped (connected=false). The daemon gives up after 5 reconnect
  // attempts — if Cortex was restarting or network flapped during that
  // window, the daemon sits zombie with a session_id but no live socket.
  // Without the `connected` check here we'd never tell it to respawn,
  // so toggles and scheduler ticks never reach it.
  useEffect(() => {
    if (!interviewId || !helper.installed || !user || !interview) return;
    const alreadyBoundAndLive =
      helper.status?.session_id === interviewId &&
      helper.status?.connected === true;
    if (alreadyBoundAndLive) return;

    const interviewerPartId = interview.interview_session_participants?.find(
      (p) => p.interviewer_id === user.id
    )?.id;
    if (!interviewerPartId) return;

    // S-4: session-scoped token, not the account access token. See
    // getHelperToken.
    void (async () => {
      const token = await getHelperToken(interviewId);
      if (!token) return;

      helper.join({
        session_id: interviewId,
        participant_id: interviewerPartId,
        role: 'interviewer',
        token,
        cortex_url: ENV.AUTH_API_URL,
      });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId, helper.installed, helper.status?.session_id, helper.status?.connected, user, interview]);

  // Toggle handlers: emit the socket event AND record intent in
  // sessionStorage so a subsequent reload / reconnect can restore. The
  // UI itself re-renders on the server's modality-state broadcast, not
  // on local state.
  // Consent gate: after a decline/withdrawal the toggles are locked —
  // re-enabling would be pointless (Cortex's sessionGuard 409s every
  // capture write without an open consent row).
  const consentBlocked =
    riskData.consentStatus?.status === 'revoked' ||
    riskData.consentStatus?.status === 'declined';

  const handleToggleTranscription = (next: boolean) => {
    if (next && consentBlocked) return;
    if (interviewId) {
      sessionStorage.setItem(`skyview:txn:${interviewId}`, next ? '1' : '0');
    }
    if (next) riskData.emitStartTranscription();
    else riskData.emitStopTranscription();
  };

  const handleToggleAnalysis = (next: boolean) => {
    if (next && consentBlocked) return;
    if (interviewId) {
      sessionStorage.setItem(`skyview:anl:${interviewId}`, next ? '1' : '0');
    }
    if (next) riskData.emitStartAnalysis();
    else riskData.emitStopAnalysis();
  };

  const handleToggleCamera = (next: boolean) => {
    if (next && consentBlocked) return;
    if (interviewId) {
      sessionStorage.setItem(`skyview:cam:${interviewId}`, next ? '1' : '0');
    }
    if (next) riskData.emitStartCamera();
    else riskData.emitStopCamera();
  };

  useEffect(() => {
    if (riskData.cameraBlocked) {
      showInfo("The camera can't start: the candidate hasn't agreed to webcam monitoring yet. They'll be asked when they next join.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riskData.cameraBlocked]);

  // Camera turned off (here or by another panelist): drop the large layout.
  useEffect(() => {
    if (!cameraOn) setCamMaximized(false);
  }, [cameraOn]);

  // Back only leaves this page; it never ends the interview or stops capture
  // (see the RULE above: only End Interview or the scheduled end does).
  // Stopping capture here would also stop it for every panelist still
  // watching. The on-intent stays stored, so re-entering resumes it.
  const handleExit = () => {
    // Back lands on the round we came from, not the interviews list.
    navigate(`/interviews/${processId}/rounds/${roundId}`);
  };

  // Explicit, deliberate end — the primary "I'm done" action. Gated by a
  // confirm dialog so a misclick can't finalize a live interview. This
  // matters more now that a lapsed heartbeat no longer auto-ends sessions:
  // the interviewer's intentional click (or the scheduled-end deadline) is
  // the main path to COMPLETED. Stops both modalities, persists the
  // off-intent, fires an explicit /deactivate, then leaves.
  const handleEndInterview = () => {
    setEndDialogOpen(false);
    if (transcriptionOn) riskData.emitStopTranscription();
    if (analysisOn) riskData.emitStopAnalysis();
    if (cameraOn) riskData.emitStopCamera();
    if (interviewId) {
      sessionStorage.setItem(`skyview:txn:${interviewId}`, '0');
      sessionStorage.setItem(`skyview:anl:${interviewId}`, '0');
      sessionStorage.setItem(`skyview:cam:${interviewId}`, '0');
      InterviewService.deactivate(interviewId).catch(() => {});
    }
    navigate('/interviews');
  };

  // Back-compat "monitoring active" signal = either toggle on. Used only
  // by the status chip + AnalyticsPanel's header dot.
  const isMonitoring = transcriptionOn || analysisOn || cameraOn;

  // Permission check: only staff (Owner / Admin / Member) should reach this view
  useEffect(() => {
    if (!isStaffRole(userRole)) {
      navigate('/', { replace: true });
    }
  }, [userRole, navigate]);

  if (loading) {
    return (
      <Box
        role="status"
        aria-live="polite"
        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}
      >
        <CircularProgress sx={{ color: BRAND }} aria-label="Loading interview" />
      </Box>
    );
  }

  if (error || !interview) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error">{error || 'Interview not found'}</Alert>
      </Box>
    );
  }

  if (activateError) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="error">
          {activateError} — redirecting to your interviews...
        </Alert>
      </Box>
    );
  }

  // Resolve candidate name from participants
  const candidateParticipant = interview.interview_session_participants?.find(
    (p) => p.candidate_id && p.candidate
  );
  const candidateName = candidateParticipant?.candidate
    ? `${candidateParticipant.candidate.first_name} ${candidateParticipant.candidate.last_name}`.trim()
    : 'Candidate';


  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: LIGHT_BG,
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 2,
          px: { xs: 2, md: 3 },
          py: 1.5,
          borderBottom: `1px solid ${LIGHT_BORDER}`,
          bgcolor: LIGHT_BG,
          color: '#1F2937',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <IconButton
          onClick={handleExit}
          size="small"
          // Leaves the monitoring view without ending the session — the
          // interviewer can re-enter from the round page. Only End
          // Interview finalizes.
          aria-label="Leave monitoring and return to interviews"
          sx={{
            color: '#6B7280',
            '&:hover': { bgcolor: 'rgba(0,0,0,0.04)', color: '#1F2937' },
          }}
        >
          <ArrowBackIcon />
        </IconButton>

        <Box sx={{ flex: 1, minWidth: 0 }}>
          {/* Page title rendered as a real <h1> so MonitoringView gets
              a single canonical page heading like every other route.
              The visual size from variant="h3" is preserved. */}
          <Typography
            component="h1"
            variant="h3"
            sx={{
              m: 0,
              color: '#1F2937',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {interview.title}
          </Typography>
          <Typography variant="caption" sx={{ display: { xs: 'none', sm: 'block' }, color: '#6B7280' }}>
            {`${candidateName} · Trueyy Helper`}
          </Typography>
        </Box>

        {/* Connection / monitoring status. Each chip carries an
            aria-label so SR users + colour-blind users get the state
            without relying on the green/red dot. The "Monitoring" pulse
            animation is wrapped in prefers-reduced-motion so vestibular
            users get a steady dot instead. */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
          <Chip
            icon={<DotIcon sx={{ fontSize: '12px !important' }} aria-hidden />}
            label={riskData.isConnected ? 'Connected' : 'Disconnected'}
            size="small"
            aria-label={
              riskData.isConnected
                ? 'Cortex socket connected'
                : 'Cortex socket disconnected'
            }
            sx={{
              height: 24,
              fontWeight: 600,
              bgcolor: riskData.isConnected ? 'rgba(76, 217, 100, 0.15)' : 'rgba(239, 68, 68, 0.15)',
              color: riskData.isConnected ? BRAND : '#EF4444',
              '& .MuiChip-icon': { color: 'inherit' },
            }}
          />
          {isMonitoring && (
            <Chip
              icon={<DotIcon sx={{ fontSize: '12px !important' }} aria-hidden />}
              label="Monitoring"
              size="small"
              aria-label="Monitoring active"
              sx={{
                height: 24,
                fontWeight: 600,
                bgcolor: 'rgba(76, 217, 100, 0.15)',
                color: BRAND,
                '& .MuiChip-icon': {
                  color: BRAND,
                  animation: 'pulse 1.5s ease-in-out infinite',
                  '@media (prefers-reduced-motion: reduce)': {
                    animation: 'none',
                  },
                },
                '@keyframes pulse': {
                  '0%, 100%': { opacity: 1 },
                  '50%': { opacity: 0.3 },
                },
              }}
            />
          )}
          {/* "Open meeting link" moved to AnalyticsPanel header next to
              Capture / Start / Stop so all interviewer actions live in
              one toolbar. */}
        </Box>

        {/* End Interview — explicit, confirmed finalize. Distinct from the
            back-arrow exit so ending is always a deliberate, acknowledged
            action. */}
        <Button
          onClick={() => setEndDialogOpen(true)}
          variant="contained"
          color="error"
          size="small"
          startIcon={<EndIcon />}
          sx={{ flexShrink: 0, textTransform: 'none', fontWeight: 600 }}
        >
          End Interview
        </Button>
      </Box>

      {/* End-interview confirmation. Finalizing a live session is
          irreversible (it can only be resumed inside the 60s reload grace),
          so we always ask first. */}
      <Dialog
        open={endDialogOpen}
        onClose={() => setEndDialogOpen(false)}
        aria-labelledby="end-interview-title"
        aria-describedby="end-interview-desc"
      >
        <DialogTitle id="end-interview-title">End this interview?</DialogTitle>
        <DialogContent>
          <DialogContentText id="end-interview-desc">
            Are you sure you want to end the interview? This stops live
            monitoring and finalizes the session — it can&apos;t be resumed
            afterwards. All captured activity is preserved for post-interview
            analysis.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setEndDialogOpen(false)}
            sx={{ textTransform: 'none', color: '#6B7280' }}
          >
            Keep monitoring
          </Button>
          <Button
            onClick={handleEndInterview}
            variant="contained"
            color="error"
            startIcon={<EndIcon />}
            sx={{ textTransform: 'none', fontWeight: 600 }}
          >
            End interview
          </Button>
        </DialogActions>
      </Dialog>

      {/* Full monitoring UI */}
      <>
          {/* Consent transitions — loud and persistent. Withdrawal means
              capture has already been halted server-side. */}
          {riskData.consentStatus?.status === 'revoked' && (
            <Alert severity="error" sx={{ mx: { xs: 2, md: 3 }, mt: 1.5 }}>
              Candidate withdrew monitoring consent at{' '}
              {new Date(riskData.consentStatus.at).toLocaleTimeString()} — capture stopped.
              No further data will be collected unless they re-consent.
            </Alert>
          )}
          {riskData.consentStatus?.status === 'declined' && (
            <Alert severity="warning" sx={{ mx: { xs: 2, md: 3 }, mt: 1.5 }}>
              Candidate declined monitoring consent — monitoring cannot start for this interview.
            </Alert>
          )}

          {/* What the candidate's helper reported about itself. Read-only,
              and about OUR software rather than the candidate: it answers
              "is the monitoring empty because it broke, or because they
              behaved?", which previously had no answer at all. */}
          {interviewId && (
            <Box sx={{ mb: 2 }}>
              <HelperHealthPanel sessionId={interviewId} />
            </Box>
          )}

          {/* Pre-join checklists */}
          {!riskData.candidateStatus?.joined
            ? <CandidateSetupCard status={riskData.candidateStatus} consent={riskData.consentStatus?.status ?? 'pending'} />
            : !riskData.candidateStatus?.screen_recording
              ? <CandidateSetupCard status={riskData.candidateStatus} consent={riskData.consentStatus?.status ?? 'pending'} revoked />
              : null
          }

          {/* Interviewer setup gate removed. Their voice now reaches Cortex
              via the candidate-side SystemAudioCapture (SCStream of system
              audio output), so they don't need to install Trueyy Helper or
              grant mic permission on their own machine. AnalyticsPanel
              renders unconditionally. The useHelper hook + helper.join
              call above stay in case a helper IS installed (it'll bind to
              the session and add a redundant interviewer-side mic stream
              that Cortex's transcriptFusion dedup will merge). */}
          {/* The live camera floats over the panel (draggable mini player);
              maximized, it takes the main area and the panel becomes a rail. */}
          <Box
            sx={{
              flex: 1, minHeight: 0, overflow: 'hidden', position: 'relative',
              ...(camMaximized && {
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 420px' },
                gridTemplateRows: { xs: 'minmax(0, 45%) minmax(0, 1fr)', md: 'minmax(0, 1fr)' },
              }),
            }}
          >
            {cameraOn && (
              <LiveCamPlayer
                candidateName={candidateName}
                isConnected={riskData.isConnected}
                cameraState={riskData.cameraState}
                onCamFrame={riskData.onCamFrame}
                watchCamera={riskData.watchCamera}
                unwatchCamera={riskData.unwatchCamera}
                maximized={camMaximized}
                onMaximizedChange={setCamMaximized}
              />
            )}
            <Box sx={{ minWidth: 0, minHeight: 0, height: '100%', overflow: 'hidden', ...(camMaximized && { borderLeft: { md: `1px solid ${LIGHT_BORDER}` } }) }}>
              <AnalyticsPanel
                interview={interview}
                riskData={riskData}
                isMonitoring={isMonitoring}
                transcriptionOn={transcriptionOn}
                analysisOn={analysisOn}
                cameraOn={cameraOn}
                onToggleTranscription={handleToggleTranscription}
                onToggleAnalysis={handleToggleAnalysis}
                onToggleCamera={handleToggleCamera}
                onClose={handleExit}
              />
            </Box>
          </Box>
      </>
    </Box>
  );
}
