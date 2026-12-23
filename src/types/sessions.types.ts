export interface SessionView {
  id: string;
  device: string;
  browser: string | null;
  os: string | null;
  location: string | null;
  ipAddress: string | null;
  client: 'web' | 'desktop';
  createdAt: string;
  lastActiveAt: string;
  current: boolean;
}

export type SessionIdleMinutes = 15 | 30 | 60 | null;
export type SessionMaxHours = 8 | 24 | 168;

export interface SessionPolicy {
  sessionIdleMinutes: SessionIdleMinutes;
  sessionMaxHours: SessionMaxHours;
}

export type SignOutReasonCode = 'SESSION_ENDED' | 'SESSION_IDLE' | 'SESSION_EXPIRED';
