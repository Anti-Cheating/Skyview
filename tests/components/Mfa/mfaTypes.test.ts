import { describe, test, expect } from 'vitest';
import { isMfaChallenge } from '../../../src/types/mfa.types';

/**
 * This guard is what stops a challenge being mistaken for a session. The
 * Google sign-in path stored its response unconditionally until the
 * discriminated type forced the branch, so the behaviour is pinned here.
 */
describe('isMfaChallenge', () => {
  test('recognises a challenge', () => {
    expect(
      isMfaChallenge({
        mfaRequired: true,
        enrolmentRequired: false,
        challengeToken: 'a'.repeat(64),
        expiresIn: 300,
      }),
    ).toBe(true);
  });

  test('recognises an enrolment challenge', () => {
    expect(
      isMfaChallenge({
        mfaRequired: true,
        enrolmentRequired: true,
        challengeToken: 'b'.repeat(64),
        expiresIn: 300,
      }),
    ).toBe(true);
  });

  test('a real session is not a challenge', () => {
    expect(
      isMfaChallenge({
        user: { id: 'u1', email: 'a@b.c' } as any,
        accessToken: 'at',
        refreshToken: 'rt',
      }),
    ).toBe(false);
  });

  test('a session is never treated as a challenge just because it has tokens', () => {
    // Guards the exact bug: storing a challenge as auth data because the
    // caller only looked for an accessToken.
    const session = { user: {} as any, accessToken: 'x', refreshToken: 'y' };
    expect(isMfaChallenge(session)).toBe(false);
  });
});
