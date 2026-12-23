/**
 * ProfilePage — /profile route.
 *
 * Tabbed. An earlier version used a flat grid of cards and a comment here
 * argued tabs were overkill, which was true when there were two cards. With
 * Personal, Company, Branding and two security cards it became a long scroll
 * where Branding sat below a team roster, so the sections are split again.
 *
 * Tab contents are mounted lazily — Security fetches two endpoints, and there
 * is no reason to pay for that when someone opens Profile to change their name.
 */

import { useState } from 'react';
import { useTabParam } from '../../hooks/useTabParam';
import { Box, Alert, Tabs, Tab } from '@mui/material';
import {
  PersonOutline as PersonIcon,
  BusinessOutlined as CompanyIcon,
  ShieldOutlined as ShieldIcon,
} from '@mui/icons-material';
import { PageTitle } from '../layout/Typography';
import { TOKENS } from '../../theme';
import { useAuth } from '../../contexts/AuthContext';
import PersonalTab from './PersonalTab';
import CompanyTab from './CompanyTab';
import BrandingPage from '../Settings/BrandingPage';
import TwoFactorCard from './TwoFactorCard';
import PasskeysCard from './PasskeysCard';
import TwoFactorPolicyCard from './TwoFactorPolicyCard';
import ActiveSessionsCard from './ActiveSessionsCard';
import SessionPolicyCard from './SessionPolicyCard';

type TabValue = 'personal' | 'company' | 'security';

export default function ProfilePage() {
  const { user } = useAuth();
  // Same hook the rest of the app uses, so a refresh keeps the open tab.
  const [tab, setTab] = useTabParam<TabValue>('tab', 'personal');
  // Bumped when the company policy changes, so the personal card re-reads
  // whether it is still allowed to be turned off.
  const [policyVersion, setPolicyVersion] = useState(0);

  const isOwner = user?.role === 'Owner';
  const hasCompany = !!user?.company_id;
  const showCompany = isOwner && hasCompany;
  const isManager = (isOwner || user?.role === 'Admin') && hasCompany;

  if (!user) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="info">Please sign in.</Alert>
      </Box>
    );
  }

  const tabSx = {
    mb: 3,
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
      gap: 0.75,
      color: TOKENS.textSecondary,
      '&:hover': { color: TOKENS.textPrimary },
    },
    '& .Mui-selected': { color: `${TOKENS.textPrimary} !important`, fontWeight: 600 },
    '& .MuiTabs-indicator': { backgroundColor: TOKENS.brand, height: 2 },
  } as const;

  const iconSx = { fontSize: 17 };

  return (
    <Box sx={{ p: { xs: 2, md: 3 } }}>
      <Box sx={{ mb: 2.5 }}>
        <PageTitle sx={{ color: TOKENS.textPrimary }}>Profile</PageTitle>
      </Box>

      <Tabs value={tab} onChange={(_, v: TabValue) => setTab(v)} sx={tabSx}>
        <Tab value="personal" iconPosition="start" icon={<PersonIcon sx={iconSx} />} label="Personal" />
        {showCompany && (
          <Tab value="company" iconPosition="start" icon={<CompanyIcon sx={iconSx} />} label="Company" />
        )}
        <Tab value="security" iconPosition="start" icon={<ShieldIcon sx={iconSx} />} label="Security" />
      </Tabs>

      {tab === 'personal' && (
        <Box sx={{ maxWidth: 720 }}>
          <PersonalTab />
        </Box>
      )}

      {tab === 'company' && showCompany && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, maxWidth: 720 }}>
          <CompanyTab companyId={user.company_id!} />
          <BrandingPage />
        </Box>
      )}

      {tab === 'security' && (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: isManager ? '1fr 1fr' : '1fr' },
            gap: 2.5,
            alignItems: 'start',
            maxWidth: isManager ? 'none' : 720,
          }}
        >
          <TwoFactorCard refreshKey={policyVersion} />
          <PasskeysCard />
          {isManager && (
            <TwoFactorPolicyCard onPolicyChange={() => setPolicyVersion((v) => v + 1)} />
          )}
          <ActiveSessionsCard />
          {isManager && <SessionPolicyCard />}
        </Box>
      )}
    </Box>
  );
}
