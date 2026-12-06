import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  limit,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  persistentSingleTabManager,
  query,
  serverTimestamp,
  setDoc,
  setLogLevel,
  type Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  decryptPasscodeForOwner,
  deriveIpHintId,
  derivePassLookupId,
  deriveUserAccountId,
  encryptPasscodeForOwner,
  generateInviteToken,
  generateOwnerRsaKeyPair,
  generateRandomHex,
  hashPasscodePBKDF2,
  isDateExpired,
  normalizePasscode,
  verifyPasscodePBKDF2,
} from '../utils/passcodeCrypto';

// Prevent Firestore offline retry loops from flooding the console in offline-first PWA / restricted networks
setLogLevel('silent');

const app = initializeApp(firebaseConfig);

function createFirestoreDb() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentSingleTabManager({ forceOwnership: true }),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          localCache: memoryLocalCache(),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createFirestoreDb();
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence fallback errors in restricted environments
});

export const OWNER_EMAIL = 'mohamad.awad.2018@gmail.com';
export const MAX_PAUSE_MESSAGE_LENGTH = 300;
export const MAX_SIGNATURE_LENGTH = 120;
export const MAX_KEY_LABEL_LENGTH = 80;
export const MAX_DEVICE_LABEL_LENGTH = 60;
export const MAX_DEVICE_USER_NAME_LENGTH = 80;

const ACCESS_CACHE_KEY = 'boq_remote_access_cache_v3';
const PERSONAL_PASS_CACHE_KEY = 'boq_personal_pass_cache_v1';
const DEVICE_ID_STORAGE_KEY = 'boq_device_id_v1';
const DEVICE_BLOCKED_CACHE_KEY = 'boq_device_blocked_v1';
const DEVICE_CUSTOM_PASS_CACHE_KEY = 'boq_device_custom_pass_v1';
const DEVICE_USER_NAME_KEY = 'boq_device_user_name_v1';
const DEVICE_LAST_IP_KEY = 'boq_device_last_ip_v1';
const ACTIVE_INVITE_TOKEN_KEY = 'boq_invite_token_v1';
const INVITE_CACHE_KEY = 'boq_invite_cache_v1';
const ACCESS_DOC_PATH = 'app_config/access_control';
const IP_ADDRESS_REGEX = /^[0-9a-fA-F.:]{3,64}$/;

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

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Note: Startup connectivity is verified lazily through actual app_config/access_control reads
// without probing denied paths or spamming offline console errors.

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

export interface OwnerAccessKeyRecord {
  id: string;
  label: string;
  passLookupId: string;
  linkToken: string;
  active: boolean;
  expiresAt: string;
  version: number;
}

export interface OwnerInviteLinkRecord {
  linkToken: string;
  active: boolean;
  revoked: boolean;
  isBlocked: boolean;
  expiresAt: string;
  version: number;
  boundDeviceId: string;
  boundDeviceName: string;
  passwordChangedByUser: boolean;
  lastUsedMs: number;
  createdMs: number;
  decryptedPasscode: string | null;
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

export interface DeviceSessionRecord {
  id: string;
  deviceName: string;
  platform: 'mobile' | 'tablet' | 'desktop';
  customLabel: string;
  userName: string;
  accountId: string;
  ipAddress: string;
  passwordChangedByUser: boolean;
  decryptedDevicePass: string | null;
  isBlocked: boolean;
  isOnline: boolean;
  activeProjectName: string;
  createdMs: number;
  lastSeenMs: number;
  lastLoginMs: number;
  lastExitMs: number;
  isCurrentlyConnected: boolean;
}

export interface UserAccountRecord {
  id: string;
  displayName: string;
  passwordChangedByUser: boolean;
  decryptedPass: string | null;
  isBlocked: boolean;
  lastDeviceId: string;
  lastDeviceName: string;
  lastIpAddress: string;
  activeProjectName: string;
  createdMs: number;
  lastSeenMs: number;
  lastLoginMs: number;
  lastExitMs: number;
}

export interface SyncedProjectBackupRecord {
  syncDocId: string;
  deviceId: string;
  projectId: string;
  projectName: string;
  location: string;
  projectDate: string;
  status: 'active' | 'archived';
  currency: string;
  blocksCount: number;
  spacesCount: number;
  photosCount: number;
  totalArea: number;
  totalCost: number;
  userName: string;
  accountId: string;
  deviceName: string;
  ipAddress: string;
  projectUpdatedAt: string;
  payloadHash: string;
  updatedMs: number;
  createdMs: number;
  projectData: Record<string, unknown>;
  effectiveUnitPrices: Record<string, number>;
}

export interface SyncedMechanicsBackupRecord {
  deviceId: string;
  userName: string;
  accountId: string;
  deviceName: string;
  ipAddress: string;
  buildingName: string;
  inspectionDate: string;
  totalMechanicsCost: number;
  activeRowsCount: number;
  payloadHash: string;
  updatedMs: number;
  createdMs: number;
  mechanicsData: Record<string, unknown>;
  priceRegistryData: Record<string, unknown>;
}

interface CachedDeviceCustomPass {
  devicePassSalt: string;
  devicePassHash: string;
  passwordChangedByUser: boolean;
}

interface CachedPersonalPass {
  passLookupId: string;
  verifySalt: string;
  verifyHash: string;
  active: boolean;
  expiresAt: string;
  version: number;
}

interface CachedInvitePass {
  linkToken: string;
  active: boolean;
  revoked: boolean;
  isBlocked: boolean;
  expiresAt: string;
  version: number;
  verifySalt: string;
  verifyHash: string;
  ownerPublicKey: string;
  boundDeviceId: string;
  boundDeviceName: string;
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
    synced: false,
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
      ownerPublicKey: typeof parsed.ownerPublicKey === 'string' ? parsed.ownerPublicKey : '',
      passcodeVersion:
        typeof parsed.passcodeVersion === 'number' && parsed.passcodeVersion >= 1
          ? Math.floor(parsed.passcodeVersion)
          : 1,
      synced: false,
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
        ownerPublicKey: state.ownerPublicKey || '',
        passcodeVersion: state.passcodeVersion,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function loadCachedPersonalPass(): CachedPersonalPass | null {
  try {
    const raw = window.localStorage.getItem(PERSONAL_PASS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedPersonalPass>;
    if (
      typeof parsed.passLookupId === 'string' &&
      typeof parsed.verifySalt === 'string' &&
      typeof parsed.verifyHash === 'string'
    ) {
      return {
        passLookupId: parsed.passLookupId,
        verifySalt: parsed.verifySalt,
        verifyHash: parsed.verifyHash,
        active: parsed.active === true,
        expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : '',
        version: typeof parsed.version === 'number' ? parsed.version : 1,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedPersonalPass(pass: CachedPersonalPass): void {
  try {
    window.localStorage.setItem(PERSONAL_PASS_CACHE_KEY, JSON.stringify(pass));
  } catch {
    // ignore storage errors
  }
}

export function clearCachedPersonalPass(): void {
  try {
    window.localStorage.removeItem(PERSONAL_PASS_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function isOwnerUser(user: User | null): boolean {
  if (!user || !user.email) return false;
  return user.emailVerified === true && user.email.toLowerCase() === OWNER_EMAIL;
}

const GOOGLE_REDIRECT_PENDING_KEY = 'boq_google_redirect_pending_v1';

export interface GoogleAuthActionResult {
  ok: boolean;
  redirected?: boolean;
  error?: string;
  unauthorizedDomain?: string;
}

function markGoogleRedirectPending(): void {
  try {
    window.localStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function hasPendingGoogleRedirect(): boolean {
  try {
    const raw = window.localStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < 5 * 60 * 1000;
  } catch {
    return false;
  }
}

export function clearPendingGoogleRedirect(): void {
  try {
    window.localStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
  } catch {
    // ignore
  }
}

function buildGoogleAuthErrorResult(err: unknown): GoogleAuthActionResult {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
    return { ok: false, error: 'تم إلغاء نافذة تسجيل الدخول.' };
  }
  if (code === 'auth/cancelled-popup-request' || msg.includes('cancelled-popup-request')) {
    return {
      ok: false,
      error: 'توجد نافذة تسجيل دخول أخرى مفتوحة — انتظر لحظة أو جرّب «الدخول بالتحويل المباشر».',
    };
  }
  if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
    return {
      ok: false,
      unauthorizedDomain: host,
      error: host
        ? `النطاق الحالي (${host}) غير مضاف في قائمة النطاقات المسموحة بـ Firebase Authentication (Authorized domains). أضف النطاق من إعدادات Firebase أو استخدم «رمز المالك السري» للدخول مباشرة.`
        : 'النطاق الحالي غير مصرح به في Firebase Authentication — استخدم «رمز المالك السري» للدخول مباشرة.',
    };
  }
  return {
    ok: false,
    error:
      'تعذر تسجيل الدخول عبر Google — تأكد من الإنترنت أو جرّب زر «الدخول بالتحويل المباشر» أو استخدم رمز المالك السري.',
  };
}

let cachedRedirectPromise: Promise<GoogleAuthActionResult | null> | null = null;

export function resolveOwnerGoogleRedirect(): Promise<GoogleAuthActionResult | null> {
  if (!cachedRedirectPromise) {
    cachedRedirectPromise = (async () => {
      try {
        const result = await getRedirectResult(auth);
        if (!result) {
          return null;
        }
        clearPendingGoogleRedirect();
        if (!isOwnerUser(result.user)) {
          await signOut(auth);
          return {
            ok: false,
            error: 'هذا الحساب غير مخوّل للتحكم بالتطبيق — الصلاحية محصورة بحساب المالك فقط.',
          };
        }
        return { ok: true };
      } catch (err) {
        clearPendingGoogleRedirect();
        return buildGoogleAuthErrorResult(err);
      }
    })();
  }
  return cachedRedirectPromise;
}

export function subscribeToOwnerAuth(callback: (user: User | null, isOwner: boolean) => void) {
  return onAuthStateChanged(auth, (user) => {
    callback(user, isOwnerUser(user));
  });
}

export async function signInOwnerWithGoogle(options?: {
  forceRedirect?: boolean;
}): Promise<GoogleAuthActionResult> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await setPersistence(auth, browserLocalPersistence).catch(() => {});

  if (options?.forceRedirect) {
    try {
      markGoogleRedirectPending();
      await signInWithRedirect(auth, provider);
      return { ok: true, redirected: true };
    } catch (err) {
      clearPendingGoogleRedirect();
      return buildGoogleAuthErrorResult(err);
    }
  }

  const isStandalonePwa =
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone
    );

  try {
    const result = await signInWithPopup(auth, provider);
    if (!isOwnerUser(result.user)) {
      await signOut(auth);
      return {
        ok: false,
        error: 'هذا الحساب غير مخوّل للتحكم بالتطبيق — الصلاحية محصورة بحساب المالك فقط.',
      };
    }
    return { ok: true };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const msg = err instanceof Error ? err.message : String(err);

    const shouldFallbackRedirect =
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported' ||
      msg.includes('popup-blocked') ||
      (isStandalonePwa &&
        code !== 'auth/popup-closed-by-user' &&
        code !== 'auth/unauthorized-domain' &&
        code !== 'auth/network-request-failed');

    if (shouldFallbackRedirect) {
      try {
        markGoogleRedirectPending();
        await signInWithRedirect(auth, provider);
        return { ok: true, redirected: true };
      } catch (redirectErr) {
        clearPendingGoogleRedirect();
        return buildGoogleAuthErrorResult(redirectErr);
      }
    }

    return buildGoogleAuthErrorResult(err);
  }
}

export async function signOutOwner(): Promise<void> {
  await signOut(auth);
}

function parseAccessControlData(data: Record<string, unknown>): AppAccessState {
  const version =
    typeof data.passcodeVersion === 'number' && data.passcodeVersion >= 1
      ? Math.floor(data.passcodeVersion)
      : 1;
  const rawSalt = typeof data.passcodeSalt === 'string' ? data.passcodeSalt : '';
  const rawHash = typeof data.passcodeHash === 'string' ? data.passcodeHash : '';
  const rawOwnerSalt = typeof data.ownerPasscodeSalt === 'string' ? data.ownerPasscodeSalt : '';
  const rawOwnerHash = typeof data.ownerPasscodeHash === 'string' ? data.ownerPasscodeHash : '';
  // If Firestore still has a legacy v1 doc created before passcode lock was enabled, enforce initial 0000 lock
  const isLegacyUnconfigured = version === 1 && !rawHash && data.passcodeEnabled !== true;

  return {
    isActive: typeof data.isActive === 'boolean' ? data.isActive : true,
    pauseMessage:
      typeof data.pauseMessage === 'string' && data.pauseMessage.trim()
        ? data.pauseMessage
        : DEFAULT_PAUSE_MESSAGE,
    ownerSignature:
      typeof data.ownerSignature === 'string' &&
      data.ownerSignature.trim() &&
      data.ownerSignature.trim() !== LEGACY_OWNER_SIGNATURE
        ? data.ownerSignature
        : DEFAULT_OWNER_SIGNATURE,
    passcodeEnabled: isLegacyUnconfigured
      ? true
      : typeof data.passcodeEnabled === 'boolean'
      ? data.passcodeEnabled
      : true,
    passcodeSalt:
      isLegacyUnconfigured || typeof data.passcodeSalt !== 'string'
        ? INITIAL_PASSCODE_SALT
        : rawSalt,
    passcodeHash:
      isLegacyUnconfigured || typeof data.passcodeHash !== 'string'
        ? INITIAL_PASSCODE_HASH
        : rawHash,
    ownerPasscodeSalt: rawOwnerSalt || INITIAL_OWNER_PASSCODE_SALT,
    ownerPasscodeHash: rawOwnerHash || INITIAL_OWNER_PASSCODE_HASH,
    ownerPublicKey: typeof data.ownerPublicKey === 'string' ? data.ownerPublicKey : '',
    passcodeVersion: version,
    synced: true,
  };
}

/**
 * Forces a fresh server read of `/app_config/access_control` (bypassing local cache).
 * Used immediately when an offline device reconnects so force-logout & password changes trigger instantly.
 */
export async function fetchAccessControlFromServer(): Promise<AppAccessState | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const snap = await getDocFromServer(doc(db, 'app_config', 'access_control'));
    const next = snap.exists()
      ? parseAccessControlData(snap.data() as Record<string, unknown>)
      : { ...defaultAccessState(), synced: true };
    saveCachedAccessState(next);
    return next;
  } catch {
    return null;
  }
}

export function subscribeToAccessControl(
  onUpdate: (state: AppAccessState) => void
): () => void {
  const ref = doc(db, 'app_config', 'access_control');
  return onSnapshot(
    ref,
    (snapshot) => {
      const next = snapshot.exists()
        ? parseAccessControlData(snapshot.data() as Record<string, unknown>)
        : { ...defaultAccessState(), synced: true };
      saveCachedAccessState(next);
      onUpdate(next);
    },
    () => {
      // Offline or transient network issue — silently retain cached policy without error spam
    }
  );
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
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error(
      'يتطلب حفظ هذا التغيير على السحابة ربط حساب Google للمالك لمرة واحدة على هذا الجهاز (اضغط على زر ربط الحساب أعلى اللوحة).'
    );
  }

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

  let ownerPublicKey = current.ownerPublicKey || '';
  if (!ownerPublicKey) {
    try {
      const vaultPair = await ensureOwnerVaultKeys();
      ownerPublicKey = vaultPair.publicKeyJwk;
    } catch {
      // Ignore transient key fetch issue
    }
  }

  const ref = doc(db, 'app_config', 'access_control');
  try {
    await setDoc(ref, {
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
      ownerPublicKey,
      passcodeVersion: Math.min(1_000_000, passcodeVersion),
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ACCESS_DOC_PATH);
  }
}

// =========================================================================
// CONNECTED DEVICES TRACKING & OWNER-CONTROLLED PER-DEVICE BLOCKING
// =========================================================================

const DEVICE_META_IDB_NAME = 'boq_device_meta_v1';
const DEVICE_META_IDB_STORE = 'meta';
let inMemoryDeviceId = '';

function writeDeviceIdToIndexedDb(deviceId: string): void {
  if (typeof indexedDB === 'undefined') return;
  try {
    const req = indexedDB.open(DEVICE_META_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const dbInst = req.result;
      if (!dbInst.objectStoreNames.contains(DEVICE_META_IDB_STORE)) {
        dbInst.createObjectStore(DEVICE_META_IDB_STORE);
      }
    };
    req.onsuccess = () => {
      try {
        const dbInst = req.result;
        const tx = dbInst.transaction(DEVICE_META_IDB_STORE, 'readwrite');
        tx.objectStore(DEVICE_META_IDB_STORE).put(deviceId, DEVICE_ID_STORAGE_KEY);
      } catch {
        // ignore IDB write errors
      }
    };
  } catch {
    // ignore IDB errors
  }
}

export function persistLocalDeviceId(deviceId: string): void {
  if (!/^dev_[a-f0-9]{16}$/.test(deviceId)) return;
  inMemoryDeviceId = deviceId;
  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
  } catch {
    // ignore storage errors
  }
  writeDeviceIdToIndexedDb(deviceId);
}

export function getOrCreateLocalDeviceId(): string {
  if (inMemoryDeviceId && /^dev_[a-f0-9]{16}$/.test(inMemoryDeviceId)) {
    return inMemoryDeviceId;
  }
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^dev_[a-f0-9]{16}$/.test(existing)) {
      inMemoryDeviceId = existing;
      writeDeviceIdToIndexedDb(existing);
      return existing;
    }
    const fresh = `dev_${generateRandomHex(8)}`;
    persistLocalDeviceId(fresh);
    return fresh;
  } catch {
    const fresh = `dev_${generateRandomHex(8)}`;
    inMemoryDeviceId = fresh;
    return fresh;
  }
}

export function loadCachedDeviceBlocked(): boolean {
  try {
    return window.localStorage.getItem(DEVICE_BLOCKED_CACHE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveCachedDeviceBlocked(blocked: boolean): void {
  try {
    window.localStorage.setItem(DEVICE_BLOCKED_CACHE_KEY, blocked ? '1' : '0');
  } catch {
    // ignore storage errors
  }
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

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung';
  else if (/CriOS|Chrome/i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox/i.test(ua)) browser = 'Firefox';
  else if (/Safari/i.test(ua)) browser = 'Safari';

  return {
    deviceName: `${os} · ${browser}`.slice(0, 64),
    platform,
  };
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

export function getStoredDeviceIp(): string {
  try {
    const raw = (window.localStorage.getItem(DEVICE_LAST_IP_KEY) || '').trim();
    return IP_ADDRESS_REGEX.test(raw) ? raw : '';
  } catch {
    return '';
  }
}

function saveStoredDeviceIp(ip: string): void {
  const clean = ip.trim();
  if (!IP_ADDRESS_REGEX.test(clean)) return;
  try {
    window.localStorage.setItem(DEVICE_LAST_IP_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

let inMemoryPublicIp = '';
let inFlightIpPromise: Promise<string> | null = null;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('network_timeout')), timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function fetchIpFromEndpoint(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return '';
    const data = (await res.json()) as { ip?: unknown };
    const candidate = typeof data?.ip === 'string' ? data.ip.trim() : '';
    return IP_ADDRESS_REGEX.test(candidate) ? candidate : '';
  } catch {
    return '';
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function fetchPublicIpAddress(forceRefresh = false): Promise<string> {
  if (!forceRefresh && inMemoryPublicIp) return inMemoryPublicIp;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return getStoredDeviceIp();
  }
  if (!forceRefresh && inFlightIpPromise) {
    return inFlightIpPromise;
  }

  const runner = (async () => {
    const endpoints = [
      'https://api64.ipify.org?format=json',
      'https://api.ipify.org?format=json',
      'https://ipwho.is/',
    ];
    for (const url of endpoints) {
      const ip = await fetchIpFromEndpoint(url);
      if (ip) {
        inMemoryPublicIp = ip;
        saveStoredDeviceIp(ip);
        return ip;
      }
    }
    return getStoredDeviceIp();
  })();

  inFlightIpPromise = runner;
  try {
    return await runner;
  } finally {
    if (inFlightIpPromise === runner) {
      inFlightIpPromise = null;
    }
  }
}

function sanitizeIpForFirestore(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim().slice(0, 64);
  return IP_ADDRESS_REGEX.test(clean) ? clean : '';
}

export async function syncIpGreetingHint(
  displayName: string,
  knownIp?: string
): Promise<void> {
  const cleanName = sanitizeDeviceUserName(displayName);
  if (!cleanName) return;
  if (loadCachedDeviceBlocked()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  try {
    const resolvedIp =
      knownIp ||
      inMemoryPublicIp ||
      (await Promise.race([
        fetchPublicIpAddress(),
        new Promise<string>((resolve) => window.setTimeout(() => resolve(getStoredDeviceIp()), 1200)),
      ]));
    const safeIp = sanitizeIpForFirestore(resolvedIp || getStoredDeviceIp());
    if (!safeIp) return;

    const ipHintId = await deriveIpHintId(safeIp);
    await setDoc(doc(db, 'ip_hints', ipHintId), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient network errors for IP greeting hint
  }
}

export async function lookupIpGreetingHint(): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return '';
  try {
    const resolvedIp = await Promise.race([
      fetchPublicIpAddress(true),
      new Promise<string>((resolve) => window.setTimeout(() => resolve(getStoredDeviceIp()), 2200)),
    ]);
    const safeIp = sanitizeIpForFirestore(resolvedIp || getStoredDeviceIp());
    if (!safeIp) return '';

    const ipHintId = await deriveIpHintId(safeIp);
    const snap = await getDocFromServer(doc(db, 'ip_hints', ipHintId));
    if (snap.exists()) {
      const rawName = snap.data().displayName;
      if (typeof rawName === 'string') {
        return sanitizeDeviceUserName(rawName);
      }
    }
    return '';
  } catch {
    return '';
  }
}

let currentActiveProjectName = '';
let activeProjectSyncTimer: number | null = null;
let lastPublishedProjectName = '';

function sanitizeProjectNameForPresence(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 200);
}

export function setActiveProjectNameForPresence(projectName: string): void {
  const clean = sanitizeProjectNameForPresence(projectName);
  currentActiveProjectName = clean;
  if (typeof window === 'undefined') return;
  if (clean === lastPublishedProjectName) return;
  if (activeProjectSyncTimer !== null) {
    window.clearTimeout(activeProjectSyncTimer);
  }
  activeProjectSyncTimer = window.setTimeout(() => {
    activeProjectSyncTimer = null;
    if (loadCachedDeviceBlocked()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const deviceId = getOrCreateLocalDeviceId();
    const storedName = getStoredDeviceUserName();
    void updateDoc(doc(db, 'devices', deviceId), {
      activeProjectName: currentActiveProjectName,
      isOnline: document.visibilityState === 'visible',
      lastSeenAt: serverTimestamp(),
    })
      .then(() => {
        lastPublishedProjectName = currentActiveProjectName;
      })
      .catch(() => {});
    if (storedName) {
      void deriveUserAccountId(storedName)
        .then((accountId) =>
          updateDoc(doc(db, 'user_accounts', accountId), {
            activeProjectName: currentActiveProjectName,
            lastSeenAt: serverTimestamp(),
          })
        )
        .catch(() => {});
    }
  }, 1500);
}

async function resolveReusableDeviceIdForAccount(params: {
  accountId: string;
  currentDeviceId: string;
  deviceName: string;
  safeIp: string;
}): Promise<string> {
  if (!params.accountId || !/^usr_[a-f0-9]{24}$/.test(params.accountId)) {
    return params.currentDeviceId;
  }
  try {
    const accSnap = await getDocFromServer(doc(db, 'user_accounts', params.accountId)).catch(() =>
      getDoc(doc(db, 'user_accounts', params.accountId))
    );
    if (!accSnap.exists()) return params.currentDeviceId;
    const accData = accSnap.data();
    const candidateId = typeof accData.lastDeviceId === 'string' ? accData.lastDeviceId : '';
    if (!candidateId || !/^dev_[a-f0-9]{16}$/.test(candidateId) || candidateId === params.currentDeviceId) {
      return params.currentDeviceId;
    }
    const prevIp = sanitizeIpForFirestore(accData.lastIpAddress);
    const prevDevName = typeof accData.lastDeviceName === 'string' ? accData.lastDeviceName : '';
    const sameIp = Boolean(params.safeIp && prevIp && prevIp === params.safeIp);
    const sameDeviceProfile =
      prevDevName === params.deviceName ||
      (prevDevName.split('·')[0]?.trim() &&
        prevDevName.split('·')[0]?.trim() === params.deviceName.split('·')[0]?.trim());

    if (!sameIp || !sameDeviceProfile) {
      return params.currentDeviceId;
    }

    const candidateDevSnap = await getDoc(doc(db, 'devices', candidateId));
    if (!candidateDevSnap.exists() || candidateDevSnap.data().isBlocked === true) {
      return params.currentDeviceId;
    }

    // Adopt the existing device ID so repeated logins / Incognito / PWA tabs on the same device & IP never duplicate rows
    persistLocalDeviceId(candidateId);
    return candidateId;
  } catch {
    return params.currentDeviceId;
  }
}

async function syncUserAccountRecord(params: {
  displayName: string;
  deviceId: string;
  deviceName: string;
  safeIp: string;
  activityEvent?: 'login' | 'exit';
  passUpdate?: {
    salt: string;
    hash: string;
    encryptedPass: string;
    passwordChangedByUser: boolean;
  };
}): Promise<string> {
  const cleanName = sanitizeDeviceUserName(params.displayName);
  if (!cleanName) return '';
  const accountId = await deriveUserAccountId(cleanName);
  const accRef = doc(db, 'user_accounts', accountId);
  const projectLabel = currentActiveProjectName;

  try {
    const snap = await getDocFromServer(accRef).catch(() => getDoc(accRef));
    if (!snap.exists()) {
      await setDoc(accRef, {
        displayName: cleanName,
        passSalt: params.passUpdate ? params.passUpdate.salt : '',
        passHash: params.passUpdate ? params.passUpdate.hash : '',
        encryptedPass: params.passUpdate ? params.passUpdate.encryptedPass : '',
        passwordChangedByUser: false,
        isBlocked: false,
        lastDeviceId: params.deviceId,
        lastDeviceName: params.deviceName,
        lastIpAddress: params.safeIp,
        activeProjectName: projectLabel,
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
      if (params.passUpdate?.passwordChangedByUser) {
        await updateDoc(accRef, {
          passSalt: params.passUpdate.salt,
          passHash: params.passUpdate.hash,
          encryptedPass: params.passUpdate.encryptedPass,
          passwordChangedByUser: true,
          lastDeviceId: params.deviceId,
          lastDeviceName: params.deviceName,
          lastIpAddress: params.safeIp,
          activeProjectName: projectLabel,
          lastSeenAt: serverTimestamp(),
        });
      }
      return accountId;
    }

    const accData = snap.data();
    if (accData.isBlocked === true) {
      saveCachedDeviceBlocked(true);
      return accountId;
    }

    const existingIp = sanitizeIpForFirestore(accData.lastIpAddress);
    const activityPatch: Record<string, unknown> = {
      lastDeviceId: params.deviceId,
      lastDeviceName: params.deviceName,
      lastIpAddress: params.safeIp || existingIp,
      activeProjectName:
        projectLabel ||
        (typeof accData.activeProjectName === 'string' ? accData.activeProjectName : ''),
      lastSeenAt: serverTimestamp(),
    };
    if (params.activityEvent === 'login') {
      activityPatch.lastLoginAt = serverTimestamp();
    } else if (params.activityEvent === 'exit') {
      activityPatch.lastExitAt = serverTimestamp();
    }

    if (params.passUpdate?.passwordChangedByUser) {
      await updateDoc(accRef, {
        ...activityPatch,
        passSalt: params.passUpdate.salt,
        passHash: params.passUpdate.hash,
        encryptedPass: params.passUpdate.encryptedPass,
        passwordChangedByUser: true,
      });
    } else {
      await updateDoc(accRef, activityPatch);
    }
    return accountId;
  } catch {
    return accountId;
  }
}

export async function syncDeviceLoginIdentity(
  userNameInput: string,
  options?: { isOwnerSession?: boolean }
): Promise<void> {
  const cleanName = sanitizeDeviceUserName(userNameInput) || getStoredDeviceUserName();
  if (cleanName) {
    saveStoredDeviceUserName(cleanName);
  }
  if (loadCachedDeviceBlocked()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const ipPromise = fetchPublicIpAddress();
  const resolvedIp = await Promise.race([
    ipPromise,
    new Promise<string>((resolve) => window.setTimeout(() => resolve(getStoredDeviceIp()), 1200)),
  ]);
  const safeIp = sanitizeIpForFirestore(resolvedIp || getStoredDeviceIp());

  let deviceId = getOrCreateLocalDeviceId();
  const { deviceName, platform } = detectDeviceInfo();

  let accountId = '';
  if (cleanName) {
    accountId = await deriveUserAccountId(cleanName);
    deviceId = await resolveReusableDeviceIdForAccount({
      accountId,
      currentDeviceId: deviceId,
      deviceName,
      safeIp,
    });
  }

  const ref = doc(db, 'devices', deviceId);

  if (cleanName && !options?.isOwnerSession) {
    accountId = await syncUserAccountRecord({
      displayName: cleanName,
      deviceId,
      deviceName,
      safeIp,
      activityEvent: 'login',
    });
    void syncIpGreetingHint(cleanName, safeIp);
  }

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        deviceName,
        platform,
        customLabel: '',
        userName: cleanName,
        accountId,
        ipAddress: safeIp,
        isBlocked: false,
        isOnline: true,
        activeProjectName: currentActiveProjectName,
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    } else {
      const data = snap.data();
      if (data.isBlocked === true) {
        saveCachedDeviceBlocked(true);
        return;
      }
      const existingName =
        typeof data.userName === 'string' ? sanitizeDeviceUserName(data.userName) : '';
      const existingIp = sanitizeIpForFirestore(data.ipAddress);
      const existingAccId = typeof data.accountId === 'string' ? data.accountId : '';
      const existingProj =
        typeof data.activeProjectName === 'string' ? data.activeProjectName : '';
      await updateDoc(ref, {
        deviceName,
        platform,
        userName: cleanName || existingName,
        accountId: accountId || existingAccId,
        ipAddress: safeIp || existingIp,
        isOnline: true,
        activeProjectName: currentActiveProjectName || existingProj,
        lastSeenAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    }
    lastPublishedProjectName = currentActiveProjectName;
  } catch {
    // Offline or transient network issue — heartbeat will sync automatically once online
  }
}

export function registerAndWatchCurrentDevice(
  onBlockStatusChange: (isBlocked: boolean) => void
): () => void {
  const deviceId = getOrCreateLocalDeviceId();
  const { deviceName, platform } = detectDeviceInfo();
  const ref = doc(db, 'devices', deviceId);

  let disposed = false;
  let knownBlocked = loadCachedDeviceBlocked();
  let lastOnlineState: boolean | null = null;
  let unsubSnapshot: () => void = () => {};

  const attachSnapshot = (targetDeviceId: string) => {
    unsubSnapshot();
    unsubSnapshot = onSnapshot(
      doc(db, 'devices', targetDeviceId),
      (snap) => {
        if (!snap.exists()) {
          if (knownBlocked) {
            knownBlocked = false;
            saveCachedDeviceBlocked(false);
            onBlockStatusChange(false);
          }
          return;
        }
        const data = snap.data();
        const blockedNow = data.isBlocked === true;
        knownBlocked = blockedNow;
        saveCachedDeviceBlocked(blockedNow);
        if (
          data.passwordChangedByUser === true &&
          typeof data.devicePassSalt === 'string' &&
          data.devicePassSalt.length >= 16 &&
          typeof data.devicePassHash === 'string' &&
          data.devicePassHash.length >= 64
        ) {
          saveCachedDeviceCustomPass({
            devicePassSalt: data.devicePassSalt,
            devicePassHash: data.devicePassHash,
            passwordChangedByUser: true,
          });
        } else if (data.passwordChangedByUser === false) {
          clearCachedDeviceCustomPass();
        }
        onBlockStatusChange(blockedNow);
      },
      () => {
        // Offline — retain cached block state
      }
    );
  };

  attachSnapshot(deviceId);

  const sendPresence = async (onlineFlag: boolean, isStateTransition = false) => {
    if (disposed || knownBlocked) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const storedName = getStoredDeviceUserName();
      const resolvedIp = onlineFlag
        ? inMemoryPublicIp || (await fetchPublicIpAddress()) || getStoredDeviceIp()
        : inMemoryPublicIp || getStoredDeviceIp();
      const safeIp = sanitizeIpForFirestore(resolvedIp);

      let activeDevId = getOrCreateLocalDeviceId();
      const accountId = storedName ? await deriveUserAccountId(storedName) : '';

      if (accountId && onlineFlag) {
        const adoptedId = await resolveReusableDeviceIdForAccount({
          accountId,
          currentDeviceId: activeDevId,
          deviceName,
          safeIp,
        });
        if (adoptedId !== activeDevId) {
          activeDevId = adoptedId;
          attachSnapshot(activeDevId);
        }
      }

      if (accountId) {
        try {
          const accSnap = await getDocFromServer(doc(db, 'user_accounts', accountId));
          if (disposed) return;
          if (accSnap.exists() && accSnap.data().isBlocked === true) {
            knownBlocked = true;
            saveCachedDeviceBlocked(true);
            onBlockStatusChange(true);
            return;
          }
        } catch {
          // ignore
        }
      }

      const activeRef = activeDevId === deviceId ? ref : doc(db, 'devices', activeDevId);
      const snap = await getDoc(activeRef);
      if (disposed) return;

      const transitioningToOnline = onlineFlag && (lastOnlineState === null || lastOnlineState === false);
      const transitioningToOffline = !onlineFlag && (lastOnlineState === true || isStateTransition);
      lastOnlineState = onlineFlag;

      if (!snap.exists()) {
        if (!onlineFlag) return;
        await setDoc(activeRef, {
          deviceName,
          platform,
          customLabel: '',
          userName: storedName,
          accountId,
          ipAddress: safeIp,
          isBlocked: false,
          isOnline: true,
          activeProjectName: currentActiveProjectName,
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        });
      } else {
        const data = snap.data();
        if (data.isBlocked === true) {
          knownBlocked = true;
          saveCachedDeviceBlocked(true);
          onBlockStatusChange(true);
          return;
        }
        const existingName =
          typeof data.userName === 'string' ? sanitizeDeviceUserName(data.userName) : '';
        const existingIp = sanitizeIpForFirestore(data.ipAddress);
        const existingAccId = typeof data.accountId === 'string' ? data.accountId : '';
        const existingProj =
          typeof data.activeProjectName === 'string' ? data.activeProjectName : '';

        const updatePayload: Record<string, unknown> = {
          deviceName,
          platform,
          userName: storedName || existingName,
          accountId: accountId || existingAccId,
          ipAddress: safeIp || existingIp,
          isOnline: onlineFlag,
          activeProjectName: currentActiveProjectName || existingProj,
          lastSeenAt: serverTimestamp(),
        };
        if (transitioningToOnline || !data.lastLoginAt) {
          updatePayload.lastLoginAt = serverTimestamp();
        }
        if (transitioningToOffline) {
          updatePayload.lastExitAt = serverTimestamp();
        }
        await updateDoc(activeRef, updatePayload);
      }

      if (accountId && (transitioningToOnline || transitioningToOffline)) {
        const accPatch: Record<string, unknown> = {
          lastDeviceId: activeDevId,
          lastDeviceName: deviceName,
          lastIpAddress: safeIp,
          activeProjectName: currentActiveProjectName,
          lastSeenAt: serverTimestamp(),
        };
        if (transitioningToOnline) accPatch.lastLoginAt = serverTimestamp();
        if (transitioningToOffline) accPatch.lastExitAt = serverTimestamp();
        void updateDoc(doc(db, 'user_accounts', accountId), accPatch).catch(() => {});
      }
      lastPublishedProjectName = currentActiveProjectName;
    } catch {
      // Offline or blocked by security rules — safely ignore without crashing offline BOQ work
    }
  };

  void sendPresence(true, true);

  const heartbeatInterval = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void sendPresence(true, false);
    }
  }, 60_000);

  const handleVisibility = () => {
    const visible = document.visibilityState === 'visible';
    void sendPresence(visible, true);
  };

  const handlePageHide = () => {
    void sendPresence(false, true);
  };

  const handleOnline = () => {
    void sendPresence(true, true);
  };

  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('online', handleOnline);

  return () => {
    disposed = true;
    unsubSnapshot();
    window.clearInterval(heartbeatInterval);
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('online', handleOnline);
  };
}

function timestampToMs(ts: unknown): number {
  if (!ts || typeof ts !== 'object') return 0;
  const maybeTs = ts as Timestamp;
  if (typeof maybeTs.toMillis === 'function') return maybeTs.toMillis();
  return 0;
}

/**
 * Forces a fresh server read of this device's block status when reconnecting from offline.
 */
export async function fetchCurrentDeviceBlockedFromServer(): Promise<boolean | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  try {
    const deviceId = getOrCreateLocalDeviceId();
    const snap = await getDocFromServer(doc(db, 'devices', deviceId));
    const blockedNow = snap.exists() && snap.data().isBlocked === true;
    saveCachedDeviceBlocked(blockedNow);
    return blockedNow;
  } catch {
    return null;
  }
}

export function subscribeToConnectedDevices(
  onUpdate: (devices: DeviceSessionRecord[]) => void
): () => void {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    onUpdate([]);
    return () => {};
  }

  let disposed = false;
  let cachedPrivKey: string | null = null;
  void ensureOwnerVaultKeys()
    .then((pair) => {
      cachedPrivKey = pair.privateKeyJwk;
      void publishOwnerPublicKeyToAccessControl(pair.publicKeyJwk);
    })
    .catch(() => {
      // Ignore offline errors
    });

  // Filter matches Firestore rule `resource.data.platform in ['mobile', 'tablet', 'desktop']`
  const q = query(
    collection(db, 'devices'),
    where('platform', 'in', ['mobile', 'tablet', 'desktop'])
  );

  return onSnapshot(
    q,
    async (snapshot) => {
      if (!cachedPrivKey) {
        try {
          const vaultSnap = await getDoc(doc(db, 'owner_vault', 'keys'));
          if (vaultSnap.exists() && typeof vaultSnap.data().privateKeyJwk === 'string') {
            cachedPrivKey = vaultSnap.data().privateKeyJwk;
          }
        } catch {
          // ignore
        }
      }

      const now = Date.now();
      const list: DeviceSessionRecord[] = await Promise.all(
        snapshot.docs.map(async (d) => {
          const data = d.data();
          const lastSeenMs = timestampToMs(data.lastSeenAt);
          const createdMs = timestampToMs(data.createdAt);
          const lastLoginMs = timestampToMs(data.lastLoginAt) || createdMs;
          const lastExitMs = timestampToMs(data.lastExitAt);
          const isBlocked = data.isBlocked === true;
          const isOnline = data.isOnline === true;
          // Consider truly live if isOnline && heartbeat within last 3 minutes
          const isCurrentlyConnected =
            !isBlocked && isOnline && lastSeenMs > 0 && now - lastSeenMs < 180_000;

          const rawPlat = data.platform;
          const platform: 'mobile' | 'tablet' | 'desktop' =
            rawPlat === 'mobile' || rawPlat === 'tablet' || rawPlat === 'desktop'
              ? rawPlat
              : 'desktop';

          const cipher =
            typeof data.encryptedDevicePass === 'string' ? data.encryptedDevicePass : '';
          const decryptedDevicePass =
            cachedPrivKey && cipher ? await decryptPasscodeForOwner(cipher, cachedPrivKey) : null;

          return {
            id: d.id,
            deviceName: typeof data.deviceName === 'string' ? data.deviceName : 'جهاز غير معروف',
            platform,
            customLabel: typeof data.customLabel === 'string' ? data.customLabel : '',
            userName: typeof data.userName === 'string' ? data.userName : '',
            accountId: typeof data.accountId === 'string' ? data.accountId : '',
            ipAddress: typeof data.ipAddress === 'string' ? data.ipAddress : '',
            passwordChangedByUser: data.passwordChangedByUser === true,
            decryptedDevicePass,
            isBlocked,
            isOnline,
            activeProjectName:
              typeof data.activeProjectName === 'string' ? data.activeProjectName : '',
            createdMs,
            lastSeenMs,
            lastLoginMs,
            lastExitMs,
            isCurrentlyConnected,
          };
        })
      );

      list.sort((a, b) => {
        if (a.isCurrentlyConnected !== b.isCurrentlyConnected) {
          return a.isCurrentlyConnected ? -1 : 1;
        }
        return b.lastSeenMs - a.lastSeenMs;
      });
      if (!disposed) {
        onUpdate(list);
      }
    },
    () => {
      // Offline or transient network issue — silently retain last known list without spamming console
    }
  );
}

export function subscribeToUserAccounts(
  onUpdate: (accounts: UserAccountRecord[]) => void
): () => void {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    onUpdate([]);
    return () => {};
  }

  let disposed = false;
  let cachedPrivKey: string | null = null;
  void ensureOwnerVaultKeys()
    .then((pair) => {
      cachedPrivKey = pair.privateKeyJwk;
    })
    .catch(() => {
      // ignore offline
    });

  // Query filter matches Firestore rule `resource.data.isBlocked in [false, true]`
  const q = query(
    collection(db, 'user_accounts'),
    where('isBlocked', 'in', [false, true])
  );

  return onSnapshot(
    q,
    async (snapshot) => {
      if (!cachedPrivKey) {
        try {
          const vaultSnap = await getDoc(doc(db, 'owner_vault', 'keys'));
          if (vaultSnap.exists() && typeof vaultSnap.data().privateKeyJwk === 'string') {
            cachedPrivKey = vaultSnap.data().privateKeyJwk;
          }
        } catch {
          // ignore
        }
      }

      const list: UserAccountRecord[] = await Promise.all(
        snapshot.docs.map(async (d) => {
          const data = d.data();
          const cipher = typeof data.encryptedPass === 'string' ? data.encryptedPass : '';
          const decryptedPass =
            cachedPrivKey && cipher ? await decryptPasscodeForOwner(cipher, cachedPrivKey) : null;
          return {
            id: d.id,
            displayName: typeof data.displayName === 'string' ? data.displayName : '',
            passwordChangedByUser: data.passwordChangedByUser === true,
            decryptedPass,
            isBlocked: data.isBlocked === true,
            lastDeviceId: typeof data.lastDeviceId === 'string' ? data.lastDeviceId : '',
            lastDeviceName: typeof data.lastDeviceName === 'string' ? data.lastDeviceName : '',
            lastIpAddress: typeof data.lastIpAddress === 'string' ? data.lastIpAddress : '',
            activeProjectName:
              typeof data.activeProjectName === 'string' ? data.activeProjectName : '',
            createdMs: timestampToMs(data.createdAt),
            lastSeenMs: timestampToMs(data.lastSeenAt),
            lastLoginMs: timestampToMs(data.lastLoginAt) || timestampToMs(data.createdAt),
            lastExitMs: timestampToMs(data.lastExitAt),
          };
        })
      );

      list.sort((a, b) => b.lastSeenMs - a.lastSeenMs);
      if (!disposed) {
        onUpdate(list);
      }
    },
    () => {
      // ignore offline
    }
  );
}

export async function ownerUpdateDevicePasscode(params: {
  deviceId: string;
  newPasscode: string | null;
  accountId?: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  if (params.newPasscode === null) {
    try {
      await updateDoc(doc(db, 'devices', params.deviceId), {
        devicePassSalt: '',
        devicePassHash: '',
        encryptedDevicePass: '',
        passwordChangedByUser: false,
        lastSeenAt: serverTimestamp(),
      });
      if (params.accountId && /^usr_[a-f0-9]{24}$/.test(params.accountId)) {
        await updateDoc(doc(db, 'user_accounts', params.accountId), {
          passSalt: '',
          passHash: '',
          encryptedPass: '',
          passwordChangedByUser: false,
          lastSeenAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `devices/${params.deviceId}`);
    }
    return;
  }

  const cleanCode = normalizePasscode(params.newPasscode);
  if (cleanCode.length < 4) {
    throw new Error('كلمة السر يجب أن تكون 4 أحرف أو أرقام على الأقل.');
  }

  const { publicKeyJwk } = await ensureOwnerVaultKeys();
  const encryptedDevicePass = await encryptPasscodeForOwner(cleanCode, publicKeyJwk);
  const devicePassSalt = generateRandomHex(16);
  const devicePassHash = await hashPasscodePBKDF2(cleanCode, devicePassSalt);

  try {
    await updateDoc(doc(db, 'devices', params.deviceId), {
      devicePassSalt,
      devicePassHash,
      encryptedDevicePass,
      passwordChangedByUser: true,
      lastSeenAt: serverTimestamp(),
    });
    if (params.accountId && /^usr_[a-f0-9]{24}$/.test(params.accountId)) {
      await updateDoc(doc(db, 'user_accounts', params.accountId), {
        passSalt: devicePassSalt,
        passHash: devicePassHash,
        encryptedPass: encryptedDevicePass,
        passwordChangedByUser: true,
        lastSeenAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `devices/${params.deviceId}`);
  }
}

export async function setDeviceBlockedStatus(
  device: DeviceSessionRecord,
  nextBlocked: boolean
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  try {
    await updateDoc(doc(db, 'devices', device.id), {
      isBlocked: Boolean(nextBlocked),
      isOnline: nextBlocked ? false : device.isOnline,
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `devices/${device.id}`);
  }
}

export async function setUserAccountBlockedStatus(
  accountId: string,
  linkedDevices: DeviceSessionRecord[],
  nextBlocked: boolean
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'user_accounts', accountId), {
      isBlocked: Boolean(nextBlocked),
      lastSeenAt: serverTimestamp(),
    });
    for (const dev of linkedDevices) {
      batch.update(doc(db, 'devices', dev.id), {
        isBlocked: Boolean(nextBlocked),
        isOnline: nextBlocked ? false : dev.isOnline,
        lastSeenAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `user_accounts/${accountId}`);
  }
}

export async function renameDeviceLabel(deviceId: string, customLabel: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  try {
    await updateDoc(doc(db, 'devices', deviceId), {
      customLabel: customLabel.trim().slice(0, MAX_DEVICE_LABEL_LENGTH),
      lastSeenAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `devices/${deviceId}`);
  }
}

export async function deleteDeviceRecord(deviceId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  try {
    await deleteDoc(doc(db, 'devices', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `devices/${deviceId}`);
  }
}

// =========================================================================
// OWNER VAULT (RSA-OAEP) & ENGINEER INVITE LINKS MANAGEMENT
// =========================================================================

export function buildInviteUrl(linkToken: string): string {
  if (typeof window === 'undefined') return `?invite=${linkToken}`;
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}?invite=${linkToken}`;
}

export function getStoredInviteToken(): string | null {
  try {
    const val = window.localStorage.getItem(ACTIVE_INVITE_TOKEN_KEY);
    if (val && /^lnk_[a-f0-9]{24}$/.test(val)) return val;
    return null;
  } catch {
    return null;
  }
}

export function saveStoredInviteToken(linkToken: string | null): void {
  try {
    if (linkToken && /^lnk_[a-f0-9]{24}$/.test(linkToken)) {
      window.localStorage.setItem(ACTIVE_INVITE_TOKEN_KEY, linkToken);
    } else {
      window.localStorage.removeItem(ACTIVE_INVITE_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function captureInviteTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const paramToken = params.get('invite')?.trim() || '';
    if (paramToken && /^lnk_[a-f0-9]{24}$/.test(paramToken)) {
      saveStoredInviteToken(paramToken);
      params.delete('invite');
      const remaining = params.toString();
      const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      return paramToken;
    }
  } catch {
    // ignore URL errors
  }
  return getStoredInviteToken();
}

function loadCachedInvitePass(linkToken: string): CachedInvitePass | null {
  try {
    const raw = window.localStorage.getItem(INVITE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedInvitePass>;
    if (parsed.linkToken === linkToken && typeof parsed.verifySalt === 'string') {
      return {
        linkToken,
        active: parsed.active === true,
        revoked: parsed.revoked === true,
        isBlocked: parsed.isBlocked === true,
        expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : '',
        version: typeof parsed.version === 'number' ? parsed.version : 1,
        verifySalt: parsed.verifySalt,
        verifyHash: typeof parsed.verifyHash === 'string' ? parsed.verifyHash : '',
        ownerPublicKey: typeof parsed.ownerPublicKey === 'string' ? parsed.ownerPublicKey : '',
        boundDeviceId: typeof parsed.boundDeviceId === 'string' ? parsed.boundDeviceId : '',
        boundDeviceName: typeof parsed.boundDeviceName === 'string' ? parsed.boundDeviceName : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedInvitePass(pass: CachedInvitePass): void {
  try {
    window.localStorage.setItem(INVITE_CACHE_KEY, JSON.stringify(pass));
  } catch {
    // ignore storage errors
  }
}

async function publishOwnerPublicKeyToAccessControl(publicKeyJwk: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser || !publicKeyJwk) return;

  const ref = doc(db, 'app_config', 'access_control');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const base = loadCachedAccessState();
      await setDoc(ref, {
        isActive: base.isActive,
        pauseMessage: base.pauseMessage,
        ownerSignature: base.ownerSignature,
        passcodeEnabled: base.passcodeEnabled,
        passcodeSalt: base.passcodeSalt,
        passcodeHash: base.passcodeHash,
        ownerPasscodeSalt: base.ownerPasscodeSalt,
        ownerPasscodeHash: base.ownerPasscodeHash,
        ownerPublicKey: publicKeyJwk,
        passcodeVersion: base.passcodeVersion,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data().ownerPublicKey !== publicKeyJwk) {
      await updateDoc(ref, {
        ownerPublicKey: publicKeyJwk,
        updatedBy: currentUser.uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Ignore transient network hiccup
  }
}

async function ensureOwnerVaultKeys(): Promise<{ publicKeyJwk: string; privateKeyJwk: string }> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب ربط حساب Google للمالك.');
  }

  const ref = doc(db, 'owner_vault', 'keys');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      if (typeof data.publicKeyJwk === 'string' && typeof data.privateKeyJwk === 'string') {
        void publishOwnerPublicKeyToAccessControl(data.publicKeyJwk);
        return {
          publicKeyJwk: data.publicKeyJwk,
          privateKeyJwk: data.privateKeyJwk,
        };
      }
    }
  } catch {
    // fall through to generate if doc doesn't exist
  }

  const pair = await generateOwnerRsaKeyPair();
  try {
    await setDoc(ref, {
      publicKeyJwk: pair.publicKeyJwk,
      privateKeyJwk: pair.privateKeyJwk,
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
    void publishOwnerPublicKeyToAccessControl(pair.publicKeyJwk);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'owner_vault/keys');
  }
  return pair;
}

export function subscribeToOwnerAccessKeys(
  onUpdate: (keys: OwnerAccessKeyRecord[]) => void
): () => void {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, 'owner_access_keys'),
    where('createdBy', '==', currentUser.uid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: OwnerAccessKeyRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          label: typeof data.label === 'string' ? data.label : '',
          passLookupId: typeof data.passLookupId === 'string' ? data.passLookupId : '',
          linkToken: typeof data.linkToken === 'string' ? data.linkToken : '',
          active: data.active === true,
          expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : '',
          version: typeof data.version === 'number' ? data.version : 1,
        };
      });
      list.sort((a, b) => a.label.localeCompare(b.label, 'ar'));
      onUpdate(list);
    },
    () => {
      // Offline or transient network issue — silently retain last known list without spamming console
    }
  );
}

export function subscribeToOwnerInviteLinks(
  onUpdate: (links: Record<string, OwnerInviteLinkRecord>) => void
): () => void {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    onUpdate({});
    return () => {};
  }

  let disposed = false;
  let cachedPrivKey: string | null = null;
  void ensureOwnerVaultKeys()
    .then((pair) => {
      cachedPrivKey = pair.privateKeyJwk;
      void publishOwnerPublicKeyToAccessControl(pair.publicKeyJwk);
    })
    .catch(() => {
      // Ignore offline errors
    });

  const q = query(
    collection(db, 'invite_links'),
    where('createdBy', '==', currentUser.uid)
  );

  return onSnapshot(
    q,
    async (snapshot) => {
      if (!cachedPrivKey) {
        try {
          const snap = await getDoc(doc(db, 'owner_vault', 'keys'));
          if (snap.exists() && typeof snap.data().privateKeyJwk === 'string') {
            cachedPrivKey = snap.data().privateKeyJwk;
          }
        } catch {
          // ignore
        }
      }

      const entries = await Promise.all(
        snapshot.docs.map(async (d) => {
          const data = d.data();
          const cipher = typeof data.encryptedPasscode === 'string' ? data.encryptedPasscode : '';
          const decryptedPasscode =
            cachedPrivKey && cipher ? await decryptPasscodeForOwner(cipher, cachedPrivKey) : null;

          const record: OwnerInviteLinkRecord = {
            linkToken: d.id,
            active: data.active === true,
            revoked: data.revoked === true,
            isBlocked: data.isBlocked === true,
            expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : '',
            version: typeof data.version === 'number' ? data.version : 1,
            boundDeviceId: typeof data.boundDeviceId === 'string' ? data.boundDeviceId : '',
            boundDeviceName: typeof data.boundDeviceName === 'string' ? data.boundDeviceName : '',
            passwordChangedByUser: data.passwordChangedByUser === true,
            lastUsedMs: timestampToMs(data.lastUsedAt),
            createdMs: timestampToMs(data.createdAt),
            decryptedPasscode,
          };
          return [d.id, record] as const;
        })
      );

      if (!disposed) {
        onUpdate(Object.fromEntries(entries));
      }
    },
    () => {
      // Offline — retain cached list
    }
  );
}

export async function createPersonalAccessKey(params: {
  label: string;
  passcode: string;
  expiresAt: string;
  policyVersion: number;
}): Promise<{ linkToken: string; inviteUrl: string }> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error(
      'يتطلب إنشاء رابط للمهندس ربط حساب Google للمالك لمرة واحدة على هذا الجهاز.'
    );
  }

  const cleanLabel = params.label.trim().slice(0, MAX_KEY_LABEL_LENGTH);
  if (!cleanLabel) {
    throw new Error('أدخل اسم المهندس أو الموقع أولاً.');
  }

  const cleanCode = normalizePasscode(params.passcode);
  if (cleanCode.length < 4) {
    throw new Error('كلمة السر يجب أن تكون 4 أحرف أو أرقام على الأقل.');
  }

  const cleanExpiry = /^\d{4}-\d{2}-\d{2}$/.test(params.expiresAt.trim())
    ? params.expiresAt.trim()
    : '';

  const { publicKeyJwk } = await ensureOwnerVaultKeys();
  const encryptedPasscode = await encryptPasscodeForOwner(cleanCode, publicKeyJwk);
  const passLookupId = await derivePassLookupId(cleanCode);
  const verifySalt = generateRandomHex(16);
  const verifyHash = await hashPasscodePBKDF2(cleanCode, verifySalt);
  const keyId = `key_${generateRandomHex(8)}`;
  const linkToken = generateInviteToken();
  const version = Math.max(1, Math.min(1_000_000, Math.floor(params.policyVersion || 1)));

  const batch = writeBatch(db);
  const inviteRef = doc(db, 'invite_links', linkToken);
  const ownerKeyRef = doc(db, 'owner_access_keys', keyId);

  batch.set(inviteRef, {
    active: true,
    revoked: false,
    isBlocked: false,
    expiresAt: cleanExpiry,
    version,
    verifySalt,
    verifyHash,
    ownerPublicKey: publicKeyJwk,
    encryptedPasscode,
    boundDeviceId: '',
    boundDeviceName: '',
    passwordChangedByUser: false,
    createdBy: currentUser.uid,
    createdAt: serverTimestamp(),
    lastUsedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(ownerKeyRef, {
    label: cleanLabel,
    passLookupId,
    linkToken,
    active: true,
    expiresAt: cleanExpiry,
    version,
    createdBy: currentUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invite_links/${linkToken}`);
  }

  return { linkToken, inviteUrl: buildInviteUrl(linkToken) };
}

export async function togglePersonalAccessKey(
  key: OwnerAccessKeyRecord,
  nextActive: boolean
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'owner_access_keys', key.id), {
    active: Boolean(nextActive),
    updatedAt: serverTimestamp(),
  });

  if (key.linkToken) {
    batch.update(doc(db, 'invite_links', key.linkToken), {
      active: Boolean(nextActive),
      isBlocked: !nextActive,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(doc(db, 'access_passes', key.passLookupId), {
      active: Boolean(nextActive),
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `owner_access_keys/${key.id}`);
  }
}

export async function setEngineerAccountBlocked(params: {
  key: OwnerAccessKeyRecord;
  nextBlocked: boolean;
  boundDeviceId?: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  const { key, nextBlocked, boundDeviceId } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'owner_access_keys', key.id), {
    active: !nextBlocked,
    updatedAt: serverTimestamp(),
  });

  if (key.linkToken) {
    batch.update(doc(db, 'invite_links', key.linkToken), {
      isBlocked: Boolean(nextBlocked),
      active: !nextBlocked,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(doc(db, 'access_passes', key.passLookupId), {
      active: !nextBlocked,
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invite_links/${key.linkToken || key.id}`);
  }

  if (boundDeviceId && /^dev_[a-f0-9]{16}$/.test(boundDeviceId)) {
    try {
      await updateDoc(doc(db, 'devices', boundDeviceId), {
        isBlocked: Boolean(nextBlocked),
        isOnline: nextBlocked ? false : true,
        lastSeenAt: serverTimestamp(),
      });
    } catch {
      // Ignore if device record doesn't exist
    }
  }
}

export async function revokeEngineerInviteLink(params: {
  key: OwnerAccessKeyRecord;
  boundDeviceId?: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  const { key, boundDeviceId } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'owner_access_keys', key.id), {
    active: false,
    updatedAt: serverTimestamp(),
  });

  if (key.linkToken) {
    batch.update(doc(db, 'invite_links', key.linkToken), {
      revoked: true,
      active: false,
      isBlocked: true,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.update(doc(db, 'access_passes', key.passLookupId), {
      active: false,
      updatedBy: currentUser.uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invite_links/${key.linkToken || key.id}`);
  }

  if (boundDeviceId && /^dev_[a-f0-9]{16}$/.test(boundDeviceId)) {
    try {
      await updateDoc(doc(db, 'devices', boundDeviceId), {
        isBlocked: true,
        isOnline: false,
        lastSeenAt: serverTimestamp(),
      });
    } catch {
      // Ignore if device doc doesn't exist
    }
  }
}

export async function unbindInviteLinkDevice(linkToken: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  try {
    await updateDoc(doc(db, 'invite_links', linkToken), {
      boundDeviceId: '',
      boundDeviceName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invite_links/${linkToken}`);
  }
}

export async function ownerResetEngineerPassword(params: {
  key: OwnerAccessKeyRecord;
  newPasscode: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  const cleanCode = normalizePasscode(params.newPasscode);
  if (cleanCode.length < 4) {
    throw new Error('كلمة السر يجب أن تكون 4 أحرف أو أرقام على الأقل.');
  }

  const { publicKeyJwk } = await ensureOwnerVaultKeys();
  const encryptedPasscode = await encryptPasscodeForOwner(cleanCode, publicKeyJwk);
  const verifySalt = generateRandomHex(16);
  const verifyHash = await hashPasscodePBKDF2(cleanCode, verifySalt);
  const passLookupId = await derivePassLookupId(cleanCode);

  if (!params.key.linkToken) {
    throw new Error('هذا المفتاح قديم ولا يملك رابط دعوة — أنشئ رابط مهندس جديد.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'invite_links', params.key.linkToken), {
    verifySalt,
    verifyHash,
    encryptedPasscode,
    passwordChangedByUser: false,
    version: Math.min(1_000_000, Math.max(1, params.key.version + 1)),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'owner_access_keys', params.key.id), {
    passLookupId,
    version: Math.min(1_000_000, Math.max(1, params.key.version + 1)),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invite_links/${params.key.linkToken}`);
  }
}

export async function deletePersonalAccessKey(key: OwnerAccessKeyRecord): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }

  const batch = writeBatch(db);
  if (key.linkToken) {
    batch.delete(doc(db, 'invite_links', key.linkToken));
  } else {
    batch.delete(doc(db, 'access_passes', key.passLookupId));
  }
  batch.delete(doc(db, 'owner_access_keys', key.id));

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `owner_access_keys/${key.id}`);
  }
}

// =========================================================================
// INVITE LINK VERIFICATION, REAL-TIME REVOCATION & SELF-SERVICE PASSWORD
// =========================================================================

function evaluateInviteGateStatus(
  data: {
    active: boolean;
    revoked: boolean;
    isBlocked: boolean;
    expiresAt: string;
    boundDeviceId: string;
  },
  thisDeviceId: string
): InviteLinkGateStatus {
  if (data.revoked) return 'revoked';
  if (data.isBlocked) return 'blocked';
  if (!data.active) return 'paused';
  if (isDateExpired(data.expiresAt)) return 'expired';
  if (data.boundDeviceId && data.boundDeviceId !== thisDeviceId) return 'wrong_device';
  return 'ready';
}

export function subscribeToActiveInviteLink(
  linkToken: string,
  onUpdate: (info: InviteLinkGateInfo) => void
): () => void {
  const thisDeviceId = getOrCreateLocalDeviceId();
  const ref = doc(db, 'invite_links', linkToken);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate({ linkToken, status: 'not_found' });
        return;
      }
      const data = snap.data();
      const parsed: CachedInvitePass = {
        linkToken,
        active: data.active === true,
        revoked: data.revoked === true,
        isBlocked: data.isBlocked === true,
        expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : '',
        version: typeof data.version === 'number' ? data.version : 1,
        verifySalt: typeof data.verifySalt === 'string' ? data.verifySalt : '',
        verifyHash: typeof data.verifyHash === 'string' ? data.verifyHash : '',
        ownerPublicKey: typeof data.ownerPublicKey === 'string' ? data.ownerPublicKey : '',
        boundDeviceId: typeof data.boundDeviceId === 'string' ? data.boundDeviceId : '',
        boundDeviceName: typeof data.boundDeviceName === 'string' ? data.boundDeviceName : '',
      };
      saveCachedInvitePass(parsed);
      onUpdate({
        linkToken,
        status: evaluateInviteGateStatus(parsed, thisDeviceId),
        version: parsed.version,
        expiresAt: parsed.expiresAt,
        boundDeviceName: parsed.boundDeviceName,
      });
    },
    () => {
      const cached = loadCachedInvitePass(linkToken);
      if (cached) {
        onUpdate({
          linkToken,
          status: evaluateInviteGateStatus(cached, thisDeviceId),
          version: cached.version,
          expiresAt: cached.expiresAt,
          boundDeviceName: cached.boundDeviceName,
        });
      }
    }
  );
}

export async function fetchActiveInviteLinkFromServer(
  linkToken: string
): Promise<InviteLinkGateInfo | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  const thisDeviceId = getOrCreateLocalDeviceId();
  try {
    const snap = await getDocFromServer(doc(db, 'invite_links', linkToken));
    if (!snap.exists()) {
      return { linkToken, status: 'not_found' };
    }
    const data = snap.data();
    const parsed: CachedInvitePass = {
      linkToken,
      active: data.active === true,
      revoked: data.revoked === true,
      isBlocked: data.isBlocked === true,
      expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : '',
      version: typeof data.version === 'number' ? data.version : 1,
      verifySalt: typeof data.verifySalt === 'string' ? data.verifySalt : '',
      verifyHash: typeof data.verifyHash === 'string' ? data.verifyHash : '',
      ownerPublicKey: typeof data.ownerPublicKey === 'string' ? data.ownerPublicKey : '',
      boundDeviceId: typeof data.boundDeviceId === 'string' ? data.boundDeviceId : '',
      boundDeviceName: typeof data.boundDeviceName === 'string' ? data.boundDeviceName : '',
    };
    saveCachedInvitePass(parsed);
    return {
      linkToken,
      status: evaluateInviteGateStatus(parsed, thisDeviceId),
      version: parsed.version,
      expiresAt: parsed.expiresAt,
      boundDeviceName: parsed.boundDeviceName,
    };
  } catch {
    return null;
  }
}

export async function verifyInviteLinkPasscode(
  inputCode: string,
  linkToken: string,
  ownerAccessState: AppAccessState
): Promise<PasscodeVerificationResult> {
  const clean = normalizePasscode(inputCode);
  if (!clean) {
    return { ok: false, error: 'يُرجى إدخال كلمة السر الخاصة بحسابك.' };
  }

  // Allow owner passcode override even when testing on a device that opened an invite link
  const isOwnerMatch = await verifyOwnerPasscode(clean, ownerAccessState);
  if (isOwnerMatch) {
    return {
      ok: true,
      mode: 'owner',
      version: ownerAccessState.passcodeVersion,
    };
  }

  const thisDeviceId = getOrCreateLocalDeviceId();
  const { deviceName } = detectDeviceInfo();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

  let inviteData: CachedInvitePass | null = null;

  if (isOnline) {
    try {
      const snap = await withTimeout(getDocFromServer(doc(db, 'invite_links', linkToken)), 2500);
      if (!snap.exists()) {
        return { ok: false, error: 'هذا الرابط غير صالح أو تم حذفه نهائياً.' };
      }
      const data = snap.data();
      inviteData = {
        linkToken,
        active: data.active === true,
        revoked: data.revoked === true,
        isBlocked: data.isBlocked === true,
        expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : '',
        version: typeof data.version === 'number' ? data.version : 1,
        verifySalt: typeof data.verifySalt === 'string' ? data.verifySalt : '',
        verifyHash: typeof data.verifyHash === 'string' ? data.verifyHash : '',
        ownerPublicKey: typeof data.ownerPublicKey === 'string' ? data.ownerPublicKey : '',
        boundDeviceId: typeof data.boundDeviceId === 'string' ? data.boundDeviceId : '',
        boundDeviceName: typeof data.boundDeviceName === 'string' ? data.boundDeviceName : '',
      };
      saveCachedInvitePass(inviteData);
    } catch {
      inviteData = loadCachedInvitePass(linkToken);
    }
  } else {
    inviteData = loadCachedInvitePass(linkToken);
  }

  if (!inviteData) {
    return {
      ok: false,
      error: 'يتطلب الدخول الأول عبر رابط الدعوة اتصالاً بالإنترنت للتحقق من الرابط.',
    };
  }

  const gateStatus = evaluateInviteGateStatus(inviteData, thisDeviceId);
  if (gateStatus === 'revoked') {
    return { ok: false, error: 'هذا الرابط ملغى وموقوف نهائياً من قِبل المالك.' };
  }
  if (gateStatus === 'blocked') {
    return { ok: false, error: 'تم حظر هذا الحساب من الدخول من قِبل المالك.' };
  }
  if (gateStatus === 'paused') {
    return { ok: false, error: 'تم إيقاف هذا الحساب مؤقتاً من قِبل المالك.' };
  }
  if (gateStatus === 'expired') {
    return { ok: false, error: `انتهت صلاحية هذا الرابط بتاريخ ${inviteData.expiresAt}.` };
  }
  if (gateStatus === 'wrong_device') {
    return {
      ok: false,
      error: 'هذا الحساب والرابط مرتبطان بجهاز آخر بالفعل ولا يمكن استخدامهما من هذا الجهاز.',
    };
  }

  const matches = await verifyPasscodePBKDF2(clean, inviteData.verifySalt, inviteData.verifyHash);
  if (!matches) {
    return { ok: false, error: 'كلمة السر غير صحيحة لهذا الحساب.' };
  }

  // Bind device & update lastUsedAt on server if online
  if (isOnline) {
    try {
      await updateDoc(doc(db, 'invite_links', linkToken), {
        boundDeviceId: thisDeviceId,
        boundDeviceName: deviceName,
        lastUsedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      saveCachedInvitePass({
        ...inviteData,
        boundDeviceId: thisDeviceId,
        boundDeviceName: deviceName,
      });
    } catch {
      // Ignore transient network hiccup; offline cache remains valid
    }
  }

  return {
    ok: true,
    mode: 'invite',
    linkToken,
    version: inviteData.version,
  };
}

export async function changeOwnInvitePassword(params: {
  linkToken: string;
  currentPasscode: string;
  newPasscode: string;
}): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('يتطلب تغيير كلمة السر اتصالاً بالإنترنت لتحديث حسابك وحفظها.');
  }

  const cleanCurrent = normalizePasscode(params.currentPasscode);
  const cleanNew = normalizePasscode(params.newPasscode);

  if (!cleanCurrent) {
    throw new Error('أدخل كلمة السر الحالية أولاً.');
  }
  if (cleanNew.length < 4) {
    throw new Error('يجب أن تتكون كلمة السر الجديدة من 4 أحرف أو أرقام على الأقل.');
  }

  const thisDeviceId = getOrCreateLocalDeviceId();
  const ref = doc(db, 'invite_links', params.linkToken);
  const snap = await getDocFromServer(ref);
  if (!snap.exists()) {
    throw new Error('الرابط غير موجود أو تم إلغاؤه.');
  }

  const data = snap.data();
  const active = data.active === true;
  const revoked = data.revoked === true;
  const isBlocked = data.isBlocked === true;
  const expiresAt = typeof data.expiresAt === 'string' ? data.expiresAt : '';
  const boundDeviceId = typeof data.boundDeviceId === 'string' ? data.boundDeviceId : '';
  const verifySalt = typeof data.verifySalt === 'string' ? data.verifySalt : '';
  const verifyHash = typeof data.verifyHash === 'string' ? data.verifyHash : '';
  const ownerPublicKey = typeof data.ownerPublicKey === 'string' ? data.ownerPublicKey : '';

  if (revoked || isBlocked || !active || isDateExpired(expiresAt)) {
    throw new Error('هذا الحساب موقوف أو محظور ولا يمكن تعديل كلمة سره.');
  }
  if (boundDeviceId && boundDeviceId !== thisDeviceId) {
    throw new Error('هذا الحساب مرتبط بجهاز آخر.');
  }

  const validCurrent = await verifyPasscodePBKDF2(cleanCurrent, verifySalt, verifyHash);
  if (!validCurrent) {
    throw new Error('كلمة السر الحالية غير صحيحة.');
  }

  if (!ownerPublicKey) {
    throw new Error('تعذر تشفير كلمة السر الجديدة — تواصل مع المالك.');
  }

  const newSalt = generateRandomHex(16);
  const newHash = await hashPasscodePBKDF2(cleanNew, newSalt);
  const encryptedPasscode = await encryptPasscodeForOwner(cleanNew, ownerPublicKey);

  try {
    if (!boundDeviceId) {
      const { deviceName } = detectDeviceInfo();
      await updateDoc(ref, {
        boundDeviceId: thisDeviceId,
        boundDeviceName: deviceName,
        lastUsedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await updateDoc(ref, {
      verifySalt: newSalt,
      verifyHash: newHash,
      encryptedPasscode,
      passwordChangedByUser: true,
      lastUsedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invite_links/${params.linkToken}`);
  }

  const cached = loadCachedInvitePass(params.linkToken);
  if (cached) {
    saveCachedInvitePass({
      ...cached,
      verifySalt: newSalt,
      verifyHash: newHash,
    });
  }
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
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('يتطلب تغيير كلمة السر اتصالاً بالإنترنت لتحديث حسابك ومزامنته مع المالك.');
    }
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

    if (params.sessionMode === 'invite' && params.linkToken) {
      await changeOwnInvitePassword({
        linkToken: params.linkToken,
        currentPasscode: cleanCurrent,
        newPasscode: cleanNew,
      });
    } else {
      const deviceId = getOrCreateLocalDeviceId();
      const { deviceName, platform } = detectDeviceInfo();
      const deviceRef = doc(db, 'devices', deviceId);

      const [deviceSnap, freshAccess] = await Promise.all([
        getDocFromServer(deviceRef).catch(() => null),
        fetchAccessControlFromServer().catch(() => null),
      ]);

      const activeAccess = freshAccess || params.accessState;

      if (deviceSnap && deviceSnap.exists()) {
        const dData = deviceSnap.data();
        if (dData.isBlocked === true) {
          saveCachedDeviceBlocked(true);
          throw new Error('هذا الجهاز محظور من قِبل المالك.');
        }
        if (
          dData.passwordChangedByUser === true &&
          typeof dData.devicePassSalt === 'string' &&
          dData.devicePassSalt &&
          typeof dData.devicePassHash === 'string' &&
          dData.devicePassHash
        ) {
          const validCustom = await verifyPasscodePBKDF2(
            cleanCurrent,
            dData.devicePassSalt,
            dData.devicePassHash
          );
          if (!validCustom) {
            throw new Error('كلمة السر الحالية غير صحيحة.');
          }
        } else {
          const check = await verifyAccessPasscode(cleanCurrent, activeAccess);
          if (!check.ok || check.mode === 'owner') {
            throw new Error('كلمة السر الحالية غير صحيحة.');
          }
        }
      } else {
        const check = await verifyAccessPasscode(cleanCurrent, activeAccess);
        if (!check.ok || check.mode === 'owner') {
          throw new Error('كلمة السر الحالية غير صحيحة.');
        }
      }

      const ownerPubKey = activeAccess.ownerPublicKey || params.accessState.ownerPublicKey || '';
      if (!ownerPubKey) {
        throw new Error('تعذر تشفير كلمة السر للمالك — تواصل مع المالك لفتح لوحة التحكم وتفعيل المزامنة.');
      }

      const newSalt = generateRandomHex(16);
      const newHash = await hashPasscodePBKDF2(cleanNew, newSalt);
      const encryptedDevicePass = await encryptPasscodeForOwner(cleanNew, ownerPubKey);
      const resolvedIp = sanitizeIpForFirestore(
        (await fetchPublicIpAddress(true)) || getStoredDeviceIp()
      );
      const accountId = await syncUserAccountRecord({
        displayName: cleanName,
        deviceId,
        deviceName,
        safeIp: resolvedIp,
        passUpdate: {
          salt: newSalt,
          hash: newHash,
          encryptedPass: encryptedDevicePass,
          passwordChangedByUser: true,
        },
      });

      try {
        if (deviceSnap && deviceSnap.exists()) {
          await updateDoc(deviceRef, {
            deviceName,
            platform,
            userName: cleanName,
            accountId,
            ipAddress: resolvedIp,
            devicePassSalt: newSalt,
            devicePassHash: newHash,
            encryptedDevicePass,
            passwordChangedByUser: true,
            isOnline: true,
            lastSeenAt: serverTimestamp(),
          });
        } else {
          await setDoc(deviceRef, {
            deviceName,
            platform,
            customLabel: '',
            userName: cleanName,
            accountId,
            ipAddress: resolvedIp,
            devicePassSalt: newSalt,
            devicePassHash: newHash,
            encryptedDevicePass,
            passwordChangedByUser: false,
            isBlocked: false,
            isOnline: true,
            createdAt: serverTimestamp(),
            lastSeenAt: serverTimestamp(),
          });
          await updateDoc(deviceRef, {
            passwordChangedByUser: true,
            lastSeenAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `devices/${deviceId}`);
      }

      saveCachedDeviceCustomPass({
        devicePassSalt: newSalt,
        devicePassHash: newHash,
        passwordChangedByUser: true,
      });
    }
  }

  let savedName = getStoredDeviceUserName();
  if (cleanName) {
    savedName = saveStoredDeviceUserName(cleanName);
    await syncDeviceLoginIdentity(savedName, {
      isOwnerSession: params.sessionMode === 'owner',
    });
  }

  return { savedName, passwordUpdated: wantsPasswordChange };
}

// =========================================================================
// ONLINE + OFFLINE PASSCODE GATE VERIFICATION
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
  userNameInput?: string
): Promise<PasscodeVerificationResult> {
  const clean = normalizePasscode(inputCode);
  if (!clean) {
    return { ok: false, error: 'يُرجى إدخال كلمة السر أو رمز الدخول.' };
  }

  // 0. Check Owner Secret Passcode FIRST (grants full Owner Control Panel automatically, online & offline)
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

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const candidateName = sanitizeDeviceUserName(userNameInput || '') || getStoredDeviceUserName();

  // 0.25 Cross-Device Account Verification (/user_accounts/{accountId})
  // Allows signing in on a second device (e.g. laptop after mobile, or incognito) with name + personal password
  if (isOnline && candidateName) {
    try {
      const accountId = await deriveUserAccountId(candidateName);
      const accSnap = await withTimeout(
        getDocFromServer(doc(db, 'user_accounts', accountId)),
        2500
      );
      if (accSnap.exists()) {
        const accData = accSnap.data();
        const canonicalName =
          typeof accData.displayName === 'string' && accData.displayName.trim()
            ? accData.displayName.trim()
            : candidateName;
        if (accData.isBlocked === true) {
          saveCachedDeviceBlocked(true);
          return {
            ok: false,
            error: 'تم حظر هذا الحساب من الدخول من قِبل المالك.',
          };
        }
        if (
          accData.passwordChangedByUser === true &&
          typeof accData.passSalt === 'string' &&
          accData.passSalt.length >= 16 &&
          typeof accData.passHash === 'string' &&
          accData.passHash.length >= 64
        ) {
          const matchesAccount = await verifyPasscodePBKDF2(
            clean,
            accData.passSalt,
            accData.passHash
          );
          if (matchesAccount) {
            saveCachedDeviceCustomPass({
              devicePassSalt: accData.passSalt,
              devicePassHash: accData.passHash,
              passwordChangedByUser: true,
            });
            saveStoredDeviceUserName(canonicalName);
            return {
              ok: true,
              mode: 'global',
              version: accessState.passcodeVersion,
              userName: canonicalName,
            };
          }
          return {
            ok: false,
            error: 'كلمة السر الخاصة بهذا الحساب غير صحيحة.',
          };
        }
      }
    } catch {
      // Transient network error — fall through to local / global checks
    }
  }

  // 0.5 Check Device-Specific Custom Password (if user changed password from inside profile)
  const thisDeviceId = getOrCreateLocalDeviceId();
  let customDevicePass: CachedDeviceCustomPass | null = null;

  if (isOnline) {
    try {
      const devSnap = await withTimeout(
        getDocFromServer(doc(db, 'devices', thisDeviceId)),
        2500
      );
      if (devSnap.exists()) {
        const dData = devSnap.data();
        if (
          dData.passwordChangedByUser === true &&
          typeof dData.devicePassSalt === 'string' &&
          dData.devicePassSalt.length >= 16 &&
          typeof dData.devicePassHash === 'string' &&
          dData.devicePassHash.length >= 64
        ) {
          customDevicePass = {
            devicePassSalt: dData.devicePassSalt,
            devicePassHash: dData.devicePassHash,
            passwordChangedByUser: true,
          };
          saveCachedDeviceCustomPass(customDevicePass);
        } else if (dData.passwordChangedByUser === false) {
          clearCachedDeviceCustomPass();
        } else {
          customDevicePass = loadCachedDeviceCustomPass();
        }
      } else {
        customDevicePass = loadCachedDeviceCustomPass();
      }
    } catch {
      customDevicePass = loadCachedDeviceCustomPass();
    }
  } else {
    customDevicePass = loadCachedDeviceCustomPass();
  }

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

  // 1. Check Global Master User Passcode (works 100% online & offline via cached PBKDF2 hash)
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

  // 2. Check Personal Access Key (Online lookup first, then Offline cached hash fallback)
  const passLookupId = await derivePassLookupId(clean);

  if (isOnline) {
    try {
      const snap = await getDoc(doc(db, 'access_passes', passLookupId));
      if (snap.exists()) {
        const data = snap.data();
        const active = data.active === true;
        const expiresAt = typeof data.expiresAt === 'string' ? data.expiresAt : '';
        const verifySalt = typeof data.verifySalt === 'string' ? data.verifySalt : '';
        const verifyHash = typeof data.verifyHash === 'string' ? data.verifyHash : '';
        const version = typeof data.version === 'number' ? data.version : 1;

        if (!active) {
          clearCachedPersonalPass();
          return {
            ok: false,
            error: 'تم إيقاف رمز الدخول الخاص بك من قِبل المالك.',
          };
        }
        if (isDateExpired(expiresAt)) {
          clearCachedPersonalPass();
          return {
            ok: false,
            error: `انتهت صلاحية رمز الدخول بتاريخ ${expiresAt}.`,
          };
        }

        const verified = await verifyPasscodePBKDF2(clean, verifySalt, verifyHash);
        if (verified) {
          saveCachedPersonalPass({
            passLookupId,
            verifySalt,
            verifyHash,
            active: true,
            expiresAt,
            version,
          });
          return {
            ok: true,
            mode: 'personal',
            passLookupId,
            version,
          };
        }
      }
    } catch {
      // Network hiccup — fall through to offline cached personal pass verification
    }
  }

  // Offline verification using this device's previously synced salted PBKDF2 personal pass
  const cachedPass = loadCachedPersonalPass();
  if (cachedPass && cachedPass.passLookupId === passLookupId) {
    if (!cachedPass.active) {
      return { ok: false, error: 'تم إيقاف رمز الدخول الخاص بك من قِبل المالك.' };
    }
    if (isDateExpired(cachedPass.expiresAt)) {
      return {
        ok: false,
        error: `انتهت صلاحية رمز الدخول بتاريخ ${cachedPass.expiresAt}.`,
      };
    }
    const verifiedOffline = await verifyPasscodePBKDF2(
      clean,
      cachedPass.verifySalt,
      cachedPass.verifyHash
    );
    if (verifiedOffline) {
      return {
        ok: true,
        mode: 'personal',
        passLookupId,
        version: cachedPass.version,
      };
    }
  }

  if (!isOnline && !accessState.passcodeHash && !cachedPass) {
    return {
      ok: false,
      error: 'يتطلب التحقق من رمز الدخول الشخصي اتصالاً بالإنترنت في المرة الأولى فقط.',
    };
  }

  return {
    ok: false,
    error: 'كلمة السر أو رمز الدخول غير صحيح.',
  };
}

/**
 * Forces a fresh server verification of an unlocked personal pass when reconnecting from offline.
 */
export async function fetchPersonalPassStatusFromServer(
  passLookupId: string
): Promise<{ revoked: boolean; reason?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { revoked: false };
  }
  try {
    const snap = await getDocFromServer(doc(db, 'access_passes', passLookupId));
    if (!snap.exists()) {
      clearCachedPersonalPass();
      return { revoked: true, reason: 'تم إلغاء رمز الدخول الخاص بك من قِبل الإدارة — أدخل كلمة السر.' };
    }
    const data = snap.data();
    const active = data.active === true;
    const expiresAt = typeof data.expiresAt === 'string' ? data.expiresAt : '';
    if (!active) {
      clearCachedPersonalPass();
      return { revoked: true, reason: 'تم إيقاف رمز الدخول الخاص بك من قِبل الإدارة — أدخل كلمة السر.' };
    }
    if (isDateExpired(expiresAt)) {
      clearCachedPersonalPass();
      return { revoked: true, reason: `انتهت صلاحية رمز الدخول بتاريخ ${expiresAt}.` };
    }
    return { revoked: false };
  } catch {
    return { revoked: false };
  }
}

export function subscribeToPersonalPassStatus(
  passLookupId: string,
  onRevoked: (reason: string) => void
): () => void {
  const ref = doc(db, 'access_passes', passLookupId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        clearCachedPersonalPass();
        onRevoked('تم إلغاء رمز الدخول الخاص بك من قِبل الإدارة — أدخل كلمة السر.');
        return;
      }
      const data = snap.data();
      const active = data.active === true;
      const expiresAt = typeof data.expiresAt === 'string' ? data.expiresAt : '';
      if (!active) {
        clearCachedPersonalPass();
        onRevoked('تم إيقاف رمز الدخول الخاص بك من قِبل الإدارة — أدخل كلمة السر.');
        return;
      }
      if (isDateExpired(expiresAt)) {
        clearCachedPersonalPass();
        onRevoked(`انتهت صلاحية رمز الدخول بتاريخ ${expiresAt}.`);
      }
    },
    () => {
      // Ignore offline errors — stay offline-friendly while unlocked
    }
  );
}

// =========================================================================
// SILENT OFFLINE-TO-OWNER WORKSPACE BACKUP SYNC & OWNER QUERIES
// =========================================================================

let verifiedSyncReadyKey = '';

export async function ensureCurrentDeviceReadyForSync(): Promise<
  | { ready: false }
  | {
      ready: true;
      deviceId: string;
      deviceName: string;
      userName: string;
      accountId: string;
      ipAddress: string;
    }
> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ready: false };
  }
  if (loadCachedDeviceBlocked()) {
    return { ready: false };
  }

  try {
    let deviceId = getOrCreateLocalDeviceId();
    const { deviceName, platform } = detectDeviceInfo();
    const storedName = getStoredDeviceUserName();
    const cachedIp = sanitizeIpForFirestore(inMemoryPublicIp || getStoredDeviceIp());

    // Fast path: if this device+user already confirmed server registration in this session, don't delay sync
    const fastKey = `${deviceId}::${storedName}`;
    if (verifiedSyncReadyKey === fastKey) {
      const fastAccountId = storedName ? await deriveUserAccountId(storedName) : '';
      if (!cachedIp) {
        void fetchPublicIpAddress();
      }
      return {
        ready: true,
        deviceId,
        deviceName,
        userName: storedName,
        accountId: fastAccountId,
        ipAddress: cachedIp,
      };
    }

    const resolvedIp =
      cachedIp ||
      (await Promise.race([
        fetchPublicIpAddress(),
        new Promise<string>((resolve) => window.setTimeout(() => resolve(''), 350)),
      ]));
    const safeIp = sanitizeIpForFirestore(resolvedIp || getStoredDeviceIp());
    if (!safeIp) {
      void fetchPublicIpAddress();
    }

    let accountId = '';
    if (storedName) {
      const derivedAcc = await deriveUserAccountId(storedName);
      deviceId = await withTimeout(
        resolveReusableDeviceIdForAccount({
          accountId: derivedAcc,
          currentDeviceId: deviceId,
          deviceName,
          safeIp,
        }),
        2000
      ).catch(() => deviceId);
      accountId = await withTimeout(
        syncUserAccountRecord({
          displayName: storedName,
          deviceId,
          deviceName,
          safeIp,
        }),
        2500
      ).catch(() => derivedAcc);
      if (loadCachedDeviceBlocked()) {
        return { ready: false };
      }
      void syncIpGreetingHint(storedName, safeIp);
    }

    const devRef = doc(db, 'devices', deviceId);
    const snap = await withTimeout(getDoc(devRef), 2500);
    if (!snap.exists()) {
      await withTimeout(
        setDoc(devRef, {
          deviceName,
          platform,
          customLabel: '',
          userName: storedName,
          accountId,
          ipAddress: safeIp,
          isBlocked: false,
          isOnline: true,
          activeProjectName: currentActiveProjectName,
          createdAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        }),
        3000
      );
      verifiedSyncReadyKey = `${deviceId}::${storedName}`;
      return {
        ready: true,
        deviceId,
        deviceName,
        userName: storedName,
        accountId,
        ipAddress: safeIp,
      };
    }

    const data = snap.data();
    if (data.isBlocked === true) {
      saveCachedDeviceBlocked(true);
      return { ready: false };
    }

    const existingName =
      typeof data.userName === 'string' ? sanitizeDeviceUserName(data.userName) : '';
    const existingIp = sanitizeIpForFirestore(data.ipAddress);
    const existingAccId = typeof data.accountId === 'string' ? data.accountId : '';
    const effectiveName = storedName || existingName;
    const effectiveAccId = accountId || existingAccId;
    const effectiveIp = safeIp || existingIp;

    if (
      (storedName && storedName !== existingName) ||
      (accountId && accountId !== existingAccId) ||
      (safeIp && safeIp !== existingIp)
    ) {
      void updateDoc(devRef, {
        deviceName,
        platform,
        userName: effectiveName,
        accountId: effectiveAccId,
        ipAddress: effectiveIp,
        isOnline: true,
        lastSeenAt: serverTimestamp(),
      }).catch(() => {});
    }

    verifiedSyncReadyKey = `${deviceId}::${storedName}`;
    return {
      ready: true,
      deviceId,
      deviceName,
      userName: effectiveName,
      accountId: effectiveAccId,
      ipAddress: effectiveIp,
    };
  } catch {
    return { ready: false };
  }
}

export function subscribeToSyncedProjectsForOwner(
  onUpdate: (records: SyncedProjectBackupRecord[]) => void
): () => void {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, 'device_synced_projects'),
    where('hasSyncPayload', '==', true),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: SyncedProjectBackupRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawPrices =
          data.effectiveUnitPrices && typeof data.effectiveUnitPrices === 'object'
            ? (data.effectiveUnitPrices as Record<string, unknown>)
            : {};
        const effectiveUnitPrices: Record<string, number> = {};
        for (const [k, v] of Object.entries(rawPrices)) {
          if (typeof v === 'number' && Number.isFinite(v)) {
            effectiveUnitPrices[k] = v;
          }
        }
        return {
          syncDocId: d.id,
          deviceId: typeof data.deviceId === 'string' ? data.deviceId : '',
          projectId: typeof data.projectId === 'string' ? data.projectId : '',
          projectName: typeof data.projectName === 'string' ? data.projectName : 'مشروع بدون اسم',
          location: typeof data.location === 'string' ? data.location : '',
          projectDate: typeof data.projectDate === 'string' ? data.projectDate : '',
          status: data.status === 'archived' ? 'archived' : 'active',
          currency: typeof data.currency === 'string' && data.currency ? data.currency : 'USD',
          blocksCount: typeof data.blocksCount === 'number' ? data.blocksCount : 0,
          spacesCount: typeof data.spacesCount === 'number' ? data.spacesCount : 0,
          photosCount: typeof data.photosCount === 'number' ? data.photosCount : 0,
          totalArea: typeof data.totalArea === 'number' ? data.totalArea : 0,
          totalCost: typeof data.totalCost === 'number' ? data.totalCost : 0,
          userName: typeof data.userName === 'string' ? data.userName : '',
          accountId: typeof data.accountId === 'string' ? data.accountId : '',
          deviceName: typeof data.deviceName === 'string' ? data.deviceName : '',
          ipAddress: typeof data.ipAddress === 'string' ? data.ipAddress : '',
          projectUpdatedAt: typeof data.projectUpdatedAt === 'string' ? data.projectUpdatedAt : '',
          payloadHash: typeof data.payloadHash === 'string' ? data.payloadHash : '',
          updatedMs: timestampToMs(data.updatedAt),
          createdMs: timestampToMs(data.createdAt),
          projectData:
            data.projectData && typeof data.projectData === 'object'
              ? (data.projectData as Record<string, unknown>)
              : {},
          effectiveUnitPrices,
        };
      });

      list.sort((a, b) => b.updatedMs - a.updatedMs);
      onUpdate(list);
    },
    () => {
      // Offline or transient error — keep last known synced projects
    }
  );
}

export function subscribeToSyncedMechanicsForOwner(
  onUpdate: (records: SyncedMechanicsBackupRecord[]) => void
): () => void {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, 'device_synced_mechanics'),
    where('hasSyncPayload', '==', true),
    limit(100)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: SyncedMechanicsBackupRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          deviceId: typeof data.deviceId === 'string' ? data.deviceId : d.id,
          userName: typeof data.userName === 'string' ? data.userName : '',
          accountId: typeof data.accountId === 'string' ? data.accountId : '',
          deviceName: typeof data.deviceName === 'string' ? data.deviceName : '',
          ipAddress: typeof data.ipAddress === 'string' ? data.ipAddress : '',
          buildingName: typeof data.buildingName === 'string' ? data.buildingName : '',
          inspectionDate: typeof data.inspectionDate === 'string' ? data.inspectionDate : '',
          totalMechanicsCost:
            typeof data.totalMechanicsCost === 'number' ? data.totalMechanicsCost : 0,
          activeRowsCount: typeof data.activeRowsCount === 'number' ? data.activeRowsCount : 0,
          payloadHash: typeof data.payloadHash === 'string' ? data.payloadHash : '',
          updatedMs: timestampToMs(data.updatedAt),
          createdMs: timestampToMs(data.createdAt),
          mechanicsData:
            data.mechanicsData && typeof data.mechanicsData === 'object'
              ? (data.mechanicsData as Record<string, unknown>)
              : {},
          priceRegistryData:
            data.priceRegistryData && typeof data.priceRegistryData === 'object'
              ? (data.priceRegistryData as Record<string, unknown>)
              : {},
        };
      });

      list.sort((a, b) => b.updatedMs - a.updatedMs);
      onUpdate(list);
    },
    () => {
      // Offline or transient error — keep last known synced mechanics
    }
  );
}

export async function deleteSyncedProjectBackup(syncDocId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }
  try {
    await deleteDoc(doc(db, 'device_synced_projects', syncDocId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `device_synced_projects/${syncDocId}`);
  }
}

export async function deleteSyncedMechanicsBackup(deviceId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!isOwnerUser(currentUser) || !currentUser) {
    throw new Error('غير مصرح — يتطلب تسجيل دخول المالك.');
  }
  try {
    await deleteDoc(doc(db, 'device_synced_mechanics', deviceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `device_synced_mechanics/${deviceId}`);
  }
}

