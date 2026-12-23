import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const list = vi.fn();
const add = vi.fn();
const rename = vi.fn();
const remove = vi.fn();
vi.mock('../../../src/services/passkeys.service', () => ({
  PasskeysService: {
    list: (...a: unknown[]) => list(...a),
    add: (...a: unknown[]) => add(...a),
    rename: (...a: unknown[]) => rename(...a),
    remove: (...a: unknown[]) => remove(...a),
  },
}));

const getStatus = vi.fn();
const regenerate = vi.fn();
vi.mock('../../../src/services/mfa.service', () => ({
  MfaService: {
    getStatus: (...a: unknown[]) => getStatus(...a),
    regenerateRecoveryCodes: (...a: unknown[]) => regenerate(...a),
  },
}));

const logout = vi.fn();
vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { email: 'a@b.co' }, logout }),
}));

const navigate = vi.fn();
vi.mock('react-router-dom', async (orig) => ({
  ...(await orig<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));

import PasskeysCard from '../../../src/components/Profile/PasskeysCard';

const mk = (over: Record<string, unknown>) => ({
  id: 'p1',
  name: 'MacBook',
  createdAt: '2026-01-01T00:00:00Z',
  lastUsedAt: null,
  deviceType: 'singleDevice',
  backedUp: false,
  ...over,
});

const reauth = { status: 403, message: 'Forbidden', data: { code: 'REAUTH_REQUIRED' } };

beforeEach(() => {
  vi.clearAllMocks();
  (window as any).PublicKeyCredential = function () {};
  list.mockResolvedValue([mk({}), mk({ id: 'p2', name: 'iPhone', backedUp: true })]);
  getStatus.mockResolvedValue({ enrolled: true, passkeyCount: 2, companyRequires: false, recoveryCodesRemaining: 10, recoveryCodesLow: false });
});
afterEach(() => {
  delete (window as any).PublicKeyCredential;
});

describe('PasskeysCard', () => {
  test('lists passkeys with Synced badge', async () => {
    render(<PasskeysCard />);
    expect(await screen.findByText('MacBook')).toBeInTheDocument();
    expect(screen.getByText('iPhone')).toBeInTheDocument();
    expect(screen.getAllByText('Synced')).toHaveLength(1);
    expect(screen.getByText('Sign in with your fingerprint, face or screen lock instead of a password.')).toBeInTheDocument();
  });

  test('add calls the service and shows the new row', async () => {
    add.mockResolvedValue({ passkey: mk({ id: 'p3', name: 'Work laptop' }) });
    render(<PasskeysCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    expect(await screen.findByText('Work laptop')).toBeInTheDocument();
    expect(screen.queryByText('Save your recovery codes')).not.toBeInTheDocument();
  });

  test('first passkey shows the recovery codes dialog', async () => {
    list.mockResolvedValue([]);
    add.mockResolvedValue({ passkey: mk({}), recoveryCodes: ['aaaa-bbbb', 'cccc-dddd'] });
    render(<PasskeysCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }));
    expect(await screen.findByText('Save your recovery codes')).toBeInTheDocument();
    expect(screen.getByText('aaaa-bbbb')).toBeInTheDocument();
  });

  test('the recovery codes dialog closes only via Done (not Escape or the backdrop)', async () => {
    list.mockResolvedValue([]);
    add.mockResolvedValue({ passkey: mk({}), recoveryCodes: ['aaaa-bbbb', 'cccc-dddd'] });
    render(<PasskeysCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }));
    expect(await screen.findByText('Save your recovery codes')).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    // MUI treats a mousedown+click on the dialog container (outside the paper) as a backdrop click.
    const container = document.querySelector('.MuiDialog-container') as HTMLElement;
    fireEvent.mouseDown(container);
    fireEvent.click(container);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByText('Save your recovery codes')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText('Save your recovery codes')).not.toBeInTheDocument());
  });

  test('REAUTH_REQUIRED shows the sign-in-again message', async () => {
    add.mockRejectedValue(reauth);
    render(<PasskeysCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a passkey' }));
    expect(await screen.findByText('For your security, sign in again to add a passkey.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    await waitFor(() => expect(logout).toHaveBeenCalled());
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
  });

  test('user cancels the browser prompt → no error toast, button re-enabled', async () => {
    add.mockRejectedValue(Object.assign(new Error('The operation either timed out or was not allowed.'), { name: 'NotAllowedError' }));
    render(<PasskeysCard />);
    const btn = await screen.findByRole('button', { name: 'Add a passkey' });
    await userEvent.click(btn);
    await waitFor(() => expect(add).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add a passkey' })).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('rename and remove (with confirm)', async () => {
    rename.mockResolvedValue(mk({ name: 'Desk Mac' }));
    remove.mockResolvedValue(undefined);
    render(<PasskeysCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Rename MacBook' }));
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, 'Desk Mac');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(rename).toHaveBeenCalledWith('p1', 'Desk Mac'));
    expect(await screen.findByText('Desk Mac')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Remove iPhone' }));
    expect(screen.getByText("Remove this passkey? You won't be able to use it to sign in.")).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('p2'));
    await waitFor(() => expect(screen.queryByText('iPhone')).not.toBeInTheDocument());
  });

  test('unsupported browser hides Add and shows the notice', async () => {
    delete (window as any).PublicKeyCredential;
    render(<PasskeysCard />);
    expect(await screen.findByText("This browser doesn't support passkeys.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a passkey' })).not.toBeInTheDocument();
  });

  test('passkey-only user sees "Recovery codes: N left" and "Generate new codes"', async () => {
    getStatus.mockResolvedValue({ enrolled: false, passkeyCount: 2, companyRequires: false, recoveryCodesRemaining: 7, recoveryCodesLow: false });
    regenerate.mockResolvedValue(['new1-new1', 'new2-new2']);
    render(<PasskeysCard />);
    expect(await screen.findByText('Recovery codes: 7 left')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Generate new codes' }));
    await waitFor(() => expect(regenerate).toHaveBeenCalledWith());
    expect(await screen.findByText('Save your recovery codes')).toBeInTheDocument();
    expect(screen.getByText('new1-new1')).toBeInTheDocument();
  });

  test('users with the authenticator app do not see the passkey recovery line', async () => {
    render(<PasskeysCard />);
    await screen.findByText('MacBook');
    expect(screen.queryByText(/Recovery codes:/)).not.toBeInTheDocument();
  });
});
