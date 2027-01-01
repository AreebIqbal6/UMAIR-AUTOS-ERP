import React, { useEffect, useState } from 'react';
import { WifiHigh, WifiSlash } from '@phosphor-icons/react';

export const OfflineIndicator: React.FC = () => {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const onOffline = () => {
      setIsOffline(true);
      setShowReconnected(false);
    };
    const onOnline = () => {
      setIsOffline(false);
      setShowReconnected(true);
      timer = window.setTimeout(() => setShowReconnected(false), 2800);
    };

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!isOffline && !showReconnected) return null;

  if (showReconnected) {
    return (
      <div
        role="status"
        className="fixed top-2 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full bg-[var(--accent-emerald)] text-white text-[11.5px] font-semibold shadow-md inline-flex items-center gap-1.5 no-print"
      >
        <WifiHigh size={14} weight="bold" />
        <span>Back online — All changes synced</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="fixed top-2 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full bg-[var(--brand-crimson)] text-white text-[11.5px] font-semibold shadow-md inline-flex items-center gap-1.5 no-print"
    >
      <WifiSlash size={14} weight="bold" />
      <span>Offline — Bills saved on this device and will sync automatically</span>
    </div>
  );
};
