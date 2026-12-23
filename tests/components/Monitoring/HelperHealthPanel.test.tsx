/**
 * The Helper health panel.
 *
 * The behaviour worth pinning is what the panel says when it does NOT have
 * good news. A silent helper and a healthy helper look identical from the
 * monitoring data alone, so "nothing reported" and "fetch failed" must both
 * be distinguishable from "ran fine" — otherwise the panel reassures a
 * reviewer in exactly the case it exists to flag.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

vi.mock('../../../src/services/api.service', () => ({
  ApiService: { get: vi.fn() },
}));

import { ApiService } from '../../../src/services/api.service';
import HelperHealthPanel from '../../../src/components/Monitoring/HelperHealthPanel';
import { summarise, type HelperEvent } from '../../../src/services/helperTelemetry.service';

const ev = (event: string, at = '2026-12-13T10:02:00Z'): HelperEvent => ({
  id: `${event}-${at}`,
  event: event as HelperEvent['event'],
  occurred_at: at,
  install_id: 'i-1',
  participant_id: 'p-1',
});

const ok = (events: HelperEvent[], logs: unknown[] = []) =>
  (ApiService.get as ReturnType<typeof vi.fn>).mockResolvedValue({
    success: true, data: { events, logs },
  });

beforeEach(() => vi.clearAllMocks());

describe('summarise', () => {
  test('no events is "did not report", never "healthy"', () => {
    const r = summarise([]);
    expect(r.tone).toBe('unknown');
    expect(r.text).toMatch(/did not report/i);
  });

  test('a clean run reads as healthy', () => {
    expect(summarise([ev('daemon_started'), ev('daemon_stopped')]).tone).toBe('ok');
  });

  test('one problem is named, several are counted', () => {
    expect(summarise([ev('daemon_started'), ev('crashed')]).text).toBe('Helper stopped unexpectedly');
    expect(summarise([ev('crashed'), ev('permission_denied')]).text).toBe('2 problems reported');
  });

  test('an informational event is not a problem', () => {
    expect(summarise([ev('update_applied'), ev('vm_detected')]).tone).toBe('ok');
  });
});

describe('HelperHealthPanel', () => {
  test('shows the events it was given, in human wording', async () => {
    ok([ev('daemon_started'), ev('permission_denied', '2026-12-13T10:05:00Z')]);
    render(<HelperHealthPanel sessionId="s-1" />);
    expect(await screen.findByText('Helper started')).toBeInTheDocument();
    // Twice over: once as the headline verdict, once in the timeline below.
    expect(screen.getAllByText('Permission refused')).toHaveLength(2);
    // Never the raw enum.
    expect(screen.queryByText('permission_denied')).not.toBeInTheDocument();
  });

  test('a helper that never reported is called out, not passed as healthy', async () => {
    ok([]);
    render(<HelperHealthPanel sessionId="s-1" />);
    expect(await screen.findByText(/did not report/i)).toBeInTheDocument();
    expect(screen.queryByText(/without reporting a problem/i)).not.toBeInTheDocument();
  });

  test('a failed fetch does not render as a healthy helper', async () => {
    (ApiService.get as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
    render(<HelperHealthPanel sessionId="s-1" />);
    expect(await screen.findByText(/could not be loaded/i)).toBeInTheDocument();
    expect(screen.queryByText(/without reporting a problem/i)).not.toBeInTheDocument();
  });

  test('mentions the session log when one was uploaded', async () => {
    ok([ev('daemon_started')], [{ id: 'l-1', r2_key: 'k', size_bytes: 4096, created_at: '', participant_id: 'p-1' }]);
    render(<HelperHealthPanel sessionId="s-1" />);
    expect(await screen.findByText(/Session log available \(4 KB\)/)).toBeInTheDocument();
  });

  test('says nothing about a log when none was uploaded', async () => {
    ok([ev('daemon_started')]);
    render(<HelperHealthPanel sessionId="s-1" />);
    await screen.findByText('Helper started');
    expect(screen.queryByText(/Session log available/)).not.toBeInTheDocument();
  });

  test('refetches when the session changes', async () => {
    ok([ev('daemon_started')]);
    const { rerender } = render(<HelperHealthPanel sessionId="s-1" />);
    await screen.findByText('Helper started');
    rerender(<HelperHealthPanel sessionId="s-2" />);
    await waitFor(() => expect(ApiService.get).toHaveBeenCalledTimes(2));
    expect(ApiService.get).toHaveBeenLastCalledWith('/interview-sessions/s-2/helper-telemetry');
  });
});
