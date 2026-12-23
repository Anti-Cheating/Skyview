import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

let authUser: any = null;
vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuth: () => ({ user: authUser }),
}));

// Stub the heavy children — this suite only exercises ProfilePage's
// role-based tab gating, not what the cards render.
vi.mock('../../../src/components/Profile/PersonalTab', () => ({ default: () => <div data-testid="personal-tab" /> }));
vi.mock('../../../src/components/Profile/CompanyTab', () => ({
  default: ({ companyId }: { companyId: string }) => (
    <div data-testid="company-tab">{companyId}</div>
  ),
}));
vi.mock('../../../src/components/Settings/BrandingPage', () => ({ default: () => <div data-testid="branding" /> }));
vi.mock('../../../src/components/Profile/TwoFactorCard', () => ({ default: () => <div data-testid="two-factor" /> }));
vi.mock('../../../src/components/Profile/PasskeysCard', () => ({ default: () => <div data-testid="passkeys" /> }));
vi.mock('../../../src/components/Profile/TwoFactorPolicyCard', () => ({ default: () => <div data-testid="team-security" /> }));
vi.mock('../../../src/components/Profile/ActiveSessionsCard', () => ({ default: () => <div data-testid="active-sessions" /> }));
vi.mock('../../../src/components/Profile/SessionPolicyCard', () => ({ default: () => <div data-testid="session-policy" /> }));

import ProfilePage from '../../../src/components/Profile/ProfilePage';

// ProfilePage keeps the open tab in the query string via useTabParam, so it
// needs a real router. A MemoryRouter is less brittle than stubbing
// useSearchParams, and it exercises the hook rather than replacing it.
const renderPage = () =>
  render(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
  );

beforeEach(() => {
  authUser = null;
});

describe('ProfilePage', () => {
  test('prompts to sign in when there is no user', () => {
    renderPage();
    expect(screen.getByText('Please sign in.')).toBeInTheDocument();
  });

  test('opens on Personal, and only that tab is mounted', () => {
    // Tabs render lazily on purpose: Security fetches two endpoints, and
    // opening Profile to change your name should not pay for that.
    authUser = { role: 'Owner', company_id: 'co-1' };
    renderPage();
    expect(screen.getByTestId('personal-tab')).toBeInTheDocument();
    expect(screen.queryByTestId('company-tab')).not.toBeInTheDocument();
    expect(screen.queryByTestId('two-factor')).not.toBeInTheDocument();
  });

  test('an Owner gets Company, which carries the company id and branding', async () => {
    authUser = { role: 'Owner', company_id: 'co-1' };
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /company/i }));
    expect(screen.getByTestId('company-tab')).toHaveTextContent('co-1');
    expect(screen.getByTestId('branding')).toBeInTheDocument();
  });

  test('a Member has no Company tab at all', () => {
    authUser = { role: 'Member', company_id: 'co-1' };
    renderPage();
    expect(screen.getByRole('tab', { name: /personal/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /security/i })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /company/i })).not.toBeInTheDocument();
  });

  test('an Owner sees both their own factor and the team policy', async () => {
    authUser = { role: 'Owner', company_id: 'co-1' };
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /security/i }));
    expect(screen.getByTestId('two-factor')).toBeInTheDocument();
    expect(screen.getByTestId('team-security')).toBeInTheDocument();
  });

  test('an Admin also manages the team policy', async () => {
    authUser = { role: 'Admin', company_id: 'co-1' };
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /security/i }));
    expect(screen.getByTestId('team-security')).toBeInTheDocument();
  });

  test('a Member sees their own factor but not the team policy', async () => {
    authUser = { role: 'Member', company_id: 'co-1' };
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /security/i }));
    expect(screen.getByTestId('two-factor')).toBeInTheDocument();
    expect(screen.queryByTestId('team-security')).not.toBeInTheDocument();
  });

  test('a candidate with no company gets no team policy', async () => {
    authUser = { role: 'Owner', company_id: null };
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /security/i }));
    expect(screen.getByTestId('two-factor')).toBeInTheDocument();
    expect(screen.queryByTestId('team-security')).not.toBeInTheDocument();
  });
});
