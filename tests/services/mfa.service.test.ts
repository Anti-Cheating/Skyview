import { describe, test, expect, vi, beforeEach } from 'vitest';

const get = vi.fn();
const post = vi.fn();
vi.mock('../../src/services/api.service', () => ({
  ApiService: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
  },
}));

const startAuthentication = vi.fn();
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: (...a: unknown[]) => startAuthentication(...a),
}));

import { MfaService } from '../../src/services/mfa.service';

const token = 'a'.repeat(64);
const session = { user: { id: 'u1' }, accessToken: 'acc', refreshToken: 'ref' };

beforeEach(() => vi.clearAllMocks());

describe('MfaService passkeys', () => {
  test('verifyLoginWithPasskey runs the ceremony against the challenge', async () => {
    const options = { challenge: 'c' };
    const credential = { id: 'cred' };
    post
      .mockResolvedValueOnce({ success: true, data: options })
      .mockResolvedValueOnce({ success: true, data: session });
    startAuthentication.mockResolvedValue(credential);

    expect(await MfaService.verifyLoginWithPasskey(token)).toBe(session);
    expect(post.mock.calls[0]).toEqual(['/auth/login/mfa/passkey/options', { challengeToken: token }]);
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: options });
    expect(post.mock.calls[1]).toEqual([
      '/auth/login/mfa/passkey/verify',
      { challengeToken: token, response: credential },
    ]);
  });

  test('a cancelled prompt sends nothing to verify', async () => {
    post.mockResolvedValueOnce({ success: true, data: { challenge: 'c' } });
    startAuthentication.mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await expect(MfaService.verifyLoginWithPasskey(token)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(post).toHaveBeenCalledTimes(1);
  });

  test('reauthWithPasskey returns the reauth token without risking the session on a 401', async () => {
    const credential = { id: 'cred' };
    post
      .mockResolvedValueOnce({ success: true, data: { challenge: 'c' } })
      .mockResolvedValueOnce({ success: true, data: { reauthToken: 'r'.repeat(64) } });
    startAuthentication.mockResolvedValue(credential);

    expect(await MfaService.reauthWithPasskey()).toBe('r'.repeat(64));
    expect(post.mock.calls[0][0]).toBe('/mfa/reauth/passkey/options');
    expect(post.mock.calls[1][0]).toBe('/mfa/reauth/passkey/verify');
    expect(post.mock.calls[1][1]).toEqual({ response: credential });
    // A failed check must not refresh-and-retry, then sign the admin out.
    expect(post.mock.calls[1][2]).toEqual({ skipAuthRecovery: true });
  });

  test('resetUser sends either the code or the reauth token', async () => {
    post.mockResolvedValue({ success: true, data: { reset: true } });
    await MfaService.resetUser('u2', { code: '123456' });
    await MfaService.resetUser('u2', { reauthToken: 'r' });
    expect(post.mock.calls[0]).toEqual(['/mfa/users/u2/reset', { code: '123456' }]);
    expect(post.mock.calls[1]).toEqual(['/mfa/users/u2/reset', { reauthToken: 'r' }]);
  });
});
