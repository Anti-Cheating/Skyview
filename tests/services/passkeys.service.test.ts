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

const startRegistration = vi.fn();
vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: (...a: unknown[]) => startRegistration(...a),
}));

import { PasskeysService } from '../../src/services/passkeys.service';

const pk = { id: 'p1', name: 'Laptop', createdAt: '', lastUsedAt: null, deviceType: 'multiDevice', backedUp: true };

beforeEach(() => vi.clearAllMocks());

describe('PasskeysService', () => {
  test('list returns the passkeys', async () => {
    get.mockResolvedValue({ success: true, data: [pk] });
    expect(await PasskeysService.list()).toEqual([pk]);
    expect(get.mock.calls[0][0]).toBe('/passkeys');
  });

  test('add fetches options, runs the ceremony with optionsJSON, then verifies', async () => {
    const options = { challenge: 'abc' };
    const credential = { id: 'cred' };
    post
      .mockResolvedValueOnce({ success: true, data: options })
      .mockResolvedValueOnce({ success: true, data: { passkey: pk, recoveryCodes: ['a-b'] } });
    startRegistration.mockResolvedValue(credential);

    const r = await PasskeysService.add('Laptop');

    expect(post.mock.calls[0][0]).toBe('/passkeys/register/options');
    expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: options });
    expect(post.mock.calls[1][0]).toBe('/passkeys/register/verify');
    expect(post.mock.calls[1][1]).toEqual({ response: credential, name: 'Laptop' });
    expect(r).toEqual({ passkey: pk, recoveryCodes: ['a-b'] });
  });

  test('add does not verify when the ceremony is cancelled', async () => {
    post.mockResolvedValueOnce({ success: true, data: { challenge: 'abc' } });
    const err = Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });
    startRegistration.mockRejectedValue(err);
    await expect(PasskeysService.add()).rejects.toBe(err);
    expect(post).toHaveBeenCalledTimes(1);
  });

  test('rename and remove hit the item endpoint', async () => {
    patch.mockResolvedValue({ success: true, data: { ...pk, name: 'Work' } });
    del.mockResolvedValue({ success: true });
    expect((await PasskeysService.rename('p1', 'Work')).name).toBe('Work');
    expect(patch).toHaveBeenCalledWith('/passkeys/p1', { name: 'Work' });
    await PasskeysService.remove('p1');
    expect(del.mock.calls[0][0]).toBe('/passkeys/p1');
  });
});
