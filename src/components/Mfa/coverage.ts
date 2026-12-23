import { TOKENS } from '../../theme';
import type { MfaCoverage } from '../../types/mfa.types';

/**
 * One definition of how coverage is labelled, shared by the team list, the
 * Profile summary and the admin console. Three places previously spelled the
 * same state differently ("None" vs "Not protected"), which made the admin
 * view look like it was describing something else.
 *
 * The label for `none` depends on the policy, because the state means two
 * different things:
 *   - policy off → nothing will ever ask them, so it is a standing gap
 *   - policy on  → they are blocked at their next sign-in, so it is a to-do
 * Saying "Not protected" in the second case makes an Owner chase people who
 * are simply about to be prompted.
 */
export interface CoverageStyle {
  label: string;
  fg: string;
  bg: string;
}

export function coverageStyle(
  coverage: MfaCoverage,
  companyRequiresMfa: boolean,
): CoverageStyle {
  switch (coverage) {
    case 'totp':
      return { label: 'Authenticator', fg: TOKENS.success, bg: TOKENS.brandBg };
    case 'passkey':
      return { label: 'Passkey', fg: TOKENS.success, bg: TOKENS.brandBg };
    case 'google':
      return { label: 'Google', fg: TOKENS.textSecondary, bg: TOKENS.borderLight };
    default:
      return companyRequiresMfa
        ? { label: 'Pending setup', fg: '#92400E', bg: 'rgba(250, 204, 21, 0.18)' }
        : { label: 'Not protected', fg: '#92400E', bg: 'rgba(250, 204, 21, 0.18)' };
  }
}
