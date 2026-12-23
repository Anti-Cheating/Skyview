/**
 * Vite inlines env vars at BUILD time. A production bundle built without
 * VITE_AUTH_API_URL used to silently ship pointing at http://localhost:4000,
 * which fails as a mystery rather than as a misconfiguration — and quietly
 * weakens CORTEX_ORIGIN, the postMessage guard derived from it. Fail loudly
 * instead; dev keeps the convenient default.
 */
function requiredApiUrl(): string {
  const v = import.meta.env.VITE_AUTH_API_URL;
  if (v) return v;
  if (import.meta.env.PROD) {
    throw new Error(
      'VITE_AUTH_API_URL is not set. A production build must be given the ' +
      'Cortex API URL at build time.',
    );
  }
  return 'http://localhost:4000';
}

export const ENV = {
  // API Endpoints — Cortex serves auth + interview + post-analysis routes
  AUTH_API_URL: requiredApiUrl(),
  CORTEX_API_URL:
    import.meta.env.VITE_CORTEX_API_URL || requiredApiUrl(),

  // App Configuration
  APP_NAME: import.meta.env.VITE_APP_NAME || 'Skyview',
  APP_VERSION: import.meta.env.VITE_APP_VERSION || '1.0.0',

  // Feature Flags
  ENABLE_DEBUG: import.meta.env.VITE_ENABLE_DEBUG === 'true',

  // Token Configuration
  TOKEN_REFRESH_INTERVAL: 60000, // 1 minute
  TOKEN_EXPIRY_BUFFER: 60000,    // 1 minute buffer before expiry
} as const;

export const isDevelopment = import.meta.env.DEV;
export const isProduction = import.meta.env.PROD;
