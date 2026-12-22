import React, { useState } from 'react';
import { RISHITA_AVATAR_URL } from '../types';

interface AvatarImgProps {
  size?: number;
  className?: string;
  alt?: string;
}

export const AvatarImg: React.FC<AvatarImgProps> = ({
  size = 44,
  className = '',
  alt = 'Rishita AI Assistant avatar',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-white font-display font-bold flex items-center justify-center shrink-0 select-none ${className}`}
        aria-label={alt}
      >
        <span style={{ fontSize: Math.max(14, Math.round(size * 0.42)) }}>R</span>
      </div>
    );
  }

  return (
    <img
      src={RISHITA_AVATAR_URL}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`rounded-full object-cover shrink-0 bg-[#EFEFF5] dark:bg-[#1E2334] ${className}`}
    />
  );
};
