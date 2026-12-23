export const isValidEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
};

export const isStrongPassword = (password: string): boolean => {
  // At least 8 chars, one uppercase, one lowercase, one number
  const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;
  return passwordRegex.test(password);
};

export const isRequired = (value: string | null | undefined): boolean => {
  return value !== null && value !== undefined && value.trim().length > 0;
};

export const getEmailError = (email: string): string | null => {
  if (!email.trim()) return 'Email is required';
  if (!isValidEmail(email)) return 'Please enter a valid email address';
  return null;
};

export const getPasswordError = (password: string, requireStrong: boolean = false): string | null => {
  if (!password.trim()) return 'Password is required';
  if (requireStrong && !isStrongPassword(password)) {
    return 'Password must be at least 8 characters with uppercase, lowercase, and number';
  }
  return null;
};

/**
 * True only for an http(s) URL.
 *
 * `new URL(x)` tests whether a string is *a* URL, not whether it is a *web*
 * URL: `new URL('javascript:alert(1)')` and `new URL('data:text/html,...')`
 * both parse happily. Meeting links are entered by an interviewer, stored,
 * and later opened in the candidate's browser via window.open, so the scheme
 * has to be checked explicitly rather than inferred from "it parsed".
 */
export const isSafeWebUrl = (raw: string | null | undefined): boolean => {
  if (!raw) return false;
  try {
    return ['http:', 'https:'].includes(new URL(raw.trim()).protocol);
  } catch {
    return false;
  }
};

/** As above, but https only. Use for anything stored and re-opened later. */
export const isHttpsUrl = (raw: string | null | undefined): boolean => {
  if (!raw) return false;
  try {
    return new URL(raw.trim()).protocol === 'https:';
  } catch {
    return false;
  }
};
