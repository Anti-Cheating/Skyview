/**
 * The one and only time recovery codes are readable.
 *
 * They are bcrypt-hashed server-side, so there is no endpoint that can show
 * them again. The UI has to say that plainly and make saving them easy, or
 * people close the dialog and lock themselves out later.
 */
import { useState } from 'react';
import { Box, Typography, Button, Alert, Stack } from '@mui/material';
import {
  ContentCopy as CopyIcon,
  Download as DownloadIcon,
  Check as CheckIcon,
} from '@mui/icons-material';

export interface RecoveryCodeListProps {
  codes: string[];
  /** Shown as the filename stem on download. */
  accountLabel?: string;
}

export function RecoveryCodeList({
  codes,
  accountLabel = 'trueyy',
}: RecoveryCodeListProps) {
  const [copied, setCopied] = useState(false);

  const asText = [
    'Trueyy recovery codes',
    'Each code works once. Keep them somewhere safe and private.',
    '',
    ...codes,
    '',
    `Generated ${new Date().toISOString().slice(0, 10)}`,
  ].join('\n');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked by permissions; the codes are on screen
      // anyway and the download still works, so there is nothing to recover
      // from here.
    }
  };

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([asText], { type: 'text/plain;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `${accountLabel}-recovery-codes.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Revoking on the same tick aborts the download in Firefox and Safari;
    // the fetch for the blob has not necessarily started yet.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <Box>
      <Alert severity="warning" sx={{ mb: 2 }}>
        Save these now. They are shown once and cannot be retrieved again. Each
        code works a single time, and they are the only way back into your
        account if you lose your phone.
      </Alert>

      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
          gap: 1,
          p: 2,
          mb: 2,
          borderRadius: 1,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'action.hover',
        }}
      >
        {codes.map((code) => (
          <Typography
            key={code}
            sx={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 15,
              letterSpacing: '0.06em',
              userSelect: 'all',
            }}
          >
            {code}
          </Typography>
        ))}
      </Box>

      <Stack direction="row" spacing={1}>
        <Button
          size="small"
          variant="outlined"
          startIcon={copied ? <CheckIcon /> : <CopyIcon />}
          onClick={copy}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button
          size="small"
          variant="outlined"
          startIcon={<DownloadIcon />}
          onClick={download}
        >
          Download
        </Button>
      </Stack>
    </Box>
  );
}
