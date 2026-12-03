/** First consent version whose text covers the webcam. Mirrors the backend. */
export const CAMERA_CONSENT_VERSION = '1.1';

function versionAtLeast(v: string, min: string): boolean {
  const a = v.split('.').map(Number);
  const b = min.split('.').map(Number);
  // Malformed ('abc', 'v1.1', '1.1-beta') → false, like the backend's
  // NaN comparison: never treat unknown wording as covering the webcam.
  if (a.some(Number.isNaN) || b.some(Number.isNaN)) return false;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return true;
}

export function consentCoversCamera(version: string): boolean {
  return versionAtLeast(version, CAMERA_CONSENT_VERSION);
}
