/**
 * TwoFactorPolicyCard — the company-wide two-factor setting.
 *
 * Deliberately holds the policy and nothing else. An earlier version listed
 * every employee here, which had three problems: the card grew without bound
 * beside a fixed-height neighbour, it duplicated the Users page, and it showed
 * the signed-in user their own status a second time right next to their own
 * card. Per-person state and the Reset action live on Users, where the team
 * table already is.
 *
 * What stays is the decision ("should we require this?") and the one number
 * that tells an Owner whether to act.
 */

import { useCallback, useEffect, useState } from 'react';
import { Box, Alert, Typography, Switch, CircularProgress } from '@mui/material';
import { GroupsOutlined as TeamIcon } from '@mui/icons-material';
import { Link as RouterLink } from 'react-router-dom';
import { TOKENS } from '../../theme';
import { useAuth } from '../../contexts/AuthContext';
import { MfaService } from '../../services/mfa.service';
import type { CompanyMfaStatus } from '../../types/mfa.types';
import type { ApiError } from '../../types/api.types';

export interface TwoFactorPolicyCardProps {
  /**
   * Fired after the policy changes. The sibling card shows the signed-in
   * user's own setting, and whether they may turn it off depends on this
   * policy — without the nudge its "Turn off" button stays live until a
   * page reload, and the server rejects the click instead of the UI
   * preventing it.
   */
  onPolicyChange?: () => void;
}

export default function TwoFactorPolicyCard({ onPolicyChange }: TwoFactorPolicyCardProps) {
  const { user } = useAuth();
  const isOwner = user?.role === 'Owner';

  const [data, setData] = useState<CompanyMfaStatus | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await MfaService.getCompanyStatus());
    } catch (e) {
      setError((e as ApiError).message || 'Could not load the policy');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (next: boolean) => {
    setSaving(true);
    setError('');
    try {
      await MfaService.setCompanyPolicy(next);
      await load();
      onPolicyChange?.();
    } catch (e) {
      setError((e as ApiError).message || 'Could not update the policy');
    } finally {
      setSaving(false);
    }
  };

  const card = {
    bgcolor: '#FFFFFF',
    border: `1px solid ${TOKENS.border}`,
    borderRadius: '12px',
    p: { xs: 2, md: 3 },
  } as const;

  // Error beats loading: a rejected /mfa/company-status (the 400 NO_COMPANY
  // case, say) otherwise spins forever with the message nowhere on screen.
  if (!data) {
    return (
      <Box sx={{ ...card, minHeight: 140, display: 'grid', placeItems: 'center' }}>
        {error ? (
          <Alert severity="error" sx={{ borderRadius: '10px', width: '100%' }}>
            {error}
          </Alert>
        ) : (
          <CircularProgress size={22} thickness={5} sx={{ color: TOKENS.brand }} />
        )}
      </Box>
    );
  }

  const gaps = data.users.filter((u) => u.coverage === 'none').length;

  return (
    <Box sx={card}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <TeamIcon sx={{ fontSize: 18, color: TOKENS.textSecondary }} />
        <Typography
          component="h2"
          sx={{ m: 0, fontSize: '1rem', fontWeight: 600, color: TOKENS.textPrimary }}
        >
          Team security
        </Typography>
        <Typography sx={{ fontSize: '0.75rem', color: TOKENS.textMuted, ml: 'auto' }}>
          {data.users.length} {data.users.length === 1 ? 'person' : 'people'}
        </Typography>
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2, borderRadius: '10px' }} onClose={() => setError('')}>
          {error}
        </Alert>
      )}

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.875rem', fontWeight: 600, color: TOKENS.textPrimary }}>
            Require two-factor
          </Typography>
          <Typography sx={{ fontSize: '0.75rem', color: TOKENS.textSecondary }}>
            {isOwner ? 'Applies at next sign-in' : 'Owner only'}
          </Typography>
        </Box>
        <Switch
          checked={data.require_mfa}
          disabled={!isOwner || saving}
          onChange={(e) => void toggle(e.target.checked)}
        />
      </Box>

      {/* The one number worth surfacing here. Everything else is on Users. */}
      <Box sx={{ mt: 2, pt: 2, borderTop: `1px solid ${TOKENS.borderLight}` }}>
        {gaps === 0 ? (
          <Typography sx={{ fontSize: '0.8125rem', color: TOKENS.success, fontWeight: 600 }}>
            Everyone is protected.
          </Typography>
        ) : (
          <Typography sx={{ fontSize: '0.8125rem', color: TOKENS.textPrimary }}>
            <Box component="span" sx={{ fontWeight: 600, color: '#92400E' }}>
              {gaps} {gaps === 1 ? 'person has' : 'people have'} no second factor.
            </Box>{' '}
            <Box
              component={RouterLink}
              to="/users"
              sx={{ color: TOKENS.brandText, fontWeight: 600, textDecoration: 'none' }}
            >
              Review on Users
            </Box>
          </Typography>
        )}
      </Box>
    </Box>
  );
}
