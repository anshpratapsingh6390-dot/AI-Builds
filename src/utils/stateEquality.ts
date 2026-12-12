/**
 * Fast structural equality and reference-preservation helpers for Dexie table snapshots.
 * Prevents unnecessary React re-renders when refreshAll() reads tables whose rows did not change.
 */

export function isDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }

  const aIsArray = Array.isArray(a);
  const bIsArray = Array.isArray(b);
  if (aIsArray !== bIsArray) return false;

  if (aIsArray && bIsArray) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!isDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;

  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!isDeepEqual(objA[key], objB[key])) return false;
  }
  return true;
}

function getRecordId(item: unknown): string | null {
  if (item && typeof item === 'object' && 'id' in item) {
    const id = (item as { id?: unknown }).id;
    return typeof id === 'string' ? id : null;
  }
  return null;
}

/**
 * Reconciles a fresh array of records from IndexedDB against the previous React state array.
 * - If the array length, order, and every record are deeply equal, returns `prev` (preserving reference).
 * - If only a subset of records changed, preserves individual item references for unchanged records.
 */
export function reconcileRecordArray<T>(prev: T[], next: T[]): T[] {
  if (prev === next) return prev;
  if (prev.length === 0 && next.length === 0) return prev;

  // Fast path: index-by-index check when length matches
  if (prev.length === next.length) {
    let allIdentical = true;
    for (let i = 0; i < prev.length; i++) {
      if (!isDeepEqual(prev[i], next[i])) {
        allIdentical = false;
        break;
      }
    }
    if (allIdentical) return prev;
  }

  // Partial change path: preserve references of unchanged records keyed by `id` when available
  const prevById = new Map<string, T>();
  for (let i = 0; i < prev.length; i++) {
    const item = prev[i];
    const id = getRecordId(item);
    if (id !== null) {
      prevById.set(id, item);
    }
  }

  if (prevById.size === 0) {
    return next;
  }

  let reusedAny = false;
  const reconciled = next.map((item) => {
    const id = getRecordId(item);
    if (id !== null) {
      const prevItem = prevById.get(id);
      if (prevItem && isDeepEqual(prevItem, item)) {
        reusedAny = true;
        return prevItem;
      }
    }
    return item;
  });

  return reusedAny ? reconciled : next;
}

/**
 * Returns `prev` when `prev` and `next` are deeply equal, otherwise returns `next`.
 */
export function reconcileObject<T>(prev: T, next: T): T {
  return isDeepEqual(prev, next) ? prev : next;
}
