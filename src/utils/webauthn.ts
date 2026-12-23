/** True when the browser can create passkeys at all. */
export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential;
}

/** True when the browser can offer passkeys in the sign-in autofill list. */
export async function conditionalUiSupported(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  const pkc = window.PublicKeyCredential as unknown as {
    isConditionalMediationAvailable?: () => Promise<boolean>;
  };
  if (typeof pkc.isConditionalMediationAvailable !== 'function') return false;
  try {
    return await pkc.isConditionalMediationAvailable();
  } catch {
    return false;
  }
}

/**
 * A prompt the user dismissed (`NotAllowedError`) or that was cancelled for a
 * newer one (`AbortError`). Neither is a failure worth reporting.
 */
export function isPasskeyCancel(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotAllowedError' || name === 'AbortError';
}

/** Shown when a passkey sign-in was attempted and did not succeed. */
export const PASSKEY_SIGNIN_FAILED =
  "Passkey sign-in didn't work. Try again or use another way to sign in.";
