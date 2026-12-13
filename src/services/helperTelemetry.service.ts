// What the candidate's helper reported during a session. Staff-only read;
// ApiService attaches the Bearer token and handles the 401 refresh-retry.
import { ApiService } from './api.service';

/** Mirrors the CHECK constraint in Cortex's helper telemetry migration. */
export type HelperEventName =
  | 'daemon_started'
  | 'daemon_stopped'
  | 'permission_granted'
  | 'permission_denied'
  | 'update_check_failed'
  | 'update_applied'
  | 'vm_detected'
  | 'session_join_failed'
  | 'capture_unavailable'
  | 'crashed';

export interface HelperEvent {
  id: string;
  event: HelperEventName;
  occurred_at: string;
  install_id: string | null;
  participant_id: string;
}

export interface HelperLog {
  id: string;
  r2_key: string;
  size_bytes: number;
  created_at: string;
  participant_id: string;
}

export interface HelperTelemetry {
  events: HelperEvent[];
  logs: HelperLog[];
}

export const HelperTelemetryService = {
  forSession: (sessionId: string) =>
    ApiService.get<HelperTelemetry>(`/interview-sessions/${sessionId}/helper-telemetry`),
};

/** Events that mean the helper did not do its job. */
const BAD: ReadonlySet<HelperEventName> = new Set<HelperEventName>([
  'permission_denied',
  'update_check_failed',
  'session_join_failed',
  'capture_unavailable',
  'crashed',
]);

export const isProblem = (e: HelperEventName): boolean => BAD.has(e);

/** Human wording for each event, so the UI never shows a raw enum. */
export const EVENT_LABEL: Record<HelperEventName, string> = {
  daemon_started: 'Helper started',
  daemon_stopped: 'Helper stopped',
  permission_granted: 'Permission granted',
  permission_denied: 'Permission refused',
  update_check_failed: 'Update failed',
  update_applied: 'Updated',
  vm_detected: 'Virtual machine detected',
  session_join_failed: 'Could not join the session',
  capture_unavailable: 'Capture unavailable',
  crashed: 'Helper stopped unexpectedly',
};

/**
 * One-line verdict for the session.
 *
 * "No data" is kept distinct from "healthy" on purpose. A helper that never
 * reported is the case most worth noticing — it looks like silence either
 * way, and calling that healthy would hide the failure this panel exists to
 * surface.
 */
export function summarise(events: HelperEvent[]): {
  tone: 'ok' | 'problem' | 'unknown';
  text: string;
} {
  if (events.length === 0) {
    return { tone: 'unknown', text: 'The helper did not report during this interview' };
  }
  const problems = events.filter((e) => isProblem(e.event));
  if (problems.length > 0) {
    return {
      tone: 'problem',
      text:
        problems.length === 1
          ? EVENT_LABEL[problems[0].event]
          : `${problems.length} problems reported`,
    };
  }
  return { tone: 'ok', text: 'The helper ran without reporting a problem' };
}
