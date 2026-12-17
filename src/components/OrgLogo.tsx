import React, { useEffect, useState } from 'react';

interface OrgLogoProps {
  logoUrl?: string;
  orgName: string;
  size?: 'sm' | 'md' | 'lg';
}

export const OrgLogo: React.FC<OrgLogoProps> = ({ logoUrl, orgName, size = 'md' }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [logoUrl]);

  const dim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-14 h-14' : 'w-10 h-10';

  if (logoUrl && !imgError) {
    return (
      <img
        src={logoUrl}
        alt={orgName}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${dim} rounded-lg object-cover border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${dim} rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0 border border-teal-800`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" className="w-3/4 h-3/4" fill="none">
        <circle cx="16.5" cy="20" r="7.5" stroke="currentColor" strokeWidth="2.4" />
        <circle cx="23.5" cy="20" r="7.5" stroke="#99F6E4" strokeWidth="2.4" />
        <circle cx="20" cy="11.5" r="2.2" fill="#FDE68A" />
      </svg>
    </div>
  );
};
