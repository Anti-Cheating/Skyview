import { ENV } from '../config/env';
import { STORAGE_KEYS, ERROR_MESSAGES } from '../config/constants';
import type { ApiResponse, ApiError } from '../types/api.types';
import { refreshHelperToken } from './helperBridge';
import { setSignOutReason } from './signOutReason';

/**
 * `background` marks polling/timer calls so they do not count as user activity.
 * `skipAuthRecovery` hands a plain 401 straight back to the caller, with no
 * refresh-and-retry and no sign-out, for calls where a 401 means "that check
 * failed" rather than "your session is gone" (a passkey re-check).
 */
export type ApiRequestOptions = RequestInit & { background?: boolean; skipAuthRecovery?: boolean };

const BACKGROUND_HEADER = 'X-Trueyy-Background';

function isSessionCode(code: unknown): code is string {
  return typeof code === 'string' && code.startsWith('SESSION_');
}

/** Clear local auth and tell the app, but only if a session was still held, so a burst of coded 401s logs out once. */
function endSessionLocally(): void {
  const hadSession = !!localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
  clearAuthData();
  if (hadSession) window.dispatchEvent(new CustomEvent('auth:logout'));
}

export type ApiBaseUrl = 'auth' | string;

function getBaseUrl(type: ApiBaseUrl = 'auth'): string {
  if (type === 'auth') return ENV.AUTH_API_URL;
  return type;
}

function getAccessToken(): string | null {
  return localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
}

function getRefreshToken(): string | null {
  return localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
}

function clearAuthData(): void {
  localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
  localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
  localStorage.removeItem(STORAGE_KEYS.USER_DATA);
}

// Single in-flight refresh promise — multiple concurrent 401s share it so
// we don't burn N refresh-token round-trips when N requests fail at once.
let _refreshInFlight: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (_refreshInFlight) return _refreshInFlight;
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  _refreshInFlight = (async () => {
    try {
      const resp = await fetch(`${ENV.AUTH_API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [BACKGROUND_HEADER]: '1' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!resp.ok) {
        // First coded rejection carries the reason; later refreshes return a
        // plain 401, which must not replace it.
        const code = resp.status === 401 ? (await resp.json().catch(() => null))?.code : null;
        if (isSessionCode(code)) {
          setSignOutReason(code);
          endSessionLocally();
        }
        return null;
      }
      const body = await resp.json();
      const newAccess = body?.data?.accessToken || body?.accessToken;
      const newRefresh = body?.data?.refreshToken || body?.refreshToken;
      if (!newAccess) return null;
      localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, newAccess);
      if (newRefresh) localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, newRefresh);
      // Refresh the daemon's credential so its mid-session pulse / windows /
      // image-analysis calls stop using a stale one. Fire-and-forget — the
      // daemon may not be running, that's fine.
      //
      // S-4: this used to push `newAccess`, the ACCOUNT token, which would
      // have undone the scoping the moment the first refresh fired. It now
      // mints a token bound to whatever session the daemon reports.
      // Fully isolated: a throw here (daemon absent, bad response, anything)
      // must not turn a SUCCESSFUL account-token refresh into a failure. The
      // outer catch would otherwise swallow it and return null, logging the
      // user out because a local helper was unhappy.
      try {
        void refreshHelperToken().catch(() => {});
      } catch {
        /* helper is best-effort */
      }
      return newAccess;
    } catch {
      return null;
    } finally {
      _refreshInFlight = null;
    }
  })();
  return _refreshInFlight;
}

// ── Proactive refresh ──────────────────────────────────────────────────────
// The 401-retry above only covers calls that go through apiRequest. The socket
// connection, the PDF export, and other raw-fetch callers read the token from
// localStorage directly, so if the 4h access token expires they fail without
// recovering. Refreshing ~5 min BEFORE expiry keeps the stored token valid for
// everyone, for the full 7-day refresh window. Start on login, stop on logout.
let _refreshTimer: ReturnType<typeof setTimeout> | null = null;
const REFRESH_BUFFER_MS = 5 * 60 * 1000;
const FALLBACK_REFRESH_MS = 3.5 * 60 * 60 * 1000; // access is 4h; refresh at ~3.5h if exp unreadable

function jwtExpMs(token: string): number | null {
  try {
    const payload = JSON.parse(atob((token.split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/')));
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function startTokenAutoRefresh(): void {
  stopTokenAutoRefresh();
  const token = getAccessToken();
  if (!token) return;
  const exp = jwtExpMs(token);
  const delay = exp ? Math.max(0, exp - Date.now() - REFRESH_BUFFER_MS) : FALLBACK_REFRESH_MS;
  _refreshTimer = setTimeout(async () => {
    await refreshAccessToken();
    startTokenAutoRefresh(); // reschedule off the freshly-issued token
  }, delay);
}

export function stopTokenAutoRefresh(): void {
  if (_refreshTimer) {
    clearTimeout(_refreshTimer);
    _refreshTimer = null;
  }
}

async function apiRequest<T = any>(
  endpoint: string,
  rawOptions: ApiRequestOptions = {},
  baseUrl: ApiBaseUrl = 'auth',
  _retried = false,
): Promise<ApiResponse<T>> {
  const { background, skipAuthRecovery, ...options } = rawOptions;
  const base = getBaseUrl(baseUrl);
  const url = endpoint.startsWith('http') ? endpoint : `${base}${endpoint}`;
  const token = getAccessToken();
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers as Record<string, string> || {}),
  };
  if (background) headers[BACKGROUND_HEADER] = '1';
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const requestOptions: RequestInit = { ...options, headers };

  try {
    const response = await fetch(url, requestOptions);
    const contentType = response.headers.get('content-type');
    const isJson = contentType?.includes('application/json');
    let data: any;
    if (isJson) {
      data = await response.json();
    } else {
      const text = await response.text();
      data = text ? { message: text } : {};
    }

    if (response.status === 401) {
      // The server says the session itself is over: no refresh can help.
      if (isSessionCode(data?.code)) {
        setSignOutReason(data.code);
        endSessionLocally();
        throw { message: ERROR_MESSAGES.UNAUTHORIZED, status: 401, data } as ApiError;
      }
      if (skipAuthRecovery) {
        throw { message: data?.error || ERROR_MESSAGES.UNAUTHORIZED, status: 401, data } as ApiError;
      }
      // First 401: try a single refresh-and-retry. Don't refresh on the
      // /auth/refresh endpoint itself or we'd loop forever.
      if (!_retried && !endpoint.includes('/auth/refresh')) {
        const newToken = await refreshAccessToken();
        if (newToken) {
          return apiRequest<T>(endpoint, rawOptions, baseUrl, true);
        }
      }
      clearAuthData();
      window.dispatchEvent(new CustomEvent('auth:logout'));
      throw { message: ERROR_MESSAGES.UNAUTHORIZED, status: 401, data } as ApiError;
    }
    if (response.status === 403) throw { message: ERROR_MESSAGES.FORBIDDEN, status: 403, data } as ApiError;
    if (response.status === 404) throw { message: ERROR_MESSAGES.NOT_FOUND, status: 404, data } as ApiError;
    if (response.status >= 500) throw { message: ERROR_MESSAGES.SERVER_ERROR, status: response.status, data } as ApiError;
    if (!response.ok) throw { message: data.message || data.error || `Request failed with status ${response.status}`, status: response.status, data } as ApiError;

    return { success: true, data: 'data' in data ? data.data : data, message: data.message };
  } catch (error: any) {
    if (error.name === 'TypeError' && error.message.includes('fetch')) {
      throw { message: ERROR_MESSAGES.NETWORK_ERROR, status: 0 } as ApiError;
    }
    if (error.status !== undefined) throw error;
    throw { message: error.message || ERROR_MESSAGES.SERVER_ERROR, status: error.status } as ApiError;
  }
}

export class ApiService {
  static async get<T = any>(endpoint: string, options?: ApiRequestOptions, baseUrl: ApiBaseUrl = 'auth'): Promise<ApiResponse<T>> {
    return apiRequest<T>(endpoint, { ...options, method: 'GET' }, baseUrl);
  }
  static async post<T = any>(endpoint: string, body?: any, options?: ApiRequestOptions, baseUrl: ApiBaseUrl = 'auth'): Promise<ApiResponse<T>> {
    const isFormData = body instanceof FormData;
    return apiRequest<T>(endpoint, { ...options, method: 'POST', body: isFormData ? body : (body ? JSON.stringify(body) : undefined) }, baseUrl);
  }
  static async put<T = any>(endpoint: string, body?: any, options?: ApiRequestOptions, baseUrl: ApiBaseUrl = 'auth'): Promise<ApiResponse<T>> {
    const isFormData = body instanceof FormData;
    return apiRequest<T>(endpoint, { ...options, method: 'PUT', body: isFormData ? body : (body ? JSON.stringify(body) : undefined) }, baseUrl);
  }
  static async patch<T = any>(endpoint: string, body?: any, options?: ApiRequestOptions, baseUrl: ApiBaseUrl = 'auth'): Promise<ApiResponse<T>> {
    const isFormData = body instanceof FormData;
    return apiRequest<T>(endpoint, { ...options, method: 'PATCH', body: isFormData ? body : (body ? JSON.stringify(body) : undefined) }, baseUrl);
  }
  static async delete<T = any>(endpoint: string, options?: ApiRequestOptions, baseUrl: ApiBaseUrl = 'auth'): Promise<ApiResponse<T>> {
    return apiRequest<T>(endpoint, { ...options, method: 'DELETE' }, baseUrl);
  }
}
