import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const heartbeat = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/services/sessions.service', () => ({
  SessionsService: { heartbeat: (...a: unknown[]) => heartbeat(...a) },
}));

import { useActivityHeartbeat } from '../../src/hooks/useActivityHeartbeat';

beforeEach(() => { vi.useFakeTimers(); heartbeat.mockClear(); });
afterEach(() => { vi.useRealTimers(); });

describe('useActivityHeartbeat', () => {
  test('heartbeat fires once within 60s after a keydown, not without input', () => {
    const { unmount } = renderHook(() => useActivityHeartbeat());
    vi.advanceTimersByTime(120_000);
    expect(heartbeat).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b' }));
    vi.advanceTimersByTime(60_000);
    expect(heartbeat).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(heartbeat).toHaveBeenCalledTimes(1);
    unmount();
  });

  test('alwaysActive beats every 60s with no input', () => {
    const { unmount } = renderHook(() => useActivityHeartbeat({ alwaysActive: true }));
    vi.advanceTimersByTime(180_000);
    expect(heartbeat).toHaveBeenCalledTimes(3);
    unmount();
  });

  test('two mounted hooks share one beat', () => {
    const a = renderHook(() => useActivityHeartbeat());
    const b = renderHook(() => useActivityHeartbeat({ alwaysActive: true }));
    vi.advanceTimersByTime(60_000);
    expect(heartbeat).toHaveBeenCalledTimes(1);
    a.unmount(); b.unmount();
  });
});
