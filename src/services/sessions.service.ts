import { ApiService } from './api.service';
import type { SessionPolicy, SessionView } from '../types/sessions.types';

export { setSignOutReason, takeSignOutReason } from './signOutReason';

const MEMBERS = '/api/companies/me/members';

export const SessionsService = {
  async listMine(): Promise<SessionView[]> {
    const res = await ApiService.get<SessionView[]>('/auth/sessions');
    return res.data ?? [];
  },
  async endMine(id: string): Promise<void> {
    await ApiService.delete(`/auth/sessions/${id}`);
  },
  async endOthers(): Promise<number> {
    const res = await ApiService.post<{ ended: number }>('/auth/sessions/end-others');
    return res.data?.ended ?? 0;
  },
  /** Counts as activity, so it is deliberately not a background request. */
  async heartbeat(): Promise<void> {
    await ApiService.post('/auth/sessions/heartbeat');
  },
  async listMember(userId: string): Promise<SessionView[]> {
    const res = await ApiService.get<SessionView[]>(`${MEMBERS}/${userId}/sessions`);
    return res.data ?? [];
  },
  async endMember(userId: string, id: string): Promise<void> {
    await ApiService.delete(`${MEMBERS}/${userId}/sessions/${id}`);
  },
  async endAllMember(userId: string): Promise<number> {
    const res = await ApiService.post<{ ended: number }>(`${MEMBERS}/${userId}/sessions/end-all`);
    return res.data?.ended ?? 0;
  },
  async getPolicy(): Promise<SessionPolicy> {
    const res = await ApiService.get<SessionPolicy>('/api/companies/me/security');
    if (!res.data) throw new Error('Could not load the session policy');
    return res.data;
  },
  async updatePolicy(p: SessionPolicy): Promise<SessionPolicy> {
    const res = await ApiService.patch<SessionPolicy>('/api/companies/me/security', p);
    if (!res.data) throw new Error('Could not save the session policy');
    return res.data;
  },
};
