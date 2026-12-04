import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { applyPWAUpdate, dismissPWAUpdate, subscribeToPWAUpdate } from '../pwa';

export const PWAUpdatePrompt: React.FC = () => {
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    return subscribeToPWAUpdate(setUpdateAvailable);
  }, []);

  if (!updateAvailable) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 max-w-sm w-[calc(100vw-2rem)] rounded-2xl bg-neutral-900 border border-indigo-500/40 px-4 py-3 text-neutral-100 shadow-2xl flex items-center justify-between gap-3"
    >
      <div className="min-w-0">
        <div className="text-xs font-bold text-neutral-100">Update available</div>
        <div className="text-[11px] text-neutral-400">
          Reload whenever you are ready to apply the latest version.
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void applyPWAUpdate()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Update</span>
        </button>
        <button
          type="button"
          onClick={dismissPWAUpdate}
          aria-label="Dismiss update notification"
          className="p-1.5 rounded-xl text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
