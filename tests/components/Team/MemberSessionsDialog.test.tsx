import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const listMember = vi.fn();
vi.mock('../../../src/services/sessions.service', () => ({
  SessionsService: {
    listMember: (...a: unknown[]) => listMember(...a),
    endMember: vi.fn(),
  },
}));

import MemberSessionsDialog from '../../../src/components/Team/MemberSessionsDialog';

const session = {
  id: 's1', device: 'Chrome on macOS', browser: 'Chrome', os: 'macOS', location: null,
  ipAddress: null, client: 'web' as const, createdAt: new Date().toISOString(),
  lastActiveAt: new Date().toISOString(), current: false,
};

beforeEach(() => vi.clearAllMocks());

describe('MemberSessionsDialog', () => {
  test('reloads while open when reloadKey changes', async () => {
    listMember.mockResolvedValueOnce([session]).mockResolvedValueOnce([]);
    const { rerender } = render(
      <MemberSessionsDialog open userId="u1" name="Ada" onClose={() => {}} reloadKey={0} />,
    );
    expect(await screen.findByText('Chrome on macOS')).toBeInTheDocument();

    rerender(<MemberSessionsDialog open userId="u1" name="Ada" onClose={() => {}} reloadKey={1} />);
    await waitFor(() => expect(listMember).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('No active sessions.')).toBeInTheDocument();
    expect(screen.queryByText('Chrome on macOS')).not.toBeInTheDocument();
  });
});
