export interface PasskeyView {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  deviceType: 'singleDevice' | 'multiDevice';
  /** True when the passkey is synced across the user's devices. */
  backedUp: boolean;
}
