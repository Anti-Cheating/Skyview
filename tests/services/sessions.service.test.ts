import { describe, test, expect, vi, beforeEach } from 'vitest';

const get = vi.fn();
const post = vi.fn();
const patch = vi.fn();
const del = vi.fn();
vi.mock('../../src/services/api.service', () => ({
  ApiService: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    patch: (...a: unknown[]) => patch(...a),
    delete: (...a: unknown[]) => del(...a),
  },
}));

import { SessionsService, setSignOutReason, takeSignOutReason } from '../../src/services/sessions.service';

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

describe('SessionsService', () => {
  test('listMine / endMine / endOthers / heartbeat hit the self endpoints', async () => {
    get.mockResolvedValue({ success: true, data: [{ id: 's1' }] });
    del.mockResolvedValue({ success: true });
    post.mockResolvedValueOnce({ success: true, data: { ended: 2 } }).mockResolvedValueOnce({ success: true });
    expect(await SessionsService.listMine()).toEqual([{ id: 's1' }]);
    expect(get.mock.calls[0][0]).toBe('/auth/sessions');
    await SessionsService.endMine('s1');
    expect(del.mock.calls[0][0]).toBe('/auth/sessions/s1');
    expect(await SessionsService.endOthers()).toBe(2);
    expect(post.mock.calls[0][0]).toBe('/auth/sessions/end-others');
    await SessionsService.heartbeat();
    expect(post.mock.calls[1][0]).toBe('/auth/sessions/heartbeat');
  });

  test('member endpoints and policy', async () => {
    get.mockResolvedValue({ success: true, data: [] });
    del.mockResolvedValue({ success: true });
    post.mockResolvedValue({ success: true, data: { ended: 3 } });
    patch.mockResolvedValue({ success: true, data: { sessionIdleMinutes: 30, sessionMaxHours: 24 } });
    await SessionsService.listMember('u1');
    expect(get.mock.calls[0][0]).toBe('/api/companies/me/members/u1/sessions');
    await SessionsService.endMember('u1', 's9');
    expect(del.mock.calls[0][0]).toBe('/api/companies/me/members/u1/sessions/s9');
    expect(await SessionsService.endAllMember('u1')).toBe(3);
    expect(post.mock.calls[0][0]).toBe('/api/companies/me/members/u1/sessions/end-all');
    const p = { sessionIdleMinutes: 30 as const, sessionMaxHours: 24 as const };
    expect(await SessionsService.updatePolicy(p)).toEqual(p);
    expect(patch.mock.calls[0][0]).toBe('/api/companies/me/security');
    expect(patch.mock.calls[0][1]).toEqual(p);
  });
});

describe('sign-out reason', () => {
  test('set then take reads once and clears', () => {
    setSignOutReason('SESSION_IDLE');
    expect(takeSignOutReason()).toBe('SESSION_IDLE');
    expect(takeSignOutReason()).toBeNull();
  });
  test('getPolicy / updatePolicy reject when the response has no data', async () => {
    get.mockResolvedValue({ success: true });
    patch.mockResolvedValue({ success: true });
    await expect(SessionsService.getPolicy()).rejects.toThrow('Could not load the session policy');
    await expect(
      SessionsService.updatePolicy({ sessionIdleMinutes: 15, sessionMaxHours: 8 }),
    ).rejects.toThrow('Could not save the session policy');
  });
});
