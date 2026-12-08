/**
 * Login — white-card auth flow matching InviteAcceptPage / Signup.
 *
 * Every input uses the shared <FormField>, the submit uses <ActionButton>,
 * and the card + logo come from <AuthCard>. All the auth logic
 * (isValidEmail, post-login redirect handled by AuthRoute) is unchanged.
 */

import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Box,
  Alert,
  InputAdornment,
  IconButton,
  Link,
} from '@mui/material';
import {
  Email as EmailIcon,
  Key as KeyIcon,
  Lock as LockIcon,
  Visibility,
  VisibilityOff,
} from '@mui/icons-material';
import { startAuthentication, WebAuthnAbortService } from '@simplewebauthn/browser';
import { useAuth } from '../../hooks/useAuth';
import { AuthService } from '../../services/auth.service';
import {
  conditionalUiSupported,
  isPasskeyCancel,
  passkeysSupported,
  PASSKEY_SIGNIN_FAILED,
} from '../../utils/webauthn';
import type { ApiError } from '../../types/api.types';
import { isValidEmail, getEmailError } from '../../utils/validation';
import { AuthCard } from '../common/AuthCard';
import { FormField } from '../common/FormField';
import { ActionButton } from '../common/ActionButton';
import { GoogleAuthButton } from '../Auth/GoogleAuthButton';
import { takeSignOutReason } from '../../services/sessions.service';
import { MfaChallengeStep } from '../Mfa/MfaChallengeStep';
import { MfaEnrolStep } from '../Mfa/MfaEnrolStep';
import type { MfaChallenge } from '../../types/mfa.types';
import { TOKENS } from '../../theme';

const SIGN_OUT_MESSAGES: Record<string, string> = {
  SESSION_IDLE: 'You were signed out after a period of inactivity.',
  SESSION_EXPIRED: 'Your session reached its maximum length. Please sign in again.',
  SESSION_ENDED: 'Your session was ended. Please sign in again.',
};

export default function Login() {
  const {
    login,
    completeMfa,
    completeMfaWithPasskey,
    loginWithPasskey,
    completeMfaEnrolment,
    finishMfaEnrolment,
  } = useAuth();
  const navigate = useNavigate();
  // Read once (and clear) so the notice does not come back on a later visit.
  const [signOutNotice] = useState<string | null>(() => {
    const reason = takeSignOutReason();
    return reason ? SIGN_OUT_MESSAGES[reason] ?? null : null;
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [loading, setLoading] = useState(false);
  // Set when the password was right but a second factor is outstanding. Held
  // in memory only — it is a handle to a half-finished sign-in, not a session.
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);

  // ── Passkeys ──
  // Only one WebAuthn request can be live at a time, and the library keeps it
  // in a single shared abort controller (WebAuthnAbortService). Conditional UI
  // (passkeys offered in the email field's autofill) is that request while the
  // form is idle; it is cancelled before the button prompts, and on leaving.
  const showPasskey = passkeysSupported();
  // Set when the button is pressed, so an autofill request still fetching its
  // options does not start afterwards and cancel the button's prompt.
  const buttonPasskey = useRef(false);
  // Bumped to start a fresh autofill request after a button prompt ended
  // without signing in.
  const [conditionalRun, setConditionalRun] = useState(0);
  // The effect below must not restart whenever the context hands back new
  // function identities, so it reads the latest one from a ref.
  const loginWithPasskeyRef = useRef(loginWithPasskey);
  loginWithPasskeyRef.current = loginWithPasskey;

  useEffect(() => {
    if (challenge || !passkeysSupported()) return;
    let live = true;
    let picked = false;
    void (async () => {
      if (!(await conditionalUiSupported()) || !live || buttonPasskey.current) return;
      const flow = await AuthService.passkeySignInOptions();
      if (!live || buttonPasskey.current) return;
      const response = await startAuthentication({
        optionsJSON: flow.options,
        useBrowserAutofill: true,
      });
      if (!live) return;
      picked = true;
      setError('');
      setLoading(true);
      try {
        await loginWithPasskeyRef.current(flow.flowId, response);
      } finally {
        if (live) setLoading(false);
      }
    })().catch((err) => {
      // Before a passkey is picked, anything going wrong (no autofill
      // support, options unavailable, cancelled for the button or on leaving)
      // just means no autofill offer. Only a picked passkey that then fails
      // is worth telling the user about.
      if (live && picked && !isPasskeyCancel(err)) setError(PASSKEY_SIGNIN_FAILED);
    });
    return () => {
      live = false;
      WebAuthnAbortService.cancelCeremony();
    };
  }, [challenge, conditionalRun]);

  const handlePasskeyButton = async () => {
    if (loading) return;
    buttonPasskey.current = true;
    // Cancel the pending autofill request first, so there is never more
    // than one prompt and its rejection lands as a quiet AbortError.
    WebAuthnAbortService.cancelCeremony();
    setError('');
    setEmailError('');
    setLoading(true);
    let signedIn = false;
    try {
      const flow = await AuthService.passkeySignInOptions();
      const response = await startAuthentication({
        optionsJSON: flow.options,
        useBrowserAutofill: false,
      });
      await loginWithPasskey(flow.flowId, response);
      // AuthRoute redirects once the user is set, as after a password.
      signedIn = true;
    } catch (err) {
      if (!isPasskeyCancel(err)) setError(PASSKEY_SIGNIN_FAILED);
    } finally {
      setLoading(false);
      if (!signedIn) {
        buttonPasskey.current = false;
        setConditionalRun((n) => n + 1);
      }
    }
  };

  // Note: post-login redirect (including ?returnTo=) is handled by AuthRoute
  // in App.tsx — once `login()` flips isAuthenticated to true, AuthRoute
  // re-renders and Navigates to the right place. We don't navigate here.

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setEmail(value);
    setEmailError(getEmailError(value) || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    if (!email.trim()) {
      setError('Please enter your email address');
      setLoading(false);
      return;
    }
    if (!isValidEmail(email)) {
      setError('Please enter a valid email address');
      setEmailError('Please enter a valid email address');
      setLoading(false);
      return;
    }
    if (!password.trim()) {
      setError('Please enter your password');
      setLoading(false);
      return;
    }

    try {
      const pending = await login({ email, password });
      if (pending) {
        // Password accepted, second factor still needed. Nothing is stored
        // and no user is set on context until the code is verified.
        setChallenge(pending);
        return;
      }
      // AuthRoute (App.tsx) handles the post-login redirect, including
      // ?returnTo= (which is how the /authorize-extension flow comes back
      // here after login).
    } catch (err: any) {
      const apiError = err as ApiError;
      // Email-not-verified: server returns 403 with code === 'EMAIL_NOT_VERIFIED'.
      // Send the user to /check-inbox with the email pre-filled so they
      // can resend the link from the same component the signup flow uses.
      const code = (apiError as { data?: { code?: string } })?.data?.code;
      if (apiError.status === 403 && code === 'EMAIL_NOT_VERIFIED') {
        navigate(`/check-inbox?email=${encodeURIComponent(email.trim().toLowerCase())}`);
        return;
      }
      if (apiError.status === 401) setError('Invalid email or password');
      else if (apiError.status === 0)
        setError('Unable to connect to server. Please check if the server is running.');
      else setError(apiError.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const disableSubmit = loading || !email.trim() || !password.trim() || !!emailError;

  const restart = () => {
    setChallenge(null);
    setPassword('');
    setError('');
  };

  // Only the challenge-invalid 401 (expired, spent, or out of attempts) goes
  // back to the password step. A failed passkey on a live challenge (400
  // PASSKEY_FAILED) is rethrown, so the step stays and shows the failure.
  const secondStepPasskey = async (challengeToken: string) => {
    try {
      await completeMfaWithPasskey(challengeToken);
    } catch (err) {
      const apiError = err as ApiError & { data?: { code?: string } };
      if (apiError?.status === 401 && apiError.data?.code === 'MFA_CHALLENGE_INVALID') {
        restart();
        setError(PASSKEY_SIGNIN_FAILED);
        return;
      }
      throw err;
    }
  };

  // Second factor outstanding: the password form is replaced entirely, so
  // there is no way to resubmit credentials from this state.
  if (challenge) {
    return (
      <AuthCard maxWidth={420}>
        {challenge.enrolmentRequired ? (
          <MfaEnrolStep
            challengeToken={challenge.challengeToken}
            onConfirm={(code) =>
              completeMfaEnrolment(challenge.challengeToken, code)
            }
            // Only now is the user put on context, which is what lets
            // AuthRoute redirect. Doing it any earlier unmounts the
            // recovery-code screen before it is read.
            onDone={async () => {
              await finishMfaEnrolment();
              setChallenge(null);
            }}
            onStartOver={restart}
          />
        ) : (
          <MfaChallengeStep
            expiresIn={challenge.expiresIn}
            onSubmit={(code) => completeMfa(challenge.challengeToken, code)}
            onStartOver={restart}
            passkeyAvailable={challenge.passkeyAvailable}
            totpAvailable={challenge.totpAvailable}
            onPasskey={() => secondStepPasskey(challenge.challengeToken)}
          />
        )}
      </AuthCard>
    );
  }

  return (
    <AuthCard maxWidth={420}>
      <Box sx={{ textAlign: { xs: 'center', md: 'left' }, mb: 2.5 }}>
        <Box
          component="h1"
          sx={{
            m: 0,
            fontSize: '1.375rem',
            fontWeight: 700,
            color: TOKENS.textPrimary,
            letterSpacing: '-0.01em',
            lineHeight: 1.25,
            mb: 0.5,
          }}
        >
          Welcome back.
        </Box>
        <Box
          sx={{
            fontSize: '0.875rem',
            color: TOKENS.textSecondary,
            lineHeight: 1.5,
          }}
        >
          Sign in and get back to your interviews.
        </Box>
      </Box>

      {signOutNotice && (
        <Alert severity="info" sx={{ mb: 1.75, borderRadius: '10px', py: 0.5 }}>
          {signOutNotice}
        </Alert>
      )}

      {(error || emailError) && (
        <Alert severity="error" sx={{ mb: 1.75, borderRadius: '10px', py: 0.5 }}>
          {error || emailError}
        </Alert>
      )}

      <Box
        component="form"
        onSubmit={handleSubmit}
        autoComplete="on"
        sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}
      >
        <FormField
          label="Email"
          required
          type="email"
          value={email}
          onChange={handleEmailChange}
          disabled={loading}
          error={!!emailError}
          // "webauthn" lets the browser offer passkeys in this field's
          // autofill list (conditional UI).
          autoComplete="username webauthn"
          autoFocus
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <EmailIcon sx={{ fontSize: 18, color: TOKENS.textMuted }} />
              </InputAdornment>
            ),
          }}
        />

        <FormField
          label="Password"
          required
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={loading}
          autoComplete="current-password"
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <LockIcon sx={{ fontSize: 18, color: TOKENS.textMuted }} />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  onClick={() => setShowPassword((v) => !v)}
                  edge="end"
                  // Was tabIndex={-1} which made keyboard users skip the
                  // toggle entirely — they couldn't reveal the password
                  // without a mouse. aria-label is announced by screen
                  // readers; the icon alone is silent.
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  sx={{ color: TOKENS.textSecondary }}
                >
                  {showPassword ? (
                    <VisibilityOff fontSize="small" />
                  ) : (
                    <Visibility fontSize="small" />
                  )}
                </IconButton>
              </InputAdornment>
            ),
          }}
        />

        {/* Right-aligned "Forgot password?" tucked under the password
            field. mt: 0.5 gives the link a touch of breathing room from
            the input below it (was -0.5, which collided visually with
            the field border). Uses TOKENS.brandText — a darker green
            that meets WCAG AA contrast on white. */}
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5 }}>
          <Link
            component={RouterLink}
            to="/forgot-password"
            sx={{
              fontSize: '0.813rem',
              color: TOKENS.brandText,
              textDecoration: 'none',
              fontWeight: 600,
              '&:hover': { textDecoration: 'underline' },
            }}
          >
            Forgot password?
          </Link>
        </Box>

        <ActionButton
          type="submit"
          loading={loading}
          disabled={disableSubmit}
          fullWidth
          sx={{ mt: 1 }}
        >
          {loading ? 'Signing in…' : 'Sign in'}
        </ActionButton>
      </Box>

      {showPasskey && (
        <ActionButton
          variant="secondary"
          type="button"
          fullWidth
          onClick={handlePasskeyButton}
          disabled={loading}
          startIcon={<KeyIcon sx={{ fontSize: 18 }} />}
          sx={{ mt: 1.25 }}
        >
          Sign in with a passkey
        </ActionButton>
      )}

      {/* Google sign-in — same endpoint handles both signin and signup
          server-side. Auto-hides if VITE_GOOGLE_CLIENT_ID isn't set. */}
      <GoogleAuthButton mode="signin" onError={(msg) => setError(msg)} onMfaChallenge={setChallenge} />

      <Box sx={{ textAlign: 'center', mt: 2, fontSize: '0.813rem', color: TOKENS.textSecondary }}>
        Don&apos;t have an account?{' '}
        <Link
          component={RouterLink}
          to="/signup"
          sx={{
            color: TOKENS.brandText,
            textDecoration: 'none',
            fontWeight: 600,
            '&:hover': { textDecoration: 'underline' },
          }}
        >
          Sign up
        </Link>
      </Box>
    </AuthCard>
  );
}
