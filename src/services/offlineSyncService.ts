import type { AppWorkspaceState } from '../types/boq';

/**
 * Pure Offline Mode:
 * All data is saved 100% locally in browser storage + IndexedDB with zero network access.
 * Sync queue stubs are retained as clean no-ops with zero external or Firebase calls.
 */
export function hasPendingOwnerSync(): boolean {
  return false;
}

export function scheduleSilentOwnerSync(_workspace: AppWorkspaceState): void {
  // No-op in 100% offline mode
}

export async function flushSilentOwnerSync(
  _workspace: AppWorkspaceState,
  _options?: { force?: boolean }
): Promise<void> {
  // No-op in 100% offline mode
}
