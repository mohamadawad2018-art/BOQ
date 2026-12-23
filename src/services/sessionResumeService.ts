import type { AppAccessState } from './firebaseService';

export type ResumableMainTab =
  | 'home'
  | 'survey'
  | 'cad'
  | 'quick_measure'
  | 'summary'
  | 'pricing'
  | 'mechanics'
  | 'photos'
  | 'reports'
  | 'registry'
  | 'wastage'
  | 'passwords';

export type ResumableMechanicsSubTab =
  | 'hvac'
  | 'vrf'
  | 'exhaust'
  | 'ventilation'
  | 'plumbing'
  | 'pricing'
  | 'final';

export type ResumableSpaceSection = 'finishes' | 'mechanics' | 'openings' | 'masonry' | 'extra';

export interface BlockUiResumeState {
  activeFloorId?: string;
  showBlockSummary?: boolean;
  showGeneralWorks?: boolean;
  showFloorEdit?: boolean;
  showFloorPhotos?: boolean;
  showNotes?: boolean;
}

export interface SpaceUiResumeState {
  expanded?: boolean;
  activeSection?: ResumableSpaceSection;
  sinkManuallyShown?: boolean;
}

export interface PhotoArchiveResumeState {
  scope?: 'active' | 'all';
  selectedProjectFilter?: string;
  selectedBlockFilter?: string;
  kindFilter?: 'all' | 'project' | 'floor' | 'space';
  searchQuery?: string;
  uploadTarget?: string;
}

export interface SummaryUiResumeState {
  viewMode?: 'breakdown' | 'table';
  selectedBlockId?: string;
  hideZeros?: boolean;
  search?: string;
  collapsedBlocks?: Record<string, boolean>;
}

export interface PricingUiResumeState {
  subTab?: 'project' | 'registry' | 'mechanics' | 'history';
  onlyActive?: boolean;
  search?: string;
  historySearch?: string;
}

export interface AppUiResumeState {
  activeTab?: ResumableMainTab;
  homeHubDefaulted?: boolean;
  projectInfoExpanded?: boolean;
  toolsExpanded?: boolean;
  mechanicsSubTab?: ResumableMechanicsSubTab;
  blockUi?: Record<string, BlockUiResumeState>;
  spaceUi?: Record<string, SpaceUiResumeState>;
  photoArchive?: PhotoArchiveResumeState;
  summary?: SummaryUiResumeState;
  pricing?: PricingUiResumeState;
  scrollY?: number;
  updatedAt?: number;
}

export interface PersistedUnlockSession {
  mode: 'owner' | 'global' | 'personal' | 'invite';
  version: number;
  inviteVersion?: number;
  passLookupId?: string;
  linkToken?: string;
  unlockedAt?: number;
}

const UI_RESUME_KEY = 'boq_ui_resume_state_v1';
const UNLOCK_SESSION_KEY = 'boq_unlocked_session_v1';

const VALID_MAIN_TABS = new Set<ResumableMainTab>([
  'home',
  'survey',
  'cad',
  'quick_measure',
  'summary',
  'pricing',
  'mechanics',
  'photos',
  'reports',
  'registry',
  'wastage',
  'passwords',
]);

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

let cachedUiResume: AppUiResumeState | null = null;

function isShallowEqualRecord(
  a: object | undefined,
  patch: object
): boolean {
  if (!a) return false;
  const recA = a as Record<string, unknown>;
  const recP = patch as Record<string, unknown>;
  for (const key of Object.keys(recP)) {
    if (recA[key] !== recP[key]) return false;
  }
  return true;
}

export function loadUiResumeState(): AppUiResumeState {
  if (cachedUiResume) return cachedUiResume;
  const parsed = readJson<AppUiResumeState>(UI_RESUME_KEY);
  if (!parsed || typeof parsed !== 'object') {
    cachedUiResume = { activeTab: 'home', homeHubDefaulted: true };
    return cachedUiResume;
  }
  if (!parsed.homeHubDefaulted) {
    parsed.activeTab = 'home';
    parsed.homeHubDefaulted = true;
    writeJson(UI_RESUME_KEY, parsed);
  }
  if (parsed.activeTab && !VALID_MAIN_TABS.has(parsed.activeTab)) {
    parsed.activeTab = 'home';
  }
  cachedUiResume = parsed;
  return cachedUiResume;
}

export function updateUiResumeState(patch: Partial<AppUiResumeState>): void {
  const current = loadUiResumeState();
  if (isShallowEqualRecord(current, patch)) return;
  const next: AppUiResumeState = {
    ...current,
    ...patch,
    updatedAt: Date.now(),
  };
  cachedUiResume = next;
  writeJson(UI_RESUME_KEY, next);
}

export function getBlockUiResume(blockId: string): BlockUiResumeState {
  const all = loadUiResumeState().blockUi;
  if (!all || typeof all !== 'object') return {};
  return all[blockId] || {};
}

export function updateBlockUiResume(
  blockId: string,
  patch: Partial<BlockUiResumeState>
): void {
  const current = loadUiResumeState();
  const prevMap = current.blockUi || {};
  if (isShallowEqualRecord(prevMap[blockId], patch)) return;
  const nextMap: Record<string, BlockUiResumeState> = {
    ...prevMap,
    [blockId]: {
      ...(prevMap[blockId] || {}),
      ...patch,
    },
  };
  const next: AppUiResumeState = {
    ...current,
    blockUi: nextMap,
    updatedAt: Date.now(),
  };
  cachedUiResume = next;
  writeJson(UI_RESUME_KEY, next);
}

export function getSpaceUiResume(spaceId: string): SpaceUiResumeState {
  const all = loadUiResumeState().spaceUi;
  if (!all || typeof all !== 'object') return {};
  return all[spaceId] || {};
}

export function updateSpaceUiResume(
  spaceId: string,
  patch: Partial<SpaceUiResumeState>
): void {
  const current = loadUiResumeState();
  const prevMap = current.spaceUi || {};
  if (isShallowEqualRecord(prevMap[spaceId], patch)) return;
  // Cap map size gently to prevent unbounded growth across years of projects
  const keys = Object.keys(prevMap);
  const trimmedMap =
    keys.length > 250
      ? Object.fromEntries(keys.slice(-180).map((k) => [k, prevMap[k]]))
      : prevMap;

  const nextMap: Record<string, SpaceUiResumeState> = {
    ...trimmedMap,
    [spaceId]: {
      ...(trimmedMap[spaceId] || {}),
      ...patch,
    },
  };
  const next: AppUiResumeState = {
    ...current,
    spaceUi: nextMap,
    updatedAt: Date.now(),
  };
  cachedUiResume = next;
  writeJson(UI_RESUME_KEY, next);
}

export function saveScrollResume(scrollY: number): void {
  const safeY = Number.isFinite(scrollY) && scrollY >= 0 ? Math.round(scrollY) : 0;
  updateUiResumeState({ scrollY: safeY });
}

export function savePersistedUnlockSession(session: PersistedUnlockSession | null): void {
  if (!session) {
    clearPersistedUnlockSession();
    return;
  }
  writeJson(UNLOCK_SESSION_KEY, {
    ...session,
    unlockedAt: session.unlockedAt || Date.now(),
  });
}

export function clearPersistedUnlockSession(): void {
  try {
    window.localStorage.removeItem(UNLOCK_SESSION_KEY);
  } catch {
    // ignore
  }
}

export function loadPersistedUnlockSession(
  accessState: AppAccessState,
  isDeviceBlocked: boolean,
  activeInviteToken: string | null
): PersistedUnlockSession | null {
  if (isDeviceBlocked) {
    clearPersistedUnlockSession();
    return null;
  }
  const parsed = readJson<PersistedUnlockSession>(UNLOCK_SESSION_KEY);
  if (!parsed || !parsed.mode || typeof parsed.version !== 'number') {
    return null;
  }
  if (parsed.mode !== 'owner') {
    if (!accessState.isActive) {
      return null;
    }
    if (accessState.passcodeVersion > parsed.version) {
      clearPersistedUnlockSession();
      return null;
    }
    if (activeInviteToken && parsed.mode === 'invite' && parsed.linkToken !== activeInviteToken) {
      return null;
    }
  }
  return parsed;
}
