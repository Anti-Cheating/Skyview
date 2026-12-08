import { startAuthentication } from '@simplewebauthn/browser';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { ApiService } from './api.service';
import type {
  CompanyMfaStatus,
  EnrolmentOffer,
  MfaStatus,
  Session,
} from '../types/mfa.types';

/**
 * Two-factor authentication.
 *
 * Split in two on purpose. The `login*` calls run before a session exists and
 * are authorised by the opaque challenge token; everything else needs a real
 * access token. Keeping them apart makes it obvious which calls are reachable
 * by an unauthenticated caller.
 */
export class MfaService {
  // ── During sign-in (no session yet) ──

  /** Trade the challenge plus a code for a real session. */
  static async verifyLogin(
    challengeToken: string,
    code: string,
  ): Promise<Session> {
    const res = await ApiService.post<Session>('/auth/login/mfa', {
      challenge_token: challengeToken,
      code,
    });
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Incorrect code');
  }

  /**
   * Finish the challenge with a passkey instead of a code: fetch options for
   * this user's passkeys, prompt, then verify. A dismissed browser prompt
   * rejects with `NotAllowedError` before anything is sent to verify.
   */
  static async verifyLoginWithPasskey(challengeToken: string): Promise<Session> {
    const opts = await ApiService.post<PublicKeyCredentialRequestOptionsJSON>(
      '/auth/login/mfa/passkey/options',
      { challengeToken },
    );
    if (!opts.data) throw new Error(opts.message || 'Passkey sign-in failed');
    const response: AuthenticationResponseJSON = await startAuthentication({
      optionsJSON: opts.data,
    });
    const res = await ApiService.post<Session>('/auth/login/mfa/passkey/verify', {
      challengeToken,
      response,
    });
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Passkey sign-in failed');
  }

  /** QR for a user whose company mandates 2FA but who has not enrolled. */
  static async startLoginEnrolment(
    challengeToken: string,
  ): Promise<EnrolmentOffer> {
    const res = await ApiService.post<EnrolmentOffer>('/auth/login/mfa/enrol', {
      challenge_token: challengeToken,
    });
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Could not start setup');
  }

  /** Finish mandated enrolment and sign in, in one step. */
  static async confirmLoginEnrolment(
    challengeToken: string,
    code: string,
  ): Promise<Session> {
    const res = await ApiService.post<Session>('/auth/login/mfa/enrol/confirm', {
      challenge_token: challengeToken,
      code,
    });
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Incorrect code');
  }

  // ── Self-service (signed in) ──

  static async getStatus(): Promise<MfaStatus> {
    const res = await ApiService.get<MfaStatus>('/mfa/status');
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Could not load two-factor status');
  }

  /**
   * Begin enrolment. The password is required even though we already hold a
   * session: it stops a stolen token from binding an attacker's own
   * authenticator to the account.
   */
  static async setup(password: string): Promise<EnrolmentOffer> {
    const res = await ApiService.post<EnrolmentOffer>('/mfa/setup', { password });
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Could not start setup');
  }

  /**
   * Activate. Returns the recovery codes, which exist in readable form only
   * in this one response and can never be fetched again.
   */
  static async confirm(
    code: string,
  ): Promise<{ recoveryCodes: string[]; sessionsRevoked: boolean }> {
    const res = await ApiService.post<{
      recoveryCodes: string[];
      sessionsRevoked: boolean;
    }>('/mfa/confirm', { code });
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Incorrect code');
  }

  static async disable(password: string, code: string): Promise<void> {
    const res = await ApiService.post('/mfa/disable', { password, code });
    if (!res.success) throw new Error(res.message || 'Could not turn off two-factor');
  }

  /**
   * With the authenticator app, the password and a code are required. Users
   * who only have passkeys call it with no arguments: the server then asks
   * for a recent sign-in instead (403 REAUTH_REQUIRED).
   */
  static async regenerateRecoveryCodes(
    password?: string,
    code?: string,
  ): Promise<string[]> {
    const res = await ApiService.post<{ recoveryCodes: string[] }>(
      '/mfa/recovery-codes',
      password !== undefined && code !== undefined ? { password, code } : undefined,
    );
    if (res.success && res.data) return res.data.recoveryCodes;
    throw new Error(res.message || 'Could not create new recovery codes');
  }

  // ── Administrative ──

  static async getCompanyStatus(): Promise<CompanyMfaStatus> {
    const res = await ApiService.get<CompanyMfaStatus>('/mfa/company-status');
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Could not load the team list');
  }

  static async setCompanyPolicy(requireMfa: boolean): Promise<void> {
    const res = await ApiService.patch('/mfa/company-policy', {
      require_mfa: requireMfa,
    });
    if (!res.success) throw new Error(res.message || 'Could not update the policy');
  }

  /**
   * The acting admin re-checks with one of their own passkeys. Returns a
   * single-use proof (valid five minutes) to pass to `resetUser`.
   */
  static async reauthWithPasskey(): Promise<string> {
    const opts = await ApiService.post<PublicKeyCredentialRequestOptionsJSON>(
      '/mfa/reauth/passkey/options',
    );
    if (!opts.data) throw new Error(opts.message || 'Could not start the passkey check');
    const response: AuthenticationResponseJSON = await startAuthentication({
      optionsJSON: opts.data,
    });
    // A 401 here means the passkey check failed, not that the session ended,
    // so it must not trigger a refresh-and-retry or a sign-out.
    const res = await ApiService.post<{ reauthToken: string }>(
      '/mfa/reauth/passkey/verify',
      { response },
      { skipAuthRecovery: true },
    );
    if (res.success && res.data?.reauthToken) return res.data.reauthToken;
    throw new Error(res.message || 'The passkey check failed');
  }

  /**
   * Clear a colleague's factor. The proof is the acting admin's own: a code
   * (authenticator or recovery), or a passkey re-check's `reauthToken`.
   */
  static async resetUser(
    userId: string,
    proof: { code: string } | { reauthToken: string },
  ): Promise<void> {
    const res = await ApiService.post(`/mfa/users/${userId}/reset`, proof);
    if (!res.success) throw new Error(res.message || 'Could not reset two-factor');
  }
}
