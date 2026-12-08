const KEY = 'trueyy_signout_reason';

/** Remember why the server ended this session so Login can explain it. */
export function setSignOutReason(code: string): void {
  try {
    sessionStorage.setItem(KEY, code);
  } catch {
    /* storage unavailable: the reason is a nicety */
  }
}

/** Read the stored reason once and clear it. */
export function takeSignOutReason(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v !== null) sessionStorage.removeItem(KEY);
    return v;
  } catch {
    return null;
  }
}
