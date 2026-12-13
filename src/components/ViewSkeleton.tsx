import React, { useEffect, useState } from 'react';

/**
 * Delayed Suspense fallback: renders nothing for the first 120ms so fast
 * lazy chunk loads never flash a skeleton. Uses static surfaces (no pulse).
 */
export const ViewSkeleton: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 120);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div
      aria-busy="true"
      aria-label="Loading view"
      className="space-y-6 pb-12"
    >
      <div className="h-10 w-56 rounded-control bg-rail border border-line" />
      <div className="h-36 w-full rounded-card bg-surface border border-line" />
      <div className="h-52 w-full rounded-card bg-surface border border-line" />
    </div>
  );
};
