import React from 'react';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import { PassportIntegrityStatus } from '@/services/passport/passportIntegrity';

interface PassportIntegrityNoticeProps {
  status: PassportIntegrityStatus;
  hash?: string;
}

const MESSAGES: Record<PassportIntegrityStatus, { title: string; detail: string }> = {
  'matches-qr': {
    title: 'Unchanged since the QR code was made',
    detail: 'These details match the code you scanned.',
  },
  consistent: {
    title: 'Scan the QR code for a full check',
    detail: 'No problem was found, but only the QR code on the product can confirm these details are the original ones.',
  },
  altered: {
    title: 'These details have changed',
    detail: 'This passport no longer matches what was published. Contact the maker before relying on it.',
  },
  unavailable: {
    title: 'No tamper check for this passport',
    detail: 'It was published before this check was added.',
  },
};

export const PassportIntegrityNotice: React.FC<PassportIntegrityNoticeProps> = ({ status, hash }) => {
  const { title, detail } = MESSAGES[status];
  const isAltered = status === 'altered';
  const Icon = isAltered ? AlertCircle : status === 'matches-qr' ? CheckCircle2 : Lock;
  const tone = isAltered
    ? 'bg-red-50 border-red-300 text-red-900'
    : 'bg-surface-container-low border-surface-variant text-on-surface-variant';

  return (
    <div
      role={isAltered ? 'alert' : 'status'}
      data-testid="passport-integrity"
      data-status={status}
      className={`p-4 rounded-xl border flex items-start gap-3 text-xs ${tone}`}
    >
      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${status === 'matches-qr' ? 'text-success' : ''}`} />
      <div className="min-w-0">
        <p className="font-bold">{title}</p>
        <p className="mt-0.5">{detail}</p>
        {hash && status !== 'unavailable' && (
          <p className="font-mono text-[11px] truncate mt-1" title={hash}>
            {hash}
          </p>
        )}
      </div>
    </div>
  );
};
