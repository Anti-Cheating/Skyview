import type { User } from './auth.types';

/**
 * What /auth/login returns when the password was accepted but a second factor
 * is still outstanding.
 *
 * Deliberately carries no tokens. The challenge token is an opaque handle to
 * server-side state, not a partial session, so nothing in the app should ever
 * treat it as credentials or persist it beyond the sign-in screen.
 */
export interface MfaChallenge {
  mfaRequired: true;
  /** True when the user's company mandates 2FA and they have not set it up. */
  enrolmentRequired: boolean;
  challengeToken: string;
  /** Seconds until the challenge expires. */
  expiresIn: number;
  /** The user has at least one passkey, so the second step can use one. */
  passkeyAvailable?: boolean;
  /**
   * The user has the authenticator app. False for a passkey-only user, whose
   * code field can then only take a recovery code. Absent means true.
   */
  totpAvailable?: boolean;
}

export interface Session {
  user: User;
  accessToken: string;
  refreshToken: string;
  /** Present after a code was accepted at sign-in. */
  recoveryCodesRemaining?: number;
  /** Present only when enrolment completed as part of signing in. */
  recoveryCodes?: string[];
}

export type LoginOutcome = Session | MfaChallenge;

export function isMfaChallenge(outcome: LoginOutcome): outcome is MfaChallenge {
  return (outcome as MfaChallenge).mfaRequired === true;
}

export interface MfaStatus {
  enrolled: boolean;
  passkeyCount: number;
  companyRequires: boolean;
  recoveryCodesRemaining: number;
  recoveryCodesLow: boolean;
}

export interface EnrolmentOffer {
  otpauthUri: string;
  /** PNG data URL of the same URI, for display. */
  qrDataUrl: string;
}

/** How a staff member is covered, for the Owner's gap-detection view. */
/** Precedence when several apply: totp > passkey > google > none. */
export type MfaCoverage = 'totp' | 'passkey' | 'google' | 'none';

export interface CompanyMfaUser {
  id: string;
  email: string;
  name: string;
  coverage: MfaCoverage;
}

export interface CompanyMfaStatus {
  require_mfa: boolean;
  users: CompanyMfaUser[];
}
