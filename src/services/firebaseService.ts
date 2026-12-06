import {
  generateRandomHex,
  hashPasscodePBKDF2,
  normalizePasscode,
  verifyPasscodePBKDF2,
} from '../utils/passcodeCrypto';

export const APP_OFFLINE_VERSION = '2.1';
export const MAX_PAUSE_MESSAGE_LENGTH = 300;
export const MAX_SIGNATURE_LENGTH = 120;
export const MAX_KEY_LABEL_LENGTH = 80;
export const MAX_DEVICE_LABEL_LENGTH = 60;
export const MAX_DEVICE_USER_NAME_LENGTH = 80;

const ACCESS_CACHE_KEY = 'boq_remote_access_cache_v3';
const DEVICE_ID_STORAGE_KEY = 'boq_device_id_v1';
const DEVICE_CUSTOM_PASS_CACHE_KEY = 'boq_device_custom_pass_v1';
const DEVICE_USER_NAME_KEY = 'boq_device_user_name_v1';
const ACCESS_UPDATED_EVENT = 'boq-local-access-updated';

// Pre-derived PBKDF2-SHA256 (100k iterations) initial passcode hash & salt (never plaintext)
const INITIAL_PASSCODE_SALT = 'e3cb1fb0de687c8fccb7c90ba7b0d64a';
const INITIAL_PASSCODE_HASH =
  'be8b90e4615dda92d640e29f17b5ee3ed304a5664375a56642b930603f37b6ef';

// Pre-derived PBKDF2-SHA256 (100k iterations) initial owner passcode hash & salt (never plaintext)
const INITIAL_OWNER_PASSCODE_SALT = 'ac3c2efa8f158495bb0c6693699f1402';
const INITIAL_OWNER_PASSCODE_HASH =
  '1118dfca9969ffa04dccd6499a383d42bdc4cf034cf6807495199989559f9adb';

export const DEFAULT_OWNER_SIGNATURE = '© م. محمد عواد — جميع الحقوق محفوظة';
const LEGACY_OWNER_SIGNATURE = '© م. محمد عوض — جميع الحقوق محفوظة';
export const DEFAULT_PAUSE_MESSAGE =
  'تم إيقاف التطبيق مؤقتاً من قبل المسؤول. يُرجى التواصل مع المهندس المختص لإعادة التفعيل.';

export interface AppAccessState {
  isActive: boolean;
  pauseMessage: string;
  ownerSignature: string;
  passcodeEnabled: boolean;
  passcodeSalt: string;
  passcodeHash: string;
  ownerPasscodeSalt: string;
  ownerPasscodeHash: string;
  ownerPublicKey?: string;
  passcodeVersion: number;
  synced: boolean;
}

export type InviteLinkGateStatus =
  | 'loading'
  | 'ready'
  | 'revoked'
  | 'blocked'
  | 'paused'
  | 'expired'
  | 'wrong_device'
  | 'not_found';

export interface InviteLinkGateInfo {
  linkToken: string;
  status: InviteLinkGateStatus;
  version?: number;
  expiresAt?: string;
  boundDeviceName?: string;
}

export interface PasscodeVerificationResult {
  ok: boolean;
  mode?: 'owner' | 'global' | 'personal' | 'invite';
  passLookupId?: string;
  linkToken?: string;
  version?: number;
  userName?: string;
  error?: string;
}

interface CachedDeviceCustomPass {
  devicePassSalt: string;
  devicePassHash: string;
  passwordChangedByUser: boolean;
}

function defaultAccessState(): AppAccessState {
  return {
    isActive: true,
    pauseMessage: DEFAULT_PAUSE_MESSAGE,
    ownerSignature: DEFAULT_OWNER_SIGNATURE,
    passcodeEnabled: true,
    passcodeSalt: INITIAL_PASSCODE_SALT,
    passcodeHash: INITIAL_PASSCODE_HASH,
    ownerPasscodeSalt: INITIAL_OWNER_PASSCODE_SALT,
    ownerPasscodeHash: INITIAL_OWNER_PASSCODE_HASH,
    ownerPublicKey: '',
    passcodeVersion: 1,
    synced: true,
  };
}

export function loadCachedAccessState(): AppAccessState {
  try {
    const raw = window.localStorage.getItem(ACCESS_CACHE_KEY);
    if (!raw) return defaultAccessState();
    const parsed = JSON.parse(raw) as Partial<AppAccessState>;
    const hasConfiguredPasscode =
      typeof parsed.passcodeSalt === 'string' && typeof parsed.passcodeHash === 'string';
    const hasConfiguredOwnerPasscode =
      typeof parsed.ownerPasscodeSalt === 'string' &&
      parsed.ownerPasscodeSalt.length > 0 &&
      typeof parsed.ownerPasscodeHash === 'string' &&
      parsed.ownerPasscodeHash.length > 0;
    return {
      isActive: typeof parsed.isActive === 'boolean' ? parsed.isActive : true,
      pauseMessage:
        typeof parsed.pauseMessage === 'string' && parsed.pauseMessage.trim()
          ? parsed.pauseMessage
          : DEFAULT_PAUSE_MESSAGE,
      ownerSignature:
        typeof parsed.ownerSignature === 'string' &&
        parsed.ownerSignature.trim() &&
        parsed.ownerSignature.trim() !== LEGACY_OWNER_SIGNATURE
          ? parsed.ownerSignature
          : DEFAULT_OWNER_SIGNATURE,
      passcodeEnabled:
        typeof parsed.passcodeEnabled === 'boolean' ? parsed.passcodeEnabled : true,
      passcodeSalt: hasConfiguredPasscode ? (parsed.passcodeSalt as string) : INITIAL_PASSCODE_SALT,
      passcodeHash: hasConfiguredPasscode ? (parsed.passcodeHash as string) : INITIAL_PASSCODE_HASH,
      ownerPasscodeSalt: hasConfiguredOwnerPasscode
        ? (parsed.ownerPasscodeSalt as string)
        : INITIAL_OWNER_PASSCODE_SALT,
      ownerPasscodeHash: hasConfiguredOwnerPasscode
        ? (parsed.ownerPasscodeHash as string)
        : INITIAL_OWNER_PASSCODE_HASH,
      ownerPublicKey: '',
      passcodeVersion:
        typeof parsed.passcodeVersion === 'number' && parsed.passcodeVersion >= 1
          ? Math.floor(parsed.passcodeVersion)
          : 1,
      synced: true,
    };
  } catch {
    return defaultAccessState();
  }
}

function saveCachedAccessState(state: AppAccessState): void {
  try {
    window.localStorage.setItem(
      ACCESS_CACHE_KEY,
      JSON.stringify({
        isActive: state.isActive,
        pauseMessage: state.pauseMessage,
        ownerSignature: state.ownerSignature,
        passcodeEnabled: state.passcodeEnabled,
        passcodeSalt: state.passcodeSalt,
        passcodeHash: state.passcodeHash,
        ownerPasscodeSalt: state.ownerPasscodeSalt,
        ownerPasscodeHash: state.ownerPasscodeHash,
        ownerPublicKey: '',
        passcodeVersion: state.passcodeVersion,
      })
    );
    window.dispatchEvent(new CustomEvent<AppAccessState>(ACCESS_UPDATED_EVENT, { detail: state }));
  } catch {
    // ignore storage errors
  }
}

export function subscribeToAccessControl(
  onUpdate: (state: AppAccessState) => void
): () => void {
  const handleCustom = (ev: Event) => {
    const customEv = ev as CustomEvent<AppAccessState>;
    if (customEv.detail) {
      onUpdate(customEv.detail);
    } else {
      onUpdate(loadCachedAccessState());
    }
  };
  const handleStorage = (ev: StorageEvent) => {
    if (ev.key === ACCESS_CACHE_KEY) {
      onUpdate(loadCachedAccessState());
    }
  };
  window.addEventListener(ACCESS_UPDATED_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(ACCESS_UPDATED_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

export async function saveAccessControlPolicy(
  current: AppAccessState,
  patch: Partial<{
    isActive: boolean;
    pauseMessage: string;
    ownerSignature: string;
    passcodeEnabled: boolean;
    newMasterPasscode: string;
    newOwnerPasscode: string;
    clearMasterPasscode: boolean;
    bumpVersion: boolean;
  }>
): Promise<AppAccessState> {
  let passcodeSalt = current.passcodeSalt;
  let passcodeHash = current.passcodeHash;
  let ownerPasscodeSalt = current.ownerPasscodeSalt || INITIAL_OWNER_PASSCODE_SALT;
  let ownerPasscodeHash = current.ownerPasscodeHash || INITIAL_OWNER_PASSCODE_HASH;
  let passcodeVersion = Math.max(1, Math.floor(current.passcodeVersion || 1));

  if (patch.clearMasterPasscode) {
    passcodeSalt = '';
    passcodeHash = '';
    passcodeVersion += 1;
  } else if (patch.newMasterPasscode !== undefined) {
    const clean = normalizePasscode(patch.newMasterPasscode);
    if (clean.length < 4) {
      throw new Error('يجب أن تتكون كلمة السر من 4 أحرف أو أرقام على الأقل.');
    }
    const matchesOwner = await verifyPasscodePBKDF2(
      clean,
      ownerPasscodeSalt,
      ownerPasscodeHash
    );
    if (matchesOwner) {
      throw new Error('لا يمكن أن تطابق كلمة سر المستخدمين رمز المالك السري — اختر رمزاً مختلفاً.');
    }
    passcodeSalt = generateRandomHex(16);
    passcodeHash = await hashPasscodePBKDF2(clean, passcodeSalt);
    clearCachedDeviceCustomPass();
    passcodeVersion += 1;
  } else if (patch.bumpVersion || patch.passcodeEnabled !== undefined) {
    passcodeVersion += 1;
  }

  if (patch.newOwnerPasscode !== undefined) {
    const cleanOwner = normalizePasscode(patch.newOwnerPasscode);
    if (cleanOwner.length < 4) {
      throw new Error('يجب أن يتكون رمز المالك السري من 4 أحرف أو أرقام على الأقل.');
    }
    if (passcodeSalt && passcodeHash) {
      const matchesUser = await verifyPasscodePBKDF2(cleanOwner, passcodeSalt, passcodeHash);
      if (matchesUser) {
        throw new Error('لا يمكن أن يطابق رمز المالك كلمة سر المستخدمين العاديين.');
      }
    }
    ownerPasscodeSalt = generateRandomHex(16);
    ownerPasscodeHash = await hashPasscodePBKDF2(cleanOwner, ownerPasscodeSalt);
  }

  const sanitizedMessage = (
    (patch.pauseMessage !== undefined ? patch.pauseMessage : current.pauseMessage).trim() ||
    DEFAULT_PAUSE_MESSAGE
  ).slice(0, MAX_PAUSE_MESSAGE_LENGTH);

  const sanitizedSignature = (
    (patch.ownerSignature !== undefined ? patch.ownerSignature : current.ownerSignature).trim() ||
    DEFAULT_OWNER_SIGNATURE
  ).slice(0, MAX_SIGNATURE_LENGTH);

  const nextState: AppAccessState = {
    isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : Boolean(current.isActive),
    pauseMessage: sanitizedMessage,
    ownerSignature: sanitizedSignature,
    passcodeEnabled:
      patch.passcodeEnabled !== undefined
        ? Boolean(patch.passcodeEnabled)
        : Boolean(current.passcodeEnabled),
    passcodeSalt,
    passcodeHash,
    ownerPasscodeSalt,
    ownerPasscodeHash,
    ownerPublicKey: '',
    passcodeVersion: Math.min(1_000_000, passcodeVersion),
    synced: true,
  };

  saveCachedAccessState(nextState);
  return nextState;
}

// =========================================================================
// 100% LOCAL OFFLINE IDENTITY & DEVICE STORAGE (ZERO NETWORK ACCESS)
// =========================================================================

let inMemoryDeviceId = '';

export function getOrCreateLocalDeviceId(): string {
  if (inMemoryDeviceId && /^dev_[a-f0-9]{16}$/.test(inMemoryDeviceId)) {
    return inMemoryDeviceId;
  }
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^dev_[a-f0-9]{16}$/.test(existing)) {
      inMemoryDeviceId = existing;
      return existing;
    }
    const fresh = `dev_${generateRandomHex(8)}`;
    inMemoryDeviceId = fresh;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    const fresh = `dev_${generateRandomHex(8)}`;
    inMemoryDeviceId = fresh;
    return fresh;
  }
}

export function loadCachedDeviceBlocked(): boolean {
  return false;
}

function loadCachedDeviceCustomPass(): CachedDeviceCustomPass | null {
  try {
    const raw = window.localStorage.getItem(DEVICE_CUSTOM_PASS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedDeviceCustomPass>;
    if (
      parsed.passwordChangedByUser === true &&
      typeof parsed.devicePassSalt === 'string' &&
      parsed.devicePassSalt.length >= 16 &&
      typeof parsed.devicePassHash === 'string' &&
      parsed.devicePassHash.length >= 64
    ) {
      return {
        devicePassSalt: parsed.devicePassSalt,
        devicePassHash: parsed.devicePassHash,
        passwordChangedByUser: true,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedDeviceCustomPass(entry: CachedDeviceCustomPass): void {
  try {
    window.localStorage.setItem(DEVICE_CUSTOM_PASS_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage errors
  }
}

function clearCachedDeviceCustomPass(): void {
  try {
    window.localStorage.removeItem(DEVICE_CUSTOM_PASS_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function detectDeviceInfo(): { deviceName: string; platform: 'mobile' | 'tablet' | 'desktop' } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isIPad = /iPad/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
  const isTablet = isIPad || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  const isMobile = !isTablet && /Android|iPhone|iPod|Mobile/i.test(ua);
  const platform: 'mobile' | 'tablet' | 'desktop' = isTablet
    ? 'tablet'
    : isMobile
    ? 'mobile'
    : 'desktop';

  let os = 'جهاز';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (isIPad) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return { deviceName: os, platform };
}

export function sanitizeDeviceUserName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, MAX_DEVICE_USER_NAME_LENGTH);
}

export function formatEngineerGreeting(rawName: string): string {
  const clean = sanitizeDeviceUserName(rawName);
  if (!clean) return '';
  if (/^(م\s*\.|م\s*\/|المهندس|مهندس)\s*/.test(clean)) {
    return `مرحبا ${clean}`;
  }
  return `مرحبا م. ${clean}`;
}

export function getStoredDeviceUserName(): string {
  try {
    const raw = window.localStorage.getItem(DEVICE_USER_NAME_KEY);
    return raw ? sanitizeDeviceUserName(raw) : '';
  } catch {
    return '';
  }
}

export function saveStoredDeviceUserName(name: string): string {
  const clean = sanitizeDeviceUserName(name);
  try {
    if (clean) {
      window.localStorage.setItem(DEVICE_USER_NAME_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
  return clean;
}

export async function updateOwnUserProfile(params: {
  newName: string;
  currentPasscode?: string;
  newPasscode?: string;
  linkToken?: string | null;
  sessionMode?: 'owner' | 'global' | 'personal' | 'invite';
  accessState: AppAccessState;
}): Promise<{ savedName: string; passwordUpdated: boolean }> {
  const cleanName = sanitizeDeviceUserName(params.newName);
  if (params.sessionMode !== 'owner' && !cleanName) {
    throw new Error('يُرجى كتابة الاسم أولاً.');
  }

  const wantsPasswordChange = Boolean(params.newPasscode && params.newPasscode.trim());
  if (wantsPasswordChange) {
    if (params.sessionMode === 'owner') {
      throw new Error('لتغيير رمز المالك السري، استخدم لوحة «كلمات السر».');
    }
    const cleanNew = normalizePasscode(params.newPasscode || '');
    const cleanCurrent = normalizePasscode(params.currentPasscode || '');
    if (!cleanCurrent) {
      throw new Error('أدخل كلمة السر الحالية أولاً لتأكيد التغيير.');
    }
    if (cleanNew.length < 4) {
      throw new Error('يجب أن تتكون كلمة السر الجديدة من 4 أحرف أو أرقام على الأقل.');
    }
    const isOwnerCode = await verifyOwnerPasscode(cleanNew, params.accessState);
    if (isOwnerCode) {
      throw new Error('لا يمكن استخدام رمز المالك ككلمة سر شخصية — اختر كلمة سر مختلفة.');
    }

    const customPass = loadCachedDeviceCustomPass();
    if (customPass && customPass.passwordChangedByUser) {
      const validCustom = await verifyPasscodePBKDF2(
        cleanCurrent,
        customPass.devicePassSalt,
        customPass.devicePassHash
      );
      if (!validCustom) {
        throw new Error('كلمة السر الحالية غير صحيحة.');
      }
    } else {
      const check = await verifyAccessPasscode(cleanCurrent, params.accessState);
      if (!check.ok || check.mode === 'owner') {
        throw new Error('كلمة السر الحالية غير صحيحة.');
      }
    }

    const newSalt = generateRandomHex(16);
    const newHash = await hashPasscodePBKDF2(cleanNew, newSalt);
    saveCachedDeviceCustomPass({
      devicePassSalt: newSalt,
      devicePassHash: newHash,
      passwordChangedByUser: true,
    });
  }

  let savedName = getStoredDeviceUserName();
  if (cleanName) {
    savedName = saveStoredDeviceUserName(cleanName);
  }

  return { savedName, passwordUpdated: wantsPasswordChange };
}

// =========================================================================
// 100% OFFLINE PASSCODE GATE VERIFICATION
// =========================================================================

export async function verifyOwnerPasscode(
  inputCode: string,
  accessState: AppAccessState
): Promise<boolean> {
  const clean = normalizePasscode(inputCode);
  if (!clean) return false;
  const ownerSalt = accessState.ownerPasscodeSalt || INITIAL_OWNER_PASSCODE_SALT;
  const ownerHash = accessState.ownerPasscodeHash || INITIAL_OWNER_PASSCODE_HASH;
  return verifyPasscodePBKDF2(clean, ownerSalt, ownerHash);
}

export async function verifyAccessPasscode(
  inputCode: string,
  accessState: AppAccessState,
  _userNameInput?: string
): Promise<PasscodeVerificationResult> {
  const clean = normalizePasscode(inputCode);
  if (!clean) {
    return { ok: false, error: 'يُرجى إدخال كلمة السر أو رمز الدخول.' };
  }

  // 1. Check Owner Secret Passcode first
  const ownerSalt = accessState.ownerPasscodeSalt || INITIAL_OWNER_PASSCODE_SALT;
  const ownerHash = accessState.ownerPasscodeHash || INITIAL_OWNER_PASSCODE_HASH;
  if (ownerSalt && ownerHash) {
    const matchesOwner = await verifyPasscodePBKDF2(clean, ownerSalt, ownerHash);
    if (matchesOwner) {
      return {
        ok: true,
        mode: 'owner',
        version: accessState.passcodeVersion,
      };
    }
  }

  // 2. Check Device-Specific Custom Password (if engineer updated password locally)
  const customDevicePass = loadCachedDeviceCustomPass();
  if (customDevicePass && customDevicePass.passwordChangedByUser) {
    const matchesCustom = await verifyPasscodePBKDF2(
      clean,
      customDevicePass.devicePassSalt,
      customDevicePass.devicePassHash
    );
    if (matchesCustom) {
      return {
        ok: true,
        mode: 'global',
        version: accessState.passcodeVersion,
      };
    }
    return {
      ok: false,
      error: 'كلمة السر الخاصة بهذا الحساب غير صحيحة.',
    };
  }

  // 3. Check Local Global Passcode
  if (accessState.passcodeSalt && accessState.passcodeHash) {
    const matchesGlobal = await verifyPasscodePBKDF2(
      clean,
      accessState.passcodeSalt,
      accessState.passcodeHash
    );
    if (matchesGlobal) {
      return {
        ok: true,
        mode: 'global',
        version: accessState.passcodeVersion,
      };
    }
  }

  return {
    ok: false,
    error: 'كلمة السر أو رمز الدخول غير صحيح.',
  };
}
