/**
 * TeamPage — Owner/Admin-only view at /team.
 *
 * Tabbed layout (Linear / Vercel / Notion pattern):
 *   - Members       — everyone currently attached to the workspace
 *   - Pending       — invites sent but not yet accepted
 *
 * Each tab renders through the shared <DataTable> so every list view in
 * Skyview shares one set of table styles, empty states, and spacing.
 * Row actions collapse into a single 3-dot menu — scales cleanly when we
 * add more actions (Change role, Remove member, …) later.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { SearchField } from '../common/SearchField';
import {
  Box,
  Stack,
  Alert,
  Tabs,
  Tab,
  Avatar,
  IconButton,
  Menu,
  MenuItem as MenuItemMui,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Chip,
} from '@mui/material';
import { motion } from 'framer-motion';
import {
  Add as AddIcon,
  MoreVert as MoreVertIcon,
} from '@mui/icons-material';
import { CircularProgress } from '@mui/material';
import { PageTitle, Caption, Secondary } from '../layout/Typography';
import { DataTable, type DataTableColumn } from '../common/DataTable';
import { FormField } from '../common/FormField';
import { ActionButton } from '../common/ActionButton';
import { TOKENS } from '../../theme';
import { useAuth } from '../../contexts/AuthContext';
import { useSnackbar } from '../../contexts/SnackbarContext';
import {
  InvitesService,
  type PendingInvite,
  type InviteRole,
  type TeamMember,
} from '../../services/invites.service';
import { useTabParam } from '../../hooks/useTabParam';
import MemberSessionsDialog from './MemberSessionsDialog';
import { SessionsService } from '../../services/sessions.service';
import { MfaService } from '../../services/mfa.service';
import { CodeField } from '../Mfa/CodeField';
import type { MfaCoverage } from '../../types/mfa.types';
import { coverageStyle } from '../Mfa/coverage';
import { isPasskeyCancel } from '../../utils/webauthn';

type TabValue = 'members' | 'pending';

// Soft-tinted role pill colours (8-12% opacity bg + full-strength text) —
// the Stripe / Linear / Clerk pattern. `color` is the literal hex used by
// both the text and the derived background so we stay on-theme.
const ROLE_COLORS: Record<string, { bg: string; fg: string; dot: string }> = {
  Owner:          { bg: 'rgba(76, 217, 100, 0.14)', fg: '#047857', dot: TOKENS.brand }, // brand green
  Admin:          { bg: 'rgba(59, 130, 246, 0.12)', fg: '#2563EB', dot: '#3B82F6' },    // blue
  Member:         { bg: '#F3F4F6',                  fg: '#4B5563', dot: '#9CA3AF' },    // neutral
  'System Admin': { bg: 'rgba(168, 85, 247, 0.12)', fg: '#7C3AED', dot: '#8B5CF6' },    // purple
};

/**
 * RolePill — Vercel-style chip with a 6px leading dot in the foreground
 * hue. Soft-tinted bg, 6px radius, 20px height. Reads as a status
 * indicator, not a loud tag.
 */
function RolePill({ role }: { role: string }) {
  const c = ROLE_COLORS[role] ?? ROLE_COLORS.Member;
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        height: 22,
        borderRadius: '6px',
        bgcolor: c.bg,
        color: c.fg,
        fontSize: '0.75rem',
        fontWeight: 600,
        lineHeight: 1,
      }}
    >
      <Box
        component="span"
        sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: c.dot, flexShrink: 0 }}
      />
      {role}
    </Box>
  );
}

/** Count badge rendered inside each Tab label — rounded pill, muted. */
function TabCountBadge({ count, active }: { count: number; active: boolean }) {
  return (
    <Box
      component="span"
      sx={{
        ml: 0.75,
        px: 0.75,
        height: 18,
        minWidth: 18,
        borderRadius: '999px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '0.6875rem',
        fontWeight: 600,
        bgcolor: active ? TOKENS.brandBg : '#F3F4F6',
        color: active ? TOKENS.brandHover : TOKENS.textSecondary,
      }}
    >
      {count}
    </Box>
  );
}

/** Initials for avatar fallback — first chars of first + last name. */
function initialsOf(first: string | null, last: string | null, email: string) {
  const f = (first ?? '').trim();
  const l = (last ?? '').trim();
  if (f || l) return `${f[0] ?? ''}${l[0] ?? ''}`.toUpperCase() || '?';
  return (email[0] ?? '?').toUpperCase();
}

/** Deterministic avatar tint from a string so the same user always gets
 *  the same colour. Seven-slot palette keeps it from feeling random. */
const AVATAR_PALETTE = [
  { bg: '#DBEAFE', fg: '#1D4ED8' }, // blue
  { bg: '#FCE7F3', fg: '#BE185D' }, // pink
  { bg: '#FEF3C7', fg: '#B45309' }, // amber
  { bg: '#DCFCE7', fg: '#047857' }, // green
  { bg: '#EDE9FE', fg: '#6D28D9' }, // violet
  { bg: '#FFE4E6', fg: '#BE123C' }, // rose
  { bg: '#CFFAFE', fg: '#0E7490' }, // cyan
];
function avatarColor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

export default function TeamPage() {
  const { user } = useAuth();
  const { showError, showSuccess } = useSnackbar();

  const companyId = user?.company_id ?? null;
  const userRole = user?.role;
  const canManage = userRole === 'Owner' || userRole === 'Admin' || userRole === 'System Admin';
  // Session management is the customer's own Owner/Admin only; the API
  // refuses everyone else (an internal System Admin included).
  const canManageSessions = userRole === 'Owner' || userRole === 'Admin';

  const [tab, setTab] = useTabParam<TabValue>('tab', 'members');
  const [pending, setPending] = useState<PendingInvite[]>([]);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [membersTotal, setMembersTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogEmail, setDialogEmail] = useState('');
  const [dialogRole, setDialogRole] = useState<InviteRole>('Member');
  const [dialogBusy, setDialogBusy] = useState(false);

  // Row-level 3-dot menu state — one menu instance shared across rows, keyed
  // by the invite we anchored it on.
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuInvite, setMenuInvite] = useState<PendingInvite | null>(null);

  // Per-row busy state — the id of the invite whose revoke/resend call is
  // currently in flight. Lets us swap the 3-dot icon for a spinner and
  // disable the menu items until it resolves.
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'revoke' | 'resend' | null>(null);

  // Member row menu + the confirm dialog it opens. `memberAction` doubles as
  // "which dialog is open" — null means none.
  const [memberMenuAnchor, setMemberMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuMember, setMenuMember] = useState<TeamMember | null>(null);

  // Two-factor coverage per member, keyed by user id. Comes from the MFA
  // endpoint rather than the members payload so the team API stays untouched;
  // an absent entry just renders nothing rather than guessing.
  const [coverage, setCoverage] = useState<Record<string, MfaCoverage>>({});
  // Needed to label the gap correctly: see Mfa/coverage.ts.
  const [requiresMfa, setRequiresMfa] = useState(false);
  const [sessionsMember, setSessionsMember] = useState<TeamMember | null>(null);
  const [sessionsReload, setSessionsReload] = useState(0);
  const [signOutMember, setSignOutMember] = useState<TeamMember | null>(null);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [resetMember, setResetMember] = useState<TeamMember | null>(null);
  const [resetCode, setResetCode] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  // The acting admin's own factors, loaded when the reset dialog opens: with
  // passkeys they can confirm with one instead of typing a code.
  const [ownFactors, setOwnFactors] = useState<{ totp: boolean; passkeys: number } | null>(null);
  const [memberAction, setMemberAction] = useState<'role' | 'transfer' | 'remove' | null>(null);
  const [actionMember, setActionMember] = useState<TeamMember | null>(null);
  const [nextRole, setNextRole] = useState<InviteRole>('Member');
  const [memberBusy, setMemberBusy] = useState(false);

  // Pagination — client-side, since Members + Pending lists are short
  // and fully loaded into memory. Page + size are per-tab so switching
  // tabs doesn't strand the user on a page that no longer exists in
  // the other list.
  const [membersPage, setMembersPage] = useState(1);
  const [pendingPage, setPendingPage] = useState(1);
  const [membersPageSize, setMembersPageSize] = useState(10);
  const [pendingPageSize, setPendingPageSize] = useState(10);

  // Search — per-tab, so flipping between Members and Pending preserves
  // each search context independently. The `*Search` state is what we
  // actually send to the server; `*SearchInput` is the live text-field
  // value, debounced 300ms below to avoid a request per keystroke.
  const [membersSearchInput, setMembersSearchInput] = useState('');
  const [pendingSearchInput, setPendingSearchInput] = useState('');
  const [membersSearch, setMembersSearch] = useState('');
  const [pendingSearch, setPendingSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setMembersSearch(membersSearchInput), 300);
    return () => clearTimeout(t);
  }, [membersSearchInput]);
  useEffect(() => {
    const t = setTimeout(() => setPendingSearch(pendingSearchInput), 300);
    return () => clearTimeout(t);
  }, [pendingSearchInput]);
  // Reset to page 1 + clear the tab's items whenever the search term
  // commits — otherwise the user lands on an empty page that may no
  // longer exist for the new (smaller) result set, AND the previous
  // results linger over the new query for the duration of the round
  // trip. Clearing makes the table skeleton kick in during the
  // transition (matches the Interviews page pattern).
  useEffect(() => {
    setMembersPage(1);
    setMembers([]);
  }, [membersSearch]);
  useEffect(() => {
    setPendingPage(1);
    setPending([]);
  }, [pendingSearch]);

  // Single-list refreshers so tab switches only fetch the list being
  // shown. `refresh()` (both) is still used on initial mount and after
  // mutations that can change either list (invite created → pending
  // grows; accept happens elsewhere → pending shrinks + members grows).
  const refreshInvites = useCallback(async (
    page = pendingPage,
    size = pendingPageSize,
    search = pendingSearch
  ) => {
    if (!companyId || !canManage) return;
    try {
      const resp = await InvitesService.list(companyId, { page, pageSize: size, search });
      if (resp.success && resp.data) {
        setPending(resp.data.items);
        setPendingTotal(resp.data.total);
      } else if (resp.message) {
        setError(resp.message);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load invites');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, canManage]);

  const refreshMembers = useCallback(async (
    page = membersPage,
    size = membersPageSize,
    search = membersSearch
  ) => {
    if (!companyId || !canManage) return;
    try {
      const resp = await InvitesService.listMembers(companyId, { page, pageSize: size, search });
      if (resp.success && resp.data) {
        setMembers(resp.data.items);
        setMembersTotal(resp.data.total);
      } else if (resp.message) {
        setError(resp.message);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load team members');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, canManage]);

  const refresh = useCallback(async () => {
    if (!companyId || !canManage) return;
    setLoading(true);
    setError(null);
    try {
      await Promise.all([refreshInvites(), refreshMembers()]);
    } finally {
      setLoading(false);
    }
  }, [companyId, canManage, refreshInvites, refreshMembers]);

  useEffect(() => { refresh(); }, [refresh]);

  // Page / page-size / search changes refetch only the affected tab.
  // Avoids a full both-lists round trip just because the user paged or
  // searched the currently-visible table. We flip `loading` around
  // each per-tab refetch so the DataTable's built-in skeleton kicks
  // in during the transition (search committed / page change).
  useEffect(() => {
    setLoading(true);
    refreshMembers(membersPage, membersPageSize, membersSearch).finally(() => {
      setLoading(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membersPage, membersPageSize, membersSearch]);
  useEffect(() => {
    setLoading(true);
    refreshInvites(pendingPage, pendingPageSize, pendingSearch).finally(() => {
      setLoading(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPage, pendingPageSize, pendingSearch]);

  const handleOpenDialog = () => {
    setDialogEmail('');
    setDialogRole('Member');
    setDialogOpen(true);
  };

  const handleSubmit = async () => {
    if (!companyId) return;
    setDialogBusy(true);
    try {
      const resp = await InvitesService.create(companyId, {
        email: dialogEmail.trim(),
        role: dialogRole,
      });
      if (resp.success && resp.data) {
        showSuccess(
          resp.data.email_sent
            ? `Invitation emailed to ${resp.data.email}`
            : `Invitation created — email could not be sent, please try again`
        );
        setDialogOpen(false);
        setTab('pending'); // jump to Pending tab so the user sees the new row
        refresh();
      } else {
        showError(resp.message || 'Failed to send invitation');
      }
    } catch (err: any) {
      showError(err?.data?.error || err?.message || 'Failed to send invitation');
    } finally {
      setDialogBusy(false);
    }
  };

  // Only the Owner changes roles or transfers the seat; an Admin can remove
  // Members but not other Admins. Cortex enforces all of this — these flags
  // just keep the menu honest about what will actually work.
  const isOwner = userRole === 'Owner';
  const canActOn = (m: TeamMember): boolean => {
    if (m.id === user?.id) return false;      // never yourself
    if (m.role === 'Owner') return false;     // the Owner seat moves by transfer only
    return isOwner || m.role === 'Member';
  };

  // Owners and Admins can see the whole team's coverage; a Member cannot,
  // and the endpoint refuses them, so don't ask.
  useEffect(() => {
    if (!isOwner && userRole !== 'Admin') return;
    let cancelled = false;
    MfaService.getCompanyStatus()
      .then((d) => {
        if (cancelled) return;
        setCoverage(Object.fromEntries(d.users.map((u) => [u.id, u.coverage])));
        setRequiresMfa(d.require_mfa);
      })
      .catch(() => {
        // Non-fatal: the column simply stays blank.
      });
    return () => {
      cancelled = true;
    };
  }, [isOwner, userRole, members]);

  useEffect(() => {
    if (!resetMember) return;
    let cancelled = false;
    MfaService.getStatus()
      .then((st) => {
        if (!cancelled) setOwnFactors({ totp: st.enrolled, passkeys: st.passkeyCount });
      })
      .catch(() => {
        // Non-fatal: the code field still works.
      });
    return () => {
      cancelled = true;
    };
  }, [resetMember]);

  const runReset = () => (resetCode ? resetWith({ code: resetCode }) : undefined);

  const confirmResetWithPasskey = async () => {
    if (!resetMember || resetBusy) return;
    setResetBusy(true);
    let reauthToken: string;
    try {
      reauthToken = await MfaService.reauthWithPasskey();
    } catch (err) {
      // Dismissing the browser prompt is a choice, not a failure.
      if (!isPasskeyCancel(err)) {
        showError("That passkey check didn't work. Try again or enter a code.");
      }
      setResetBusy(false);
      return;
    }
    await resetWith({ reauthToken });
  };

  const resetWith = async (proof: { code: string } | { reauthToken: string }) => {
    if (!resetMember) return;
    setResetBusy(true);
    try {
      await MfaService.resetUser(resetMember.id, proof);
      const name =
        `${resetMember.first_name ?? ''} ${resetMember.last_name ?? ''}`.trim() ||
        resetMember.email;
      showSuccess(`Two-factor reset for ${name}. They have been signed out.`);
      setResetMember(null);
      setResetCode('');
      setCoverage((c) => ({ ...c, [resetMember.id]: 'none' }));
      refresh();
    } catch (err: any) {
      showError(err?.data?.error || err?.message || 'Could not reset two-factor');
    } finally {
      setResetBusy(false);
    }
  };

  const memberName = (m: TeamMember) =>
    `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim() || m.email;

  const runSignOutEverywhere = async () => {
    if (!signOutMember) return;
    setSignOutBusy(true);
    try {
      const n = await SessionsService.endAllMember(signOutMember.id);
      showSuccess(`Signed out of ${n} ${n === 1 ? 'session' : 'sessions'}`);
      setSignOutMember(null);
      // A sessions dialog left open behind the confirm would otherwise keep
      // listing sessions that no longer exist.
      setSessionsReload((k) => k + 1);
    } catch (err: any) {
      showError(err?.data?.error || err?.message || 'Could not sign out this member');
    } finally {
      setSignOutBusy(false);
    }
  };

  const openMemberMenu = (e: React.MouseEvent<HTMLElement>, m: TeamMember) => {
    setMemberMenuAnchor(e.currentTarget);
    setMenuMember(m);
  };
  const closeMemberMenu = () => {
    setMemberMenuAnchor(null);
    setMenuMember(null);
  };
  const openMemberAction = (action: 'role' | 'transfer' | 'remove', m: TeamMember) => {
    setActionMember(m);
    setMemberAction(action);
    setNextRole(m.role === 'Admin' ? 'Member' : 'Admin');
    closeMemberMenu();
  };
  const closeMemberAction = () => {
    if (memberBusy) return;
    setMemberAction(null);
    setActionMember(null);
  };

  const runMemberAction = async () => {
    if (!companyId || !actionMember || !memberAction) return;
    setMemberBusy(true);
    try {
      const name = `${actionMember.first_name ?? ''} ${actionMember.last_name ?? ''}`.trim() || actionMember.email;
      const resp =
        memberAction === 'role'
          ? await InvitesService.changeRole(companyId, actionMember.id, nextRole)
          : memberAction === 'transfer'
            ? await InvitesService.transferOwnership(companyId, actionMember.id)
            : await InvitesService.removeMember(companyId, actionMember.id);
      if (!resp.success) {
        showError(resp.message || 'Action failed');
        return;
      }
      showSuccess(
        memberAction === 'role'
          ? `${name} is now ${nextRole === 'Admin' ? 'an Admin' : 'a Member'}`
          : memberAction === 'transfer'
            ? `${name} is now the Owner — you are an Admin`
            : `${name} removed from the company`
      );
      setMemberAction(null);
      setActionMember(null);
      refresh();
    } catch (err: any) {
      showError(err?.data?.error || err?.message || 'Action failed');
    } finally {
      setMemberBusy(false);
    }
  };

  const handleRevoke = async (invite: PendingInvite) => {
    setBusyInviteId(invite.id);
    setBusyAction('revoke');
    try {
      const resp = await InvitesService.revoke(invite.id);
      if (resp.success) {
        showSuccess(`Invitation for ${invite.email} revoked`);
        refresh();
      } else {
        showError(resp.message || 'Failed to revoke');
      }
    } catch (err: any) {
      showError(err?.message || 'Failed to revoke');
    } finally {
      setBusyInviteId(null);
      setBusyAction(null);
    }
  };

  const handleResend = async (invite: PendingInvite) => {
    setBusyInviteId(invite.id);
    setBusyAction('resend');
    try {
      const resp = await InvitesService.resend(invite.id);
      if (resp.success) {
        showSuccess(`Invitation re-sent to ${invite.email}`);
      } else {
        showError(resp.message || 'Failed to resend');
      }
    } catch (err: any) {
      showError(err?.message || 'Failed to resend');
    } finally {
      setBusyInviteId(null);
      setBusyAction(null);
    }
  };

  const openRowMenu = (e: React.MouseEvent<HTMLElement>, invite: PendingInvite) => {
    setMenuAnchor(e.currentTarget);
    setMenuInvite(invite);
  };
  const closeRowMenu = () => {
    setMenuAnchor(null);
    setMenuInvite(null);
  };

  const inviterLabel = (i: PendingInvite) => {
    if (!i.inviter) return '—';
    const name = `${i.inviter.first_name} ${i.inviter.last_name}`.trim();
    return name || i.inviter.email;
  };

  // ── Column configs ──────────────────────────────────────────────────

  const memberColumns = useMemo<DataTableColumn<TeamMember>[]>(() => [
    {
      key: 'person',
      header: 'Member',
      render: (m) => {
        const full = `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim();
        const c = avatarColor(m.id);
        return (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
            <Avatar
              src={m.avatar_url ?? undefined}
              // Google's avatar CDN returns 403 for non-Google referrers;
              // harmless for our own R2 URLs.
              imgProps={{ referrerPolicy: 'no-referrer' }}
              sx={{
                width: 28,
                height: 28,
                bgcolor: c.bg,
                color: c.fg,
                fontSize: '0.75rem',
                fontWeight: 700,
                boxShadow: '0 0 0 2px #FFFFFF',
              }}
            >
              {initialsOf(m.first_name, m.last_name, m.email)}
            </Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Box
                sx={{
                  fontSize: '0.875rem',
                  fontWeight: 500,
                  color: TOKENS.textPrimary,
                  lineHeight: 1.35,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {full || m.email}
              </Box>
              {full && (
                <Box
                  sx={{
                    fontSize: '0.8125rem',
                    fontWeight: 400,
                    color: TOKENS.textSecondary,
                    lineHeight: 1.35,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {m.email}
                </Box>
              )}
            </Box>
          </Box>
        );
      },
    },
    {
      key: 'role',
      header: 'Role',
      width: 140,
      render: (m) => <RolePill role={m.role} />,
    },
    {
      key: 'security',
      header: 'Security',
      hideOn: 'mobile',
      width: 150,
      // Google sign-in satisfies a company-wide requirement, so a plain
      // on/off would hide who is covered by what. Three states, not two.
      render: (m) => {
        const c = coverage[m.id];
        if (!c) return null;
        const style = coverageStyle(c, requiresMfa);
        return (
          <Chip
            size="small"
            label={style.label}
            sx={{
              height: 20,
              fontSize: '0.7rem',
              fontWeight: 600,
              bgcolor: style.bg,
              color: style.fg,
            }}
          />
        );
      },
    },
    {
      key: 'joined',
      header: 'Joined',
      hideOn: 'mobile',
      width: 140,
      render: (m) => (
        <Caption sx={{ color: TOKENS.textSecondary, fontSize: '0.8125rem' }}>
          {new Date(m.joined_at).toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })}
        </Caption>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      width: 48,
      showOnHover: true,
      // No menu at all on rows nothing can be done to — your own row, the
      // Owner's row, and (for an Admin) other Admins.
      render: (m) =>
        canActOn(m) || (canManageSessions && m.id !== user?.id) ? (
          <IconButton
            size="small"
            onClick={(e) => openMemberMenu(e, m)}
            aria-label={`Actions for ${m.email}`}
            sx={{ color: TOKENS.textSecondary }}
          >
            <MoreVertIcon fontSize="small" />
          </IconButton>
        ) : null,
    },
  ], [isOwner, canManageSessions, user?.id, coverage, requiresMfa]);

  const pendingColumns = useMemo<DataTableColumn<PendingInvite>[]>(() => [
    {
      key: 'invitee',
      header: 'Invitee',
      render: (i) => {
        const c = avatarColor(i.id);
        return (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
            <Avatar
              sx={{
                width: 28,
                height: 28,
                bgcolor: c.bg,
                color: c.fg,
                fontSize: '0.75rem',
                fontWeight: 700,
                boxShadow: '0 0 0 2px #FFFFFF',
              }}
            >
              {(i.email[0] ?? '?').toUpperCase()}
            </Avatar>
            <Box
              sx={{
                fontSize: '0.875rem',
                fontWeight: 500,
                color: TOKENS.textPrimary,
                lineHeight: 1.35,
              }}
            >
              {i.email}
            </Box>
          </Box>
        );
      },
    },
    {
      key: 'role',
      header: 'Role',
      width: 140,
      render: (i) => <RolePill role={i.role} />,
    },
    {
      key: 'inviter',
      header: 'Invited by',
      hideOn: 'mobile',
      width: 180,
      render: (i) => (
        <Caption sx={{ color: TOKENS.textSecondary, fontSize: '0.8125rem' }}>
          {inviterLabel(i)}
        </Caption>
      ),
    },
    {
      key: 'expires',
      header: 'Expires',
      hideOn: 'mobile',
      width: 140,
      render: (i) => (
        <Caption sx={{ color: TOKENS.textSecondary, fontSize: '0.8125rem' }}>
          {new Date(i.expires_at).toLocaleDateString(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          })}
        </Caption>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      width: 48,
      // When a revoke/resend is in flight for this row we swap in a
      // spinner so the row doesn't look idle while the network request
      // is running. showOnHover is intentionally dropped for busy rows
      // so the spinner stays visible even if the user's cursor drifts
      // off the row.
      showOnHover: true,
      render: (i) => {
        const isBusy = busyInviteId === i.id;
        return (
          <IconButton
            size="small"
            onClick={(e) => {
              if (isBusy) return;
              openRowMenu(e, i);
            }}
            aria-label="Row actions"
            disabled={isBusy}
            sx={{ color: TOKENS.textSecondary }}
          >
            {isBusy ? (
              <CircularProgress size={14} thickness={5} sx={{ color: TOKENS.brand }} />
            ) : (
              <MoreVertIcon fontSize="small" />
            )}
          </IconButton>
        );
      },
    },
  ], [busyInviteId]);

  // ── Render ──────────────────────────────────────────────────────────

  if (!canManage) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="info">
          Only Owners and Admins can manage the team. Contact your company admin if you need to
          invite someone.
        </Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 3 }}>
        <Box>
          <PageTitle sx={{ color: TOKENS.textPrimary, mb: 0.5 }}>Users</PageTitle>
          <Secondary sx={{ color: TOKENS.textSecondary }}>
            Invite colleagues and manage their access.
          </Secondary>
        </Box>
        <ActionButton startIcon={<AddIcon sx={{ fontSize: 16 }} />} onClick={handleOpenDialog}>
          Invite teammate
        </ActionButton>
      </Box>

      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Tabs
        value={tab}
        onChange={(_, v: TabValue) => {
          setTab(v);
          // Refetch the list the user is switching INTO so tab clicks
          // always show fresh data. The other tab's data is left alone
          // until the user navigates back or a mutation touches it.
          if (v === 'members') refreshMembers();
          else refreshInvites();
        }}
        sx={{
          mb: 2.5,
          minHeight: 36,
          borderBottom: `1px solid ${TOKENS.border}`,
          '& .MuiTabs-flexContainer': { gap: 2.5 },
          '& .MuiTab-root': {
            textTransform: 'none',
            fontWeight: 500,
            fontSize: '0.875rem',
            minHeight: 36,
            px: 0,
            py: 1,
            minWidth: 0,
            color: TOKENS.textSecondary,
            '&:hover': { color: TOKENS.textPrimary },
          },
          '& .Mui-selected': { color: `${TOKENS.textPrimary} !important`, fontWeight: 600 },
          '& .MuiTabs-indicator': { backgroundColor: TOKENS.brand, height: 2 },
        }}
      >
        <Tab
          value="members"
          label={
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              Members
              <TabCountBadge count={membersTotal} active={tab === 'members'} />
            </Box>
          }
        />
        <Tab
          value="pending"
          label={
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              Pending invitations
              <TabCountBadge count={pendingTotal} active={tab === 'pending'} />
            </Box>
          }
        />
      </Tabs>

      {/* Slide-up + fade on the active tab content. Mirrors the
          right-side route animation in AppLayout so in-app tab swaps
          read as the same gesture, just at a smaller scale. No exit
          animation — old tab unmounts instantly when `tab` flips,
          new one mounts and animates in. That eliminates the
          double-mount blink the previous MUI Fade setup produced. */}
      {tab === 'members' && (
        <motion.div
          key="members"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>
            <SearchField
              placeholder="Search name or email…"
              value={membersSearchInput}
              onChange={setMembersSearchInput}
            />
          </Box>
          <DataTable<TeamMember>
            columns={memberColumns}
            rows={members}
            rowKey={(m) => m.id}
            loading={loading}
            emptyText={
              membersSearch
                ? `No members match "${membersSearch}".`
                : 'No active members yet. Invite your teammates to get started.'
            }
            pagination={{
              page: membersPage,
              pageSize: membersPageSize,
              total: membersTotal,
              onChange: (nextPage, nextSize) => {
                if (nextSize !== membersPageSize) {
                  setMembersPageSize(nextSize);
                  setMembersPage(1);
                } else {
                  setMembersPage(nextPage);
                }
              },
            }}
          />
        </motion.div>
      )}

      {tab === 'pending' && (
        <motion.div
          key="pending"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>
            <SearchField
              placeholder="Search invitee email…"
              value={pendingSearchInput}
              onChange={setPendingSearchInput}
            />
          </Box>
          <DataTable<PendingInvite>
            columns={pendingColumns}
            rows={pending}
            rowKey={(i) => i.id}
            loading={loading}
            emptyText={
              pendingSearch
                ? `No pending invitations match "${pendingSearch}".`
                : 'No pending invitations. Click Invite teammate to get started.'
            }
            pagination={{
              page: pendingPage,
              pageSize: pendingPageSize,
              total: pendingTotal,
              onChange: (nextPage, nextSize) => {
                if (nextSize !== pendingPageSize) {
                  setPendingPageSize(nextSize);
                  setPendingPage(1);
                } else {
                  setPendingPage(nextPage);
                }
              },
            }}
          />
        </motion.div>
      )}

      {/* Row-level actions menu for pending invites */}
      <Menu
        anchorEl={menuAnchor}
        open={!!menuAnchor}
        onClose={closeRowMenu}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItemMui
          onClick={() => {
            if (menuInvite) handleResend(menuInvite);
            closeRowMenu();
          }}
          disabled={!!busyInviteId}
          sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
        >
          {busyInviteId === menuInvite?.id && busyAction === 'resend' && (
            <CircularProgress size={14} thickness={5} sx={{ color: TOKENS.brand }} />
          )}
          {busyInviteId === menuInvite?.id && busyAction === 'resend'
            ? 'Resending…'
            : 'Resend email'}
        </MenuItemMui>
        <MenuItemMui
          onClick={() => {
            if (menuInvite) handleRevoke(menuInvite);
            closeRowMenu();
          }}
          disabled={!!busyInviteId}
          sx={{ color: TOKENS.error, display: 'flex', alignItems: 'center', gap: 1 }}
        >
          {busyInviteId === menuInvite?.id && busyAction === 'revoke' && (
            <CircularProgress size={14} thickness={5} sx={{ color: TOKENS.error }} />
          )}
          {busyInviteId === menuInvite?.id && busyAction === 'revoke'
            ? 'Revoking…'
            : 'Revoke invitation'}
        </MenuItemMui>
      </Menu>

      <Menu
        anchorEl={memberMenuAnchor}
        open={!!memberMenuAnchor}
        onClose={closeMemberMenu}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {isOwner && menuMember && (
          <MenuItemMui onClick={() => openMemberAction('role', menuMember)}>
            {menuMember.role === 'Admin' ? 'Change to Member' : 'Make Admin'}
          </MenuItemMui>
        )}
        {isOwner && menuMember && (
          <MenuItemMui onClick={() => openMemberAction('transfer', menuMember)}>
            Transfer ownership
          </MenuItemMui>
        )}
        {canManageSessions && menuMember && (
          <MenuItemMui
            onClick={() => {
              setSessionsMember(menuMember);
              closeMemberMenu();
            }}
          >
            View sessions
          </MenuItemMui>
        )}
        {canManageSessions && menuMember && (
          <MenuItemMui
            onClick={() => {
              setSignOutMember(menuMember);
              closeMemberMenu();
            }}
          >
            Sign out everywhere
          </MenuItemMui>
        )}
        {/* Only where there is an enrolment to clear (authenticator app or passkeys). */}
        {menuMember &&
          canActOn(menuMember) &&
          (coverage[menuMember.id] === 'totp' || coverage[menuMember.id] === 'passkey') && (
          <MenuItemMui
            onClick={() => {
              setResetCode('');
              setResetMember(menuMember);
              closeMemberMenu();
            }}
          >
            Reset two-factor
          </MenuItemMui>
        )}
        {menuMember && canActOn(menuMember) && (
          <MenuItemMui
            onClick={() => openMemberAction('remove', menuMember)}
            sx={{ color: TOKENS.error }}
          >
            Remove from company
          </MenuItemMui>
        )}
      </Menu>

      <Dialog
        open={!!memberAction}
        onClose={closeMemberAction}
        fullWidth
        maxWidth="xs"
        aria-labelledby="member-action-title"
      >
        <DialogTitle id="member-action-title" sx={{ fontSize: '1rem', fontWeight: 600 }}>
          {memberAction === 'role'
            ? `Change role to ${nextRole}?`
            : memberAction === 'transfer'
              ? 'Transfer ownership?'
              : 'Remove from company?'}
        </DialogTitle>
        <DialogContent>
          <Secondary sx={{ color: TOKENS.textSecondary }}>
            {(() => {
              const name = actionMember
                ? `${actionMember.first_name ?? ''} ${actionMember.last_name ?? ''}`.trim() || actionMember.email
                : '';
              if (memberAction === 'role') {
                return nextRole === 'Admin'
                  ? `${name} will be able to invite Members and remove them.`
                  : `${name} will lose Admin access — no more inviting or removing people.`;
              }
              if (memberAction === 'transfer') {
                return `${name} becomes the Owner of this workspace. You become an Admin, and only ${name} will be able to change roles or transfer ownership after this.`;
              }
              return `${name} loses access immediately and their seat is freed. Interviews they ran are kept. They can be invited again later.`;
            })()}
          </Secondary>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <ActionButton variant="secondary" onClick={closeMemberAction} disabled={memberBusy}>
            Cancel
          </ActionButton>
          <ActionButton onClick={runMemberAction} loading={memberBusy}>
            {memberAction === 'role'
              ? 'Change role'
              : memberAction === 'transfer'
                ? 'Transfer ownership'
                : 'Remove'}
          </ActionButton>
        </DialogActions>
      </Dialog>

      <MemberSessionsDialog
        open={!!sessionsMember}
        userId={sessionsMember?.id ?? null}
        name={sessionsMember ? memberName(sessionsMember) : ''}
        onClose={() => setSessionsMember(null)}
        reloadKey={sessionsReload}
      />

      <Dialog
        open={!!signOutMember}
        onClose={() => !signOutBusy && setSignOutMember(null)}
        fullWidth
        maxWidth="xs"
        aria-labelledby="sign-out-everywhere-title"
      >
        <DialogTitle id="sign-out-everywhere-title" sx={{ fontSize: '1rem', fontWeight: 600 }}>
          Sign out everywhere?
        </DialogTitle>
        <DialogContent>
          <Secondary sx={{ color: TOKENS.textSecondary }}>
            {signOutMember
              ? `${memberName(signOutMember)} will be signed out of every device and will need to sign in again.`
              : ''}
          </Secondary>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <ActionButton variant="secondary" onClick={() => setSignOutMember(null)} disabled={signOutBusy}>
            Cancel
          </ActionButton>
          <ActionButton onClick={runSignOutEverywhere} loading={signOutBusy}>
            Sign out everywhere
          </ActionButton>
        </DialogActions>
      </Dialog>

      <Dialog
        open={!!resetMember}
        onClose={() => !resetBusy && setResetMember(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600 }}>Reset two-factor?</DialogTitle>
        <DialogContent>
          <Secondary sx={{ color: TOKENS.textSecondary, display: 'block', mb: 2 }}>
            {(() => {
              const name = resetMember
                ? `${resetMember.first_name ?? ''} ${resetMember.last_name ?? ''}`.trim() ||
                  resetMember.email
                : '';
              return `${name} loses their authenticator app, passkeys and recovery codes, and is signed out everywhere. They set it up again at their next sign-in.`;
            })()}
          </Secondary>
          {/* Your own code or passkey, so an unlocked laptop can't strip two-factor
              from the whole company. */}
          <CodeField
            value={resetCode}
            onChange={setResetCode}
            label={
              ownFactors && !ownFactors.totp && ownFactors.passkeys > 0
                ? 'Your recovery code'
                : 'Your authentication code'
            }
            autoFocus
            onEnter={runReset}
          />
          {ownFactors && ownFactors.passkeys > 0 && (
            <ActionButton
              variant="secondary"
              fullWidth
              onClick={confirmResetWithPasskey}
              disabled={resetBusy}
              sx={{ mt: 1.5 }}
            >
              Confirm with passkey
            </ActionButton>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <ActionButton
            variant="secondary"
            onClick={() => setResetMember(null)}
            disabled={resetBusy}
          >
            Cancel
          </ActionButton>
          <ActionButton onClick={runReset} loading={resetBusy} disabled={!resetCode}>
            Reset
          </ActionButton>
        </DialogActions>
      </Dialog>

      <Dialog
        open={dialogOpen}
        onClose={() => !dialogBusy && setDialogOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Invite teammate</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Secondary sx={{ color: TOKENS.textSecondary }}>
              We'll email the invitee a link to join as the selected role. Admins can manage the
              team; Members can run interviews.
            </Secondary>
            <FormField
              autoFocus
              label="Email"
              required
              type="email"
              value={dialogEmail}
              onChange={(e) => setDialogEmail(e.target.value)}
              disabled={dialogBusy}
            />
            <FormField
              label="Role"
              required
              select
              value={dialogRole}
              onChange={(e) => setDialogRole(e.target.value as InviteRole)}
              disabled={dialogBusy}
              SelectProps={{ native: true }}
              // Only the Owner can create Admins — otherwise an Admin could
              // route around the Owner-only role change by inviting one.
              helperText={isOwner ? undefined : 'Only the Owner can invite an Admin'}
            >
              {isOwner && <option value="Admin">Admin</option>}
              <option value="Member">Member</option>
            </FormField>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <ActionButton
            variant="secondary"
            onClick={() => setDialogOpen(false)}
            disabled={dialogBusy}
          >
            Cancel
          </ActionButton>
          <ActionButton
            onClick={handleSubmit}
            loading={dialogBusy}
            disabled={!dialogEmail.trim()}
          >
            Send invite
          </ActionButton>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
