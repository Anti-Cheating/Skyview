import { describe, test, expect } from 'vitest';
import { coverageStyle } from '../../../src/components/Mfa/coverage';

/**
 * The label for "no second factor" is policy-dependent, which is the whole
 * reason this helper exists. Three surfaces read it (team list, Profile
 * summary, admin console) and they previously disagreed, calling the same
 * state "Not protected" in one place and "None" in another.
 */
describe('coverageStyle', () => {
  test('an authenticator reads the same whatever the policy', () => {
    expect(coverageStyle('totp', false).label).toBe('Authenticator');
    expect(coverageStyle('totp', true).label).toBe('Authenticator');
  });

  test('a passkey reads "Passkey" in the protected style, whatever the policy', () => {
    expect(coverageStyle('passkey', false).label).toBe('Passkey');
    expect(coverageStyle('passkey', true).label).toBe('Passkey');
    expect(coverageStyle('passkey', false).fg).toBe(coverageStyle('totp', false).fg);
  });

  test('Google reads the same whatever the policy', () => {
    expect(coverageStyle('google', false).label).toBe('Google');
    expect(coverageStyle('google', true).label).toBe('Google');
  });

  test('with the policy off, no factor is a standing gap', () => {
    // Nothing will ever prompt them, so this is a real exposure.
    expect(coverageStyle('none', false).label).toBe('Not protected');
  });

  test('with the policy on, no factor is just a pending to-do', () => {
    // They are blocked at next sign-in, so calling them "Not protected"
    // makes an Owner chase people who are about to be prompted anyway.
    expect(coverageStyle('none', true).label).toBe('Pending setup');
  });

  test('every state carries its own colours', () => {
    const states = [
      coverageStyle('totp', false),
      coverageStyle('google', false),
      coverageStyle('none', false),
    ];
    for (const s of states) {
      expect(s.fg).toBeTruthy();
      expect(s.bg).toBeTruthy();
    }
    expect(states[0].fg).not.toBe(states[2].fg);
  });
});
