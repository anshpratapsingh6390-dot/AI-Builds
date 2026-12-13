import React from 'react';
import { WifiOff, Database, CheckCircle2 } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div className="sheet-in fixed bottom-4 left-4 z-50 flex items-center gap-2.5 rounded-xl bg-amber-950 border border-amber-500/40 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-xl">
      <span className="live-dot inline-flex rounded-full h-2 w-2 bg-amber-400 shrink-0" aria-hidden="true" />
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>
        <strong>Offline Mode Active:</strong> Service worker & IndexedDB local caching are serving your data seamlessly.
      </span>
    </div>
  );
};
