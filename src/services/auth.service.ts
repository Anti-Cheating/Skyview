import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { ApiService } from './api.service';
import { API_ENDPOINTS, STORAGE_KEYS } from '../config/constants';
import type { User, AuthResponse, LoginCredentials, SignupCredentials } from '../types/auth.types';
import { isMfaChallenge, type LoginOutcome, type Session } from '../types/mfa.types';

export class AuthService {
  /**
   * Sign in with a password.
   *
   * Returns either a real session or an MFA challenge. A challenge carries no
   * tokens, so nothing is stored and the caller must finish with
   * `completeMfa`. Callers have to narrow with `isMfaChallenge`, which is what
   * stops a challenge ever being mistaken for a signed-in state.
   */
  static async login(credentials: LoginCredentials): Promise<LoginOutcome> {
    const response = await ApiService.post<LoginOutcome>(API_ENDPOINTS.AUTH.LOGIN, credentials);
    if (response.success && response.data) {
      if (isMfaChallenge(response.data)) return response.data;
      this.storeAuthData(response.data);
      return response.data;
    }
    throw new Error(response.message || 'Login failed');
  }

  /**
   * Start a passwordless passkey sign-in. The options ask for any passkey
   * for this site (no account is named), and `flowId` ties the browser's
   * answer back to this request.
   */
  static async passkeySignInOptions(): Promise<{
    options: PublicKeyCredentialRequestOptionsJSON;
    flowId: string;
  }> {
    const response = await ApiService.post<{
      options: PublicKeyCredentialRequestOptionsJSON;
      flowId: string;
    }>('/auth/passkey/options');
    if (response.success && response.data) return response.data;
    throw new Error(response.message || 'Could not start passkey sign-in');
  }

  /**
   * Finish a passwordless passkey sign-in. A passkey is both factors, so the
   * answer is always a full session, never a challenge. Not stored here: the
   * caller adopts it the same way as a session from the second step.
   */
  static async passkeySignIn(
    flowId: string,
    response: AuthenticationResponseJSON,
  ): Promise<Session> {
    const res = await ApiService.post<Session>('/auth/passkey/verify', { flowId, response });
    if (res.success && res.data) return res.data;
    throw new Error(res.message || 'Passkey sign-in failed');
  }

  /** Persist a session produced by finishing a second-factor challenge. */
  static storeSession(session: Session): void {
    this.storeAuthData(session as AuthResponse['data']);
  }

  /**
   * Signup now returns a verification-required response — the server
   * creates the user but does NOT issue tokens. The caller routes
   * the user to /check-inbox where they wait for the verification
   * email. Auth tokens are handed out by /auth/verify-email after
   * the user clicks the link.
   */
  static async signup(credentials: SignupCredentials): Promise<{
    user: { id: string; email: string; first_name: string; last_name: string };
    requiresVerification: true;
  }> {
    const response = await ApiService.post<{
      user: { id: string; email: string; first_name: string; last_name: string };
      requiresVerification: true;
    }>(API_ENDPOINTS.AUTH.SIGNUP, credentials);
    if (response.success && response.data) {
      return response.data;
    }
    throw new Error(response.message || 'Signup failed');
  }

  /**
   * Sign out: the server ends this sign-in session and revokes the refresh
   * token sent along (which covers tokens minted before sessions existed).
   * Local state is cleared whether or not the call succeeds.
   */
  static async logout(): Promise<void> {
    try {
      const refreshToken = this.getRefreshToken();
      await ApiService.post(API_ENDPOINTS.AUTH.LOGOUT, refreshToken ? { refreshToken } : {});
    } catch (error) {
      console.warn('Logout API call failed:', error);
    } finally {
      this.clearAuthData();
      window.dispatchEvent(new CustomEvent('auth:logout'));
    }
  }

  static getCurrentUser(): User | null {
    const userStr = localStorage.getItem(STORAGE_KEYS.USER_DATA);
    if (!userStr) return null;
    try { return JSON.parse(userStr); } catch { return null; }
  }

  static async getCurrentUserDetails(): Promise<User> {
    const response = await ApiService.get<{ user: User } | User>(API_ENDPOINTS.AUTH.PROFILE);
    if (response.success && response.data) {
      const user = (response.data as any).user || response.data;
      if (user) localStorage.setItem(STORAGE_KEYS.USER_DATA, JSON.stringify(user));
      return user as User;
    }
    throw new Error(response.message || 'Failed to fetch user details');
  }

  static async getDesktopCode(): Promise<{ code: string; expiresIn: number }> {
    const response = await ApiService.post<{ code: string; expiresIn: number }>(API_ENDPOINTS.AUTH.DESKTOP_CODE);
    if (response.success && response.data) {
      return response.data;
    }
    throw new Error(response.message || 'Failed to generate desktop code');
  }

  /**
   * Kick off the forgot-password flow. Server always returns 200 with
   * a generic message regardless of whether the email is on file —
   * we don't leak account existence. The frontend just shows "check
   * your inbox" no matter what.
   */
  static async requestPasswordReset(email: string): Promise<string> {
    const response = await ApiService.post<{ message?: string }>(
      '/auth/forgot-password',
      { email },
    );
    return (
      response.message ||
      'If an account exists for that email, a reset link has been sent.'
    );
  }

  /**
   * Consume a reset token and set a new password. Server invalidates
   * every refresh token for the user on success, so active sessions
   * are logged out.
   */
  static async resetPassword(token: string, password: string): Promise<void> {
    const response = await ApiService.post<{ message?: string }>(
      '/auth/reset-password',
      { token, password },
    );
    if (!response.success) {
      throw new Error(response.message || 'Failed to reset password');
    }
  }

  /**
   * Consume the verification token from the email link. On success
   * the server returns the same shape as login (user + tokens), so
   * we store auth data immediately and treat this as a sign-in too.
   */
  static async verifyEmail(token: string): Promise<AuthResponse['data']> {
    const response = await ApiService.post<AuthResponse['data']>(
      '/auth/verify-email',
      { token },
    );
    if (!response.success || !response.data) {
      throw new Error(response.message || 'This verification link is no longer valid');
    }
    AuthService.storeAuthData(response.data);
    return response.data;
  }

  /**
   * Sign in (or sign up) with Google. We accept Google's OAuth2
   * access token (returned by the implicit popup flow we use on the
   * frontend); the server calls Google's userinfo endpoint to derive
   * the same identity claims it would have validated from an ID
   * token. Backend handles signin vs signup automatically based on
   * existing DB state and returns `requiresOnboarding=true` for
   * brand-new users.
   */
  static async googleLogin(accessToken: string): Promise<
    (LoginOutcome & { requiresOnboarding?: boolean })
  > {
    const response = await ApiService.post<
      LoginOutcome & { requiresOnboarding?: boolean }
    >('/auth/google', { accessToken });
    if (!response.success || !response.data) {
      throw new Error(response.message || 'Google sign-in failed');
    }
    // Google satisfies a company-wide mandate, but a user who deliberately
    // enrolled TOTP is still challenged. That response carries no tokens, so
    // it must not be stored as a session.
    if (isMfaChallenge(response.data)) return response.data;
    AuthService.storeAuthData(response.data);
    return response.data;
  }

  /**
   * Upload a profile picture. Multipart with `avatar` field, 2MB
   * cap, image MIME only (server enforces). Returns the updated
   * user. Caller should push the new user into AuthContext so the
   * sidebar / profile tab refresh without a round-trip.
   */
  static async uploadAvatar(file: File): Promise<User> {
    const fd = new FormData();
    fd.append('avatar', file);
    const response = await ApiService.post<{ user: User }>(
      '/auth/me/avatar',
      fd,
    );
    if (!response.success || !response.data) {
      throw new Error(response.message || 'Avatar upload failed');
    }
    const user = response.data.user;
    localStorage.setItem(STORAGE_KEYS.USER_DATA, JSON.stringify(user));
    return user;
  }

  /** Clears the user's avatar (and deletes the R2 object if owned). */
  static async deleteAvatar(): Promise<User> {
    const response = await ApiService.delete<{ user: User }>('/auth/me/avatar');
    if (!response.success || !response.data) {
      throw new Error(response.message || 'Failed to remove avatar');
    }
    const user = response.data.user;
    localStorage.setItem(STORAGE_KEYS.USER_DATA, JSON.stringify(user));
    return user;
  }

  /**
   * Finish the Google sign-up flow by naming the workspace. JWT
   * required (the access token from googleLogin). Returns the
   * updated user shape — caller should call AuthContext.refreshAuth
   * afterwards so company_id is reflected app-wide.
   */
  static async completeOnboarding(companyName: string): Promise<User> {
    const response = await ApiService.post<{ user: User }>(
      '/auth/onboarding/workspace',
      { companyName },
    );
    if (!response.success || !response.data) {
      throw new Error(response.message || 'Failed to create workspace');
    }
    const user = response.data.user;
    localStorage.setItem(STORAGE_KEYS.USER_DATA, JSON.stringify(user));
    return user;
  }

  /**
   * Ask the server for a fresh verification email. Always succeeds
   * (the endpoint is anti-enumeration and silent on unknown / already-
   * verified addresses), so the UI just shows a "check your inbox"
   * confirmation regardless.
   */
  static async resendVerification(email: string): Promise<string> {
    const response = await ApiService.post<{ message?: string }>(
      '/auth/resend-verification',
      { email },
    );
    return (
      response.message ||
      'If an unverified account exists for that email, a verification link has been sent.'
    );
  }

  static getAccessToken(): string | null {
    return localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
  }

  static getRefreshToken(): string | null {
    return localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
  }

  static storeAuthData(authData: AuthResponse['data']): void {
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, authData.accessToken);
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, authData.refreshToken);
    localStorage.setItem(STORAGE_KEYS.USER_DATA, JSON.stringify(authData.user));
  }

  static clearAuthData(): void {
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER_DATA);
  }

  static isAuthenticated(): boolean {
    const token = this.getAccessToken();
    if (!token) return false;
    try {
      const decoded = this.decodeToken(token);
      if (!decoded || !decoded.exp) return false;
      return Date.now() < (decoded.exp * 1000 - 60000);
    } catch { return false; }
  }

  private static decodeToken(token: string): any {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64).split('').map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')
      );
      return JSON.parse(jsonPayload);
    } catch (error) {
      console.error('Error decoding token:', error);
      return null;
    }
  }
}
