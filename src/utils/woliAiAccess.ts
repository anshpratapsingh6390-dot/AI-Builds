export const WOLI_AI_ACCESS_CODE_STORAGE_KEY = 'woli_ai_access_code';
export const WOLI_AI_ACCESS_CODE_EVENT = 'woli-ai-access-code-changed';
export const ENTER_ACCESS_CODE_MESSAGE = 'Enter your access code';

function notifyAccessCodeChanged(reason?: 'unauthorized' | 'saved' | 'forgotten') {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(WOLI_AI_ACCESS_CODE_EVENT, { detail: { reason } }));
  } catch {
    // ignore environments without CustomEvent support
  }
}

export function getStoredAiAccessCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(WOLI_AI_ACCESS_CODE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAiAccessCode(code: string): void {
  const cleaned = code.trim();
  if (!cleaned) {
    clearStoredAiAccessCode('forgotten');
    return;
  }
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WOLI_AI_ACCESS_CODE_STORAGE_KEY, cleaned);
  } catch {
    // ignore storage errors
  }
  notifyAccessCodeChanged('saved');
}

export function clearStoredAiAccessCode(reason: 'unauthorized' | 'forgotten' = 'forgotten'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(WOLI_AI_ACCESS_CODE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  notifyAccessCodeChanged(reason);
}

export function getAiAuthHeaders(explicitCode?: string): Record<string, string> {
  const code = (explicitCode !== undefined ? explicitCode : getStoredAiAccessCode()).trim();
  return code ? { 'x-woli-code': code } : {};
}
