import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';

const showSuccess = vi.fn();
const showError = vi.fn();
let authUser: { company_id: string; role: string } | null;
vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ user: authUser }),
}));
vi.mock('../../../src/contexts/SnackbarContext', () => ({
  useSnackbar: () => ({ showError, showSuccess }),
}));

const list = vi.fn();
const listMembers = vi.fn();
const create = vi.fn();
vi.mock('../../../src/services/invites.service', () => ({
  InvitesService: {
    list: (...a: unknown[]) => list(...a),
    listMembers: (...a: unknown[]) => listMembers(...a),
    create: (...a: unknown[]) => create(...a),
  },
}));

const listMember = vi.fn();
const endMember = vi.fn();
const endAllMember = vi.fn();
vi.mock('../../../src/services/sessions.service', () => ({
  SessionsService: {
    listMember: (...a: unknown[]) => listMember(...a),
    endMember: (...a: unknown[]) => endMember(...a),
    endAllMember: (...a: unknown[]) => endAllMember(...a),
  },
}));

const getCompanyStatus = vi.fn();
const getStatus = vi.fn();
const reauthWithPasskey = vi.fn();
const resetUser = vi.fn();
vi.mock('../../../src/services/mfa.service', () => ({
  MfaService: {
    getCompanyStatus: (...a: unknown[]) => getCompanyStatus(...a),
    getStatus: (...a: unknown[]) => getStatus(...a),
    reauthWithPasskey: (...a: unknown[]) => reauthWithPasskey(...a),
    resetUser: (...a: unknown[]) => resetUser(...a),
  },
}));

import TeamPage from '../../../src/components/Team/TeamPage';

// These pages contain components that call useLocation()/useSearchParams(),
// so they need a router in the tree. A MemoryRouter is the lightest way to
// provide one without mocking react-router-dom wholesale — which would then
// have to be kept in step with every hook the tree happens to use.
const renderWithRouter: typeof render = ((ui, options) =>
  render(<MemoryRouter>{ui}</MemoryRouter>, options)) as typeof render;


const member = {
  id: 'm1', email: 'bob@co.com', first_name: 'Bob', last_name: 'Jones',
  avatar_url: null, role: 'Admin', joined_at: '2026-07-01T00:00:00Z',
};
const invite = {
  id: 'inv1', email: 'new@co.com', role: 'Member' as const,
  expires_at: '2026-08-01T00:00:00Z', created_at: '2026-07-01T00:00:00Z',
  inviter: { id: 'u1', first_name: 'Al', last_name: 'Ice', email: 'al@co.com' },
};

beforeEach(() => {
  vi.clearAllMocks();
  listMember.mockResolvedValue([]);
  endMember.mockResolvedValue(undefined);
  endAllMember.mockResolvedValue(2);
  getCompanyStatus.mockResolvedValue({ require_mfa: false, users: [] });
  getStatus.mockResolvedValue({
    enrolled: true, passkeyCount: 0, companyRequires: false,
    recoveryCodesRemaining: 10, recoveryCodesLow: false,
  });
  resetUser.mockResolvedValue(undefined);
  authUser = { company_id: 'c1', role: 'Owner' };
  listMembers.mockResolvedValue({ success: true, data: { items: [member], total: 1, page: 1, pageSize: 10 } });
  list.mockResolvedValue({ success: true, data: { items: [invite], total: 1, page: 1, pageSize: 10 } });
  create.mockResolvedValue({ success: true, data: { id: 'inv2', email: 'x@co.com', role: 'Member', expires_at: '', invite_url: '', email_sent: true } });
});

describe('TeamPage', () => {
  test('managers see the members table populated after fetch', async () => {
    renderWithRouter(<TeamPage />);
    expect(await screen.findByText('Bob Jones')).toBeInTheDocument();
    expect(screen.getByText('bob@co.com')).toBeInTheDocument();
  });

  test('non-managers are blocked', () => {
    authUser = { company_id: 'c1', role: 'Member' };
    renderWithRouter(<TeamPage />);
    expect(screen.getByText(/Only Owners and Admins can manage the team/)).toBeInTheDocument();
  });

  test('invite dialog: open → fill email → submit calls the service', async () => {
    renderWithRouter(<TeamPage />);
    await screen.findByText('Bob Jones');

    await userEvent.click(screen.getByRole('button', { name: /invite teammate/i }));
    await userEvent.type(screen.getByLabelText(/Email/), 'x@co.com');
    await userEvent.click(screen.getByRole('button', { name: /send invite/i }));

    await waitFor(() =>
      expect(create).toHaveBeenCalledWith('c1', { email: 'x@co.com', role: 'Member' }),
    );
  });

  describe('member sessions', () => {
    const sess = (id: string, device: string) => ({
      id, device, browser: null, os: null, location: 'Berlin', ipAddress: null,
      client: 'web' as const, createdAt: '2026-07-01T00:00:00Z',
      lastActiveAt: '2026-07-01T00:00:00Z', current: false,
    });

    const renderPage = () => render(<MemoryRouter><TeamPage /></MemoryRouter>);

    test('manager sees View sessions and Sign out everywhere; Member does not', async () => {
      renderPage();
      await screen.findByText('Bob Jones');
      await userEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
      expect(await screen.findByRole('menuitem', { name: 'View sessions' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Sign out everywhere' })).toBeInTheDocument();
    });

    test('System Admin does not see the session actions (the API only allows Owner/Admin)', async () => {
      authUser = { company_id: 'c1', role: 'System Admin' };
      renderPage();
      await screen.findByText('Bob Jones');
      const actions = screen.queryByRole('button', { name: /actions|more|menu/i });
      if (actions) await userEvent.click(actions);
      expect(screen.queryByRole('menuitem', { name: 'View sessions' })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Sign out everywhere' })).not.toBeInTheDocument();
    });

    test('Member does not see the session actions', async () => {
      authUser = { company_id: 'c1', role: 'Member' };
      renderPage();
      expect(screen.queryByText('View sessions')).not.toBeInTheDocument();
      expect(screen.queryByText('Sign out everywhere')).not.toBeInTheDocument();
    });

    test('Sign out everywhere confirms, calls endAllMember, shows "Signed out of N sessions"', async () => {
      renderPage();
      await screen.findByText('Bob Jones');
      await userEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Sign out everywhere' }));
      expect(await screen.findByText('Sign out everywhere?')).toBeInTheDocument();
      expect(screen.getByText(/Bob Jones will be signed out of every device/)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
      await waitFor(() => expect(endAllMember).toHaveBeenCalledWith('m1'));
      expect(showSuccess).toHaveBeenCalledWith('Signed out of 2 sessions');
    });

    test("dialog lists the member's sessions and Sign out ends one", async () => {
      listMember.mockResolvedValue([sess('s1', 'Chrome on Mac')]);
      renderPage();
      await screen.findByText('Bob Jones');
      await userEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'View sessions' }));
      expect(await screen.findByText("Bob Jones's sessions")).toBeInTheDocument();
      expect(await screen.findByText('Chrome on Mac')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Sign out Chrome on Mac' }));
      await waitFor(() => expect(endMember).toHaveBeenCalledWith('m1', 's1'));
    });
  });

  describe('two-factor reset', () => {
    const renderPage = () => render(<MemoryRouter><TeamPage /></MemoryRouter>);

    test('admin reset can be confirmed with a passkey', async () => {
      getCompanyStatus.mockResolvedValue({
        require_mfa: false,
        users: [{ id: 'm1', email: 'bob@co.com', name: 'Bob Jones', coverage: 'totp' }],
      });
      // The acting admin has passkeys and no authenticator app.
      getStatus.mockResolvedValue({
        enrolled: false, passkeyCount: 1, companyRequires: false,
        recoveryCodesRemaining: 10, recoveryCodesLow: false,
      });
      reauthWithPasskey.mockResolvedValue('r'.repeat(64));
      renderPage();
      await screen.findByText('Bob Jones');
      await userEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Reset two-factor' }));

      await userEvent.click(await screen.findByRole('button', { name: 'Confirm with passkey' }));

      await waitFor(() =>
        expect(resetUser).toHaveBeenCalledWith('m1', { reauthToken: 'r'.repeat(64) }),
      );
      expect(reauthWithPasskey).toHaveBeenCalledTimes(1);
      expect(showSuccess).toHaveBeenCalledWith(
        'Two-factor reset for Bob Jones. They have been signed out.',
      );
    });

    test('a passkey-only member shows "Passkey" and can be reset', async () => {
      getCompanyStatus.mockResolvedValue({
        require_mfa: false,
        users: [{ id: 'm1', email: 'bob@co.com', name: 'Bob Jones', coverage: 'passkey' }],
      });
      renderPage();
      await screen.findByText('Bob Jones');
      expect(await screen.findByText('Passkey')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Reset two-factor' }));
      expect(
        await screen.findByText(/Bob Jones loses their authenticator app, passkeys and recovery codes/),
      ).toBeInTheDocument();

      await userEvent.type(screen.getByLabelText(/your authentication code/i), '123456');
      await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
      await waitFor(() => expect(resetUser).toHaveBeenCalledWith('m1', { code: '123456' }));
    });

    test('an admin without passkeys confirms with a code only', async () => {
      getCompanyStatus.mockResolvedValue({
        require_mfa: false,
        users: [{ id: 'm1', email: 'bob@co.com', name: 'Bob Jones', coverage: 'totp' }],
      });
      renderPage();
      await screen.findByText('Bob Jones');
      await userEvent.click(screen.getByRole('button', { name: /actions|more|menu/i }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Reset two-factor' }));

      await userEvent.type(await screen.findByLabelText(/your authentication code/i), '123456');
      expect(screen.queryByRole('button', { name: 'Confirm with passkey' })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

      await waitFor(() => expect(resetUser).toHaveBeenCalledWith('m1', { code: '123456' }));
    });
  });
});
