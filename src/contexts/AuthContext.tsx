import { createContext, useContext, useState, useEffect, useCallback, ReactNode , useRef} from 'react';
import type { AuthenticationResponseJSON } from '@simplewebauthn/browser';
import { AuthService } from '../services/auth.service';
import { startTokenAutoRefresh, stopTokenAutoRefresh } from '../services/api.service';
import type { User, LoginCredentials, SignupCredentials } from '../types/auth.types';
import { trackEvent } from '../lib/analytics';
import { MfaService } from '../services/mfa.service';
import { isMfaChallenge, type MfaChallenge, type Session } from '../types/mfa.types';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /**
   * Returns an MfaChallenge when a second factor is still needed, or null
   * once the user is signed in. The caller must handle both.
   */
  login: (credentials: LoginCredentials) => Promise<MfaChallenge | null>;
  /** Finish a challenge with a TOTP value or a recovery code. */
  completeMfa: (challengeToken: string, code: string) => Promise<void>;
  /** Finish a challenge with one of the user's passkeys (runs the prompt). */
  completeMfaWithPasskey: (challengeToken: string) => Promise<void>;
  /**
   * Passwordless sign-in: trade the browser's passkey answer for a session.
   * Like `login`, it only sets the user; AuthRoute does the redirect.
   */
  loginWithPasskey: (flowId: string, response: AuthenticationResponseJSON) => Promise<void>;
  /**
   * Finish a mandated enrolment started at sign-in.
   *
   * Deliberately does NOT sign the user in. Setting the user here flips
   * isAuthenticated, AuthRoute redirects off /login, and the recovery-code
   * screen unmounts before it has rendered — the codes are bcrypt-hashed
   * server-side, so they would be gone for good. Call finishMfaEnrolment
   * once the user has acknowledged them.
   */
  completeMfaEnrolment: (
    challengeToken: string,
    code: string,
  ) => Promise<{ recoveryCodes: string[] }>;
  /** Adopt the session held back by completeMfaEnrolment. */
  finishMfaEnrolment: () => Promise<void>;
  // Signup now returns the verification-pending shape so the caller
  // (Signup page) can route to /check-inbox. No user is set on the
  // context — they're not logged in until they verify.
  signup: (credentials: SignupCredentials) => Promise<{
    email: string;
  }>;
  /**
   * Sign in / sign up via Google. Returns `requiresOnboarding=true`
   * for brand-new users so the caller can route them to
   * /onboarding/workspace; otherwise behaves like login.
   */
  /**
   * Returns `mfa` when the Google user has their own TOTP enrolled and must
   * still produce a code; otherwise the onboarding flag.
   */
  googleLogin: (
    idToken: string,
  ) => Promise<{ requiresOnboarding: boolean; mfa?: MfaChallenge }>;
  /**
   * Finishes Google sign-up by creating the workspace. Sets the
   * user's company_id on success so PrivateRoute releases the
   * onboarding gate.
   */
  completeOnboarding: (companyName: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  /**
   * Merge a partial user into the cached user — no API call, no
   * isLoading toggle. Use after a PATCH that returned the updated
   * row, instead of calling refreshAuth() (which would refetch and
   * cause a visible blink while isLoading is true).
   */
  updateUser: (patch: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    setIsLoading(true);
    try {
      if (AuthService.isAuthenticated()) {
        try {
          const userDetails = await AuthService.getCurrentUserDetails();
          setUser(userDetails);
        } catch (error) {
          console.warn('Failed to fetch user details, using stored data:', error);
          const currentUser = AuthService.getCurrentUser();
          setUser(currentUser);
        }
      } else {
        setUser(null);
        AuthService.clearAuthData();
      }
    } catch (error) {
      console.error('Error refreshing auth:', error);
      setUser(null);
      AuthService.clearAuthData();
    } finally {
      setIsLoading(false);
    }
  }, []);

  const updateUser = useCallback((patch: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await AuthService.logout();
    } catch (error) {
      console.error('Error during logout:', error);
    } finally {
      setUser(null);
    }
  }, []);

  // Check auth on mount
  useEffect(() => { refreshAuth(); }, [refreshAuth]);

  // Listen for auth:logout custom event
  useEffect(() => {
    const handleLogoutEvent = () => setUser(null);
    window.addEventListener('auth:logout', handleLogoutEvent);
    return () => window.removeEventListener('auth:logout', handleLogoutEvent);
  }, []);

  // Periodic token expiry check (every 60s)
  useEffect(() => {
    if (!user) return;
    const interval = setInterval(() => {
      if (!AuthService.isAuthenticated()) handleLogout();
    }, 60000);
    return () => clearInterval(interval);
  }, [user, handleLogout]);

  // Proactively refresh the access token before it expires (every ~3.5h of a
  // 4h token) so the session lasts the full 7-day refresh window and the socket
  // / PDF / feed calls always have a valid token. Stops on logout.
  useEffect(() => {
    if (user) startTokenAutoRefresh();
    else stopTokenAutoRefresh();
    return () => stopTokenAutoRefresh();
  }, [user]);

  /** Shared tail: persist a session and populate the user on context. */
  const adoptSession = async (session: Session) => {
    AuthService.storeSession(session);
    try {
      setUser(await AuthService.getCurrentUserDetails());
    } catch {
      setUser(session.user);
    }
  };

  const login = async (
    credentials: LoginCredentials,
  ): Promise<MfaChallenge | null> => {
    const outcome = await AuthService.login(credentials);
    // A challenge is not a session. Hand it back untouched so the sign-in
    // screen can ask for the code; nothing is stored and no user is set.
    if (isMfaChallenge(outcome)) return outcome;

    try {
      setUser(await AuthService.getCurrentUserDetails());
    } catch {
      setUser(outcome.user);
    }
    return null;
  };

  const completeMfa = async (challengeToken: string, code: string) => {
    await adoptSession(await MfaService.verifyLogin(challengeToken, code));
  };

  const completeMfaWithPasskey = async (challengeToken: string) => {
    await adoptSession(await MfaService.verifyLoginWithPasskey(challengeToken));
  };

  const loginWithPasskey = async (flowId: string, response: AuthenticationResponseJSON) => {
    await adoptSession(await AuthService.passkeySignIn(flowId, response));
  };

  // Held between confirming enrolment and the user acknowledging their
  // recovery codes. A ref, not state: adopting it must not depend on a
  // re-render having happened.
  const pendingSession = useRef<Session | null>(null);

  const completeMfaEnrolment = async (
    challengeToken: string,
    code: string,
  ): Promise<{ recoveryCodes: string[] }> => {
    const session = await MfaService.confirmLoginEnrolment(challengeToken, code);
    // Tokens are stored so the session survives, but the user is NOT set yet
    // — see the interface comment. Setting it here unmounts the codes screen.
    AuthService.storeSession(session);
    pendingSession.current = session;
    return { recoveryCodes: session.recoveryCodes ?? [] };
  };

  const finishMfaEnrolment = async () => {
    const session = pendingSession.current;
    if (!session) return;
    pendingSession.current = null;
    try {
      setUser(await AuthService.getCurrentUserDetails());
    } catch {
      setUser(session.user);
    }
  };

  const signup = async (credentials: SignupCredentials) => {
    const result = await AuthService.signup(credentials);
    // Conversion: a new account was created (email/password). Fires the
    // GA4 `sign_up` key event, attributed across the marketing→app funnel.
    trackEvent('sign_up', { method: 'email' });
    // Don't set the user on context — verification still pending.
    // Caller routes to /check-inbox where the email address is
    // displayed and the user waits for the link.
    return { email: result.user.email };
  };

  const googleLogin = async (idToken: string) => {
    const data = await AuthService.googleLogin(idToken);

    // A Google user who enrolled TOTP still owes us a code. Nothing is
    // stored and no user is set until they provide it.
    if (isMfaChallenge(data)) return { requiresOnboarding: false, mfa: data };

    // Conversion: a brand-new Google user counts as a `sign_up`.
    if (data.requiresOnboarding) trackEvent('sign_up', { method: 'google' });
    // Set the user immediately — they're authenticated regardless of
    // onboarding state. The route guard handles the rest.
    setUser(data.user);
    return { requiresOnboarding: !!data.requiresOnboarding };
  };

  const completeOnboarding = async (companyName: string) => {
    const updated = await AuthService.completeOnboarding(companyName);
    // Merge into context so PrivateRoute's `requiresOnboarding`
    // derivation flips to false on the next render.
    setUser(updated);
  };

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: !!user && AuthService.isAuthenticated(),
      isLoading,
      login,
      completeMfa,
      completeMfaWithPasskey,
      loginWithPasskey,
      completeMfaEnrolment,
      finishMfaEnrolment,
      signup,
      googleLogin,
      completeOnboarding,
      logout: handleLogout,
      refreshAuth,
      updateUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
