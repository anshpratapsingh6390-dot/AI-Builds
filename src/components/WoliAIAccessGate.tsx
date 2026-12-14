import React, { useState } from 'react';
import { Lock, AlertTriangle, ArrowRight } from 'lucide-react';

interface WoliAIAccessGateProps {
  compact?: boolean;
  promptMessage?: string | null;
  aiDisabled?: boolean;
  onSaveCode: (code: string) => void;
}

export const WoliAIAccessGate: React.FC<WoliAIAccessGateProps> = ({
  compact = false,
  promptMessage,
  aiDisabled = false,
  onSaveCode,
}) => {
  const [codeInput, setCodeInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned) return;
    onSaveCode(cleaned);
    setCodeInput('');
  };

  return (
    <div
      className={`${
        compact ? 'p-3.5' : 'p-5'
      } rounded-panel bg-surface border border-line space-y-3`}
    >
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-control bg-brand-950 border border-brand-400/30 flex items-center justify-center text-brand-400 shrink-0 mt-0.5">
          <Lock className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h3 className="font-display text-sm font-semibold text-ink">
            {promptMessage || 'Enter your access code'}
          </h3>
          <p className="text-xs text-ink-soft mt-0.5">
            WOLI AI is protected. Saved on this device only — you can clear it anytime in Settings.
          </p>
        </div>
      </div>

      {aiDisabled && (
        <div
          role="status"
          className="px-3 py-2 rounded-control bg-amber-950 border border-amber-400/30 text-amber-300 text-xs flex items-center gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
          <span>AI is turned off on this deployment</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-2">
        <label className="block text-xs font-medium text-ink" htmlFor={compact ? 'woli-ai-code-side' : 'woli-ai-code-full'}>
          Access code
        </label>
        <div className="flex items-center gap-2">
          <input
            id={compact ? 'woli-ai-code-side' : 'woli-ai-code-full'}
            type="password"
            autoComplete="off"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="Enter your access code"
            className="flex-1 min-w-0 px-3 py-2 rounded-control bg-canvas border border-line text-ink placeholder-ink-soft text-xs focus:outline-none focus:border-brand-400"
          />
          <button
            type="submit"
            disabled={!codeInput.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-control bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <span>Unlock</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
};
