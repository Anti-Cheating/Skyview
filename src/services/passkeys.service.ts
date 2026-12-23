import { startRegistration } from '@simplewebauthn/browser';
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { ApiService } from './api.service';
import type { PasskeyView } from '../types/passkeys.types';

/**
 * Self-service passkey management.
 *
 * `add` runs the whole ceremony: fetch options, prompt the authenticator,
 * send the result back. If the user dismisses the browser prompt the
 * rejection (name `NotAllowedError`) is passed through untouched so the
 * caller can treat it as a quiet cancel; nothing is sent to the server.
 */
export const PasskeysService = {
  async list(): Promise<PasskeyView[]> {
    const res = await ApiService.get<PasskeyView[]>('/passkeys');
    return res.data ?? [];
  },

  async add(name?: string): Promise<{ passkey: PasskeyView; recoveryCodes?: string[] }> {
    const opts = await ApiService.post<PublicKeyCredentialCreationOptionsJSON>(
      '/passkeys/register/options',
    );
    if (!opts.data) throw new Error(opts.message || 'Could not start passkey setup');
    const credential = await startRegistration({ optionsJSON: opts.data });
    const res = await ApiService.post<{ passkey: PasskeyView; recoveryCodes?: string[] }>(
      '/passkeys/register/verify',
      { response: credential, name },
    );
    if (!res.data) throw new Error(res.message || 'Could not save the passkey');
    return res.data;
  },

  async rename(id: string, name: string): Promise<PasskeyView> {
    const res = await ApiService.patch<PasskeyView>(`/passkeys/${id}`, { name });
    if (!res.data) throw new Error(res.message || 'Could not rename the passkey');
    return res.data;
  },

  async remove(id: string): Promise<void> {
    await ApiService.delete(`/passkeys/${id}`);
  },
};
