import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ban,
  Check,
  Clock,
  Cloud,
  Copy,
  Copyright,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderOpen,
  Globe,
  KeyRound,
  Laptop,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Tablet,
  Trash2,
  Unlink,
  UserCheck,
  UserCog,
  UserX,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  AppAccessState,
  buildInviteUrl,
  createPersonalAccessKey,
  deleteDeviceRecord,
  deletePersonalAccessKey,
  deleteSyncedMechanicsBackup,
  deleteSyncedProjectBackup,
  DeviceSessionRecord,
  fetchPublicIpAddress,
  formatEngineerGreeting,
  getOrCreateLocalDeviceId,
  getStoredDeviceUserName,
  InviteLinkGateInfo,
  InviteLinkGateStatus,
  lookupIpGreetingHint,
  MAX_DEVICE_LABEL_LENGTH,
  MAX_DEVICE_USER_NAME_LENGTH,
  MAX_KEY_LABEL_LENGTH,
  MAX_PAUSE_MESSAGE_LENGTH,
  MAX_SIGNATURE_LENGTH,
  OWNER_EMAIL,
  OwnerAccessKeyRecord,
  OwnerInviteLinkRecord,
  ownerResetEngineerPassword,
  ownerUpdateDevicePasscode,
  PasscodeVerificationResult,
  renameDeviceLabel,
  revokeEngineerInviteLink,
  sanitizeDeviceUserName,
  saveAccessControlPolicy,
  saveStoredDeviceUserName,
  setDeviceBlockedStatus,
  setEngineerAccountBlocked,
  setUserAccountBlockedStatus,
  signInOwnerWithGoogle,
  signOutOwner,
  subscribeToConnectedDevices,
  subscribeToOwnerAccessKeys,
  subscribeToOwnerInviteLinks,
  subscribeToSyncedMechanicsForOwner,
  subscribeToSyncedProjectsForOwner,
  subscribeToUserAccounts,
  SyncedMechanicsBackupRecord,
  SyncedProjectBackupRecord,
  syncDeviceLoginIdentity,
  unbindInviteLinkDevice,
  updateOwnUserProfile,
  UserAccountRecord,
  verifyAccessPasscode,
  verifyInviteLinkPasscode,
  verifyOwnerPasscode,
} from '../services/firebaseService';
import { exportProjectToExcel } from '../services/excelExportService';
import { exportMechanicsReportToExcel } from '../services/mechanicsExcelService';
import type { Project } from '../types/boq';
import type { MechanicsState } from '../types/mechanics';
import { normalizeMechanicsState } from '../utils/mechanicsDefaults';
import { generateReadableAccessCode, isDateExpired } from '../utils/passcodeCrypto';

type AdminDetailTab = 'monitor' | 'devices' | 'users' | 'synced' | 'settings';

function formatRelativeTime(ms: number, nowMs: number): string {
  if (!ms) return 'غير معروف';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return 'الآن';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} دقيقة`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} ساعة`;
  return new Date(ms).toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' });
}

function formatDateTimeFull(ms: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

interface PasswordsAdminViewProps {
  accessState: AppAccessState;
  isFirebaseOwner: boolean;
  activeInviteToken?: string | null;
  onClearLocalInviteToken?: () => void;
  onOpenSyncedProjectInOwnerWorkspace?: (
    project: Project,
    effectivePrices: Record<string, number>
  ) => void;
  onImportSyncedMechanicsInOwnerWorkspace?: (mechanics: MechanicsState) => void;
  onStatusChanged: (msg: string) => void;
  onSignedOut: () => void;
}

export const PasswordsAdminView: React.FC<PasswordsAdminViewProps> = ({
  accessState,
  isFirebaseOwner,
  activeInviteToken,
  onClearLocalInviteToken,
  onOpenSyncedProjectInOwnerWorkspace,
  onImportSyncedMechanicsInOwnerWorkspace,
  onStatusChanged,
  onSignedOut,
}) => {
  const [detailTab, setDetailTab] = useState<AdminDetailTab>('monitor');
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [unauthorizedDomainHint, setUnauthorizedDomainHint] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [monitorQuery, setMonitorQuery] = useState('');
  const [monitorFilter, setMonitorFilter] = useState<'all' | 'active'>('all');

  // Silent connected devices & cross-device accounts state
  const [devices, setDevices] = useState<DeviceSessionRecord[]>([]);
  const [userAccounts, setUserAccounts] = useState<UserAccountRecord[]>([]);
  const [syncedProjects, setSyncedProjects] = useState<SyncedProjectBackupRecord[]>([]);
  const [syncedMechanics, setSyncedMechanics] = useState<SyncedMechanicsBackupRecord[]>([]);
  const [syncSearchQuery, setSyncSearchQuery] = useState('');
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [deviceLabelDraft, setDeviceLabelDraft] = useState('');
  const localDeviceId = getOrCreateLocalDeviceId();

  // Master user password control state
  const [newMasterCode, setNewMasterCode] = useState('');
  const [showMasterCode, setShowMasterCode] = useState(true);
  const [lastSavedMasterCode, setLastSavedMasterCode] = useState<string | null>(null);
  const [copiedMaster, setCopiedMaster] = useState(false);

  // Owner secret password control state
  const [newOwnerCode, setNewOwnerCode] = useState('');
  const [showOwnerCode, setShowOwnerCode] = useState(true);
  const [lastSavedOwnerCode, setLastSavedOwnerCode] = useState<string | null>(null);
  const [copiedOwnerCode, setCopiedOwnerCode] = useState(false);

  // Personal invite links & access keys state
  const [personalKeys, setPersonalKeys] = useState<OwnerAccessKeyRecord[]>([]);
  const [inviteLinksMap, setInviteLinksMap] = useState<Record<string, OwnerInviteLinkRecord>>({});
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyCode, setNewKeyCode] = useState(() => generateReadableAccessCode());
  const [newKeyExpiry, setNewKeyExpiry] = useState('');
  const [lastCreatedKey, setLastCreatedKey] = useState<{
    label: string;
    code: string;
    expiresAt: string;
    inviteUrl: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [visiblePassMap, setVisiblePassMap] = useState<Record<string, boolean>>({});
  const [visibleDevicePassMap, setVisibleDevicePassMap] = useState<Record<string, boolean>>({});
  const [editingDevicePassId, setEditingDevicePassId] = useState<string | null>(null);
  const [draftDeviceResetPass, setDraftDeviceResetPass] = useState('');
  const [editingPassKeyId, setEditingPassKeyId] = useState<string | null>(null);
  const [draftResetPass, setDraftResetPass] = useState('');
  const [confirmRevokeKeyId, setConfirmRevokeKeyId] = useState<string | null>(null);

  // Copyright & pause message state
  const [draftMessage, setDraftMessage] = useState(accessState.pauseMessage);
  const [draftSignature, setDraftSignature] = useState(accessState.ownerSignature);

  useEffect(() => {
    setDraftMessage(accessState.pauseMessage);
  }, [accessState.pauseMessage]);

  useEffect(() => {
    setDraftSignature(accessState.ownerSignature);
  }, [accessState.ownerSignature]);

  // Live 30s clock tick so "متصل الآن" & relative times stay accurate
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isFirebaseOwner) {
      setPersonalKeys([]);
      setInviteLinksMap({});
      setDevices([]);
      setUserAccounts([]);
      setSyncedProjects([]);
      setSyncedMechanics([]);
      return;
    }
    const unsubKeys = subscribeToOwnerAccessKeys((list) => {
      setPersonalKeys(list);
    });
    const unsubInvites = subscribeToOwnerInviteLinks((map) => {
      setInviteLinksMap(map);
    });
    const unsubDevices = subscribeToConnectedDevices((list) => {
      setDevices(list);
    });
    const unsubAccounts = subscribeToUserAccounts((list) => {
      setUserAccounts(list);
    });
    const unsubSyncedProjects = subscribeToSyncedProjectsForOwner((list) => {
      setSyncedProjects(list);
    });
    const unsubSyncedMechanics = subscribeToSyncedMechanicsForOwner((list) => {
      setSyncedMechanics(list);
    });
    return () => {
      unsubKeys();
      unsubInvites();
      unsubDevices();
      unsubAccounts();
      unsubSyncedProjects();
      unsubSyncedMechanics();
    };
  }, [isFirebaseOwner]);

  const copyText = async (text: string, which: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'master') {
        setCopiedMaster(true);
        window.setTimeout(() => setCopiedMaster(false), 2000);
      } else if (which === 'owner') {
        setCopiedOwnerCode(true);
        window.setTimeout(() => setCopiedOwnerCode(false), 2000);
      } else {
        setCopiedId(which);
        window.setTimeout(() => setCopiedId((prev) => (prev === which ? null : prev)), 2000);
      }
      onStatusChanged('تم النسخ إلى الحافظة');
    } catch {
      onStatusChanged('تعذر النسخ تلقائياً — انسخ النص يدوياً');
    }
  };

  const shareInviteMessage = async (title: string, message: string, fallbackKey: string) => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text: message });
        return;
      } catch {
        // User cancelled or share unsupported — fallback to clipboard
      }
    }
    await copyText(message, fallbackKey);
  };

  // Force logout ALL users immediately (online now + offline upon reconnect)
  const handleKickOutAllUsers = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        passcodeEnabled: true,
        bumpVersion: true,
      });
      onStatusChanged(
        'تم إخراج جميع المستخدمين فوراً — وسيُطلب منهم إدخال كلمة السر (وكل من كان أوفلاين سيُخرَج فور اتصاله)'
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تنفيذ أمر إخراج المستخدمين.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleApp = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      const nextActive = !accessState.isActive;
      await saveAccessControlPolicy(accessState, { isActive: nextActive });
      onStatusChanged(
        nextActive
          ? 'تم تشغيل التطبيق للجميع بنجاح'
          : 'تم إيقاف التطبيق عن جميع المستخدمين (باستثناء أجهزتك)'
      );
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'تعذر تحديث حالة التطبيق — تأكد من الاتصال بالإنترنت.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePasscodeLock = async () => {
    const nextEnabled = !accessState.passcodeEnabled;
    if (nextEnabled && !accessState.passcodeHash && personalKeys.length === 0) {
      setErrorText('عيّن كلمة سر عامة أو أضف رمز دخول لمستخدم واحد على الأقل قبل تفعيل القفل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        passcodeEnabled: nextEnabled,
        bumpVersion: nextEnabled,
      });
      onStatusChanged(
        nextEnabled
          ? 'تم تفعيل قفل كلمة السر (أونلاين وأوفلاين) على جميع الأجهزة'
          : 'تم تعطيل قفل كلمة السر — التطبيق مفتوح الآن بدون رمز'
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تحديث إعداد القفل.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMasterPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMasterCode.trim();
    if (trimmed.length < 4) {
      setErrorText('يجب أن تتكون كلمة السر من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        newMasterPasscode: trimmed,
        passcodeEnabled: true,
      });
      setLastSavedMasterCode(trimmed);
      setNewMasterCode('');
      onStatusChanged(
        'تم حفظ كلمة السر الجديدة وإخراج جميع المستخدمين تلقائياً لإدخال كلمة السر الجديدة'
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ كلمة السر.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOwnerPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newOwnerCode.trim();
    if (trimmed.length < 4) {
      setErrorText('يجب أن يتكون رمز المالك السري من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        newOwnerPasscode: trimmed,
      });
      setLastSavedOwnerCode(trimmed);
      setNewOwnerCode('');
      onStatusChanged('تم تحديث رمز المالك السري بنجاح على جميع أجهزتك');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ رمز المالك.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearMasterPasscode = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        clearMasterPasscode: true,
        passcodeEnabled: personalKeys.length > 0 ? accessState.passcodeEnabled : false,
      });
      setLastSavedMasterCode(null);
      onStatusChanged('تم إلغاء كلمة السر العامة (يبقى الدخول عبر الأكواد الفردية فقط)');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر إلغاء كلمة السر العامة.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDeviceBlock = async (device: DeviceSessionRecord) => {
    setBusy(true);
    setErrorText(null);
    try {
      const nextBlocked = !device.isBlocked;
      await setDeviceBlockedStatus(device, nextBlocked);
      const name = device.customLabel || device.deviceName;
      onStatusChanged(
        nextBlocked
          ? `تم حظر الجهاز "${name}" فوراً ومنعه من الدخول (حتى أوفلاين)`
          : `تم فك الحظر عن الجهاز "${name}"`
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تحديث حالة الجهاز.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveDeviceLabel = async (deviceId: string) => {
    setBusy(true);
    setErrorText(null);
    try {
      await renameDeviceLabel(deviceId, deviceLabelDraft);
      setEditingDeviceId(null);
      onStatusChanged('تم حفظ تسمية الجهاز');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ اسم الجهاز.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDevice = async (device: DeviceSessionRecord) => {
    setBusy(true);
    setErrorText(null);
    try {
      await deleteDeviceRecord(device.id);
      onStatusChanged(`تمت إزالة الجهاز "${device.customLabel || device.deviceName}" من القائمة`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حذف سجل الجهاز.');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerSaveDevicePass = async (deviceId: string, accountId?: string) => {
    const trimmed = draftDeviceResetPass.trim();
    if (trimmed.length < 4) {
      setErrorText('يجب أن تتكون كلمة السر من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await ownerUpdateDevicePasscode({ deviceId, newPasscode: trimmed, accountId });
      setEditingDevicePassId(null);
      setDraftDeviceResetPass('');
      onStatusChanged('تم تحديث كلمة السر الخاصة بهذا الحساب بنجاح');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تحديث كلمة سر الجهاز.');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerClearDevicePass = async (deviceId: string, accountId?: string) => {
    setBusy(true);
    setErrorText(null);
    try {
      await ownerUpdateDevicePasscode({ deviceId, newPasscode: null, accountId });
      setEditingDevicePassId(null);
      setDraftDeviceResetPass('');
      onStatusChanged('تمت إعادة الحساب للدخول بكلمة السر العامة');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر إعادة تعيين كلمة سر الجهاز.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleUnifiedUserAccountBlock = async (
    account: UserAccountRecord,
    linkedDevices: DeviceSessionRecord[]
  ) => {
    setBusy(true);
    setErrorText(null);
    try {
      const nextBlocked = !account.isBlocked;
      await setUserAccountBlockedStatus(account.id, linkedDevices, nextBlocked);
      onStatusChanged(
        nextBlocked
          ? `تم حظر حساب "${account.displayName}" وجميع أجهزته (${linkedDevices.length}) فوراً`
          : `تم فك الحظر عن حساب "${account.displayName}" وجميع أجهزته`
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تحديث حالة الحساب.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePersonalKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorText(null);
    try {
      const codeToSave = newKeyCode.trim();
      const labelToSave = newKeyLabel.trim();
      const expiryToSave = newKeyExpiry.trim();

      const { inviteUrl } = await createPersonalAccessKey({
        label: labelToSave,
        passcode: codeToSave,
        expiresAt: expiryToSave,
        policyVersion: accessState.passcodeVersion,
      });

      if (!accessState.passcodeEnabled) {
        await saveAccessControlPolicy(accessState, { passcodeEnabled: true });
      }

      setLastCreatedKey({
        label: labelToSave,
        code: codeToSave,
        expiresAt: expiryToSave,
        inviteUrl,
      });
      setNewKeyLabel('');
      setNewKeyCode(generateReadableAccessCode());
      setNewKeyExpiry('');
      onStatusChanged(`تم إنشاء رابط وكلمة سر "${labelToSave}" بنجاح`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر إنشاء رابط المهندس.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAccountBlocked = async (
    key: OwnerAccessKeyRecord,
    invite?: OwnerInviteLinkRecord
  ) => {
    const isCurrentlyBlocked = invite ? invite.isBlocked || !invite.active : !key.active;
    const nextBlocked = !isCurrentlyBlocked;
    setBusy(true);
    setErrorText(null);
    try {
      await setEngineerAccountBlocked({
        key,
        nextBlocked,
        boundDeviceId: invite?.boundDeviceId,
      });
      onStatusChanged(
        nextBlocked
          ? `تم حظر حساب "${key.label}" وإخراجه مباشرة من التطبيق`
          : `تم فك الحظر وإعادة تفعيل حساب "${key.label}"`
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تحديث حالة الحساب.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeInviteLink = async (
    key: OwnerAccessKeyRecord,
    invite?: OwnerInviteLinkRecord
  ) => {
    setBusy(true);
    setErrorText(null);
    try {
      await revokeEngineerInviteLink({
        key,
        boundDeviceId: invite?.boundDeviceId,
      });
      setConfirmRevokeKeyId(null);
      onStatusChanged(`تم إلغاء رابط "${key.label}" نهائياً — سيتوقف فوراً وعند أي محاولة دخول لاحقة`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر إلغاء الرابط.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnbindDevice = async (key: OwnerAccessKeyRecord) => {
    if (!key.linkToken) return;
    setBusy(true);
    setErrorText(null);
    try {
      await unbindInviteLinkDevice(key.linkToken);
      onStatusChanged(`تم فك ارتباط جهاز "${key.label}" — سيتم ربط أول جهاز يدخل بالرابط مجدداً`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر فك ارتباط الجهاز.');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerResetPass = async (key: OwnerAccessKeyRecord) => {
    const trimmed = draftResetPass.trim();
    if (trimmed.length < 4) {
      setErrorText('يجب أن تتكون كلمة السر الجديدة من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await ownerResetEngineerPassword({ key, newPasscode: trimmed });
      setEditingPassKeyId(null);
      setDraftResetPass('');
      onStatusChanged(`تم تحديث كلمة سر "${key.label}" بنجاح وإخراجه لإدخال الكلمة الجديدة`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تحديث كلمة سر المهندس.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePersonalKey = async (key: OwnerAccessKeyRecord) => {
    setBusy(true);
    setErrorText(null);
    try {
      await deletePersonalAccessKey(key);
      onStatusChanged(`تم حذف سجل "${key.label}" نهائياً`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حذف صلاحية المستخدم.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSignature = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, { ownerSignature: draftSignature });
      onStatusChanged('تم حفظ حقوق الملكية وتحديثها في جميع الشاشات وملفات Excel');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ حقوق الملكية.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMessage = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, { pauseMessage: draftMessage });
      onStatusChanged('تم حفظ رسالة الإيقاف المخصّصة');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ الرسالة.');
    } finally {
      setBusy(false);
    }
  };

  const handleLinkGoogleCloud = async (forceRedirect = false) => {
    setBusy(true);
    setErrorText(null);
    setUnauthorizedDomainHint(null);
    try {
      const res = await signInOwnerWithGoogle({ forceRedirect });
      if (res.redirected) {
        onStatusChanged('جارٍ التحويل لتأكيد حساب المالك عبر Google...');
      } else if (res.ok) {
        onStatusChanged('تم ربط حساب المالك السحابي وتفعيل المزامنة وحظر الأجهزة على هذا الجهاز');
      } else {
        setErrorText(res.error || 'تعذر ربط حساب Google.');
        if (res.unauthorizedDomain) {
          setUnauthorizedDomainHint(res.unauthorizedDomain);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (isFirebaseOwner) {
      await signOutOwner();
    }
    onSignedOut();
    onStatusChanged('تم إغلاق لوحة المالك وقفل الجلسة');
  };

  const rawLiveDevices = devices.map((d) => ({
    ...d,
    isLiveNow: !d.isBlocked && d.isOnline && d.lastSeenMs > 0 && nowMs - d.lastSeenMs < 180_000,
  }));

  // Deduplicate repeated logins on the same physical device & IP so an engineer never shows twice
  const liveDevices = useMemo(() => {
    type LiveDeviceItem = (typeof rawLiveDevices)[number] & {
      duplicateIds: string[];
      staleDuplicateIds: string[];
    };
    const grouped = new Map<string, (typeof rawLiveDevices)[number][]>();
    for (const dev of rawLiveDevices) {
      const normName = sanitizeDeviceUserName(dev.userName).toLowerCase();
      let groupKey = `id:${dev.id}`;
      if (dev.accountId && dev.ipAddress) {
        groupKey = `acc:${dev.accountId}::${dev.ipAddress}::${dev.platform}`;
      } else if (normName && dev.ipAddress) {
        groupKey = `name:${normName}::${dev.ipAddress}::${dev.platform}`;
      }
      const bucket = grouped.get(groupKey);
      if (bucket) bucket.push(dev);
      else grouped.set(groupKey, [dev]);
    }

    const deduped: LiveDeviceItem[] = [];
    for (const group of grouped.values()) {
      group.sort((a, b) => {
        if (a.id === localDeviceId) return -1;
        if (b.id === localDeviceId) return 1;
        if (a.isLiveNow !== b.isLiveNow) return a.isLiveNow ? -1 : 1;
        return b.lastSeenMs - a.lastSeenMs;
      });
      const primary = group[0];
      const maxLoginMs = Math.max(...group.map((g) => g.lastLoginMs || 0));
      const maxExitMs = Math.max(...group.map((g) => g.lastExitMs || 0));
      const maxSeenMs = Math.max(...group.map((g) => g.lastSeenMs || 0));
      const anyLive = group.some((g) => g.isLiveNow);
      const anyBlocked = group.every((g) => g.isBlocked);
      const bestLabel = group.find((g) => g.customLabel)?.customLabel || primary.customLabel;
      const bestProject =
        group.find((g) => g.activeProjectName)?.activeProjectName || primary.activeProjectName;
      const bestPass =
        group.find((g) => g.decryptedDevicePass)?.decryptedDevicePass ||
        primary.decryptedDevicePass;
      deduped.push({
        ...primary,
        customLabel: bestLabel,
        activeProjectName: bestProject,
        decryptedDevicePass: bestPass,
        passwordChangedByUser: group.some((g) => g.passwordChangedByUser),
        isBlocked: anyBlocked || primary.isBlocked,
        isLiveNow: anyLive,
        lastSeenMs: maxSeenMs,
        lastLoginMs: maxLoginMs,
        lastExitMs: maxExitMs,
        duplicateIds: group.map((g) => g.id),
        staleDuplicateIds: group.slice(1).map((g) => g.id),
      });
    }

    deduped.sort((a, b) => {
      if (a.isLiveNow !== b.isLiveNow) return a.isLiveNow ? -1 : 1;
      return b.lastSeenMs - a.lastSeenMs;
    });
    return deduped;
  }, [rawLiveDevices, localDeviceId]);

  const devicesById: Record<string, (typeof liveDevices)[number]> = {};
  const devicesByAccountId: Record<string, (typeof liveDevices)[number][]> = {};
  for (const d of liveDevices) {
    for (const rawId of d.duplicateIds) {
      devicesById[rawId] = d;
    }
    if (d.accountId) {
      if (!devicesByAccountId[d.accountId]) devicesByAccountId[d.accountId] = [];
      devicesByAccountId[d.accountId].push(d);
    }
  }
  const accountsById: Record<string, UserAccountRecord> = {};
  for (const acc of userAccounts) {
    accountsById[acc.id] = acc;
  }
  const onlineCount = liveDevices.filter((d) => d.isLiveNow).length;
  const blockedCount = liveDevices.filter((d) => d.isBlocked).length;
  const otherDevicesCount = liveDevices.filter(
    (d) => !d.duplicateIds.includes(localDeviceId)
  ).length;
  const syncedProjectsCountByDevice: Record<string, number> = {};
  for (const sp of syncedProjects) {
    syncedProjectsCountByDevice[sp.deviceId] = (syncedProjectsCountByDevice[sp.deviceId] || 0) + 1;
  }

  // Per-Person Monitoring Box ("صندوق مراقبة البيانات") Aggregation
  const personMonitorCards = useMemo(() => {
    interface PersonMonitorEntry {
      key: string;
      personName: string;
      account?: UserAccountRecord;
      devices: typeof liveDevices;
      isActiveNow: boolean;
      isBlocked: boolean;
      lastSeenMs: number;
      lastLoginMs: number;
      lastExitMs: number;
      activeProjectName: string;
      ipAddresses: string[];
      projects: SyncedProjectBackupRecord[];
      mechanics?: SyncedMechanicsBackupRecord;
      decryptedPass: string | null;
      staleDuplicateDeviceIds: string[];
    }

    const map = new Map<string, PersonMonitorEntry>();
    const deviceIdToPersonKey = new Map<string, string>();

    const ensureEntry = (key: string, name: string): PersonMonitorEntry => {
      let existing = map.get(key);
      if (!existing) {
        existing = {
          key,
          personName: name || 'مستخدم غير مسمى',
          devices: [],
          isActiveNow: false,
          isBlocked: false,
          lastSeenMs: 0,
          lastLoginMs: 0,
          lastExitMs: 0,
          activeProjectName: '',
          ipAddresses: [],
          projects: [],
          decryptedPass: null,
          staleDuplicateDeviceIds: [],
        };
        map.set(key, existing);
      } else if (
        (!existing.personName || existing.personName === 'مستخدم غير مسمى') &&
        name
      ) {
        existing.personName = name;
      }
      return existing;
    };

    for (const acc of userAccounts) {
      const cleanName = sanitizeDeviceUserName(acc.displayName);
      const entry = ensureEntry(`acc:${acc.id}`, cleanName || acc.displayName);
      entry.account = acc;
      entry.isBlocked = acc.isBlocked;
      entry.lastSeenMs = Math.max(entry.lastSeenMs, acc.lastSeenMs || 0);
      entry.lastLoginMs = Math.max(entry.lastLoginMs, acc.lastLoginMs || 0);
      entry.lastExitMs = Math.max(entry.lastExitMs, acc.lastExitMs || 0);
      if (acc.activeProjectName) entry.activeProjectName = acc.activeProjectName;
      if (acc.lastIpAddress && !entry.ipAddresses.includes(acc.lastIpAddress)) {
        entry.ipAddresses.push(acc.lastIpAddress);
      }
      if (acc.decryptedPass) entry.decryptedPass = acc.decryptedPass;
      if (acc.lastDeviceId) deviceIdToPersonKey.set(acc.lastDeviceId, entry.key);
    }

    for (const dev of liveDevices) {
      const normName = sanitizeDeviceUserName(dev.userName).toLowerCase();
      let personKey = '';
      if (dev.accountId && map.has(`acc:${dev.accountId}`)) {
        personKey = `acc:${dev.accountId}`;
      } else if (normName) {
        const matchByName = Array.from(map.values()).find(
          (e) => sanitizeDeviceUserName(e.personName).toLowerCase() === normName
        );
        personKey = matchByName ? matchByName.key : `name:${normName}`;
      } else {
        personKey = `dev:${dev.id}`;
      }

      const labelName =
        sanitizeDeviceUserName(dev.userName) || dev.customLabel || dev.deviceName;
      const entry = ensureEntry(personKey, labelName);
      entry.devices.push(dev);
      for (const rawId of dev.duplicateIds) {
        deviceIdToPersonKey.set(rawId, entry.key);
      }
      for (const staleId of dev.staleDuplicateIds) {
        if (!entry.staleDuplicateDeviceIds.includes(staleId)) {
          entry.staleDuplicateDeviceIds.push(staleId);
        }
      }
      if (dev.isLiveNow) entry.isActiveNow = true;
      if (dev.isBlocked && entry.devices.every((x) => x.isBlocked)) {
        entry.isBlocked = true;
      }
      entry.lastSeenMs = Math.max(entry.lastSeenMs, dev.lastSeenMs || 0);
      entry.lastLoginMs = Math.max(entry.lastLoginMs, dev.lastLoginMs || 0);
      entry.lastExitMs = Math.max(entry.lastExitMs, dev.lastExitMs || 0);
      if (dev.activeProjectName && (!entry.activeProjectName || dev.lastSeenMs >= entry.lastSeenMs)) {
        entry.activeProjectName = dev.activeProjectName;
      }
      if (dev.ipAddress && !entry.ipAddresses.includes(dev.ipAddress)) {
        entry.ipAddresses.push(dev.ipAddress);
      }
      if (!entry.decryptedPass && dev.decryptedDevicePass) {
        entry.decryptedPass = dev.decryptedDevicePass;
      }
    }

    for (const proj of syncedProjects) {
      const normName = sanitizeDeviceUserName(proj.userName).toLowerCase();
      let personKey =
        (proj.accountId && map.has(`acc:${proj.accountId}`) ? `acc:${proj.accountId}` : '') ||
        deviceIdToPersonKey.get(proj.deviceId) ||
        '';
      if (!personKey && normName) {
        const matchByName = Array.from(map.values()).find(
          (e) => sanitizeDeviceUserName(e.personName).toLowerCase() === normName
        );
        personKey = matchByName ? matchByName.key : `name:${normName}`;
      }
      if (!personKey) {
        personKey = `dev:${proj.deviceId}`;
      }
      const entry = ensureEntry(
        personKey,
        sanitizeDeviceUserName(proj.userName) || proj.deviceName || 'مهندس'
      );
      const existingProjIdx = entry.projects.findIndex((p) => p.projectId === proj.projectId);
      if (existingProjIdx === -1) {
        entry.projects.push(proj);
      } else if (proj.updatedMs > entry.projects[existingProjIdx].updatedMs) {
        entry.projects[existingProjIdx] = proj;
      }
      if (!entry.activeProjectName && proj.projectName) {
        entry.activeProjectName = proj.projectName;
      }
    }

    for (const mech of syncedMechanics) {
      const personKey =
        (mech.accountId && map.has(`acc:${mech.accountId}`) ? `acc:${mech.accountId}` : '') ||
        deviceIdToPersonKey.get(mech.deviceId) ||
        '';
      if (personKey && map.has(personKey)) {
        const entry = map.get(personKey)!;
        if (!entry.mechanics || mech.updatedMs > entry.mechanics.updatedMs) {
          entry.mechanics = mech;
        }
      }
    }

    const list = Array.from(map.values());
    for (const item of list) {
      item.projects.sort((a, b) => b.updatedMs - a.updatedMs);
      if (!item.activeProjectName && item.projects[0]?.projectName) {
        item.activeProjectName = item.projects[0].projectName;
      }
    }

    list.sort((a, b) => {
      if (a.isActiveNow !== b.isActiveNow) return a.isActiveNow ? -1 : 1;
      return b.lastSeenMs - a.lastSeenMs;
    });
    return list;
  }, [userAccounts, liveDevices, syncedProjects, syncedMechanics]);

  const handleCleanupStaleDuplicates = async (staleIds: string[], personName: string) => {
    const removable = staleIds.filter((id) => id !== localDeviceId);
    if (removable.length === 0) return;
    setBusy(true);
    setErrorText(null);
    try {
      for (const id of removable) {
        await deleteDeviceRecord(id);
      }
      onStatusChanged(`تم تنظيف ${removable.length} سجل جهاز مكرر لـ "${personName}"`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حذف السجلات المكررة.');
    } finally {
      setBusy(false);
    }
  };

  const normalizedSyncQuery = syncSearchQuery.trim().toLowerCase();
  const filteredSyncedProjects = syncedProjects.filter((rec) => {
    if (!normalizedSyncQuery) return true;
    const devLabel = devicesById[rec.deviceId]?.customLabel || '';
    const hay = `${rec.projectName} ${rec.location} ${rec.userName} ${rec.deviceName} ${devLabel} ${rec.ipAddress}`.toLowerCase();
    return hay.includes(normalizedSyncQuery);
  });
  const filteredSyncedMechanics = syncedMechanics.filter((rec) => {
    if (!normalizedSyncQuery) return true;
    const devLabel = devicesById[rec.deviceId]?.customLabel || '';
    const hay = `${rec.buildingName} ${rec.userName} ${rec.deviceName} ${devLabel} ${rec.ipAddress}`.toLowerCase();
    return hay.includes(normalizedSyncQuery);
  });

  const handleExportSyncedProjectExcel = (record: SyncedProjectBackupRecord) => {
    try {
      const rawProject = record.projectData as unknown as Project;
      if (!rawProject || !Array.isArray(rawProject.blocks)) {
        setErrorText('بيانات هذا المشروع المزامَن غير مكتملة.');
        return;
      }
      exportProjectToExcel(
        rawProject,
        accessState.ownerSignature,
        record.effectiveUnitPrices
      );
      onStatusChanged(`تم تصدير ملف Excel للمشروع المزامَن "${record.projectName || 'BOQ'}"`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تصدير ملف Excel.');
    }
  };

  const handleDeleteSyncedProject = async (record: SyncedProjectBackupRecord) => {
    setBusy(true);
    setErrorText(null);
    try {
      await deleteSyncedProjectBackup(record.syncDocId);
      onStatusChanged(`تم حذف النسخة المزامَنة للمشروع "${record.projectName || record.projectId}"`);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حذف النسخة المزامَنة.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSyncedMechanicsExcel = async (record: SyncedMechanicsBackupRecord) => {
    try {
      const normalized = normalizeMechanicsState(
        record.mechanicsData as unknown as Partial<MechanicsState>
      );
      await exportMechanicsReportToExcel(normalized);
      onStatusChanged(
        `تم تصدير تقرير الميكانيك لـ "${record.buildingName || record.userName || 'الموقع'}"`
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تصدير تقرير الميكانيك.');
    }
  };

  const handleDeleteSyncedMechanics = async (record: SyncedMechanicsBackupRecord) => {
    setBusy(true);
    setErrorText(null);
    try {
      await deleteSyncedMechanicsBackup(record.deviceId);
      onStatusChanged('تم حذف نسخة الميكانيك المزامَنة');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حذف نسخة الميكانيك.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Owner-Only Header Card */}
      <section className="rounded-2xl bg-[#111827] border border-emerald-500/35 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-100">
                لوحة كلمات السر والمراقبة الصامتة
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate">
                تظهر حصراً على أجهزتك المسجّلة بحساب{' '}
                <span className="font-num text-cyan-400" dir="ltr">
                  {OWNER_EMAIL}
                </span>{' '}
                — مخفية تماماً عن باقي المستخدمين
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeInviteToken && onClearLocalInviteToken && (
              <button
                type="button"
                onClick={onClearLocalInviteToken}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
              >
                <Unlink className="h-3.5 w-3.5" />
                <span>فصل رابط التجربة عن جهازك</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-700 bg-[#0b0f19] text-xs font-semibold text-slate-300 hover:border-rose-500/40 hover:text-rose-300 transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>إخفاء اللوحة</span>
            </button>
          </div>
        </div>

        {!isFirebaseOwner && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <div className="font-bold text-amber-300">
                  تم التعرف عليك كمالك برمز الدخول — يتطلب التحكم السحابي ربطاً لمرة واحدة
                </div>
                <p className="text-amber-100/80 leading-relaxed">
                  لإرسال أوامر الحظر، عرض صندوق المراقبة، أو إدارة روابط المهندسين، اربط حسابك{' '}
                  <span className="font-num text-cyan-300" dir="ltr">
                    {OWNER_EMAIL}
                  </span>{' '}
                  لمرة واحدة على هذا الجهاز.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleLinkGoogleCloud(false)}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>ربط حساب المالك (Google)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleLinkGoogleCloud(true)}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border border-amber-400/50 bg-[#0b0f19] hover:bg-amber-500/15 text-xs font-bold text-amber-200 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>ربط بالتحويل المباشر (للجوال/التطبيق)</span>
                </button>
              </div>
            </div>

            {unauthorizedDomainHint && (
              <div className="rounded-lg bg-[#0b0f19]/90 border border-amber-500/35 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
                <span>
                  لإتاحة Google خارج الاستوديو، أضف هذا النطاق في{' '}
                  <strong className="text-white">Firebase Console → Authorized domains</strong>:{' '}
                  <code className="font-num text-cyan-300 select-all" dir="ltr">
                    {unauthorizedDomainHint}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => copyText(unauthorizedDomainHint, 'domain_hint')}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-600/25 border border-cyan-400/40 px-2.5 py-1 font-bold text-cyan-200 hover:bg-cyan-600/40"
                >
                  <Copy className="h-3 w-3" />
                  <span>{copiedId === 'domain_hint' ? 'تم النسخ' : 'نسخ النطاق'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {errorText && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-300 flex items-center justify-between gap-2">
            <span>{errorText}</span>
            <button
              type="button"
              onClick={() => setErrorText(null)}
              className="text-rose-400 hover:text-rose-200"
              aria-label="إغلاق التنبيه"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* 3 Live Silent Usage KPI Cards */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-xl bg-[#0b0f19] border border-emerald-500/30 p-3 text-center">
            <div className="font-num text-xl sm:text-2xl font-bold text-emerald-400">
              {onlineCount}
            </div>
            <div className="text-[11px] text-slate-300 font-medium mt-0.5">متصل الآن</div>
          </div>
          <div className="rounded-xl bg-[#0b0f19] border border-cyan-500/30 p-3 text-center">
            <div className="font-num text-xl sm:text-2xl font-bold text-cyan-300">
              {liveDevices.length}
            </div>
            <div className="text-[11px] text-slate-300 font-medium mt-0.5">
              الأجهزة النشطة ({otherDevicesCount} غير جهازك)
            </div>
          </div>
          <div className="rounded-xl bg-[#0b0f19] border border-rose-500/30 p-3 text-center">
            <div className="font-num text-xl sm:text-2xl font-bold text-rose-400">
              {blockedCount}
            </div>
            <div className="text-[11px] text-slate-300 font-medium mt-0.5">أجهزة محظورة</div>
          </div>
        </div>

        {/* 2 Primary Instant Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={handleKickOutAllUsers}
            className="flex flex-col items-center justify-center gap-1 min-h-[60px] rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-3 text-white shadow-[0_0_20px_-8px_rgba(245,158,11,0.7)] transition-colors disabled:opacity-50"
          >
            <div className="inline-flex items-center gap-2 text-sm font-bold">
              <UserX className="h-4 w-4" />
              <span>إخراج جميع المستخدمين من التطبيق</span>
            </div>
            <span className="text-[11px] text-amber-100/90 font-normal">
              يُخرج المتصلين فوراً، ومن كان أوفلاين يُخرَج فور اتصاله ويطلب منه كلمة السر
            </span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleToggleApp}
            className={`flex flex-col items-center justify-center gap-1 min-h-[60px] rounded-xl px-4 py-3 text-white transition-colors disabled:opacity-50 ${
              accessState.isActive
                ? 'bg-rose-600 hover:bg-rose-500'
                : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            <div className="inline-flex items-center gap-2 text-sm font-bold">
              <Power className="h-4 w-4" />
              <span>
                {accessState.isActive ? 'إيقاف التطبيق عن الجميع مؤقتاً' : 'إعادة تشغيل التطبيق للجميع'}
              </span>
            </div>
            <span className="text-[11px] text-white/85 font-normal">
              {accessState.isActive
                ? 'الحالة الحالية: التطبيق يعمل للجميع'
                : 'الحالة الحالية: التطبيق متوقف عن الجميع باستثناء أجهزتك'}
            </span>
          </button>
        </div>
      </section>

      {/* Master Password Control Card (Always Visible for Instant Control) */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-400">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-100">
                التحكم بكلمة السر العامة (أونلاين وأوفلاين)
              </h2>
              <p className="text-[11px] text-slate-400">
                تُحفظ مشفّرة بالكامل — وعند تغييرها يُخرج التطبيق جميع المستخدمين تلقائياً (إصدار الجلسة{' '}
                <span className="font-num text-cyan-400">#{accessState.passcodeVersion}</span>)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleTogglePasscodeLock}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 ${
              accessState.passcodeEnabled
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
            }`}
          >
            {accessState.passcodeEnabled ? 'قفل كلمة السر: مفعّل' : 'قفل كلمة السر: معطّل'}
          </button>
        </div>

        <form onSubmit={handleSaveMasterPasscode} className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <input
                type={showMasterCode ? 'text' : 'password'}
                value={newMasterCode}
                onChange={(e) => setNewMasterCode(e.target.value)}
                placeholder="أدخل كلمة السر الجديدة (4 أحرف أو أرقام على الأقل)..."
                dir="ltr"
                className="font-num w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/70 outline-none text-left"
              />
              <button
                type="button"
                onClick={() => setShowMasterCode((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label="إظهار أو إخفاء كلمة السر"
              >
                {showMasterCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setNewMasterCode(generateReadableAccessCode())}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-[#0b0f19] text-xs font-semibold text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>توليد</span>
            </button>

            <button
              type="submit"
              disabled={busy || newMasterCode.trim().length < 4}
              className="min-h-[44px] px-5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs sm:text-sm font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
            >
              تغيير وحفظ كلمة السر
            </button>
          </div>

          {lastSavedMasterCode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 text-xs">
              <span className="text-emerald-200">
                كلمة السر الجديدة المحفوظة:{' '}
                <strong className="font-num text-emerald-300 select-all" dir="ltr">
                  {lastSavedMasterCode}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => copyText(lastSavedMasterCode, 'master')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/30 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-600/45"
              >
                {copiedMaster ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedMaster ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
          )}

          {accessState.passcodeHash && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleClearMasterPasscode}
                className="text-[11px] text-slate-400 hover:text-rose-400 transition-colors"
              >
                إلغاء كلمة السر العامة (والاكتفاء بالأكواد الفردية فقط)
              </button>
            </div>
          )}
        </form>

        {/* Owner Secret Passcode Update Form */}
        <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-amber-400" />
              <span>تغيير رمز المالك السري (يفتح لوحة التحكم تلقائياً)</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              عند إدخال رمز المالك على شاشة القفل يدخل البرنامج تلقائياً بصلاحيات المالك الكاملة،
              بينما كلمة السر العامة أعلاه تفتح البرنامج كمستخدم عادي فقط.
            </p>
          </div>

          <form onSubmit={handleSaveOwnerPasscode} className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <input
                type={showOwnerCode ? 'text' : 'password'}
                value={newOwnerCode}
                onChange={(e) => setNewOwnerCode(e.target.value)}
                placeholder="رمز المالك السري الجديد (4 أحرف أو أرقام على الأقل)..."
                dir="ltr"
                className="font-num w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-10 pr-3.5 text-sm text-amber-200 placeholder:text-slate-600 focus:border-amber-400/70 outline-none text-left"
              />
              <button
                type="button"
                onClick={() => setShowOwnerCode((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label="إظهار أو إخفاء رمز المالك"
              >
                {showOwnerCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={busy || newOwnerCode.trim().length < 4}
              className="min-h-[44px] px-5 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs sm:text-sm font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
            >
              حفظ رمز المالك الجديد
            </button>
          </form>

          {lastSavedOwnerCode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs">
              <span className="text-amber-200">
                رمز المالك السري الجديد:{' '}
                <strong className="font-num text-amber-300 select-all" dir="ltr">
                  {lastSavedOwnerCode}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => copyText(lastSavedOwnerCode, 'owner')}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600/30 border border-amber-400/40 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-600/45"
              >
                {copiedOwnerCode ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedOwnerCode ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Secondary Detailed Management Section (5 Clean Sub-Tabs) */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-800 bg-[#0b0f19]/60 p-2.5">
          <button
            type="button"
            onClick={() => setDetailTab('monitor')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
              detailTab === 'monitor'
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/45'
                : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>صندوق مراقبة البيانات ({personMonitorCards.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setDetailTab('devices')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
              detailTab === 'devices'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>الأجهزة المستخدمة ({liveDevices.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setDetailTab('synced')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
              detailTab === 'synced'
                ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
                : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Cloud className="h-3.5 w-3.5" />
            <span>
              البيانات المزامَنة ({syncedProjects.length + syncedMechanics.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDetailTab('users')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
              detailTab === 'users'
                ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>روابط وأكواد المهندسين ({personalKeys.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setDetailTab('settings')}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 border ${
              detailTab === 'settings'
                ? 'bg-slate-700/60 text-slate-100 border-slate-600'
                : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Copyright className="h-3.5 w-3.5" />
            <span>حقوق الملكية ورسالة الإيقاف</span>
          </button>
        </div>

        <div className="p-4 sm:p-5">
          {/* SUB-TAB 0: ORGANIZED PER-PERSON DATA MONITORING BOX */}
          {detailTab === 'monitor' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                    <Activity className="h-4 w-4 text-cyan-400" />
                    <span>صندوق مراقبة البيانات — ملخص منظم لكل مهندس</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    يعرض كل شخص مرة واحدة: الحالة النشطة الآن، آخر ظهور، وقت الدخول، المشروع الذي
                    يعمل عليه، وقت الخروج، والمشاريع المزامَنة مع تصدير Excel مباشر.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 rounded-xl bg-[#0b0f19] border border-slate-800 p-1 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setMonitorFilter('all')}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition-colors ${
                      monitorFilter === 'all'
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    الكل ({personMonitorCards.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMonitorFilter('active')}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition-colors ${
                      monitorFilter === 'active'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    نشط الآن ({personMonitorCards.filter((p) => p.isActiveNow).length})
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="h-4 w-4 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={monitorQuery}
                  onChange={(e) => setMonitorQuery(e.target.value)}
                  placeholder="ابحث باسم المهندس أو المشروع أو عنوان IP..."
                  className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-800 pr-10 pl-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/70 outline-none"
                />
              </div>

              {(() => {
                const qNorm = monitorQuery.trim().toLowerCase();
                const visiblePeople = personMonitorCards.filter((person) => {
                  if (monitorFilter === 'active' && !person.isActiveNow) return false;
                  if (!qNorm) return true;
                  const hay = [
                    person.personName,
                    person.activeProjectName,
                    ...person.ipAddresses,
                    ...person.projects.map((p) => `${p.projectName} ${p.location}`),
                  ]
                    .join(' ')
                    .toLowerCase();
                  return hay.includes(qNorm);
                });

                if (visiblePeople.length === 0) {
                  return (
                    <div className="rounded-xl border border-dashed border-slate-800 py-10 px-4 text-center text-xs text-slate-400">
                      {personMonitorCards.length === 0
                        ? 'لا توجد بيانات مراقبة مسجلة حتى الآن — ستظهر هنا بطاقة منظمة لكل مهندس فور دخوله.'
                        : 'لا توجد نتائج مطابقة للبحث أو التصفية الحالية.'}
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    {visiblePeople.map((person) => (
                      <div
                        key={person.key}
                        className={`rounded-2xl border p-4 space-y-3.5 transition-colors ${
                          person.isBlocked
                            ? 'bg-rose-950/20 border-rose-500/45'
                            : person.isActiveNow
                            ? 'bg-[#0b0f19] border-emerald-500/45 shadow-[0_0_24px_-12px_rgba(16,185,129,0.35)]'
                            : 'bg-[#0b0f19] border-slate-800'
                        }`}
                      >
                        {/* Card Header: Person Name + Live/Offline Status + IPs */}
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                                person.isBlocked
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                                  : person.isActiveNow
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                  : 'bg-slate-800/80 border-slate-700 text-slate-400'
                              }`}
                            >
                              <UserCheck className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm sm:text-base font-bold text-slate-100">
                                  {person.personName}
                                </span>
                                {person.isBlocked ? (
                                  <span className="rounded-md bg-rose-500/15 border border-rose-500/40 px-2 py-0.5 text-[11px] font-bold text-rose-300">
                                    محظور
                                  </span>
                                ) : person.isActiveNow ? (
                                  <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                                    <span>نشط الآن داخل التطبيق</span>
                                  </span>
                                ) : (
                                  <span className="rounded-md bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                                    غير نشط · آخر ظهور: {formatRelativeTime(person.lastSeenMs, nowMs)}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                <span>
                                  {person.devices.length > 0
                                    ? person.devices.map((d) => d.deviceName).join(' ، ')
                                    : 'جهاز مسجل'}
                                </span>
                                {person.ipAddresses.map((ip) => (
                                  <button
                                    key={ip}
                                    type="button"
                                    onClick={() => copyText(ip, `mon_ip_${person.key}_${ip}`)}
                                    dir="ltr"
                                    className="inline-flex items-center gap-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-num text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                                  >
                                    <Globe className="h-3 w-3" />
                                    <span>{ip}</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {person.staleDuplicateDeviceIds.filter((id) => id !== localDeviceId)
                              .length > 0 && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleCleanupStaleDuplicates(
                                    person.staleDuplicateDeviceIds,
                                    person.personName
                                  )
                                }
                                className="min-h-[36px] px-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20"
                              >
                                دمج تكرارات سابقة (
                                {
                                  person.staleDuplicateDeviceIds.filter(
                                    (id) => id !== localDeviceId
                                  ).length
                                }
                                )
                              </button>
                            )}
                            {person.account && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleToggleUnifiedUserAccountBlock(
                                    person.account!,
                                    person.devices
                                  )
                                }
                                className={`min-h-[36px] px-3 rounded-lg text-[11px] font-bold text-white transition-colors ${
                                  person.isBlocked
                                    ? 'bg-emerald-600 hover:bg-emerald-500'
                                    : 'bg-rose-600 hover:bg-rose-500'
                                }`}
                              >
                                {person.isBlocked ? 'فك الحظر' : 'حظر الحساب'}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* 3-Metric Structured Activity Grid: Login Time | Current Project | Exit Time */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div className="rounded-xl bg-[#111827] border border-slate-800 p-2.5 space-y-1">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                              <LogIn className="h-3.5 w-3.5 text-emerald-400" />
                              <span>وقت الدخول</span>
                            </div>
                            <div className="font-num text-xs font-bold text-slate-100">
                              {formatDateTimeFull(person.lastLoginMs || person.lastSeenMs)}
                            </div>
                          </div>

                          <div className="rounded-xl bg-[#111827] border border-slate-800 p-2.5 space-y-1">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                              <FolderOpen className="h-3.5 w-3.5 text-cyan-400" />
                              <span>المشروع الذي يشتغل عليه</span>
                            </div>
                            <div className="text-xs font-bold text-cyan-300 truncate">
                              {person.activeProjectName || 'لم يُحدد مشروع بعد'}
                            </div>
                          </div>

                          <div className="rounded-xl bg-[#111827] border border-slate-800 p-2.5 space-y-1">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                              <Clock className="h-3.5 w-3.5 text-amber-400" />
                              <span>وقت الخروج / آخر ظهور</span>
                            </div>
                            <div
                              className={`font-num text-xs font-bold ${
                                person.isActiveNow ? 'text-emerald-300' : 'text-slate-100'
                              }`}
                            >
                              {person.isActiveNow
                                ? 'نشط حالياً (لم يخرج)'
                                : person.lastExitMs
                                ? formatDateTimeFull(person.lastExitMs)
                                : formatDateTimeFull(person.lastSeenMs)}
                            </div>
                          </div>
                        </div>

                        {/* Engineer's Synced Projects & Mechanics Summary */}
                        {(person.projects.length > 0 || person.mechanics) && (
                          <div className="rounded-xl bg-[#111827]/80 border border-slate-800/90 p-3 space-y-2">
                            <div className="text-[11px] font-bold text-slate-300 flex items-center justify-between gap-2">
                              <span>
                                المشاريع والبيانات المسجّلة ({person.projects.length} مشروع)
                              </span>
                              {person.decryptedPass && (
                                <span className="font-num text-amber-300" dir="ltr">
                                  كلمة السر: {person.decryptedPass}
                                </span>
                              )}
                            </div>

                            <div className="space-y-1.5">
                              {person.projects.map((proj) => (
                                <div
                                  key={proj.syncDocId}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0b0f19] border border-slate-800/80 px-3 py-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-100 truncate">
                                      {proj.projectName || 'مشروع بدون اسم'}
                                      {proj.location ? ` · ${proj.location}` : ''}
                                    </div>
                                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2">
                                      <span>{proj.blocksCount} بناء</span>
                                      <span>·</span>
                                      <span>{proj.spacesCount} فراغ</span>
                                      <span>·</span>
                                      <span className="font-num text-emerald-300">
                                        {Math.round(proj.totalArea)} م²
                                      </span>
                                      <span>·</span>
                                      <span>آخر تحديث: {formatRelativeTime(proj.updatedMs, nowMs)}</span>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleExportSyncedProjectExcel(proj)}
                                      className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-bold text-white"
                                    >
                                      <FileSpreadsheet className="h-3.5 w-3.5" />
                                      <span>Excel</span>
                                    </button>
                                    {onOpenSyncedProjectInOwnerWorkspace && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const rawProj = proj.projectData as unknown as Project;
                                          if (rawProj && Array.isArray(rawProj.blocks)) {
                                            onOpenSyncedProjectInOwnerWorkspace(
                                              rawProj,
                                              proj.effectiveUnitPrices
                                            );
                                            onStatusChanged(
                                              `تم فتح مشروع "${proj.projectName}" في مساحتك`
                                            );
                                          }
                                        }}
                                        className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-[11px] font-bold text-cyan-200"
                                      >
                                        <FolderOpen className="h-3.5 w-3.5" />
                                        <span>فتح</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}

                              {person.mechanics && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0b0f19] border border-amber-500/30 px-3 py-2 text-xs">
                                  <div className="min-w-0">
                                    <div className="font-bold text-amber-200">
                                      حسابات الميكانيك —{' '}
                                      {person.mechanics.buildingName || 'الموقع العام'}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {person.mechanics.activeRowsCount} بند · آخر تحديث:{' '}
                                      {formatRelativeTime(person.mechanics.updatedMs, nowMs)}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleExportSyncedMechanicsExcel(person.mechanics!)
                                    }
                                    className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-[11px] font-bold text-white"
                                  >
                                    <Wrench className="h-3.5 w-3.5" />
                                    <span>Excel ميكانيك</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
          )}

          {/* SUB-TAB 1: SILENT CONNECTED DEVICES MONITOR */}
          {detailTab === 'devices' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-400">
                يتم تسجيل كل جهاز يستخدم التطبيق بصمت تام دون إظهار أي إشعار للمستخدمين، ويتم منع
                تكرار نفس الجهاز تلقائياً. يمكنك تسمية أي جهاز أو حظره نهائياً بضغطة زر.
              </p>

              {userAccounts.length > 0 && (
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/15 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      <span>الحسابات المرتبطة عبر الأجهزة ({userAccounts.length})</span>
                    </span>
                    <span className="text-[10px] text-slate-400">
                      موبايل + لابتوب + الوضع المخفي لنفس الشخص
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {userAccounts.map((acc) => {
                      const linked = devicesByAccountId[acc.id] || [];
                      return (
                        <div
                          key={acc.id}
                          className={`rounded-lg border p-2.5 space-y-1.5 text-xs ${
                            acc.isBlocked
                              ? 'bg-rose-950/25 border-rose-500/45'
                              : 'bg-[#0b0f19] border-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-100 truncate">
                                {acc.displayName}
                              </div>
                              <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-1.5">
                                <span>{linked.length} جهاز مرتبط</span>
                                {acc.lastIpAddress && (
                                  <>
                                    <span>·</span>
                                    <span className="font-num text-cyan-300" dir="ltr">
                                      IP: {acc.lastIpAddress}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleToggleUnifiedUserAccountBlock(acc, linked)}
                              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold text-white whitespace-nowrap ${
                                acc.isBlocked
                                  ? 'bg-emerald-600 hover:bg-emerald-500'
                                  : 'bg-rose-600 hover:bg-rose-500'
                              }`}
                            >
                              {acc.isBlocked ? 'فك حظر الحساب' : 'حظر الحساب كله'}
                            </button>
                          </div>
                          {acc.passwordChangedByUser && (
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/80 text-[11px]">
                              <span className="text-slate-400">كلمة سر الحساب:</span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-num font-bold text-amber-300" dir="ltr">
                                  {acc.decryptedPass
                                    ? visibleDevicePassMap[acc.id]
                                      ? acc.decryptedPass
                                      : '••••••'
                                    : 'مشفّرة'}
                                </span>
                                {acc.decryptedPass && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setVisibleDevicePassMap((prev) => ({
                                        ...prev,
                                        [acc.id]: !prev[acc.id],
                                      }))
                                    }
                                    className="text-slate-400 hover:text-white"
                                    aria-label="إظهار أو إخفاء كلمة السر"
                                  >
                                    {visibleDevicePassMap[acc.id] ? (
                                      <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {liveDevices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 py-8 px-4 text-center text-xs text-slate-400">
                  لا توجد أجهزة مسجّلة حتى الآن — سيظهر هنا كل جهاز يفتح التطبيق تلقائياً.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {liveDevices.map((dev) => {
                    const isThisDevice = dev.duplicateIds.includes(localDeviceId);
                    const isEditing = editingDeviceId === dev.id;
                    const linkedAcc = dev.accountId ? accountsById[dev.accountId] : undefined;
                    const linkedPeerCount = dev.accountId
                      ? (devicesByAccountId[dev.accountId] || []).length
                      : 0;
                    const effectiveDecryptedPass =
                      dev.decryptedDevicePass || linkedAcc?.decryptedPass || null;
                    const effectivePassChanged =
                      dev.passwordChangedByUser || linkedAcc?.passwordChangedByUser === true;
                    const mergedProjectsCount = dev.duplicateIds.reduce(
                      (sum, id) => sum + (syncedProjectsCountByDevice[id] || 0),
                      0
                    );

                    return (
                      <div
                        key={dev.id}
                        className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                          dev.isBlocked
                            ? 'bg-rose-950/25 border-rose-500/45'
                            : dev.isLiveNow
                            ? 'bg-[#0b0f19] border-emerald-500/35'
                            : 'bg-[#0b0f19] border-slate-800'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                                dev.isBlocked
                                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                                  : dev.isLiveNow
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                  : 'bg-slate-800/70 border-slate-700 text-slate-400'
                              }`}
                            >
                              {dev.platform === 'mobile' ? (
                                <Smartphone className="h-4 w-4" />
                              ) : dev.platform === 'tablet' ? (
                                <Tablet className="h-4 w-4" />
                              ) : (
                                <Laptop className="h-4 w-4" />
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                                  {dev.customLabel || dev.userName || dev.deviceName}
                                </span>
                                {isThisDevice && (
                                  <span className="text-[11px] font-semibold text-cyan-400">
                                    (جهازك الحالي)
                                  </span>
                                )}
                                {linkedPeerCount > 1 && (
                                  <span className="rounded-md bg-cyan-500/12 border border-cyan-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                                    حساب مرتبط · {linkedPeerCount} أجهزة
                                  </span>
                                )}
                                {dev.userName && dev.customLabel && dev.customLabel !== dev.userName && (
                                  <span className="rounded-md bg-emerald-500/12 border border-emerald-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                    المستخدم: {dev.userName}
                                  </span>
                                )}
                                {mergedProjectsCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setDetailTab('synced')}
                                    className="rounded-md bg-violet-500/15 border border-violet-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300 hover:bg-violet-500/25"
                                  >
                                    {mergedProjectsCount} مشروع مزامَن
                                  </button>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
                                {(dev.customLabel || dev.userName) && <span>{dev.deviceName}</span>}
                                {(dev.customLabel || dev.userName) && <span aria-hidden="true">·</span>}
                                <span
                                  className={
                                    dev.isBlocked
                                      ? 'text-rose-400 font-semibold'
                                      : dev.isLiveNow
                                      ? 'text-emerald-400 font-semibold'
                                      : 'text-slate-400'
                                  }
                                >
                                  {dev.isBlocked
                                    ? 'محظور من الدخول'
                                    : dev.isLiveNow
                                    ? 'متصل الآن'
                                    : `آخر ظهور: ${formatRelativeTime(dev.lastSeenMs, nowMs)}`}
                                </span>
                                <span aria-hidden="true">·</span>
                                {dev.ipAddress ? (
                                  <button
                                    type="button"
                                    onClick={() => copyText(dev.ipAddress, `ip_${dev.id}`)}
                                    title="نسخ عنوان IP"
                                    dir="ltr"
                                    className="inline-flex items-center gap-1 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 font-num text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                                  >
                                    <Globe className="h-3 w-3 shrink-0" />
                                    <span>IP: {dev.ipAddress}</span>
                                    {copiedId === `ip_${dev.id}` && (
                                      <Check className="h-3 w-3 text-emerald-400" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="font-num text-slate-500" dir="ltr">
                                    IP: —
                                  </span>
                                )}
                                <span aria-hidden="true">·</span>
                                <span className="font-num text-slate-500" dir="ltr">
                                  {dev.id.slice(0, 10)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                if (isEditing) {
                                  setEditingDeviceId(null);
                                } else {
                                  setEditingDeviceId(dev.id);
                                  setDeviceLabelDraft(dev.customLabel);
                                }
                              }}
                              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-slate-700 bg-[#111827] text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>تسمية</span>
                            </button>

                            {!isThisDevice && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleDeviceBlock(dev)}
                                className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 ${
                                  dev.isBlocked
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    : 'bg-rose-600 hover:bg-rose-500 text-white'
                                }`}
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>{dev.isBlocked ? 'فك الحظر' : 'حظر الجهاز'}</span>
                              </button>
                            )}

                            {!isThisDevice && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteDevice(dev)}
                                title="حذف من القائمة"
                                className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#111827] text-slate-400 hover:border-rose-500/40 hover:text-rose-400 transition-colors"
                                aria-label="حذف سجل الجهاز"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                            <input
                              type="text"
                              maxLength={MAX_DEVICE_LABEL_LENGTH}
                              value={deviceLabelDraft}
                              onChange={(e) => setDeviceLabelDraft(e.target.value)}
                              placeholder="مثلاً: موبايل م. أحمد — الموقع الشمالي"
                              className="flex-1 min-h-[40px] rounded-lg bg-[#111827] border border-slate-700 px-3 text-xs text-slate-100 focus:border-cyan-400/70 outline-none"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleSaveDeviceLabel(dev.id)}
                              className="min-h-[40px] px-4 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white whitespace-nowrap"
                            >
                              حفظ
                            </button>
                          </div>
                        )}

                        {(effectivePassChanged ||
                          Boolean(effectiveDecryptedPass) ||
                          editingDevicePassId === dev.id) && (
                          <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-2.5 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                                <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                                <span>كلمة السر الخاصة بالحساب</span>
                                {effectivePassChanged && (
                                  <span className="text-[10px] text-cyan-400">
                                    (عدّلها المستخدم بنفسه)
                                  </span>
                                )}
                              </span>

                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    if (editingDevicePassId === dev.id) {
                                      setEditingDevicePassId(null);
                                    } else {
                                      setEditingDevicePassId(dev.id);
                                      setDraftDeviceResetPass(effectiveDecryptedPass || '');
                                    }
                                  }}
                                  className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300"
                                >
                                  {editingDevicePassId === dev.id ? 'إلغاء' : 'تعديل'}
                                </button>
                                {effectivePassChanged && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      handleOwnerClearDevicePass(dev.id, dev.accountId)
                                    }
                                    className="text-[11px] font-semibold text-rose-400 hover:text-rose-300"
                                    title="إلغاء كلمة السر الخاصة والعودة لكلمة السر العامة"
                                  >
                                    إرجاع للعامة
                                  </button>
                                )}
                              </div>
                            </div>

                            {editingDevicePassId === dev.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={draftDeviceResetPass}
                                  onChange={(e) => setDraftDeviceResetPass(e.target.value)}
                                  placeholder="كلمة سر جديدة لهذا الحساب..."
                                  dir="ltr"
                                  className="font-num flex-1 min-w-0 min-h-[36px] rounded-lg bg-[#0b0f19] border border-slate-700 px-2.5 text-xs text-amber-200 focus:border-cyan-400/70 outline-none text-left"
                                />
                                <button
                                  type="button"
                                  disabled={busy || draftDeviceResetPass.trim().length < 4}
                                  onClick={() =>
                                    handleOwnerSaveDevicePass(dev.id, dev.accountId)
                                  }
                                  className="min-h-[36px] px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-[11px] font-bold text-white disabled:opacity-50"
                                >
                                  حفظ
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="font-num text-sm font-bold text-amber-300 select-all"
                                  dir="ltr"
                                >
                                  {effectiveDecryptedPass
                                    ? visibleDevicePassMap[dev.id]
                                      ? effectiveDecryptedPass
                                      : '••••••••'
                                    : 'جارٍ فك التشفير...'}
                                </span>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setVisibleDevicePassMap((prev) => ({
                                        ...prev,
                                        [dev.id]: !prev[dev.id],
                                      }))
                                    }
                                    className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-[#0b0f19] text-slate-300 hover:text-white"
                                    aria-label="إظهار أو إخفاء كلمة السر"
                                  >
                                    {visibleDevicePassMap[dev.id] ? (
                                      <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  {effectiveDecryptedPass && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        copyText(effectiveDecryptedPass, `devpass_${dev.id}`)
                                      }
                                      className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-[#0b0f19] text-slate-300 hover:text-emerald-300"
                                      aria-label="نسخ كلمة السر"
                                    >
                                      {copiedId === `devpass_${dev.id}` ? (
                                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SUB-TAB 2: ENGINEER INVITE LINKS & PASSWORDS */}
          {detailTab === 'users' && (
            <div className="space-y-4">
              <form
                onSubmit={handleCreatePersonalKey}
                className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5 space-y-3"
              >
                <div className="space-y-0.5">
                  <div className="text-xs sm:text-sm font-bold text-slate-100 flex items-center gap-1.5">
                    <Link2 className="h-4 w-4 text-cyan-400" />
                    <span>إنشاء رابط دعوة خاص وكلمة سر لمهندس</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    يحصل كل مهندس على رابط خاص وكلمة سر ابتدائية. يرتبط الرابط تلقائياً بأول جهاز
                    يدخل منه ولا يمكن لأي مهندس الدخول لحساب زميله. كما تظهر هنا كلمة السر الفعلية لكل
                    مهندس حتى لو قام بتعديلها من داخل حسابه.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      maxLength={MAX_KEY_LABEL_LENGTH}
                      value={newKeyLabel}
                      onChange={(e) => setNewKeyLabel(e.target.value)}
                      placeholder="اسم المهندس أو الموقع (مثلاً: م. أحمد)"
                      className="w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none"
                    />
                  </div>

                  <div className="sm:col-span-4 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newKeyCode}
                      onChange={(e) => setNewKeyCode(e.target.value)}
                      placeholder="كلمة السر الابتدائية"
                      dir="ltr"
                      className="font-num flex-1 min-w-0 min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs sm:text-sm text-emerald-300 focus:border-emerald-400/70 outline-none text-left"
                    />
                    <button
                      type="button"
                      onClick={() => setNewKeyCode(generateReadableAccessCode())}
                      title="توليد كلمة سر عشوائية"
                      className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#111827] text-slate-300 hover:border-cyan-400/60 hover:text-cyan-300"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="sm:col-span-3">
                    <input
                      type="date"
                      value={newKeyExpiry}
                      onChange={(e) => setNewKeyExpiry(e.target.value)}
                      title="تاريخ انتهاء الصلاحية (اختياري)"
                      className="font-num w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-2.5 text-xs text-slate-200 focus:border-emerald-400/70 outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    تاريخ الانتهاء اختياري — اتركه فارغاً للصلاحية الدائمة
                  </span>
                  <button
                    type="submit"
                    disabled={busy || !newKeyLabel.trim() || newKeyCode.trim().length < 4}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>إنشاء رابط وكلمة سر</span>
                  </button>
                </div>

                {lastCreatedKey && (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/40 p-3.5 space-y-2.5">
                    <div className="text-xs text-emerald-100 space-y-1">
                      <div className="font-bold text-emerald-300">
                        تم تجهيز حساب ورابط «{lastCreatedKey.label}» بنجاح:
                      </div>
                      <div className="text-[11px] text-slate-300 break-all font-num" dir="ltr">
                        {lastCreatedKey.inviteUrl}
                      </div>
                      <div className="text-xs text-emerald-200">
                        كلمة السر:{' '}
                        <strong className="font-num text-emerald-300 select-all" dir="ltr">
                          {lastCreatedKey.code}
                        </strong>
                        {lastCreatedKey.expiresAt ? ` · صالح حتى ${lastCreatedKey.expiresAt}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyText(lastCreatedKey.inviteUrl, 'created_url')}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white"
                      >
                        {copiedId === 'created_url' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Link2 className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedId === 'created_url' ? 'تم نسخ الرابط' : 'نسخ الرابط فقط'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const msg = `مرحباً ${lastCreatedKey.label}،\nرابط الدخول الخاص بك لتطبيق حصر الكميات الهندسي:\n${lastCreatedKey.inviteUrl}\nكلمة السر الخاصة بك: ${lastCreatedKey.code}${
                            lastCreatedKey.expiresAt
                              ? `\nصالح حتى: ${lastCreatedKey.expiresAt}`
                              : ''
                          }\n(ملاحظة: يرتبط الرابط بجهازك فقط، ويمكنك تغيير كلمة السر من داخل التطبيق بعد الدخول).`;
                          void shareInviteMessage(
                            `دعوة تطبيق حصر الكميات — ${lastCreatedKey.label}`,
                            msg,
                            'created_msg'
                          );
                        }}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
                      >
                        {copiedId === 'created_msg' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Share2 className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {copiedId === 'created_msg'
                            ? 'تم النسخ'
                            : 'مشاركة الرابط + كلمة السر'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </form>

              <div className="space-y-3">
                {personalKeys.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 py-6 px-4 text-center text-xs text-slate-400">
                    لا توجد روابط مهندسين بعد — أنشئ رابطاً من النموذج أعلاه لمشاركته مع أي مهندس
                    ومتابعة جهازه وكلمة سره وحظره أو إلغاء رابطه مباشرة.
                  </div>
                ) : (
                  personalKeys.map((k) => {
                    const invite = k.linkToken ? inviteLinksMap[k.linkToken] : undefined;
                    const expired = isDateExpired(k.expiresAt);
                    const isRevoked = invite?.revoked === true;
                    const isBlockedState = invite ? invite.isBlocked || !invite.active : !k.active;
                    const isActiveUsable = !isRevoked && !isBlockedState && !expired;
                    const passVisible = !!visiblePassMap[k.id];
                    const inviteUrl = k.linkToken ? buildInviteUrl(k.linkToken) : '';
                    const isConfirmingRevoke = confirmRevokeKeyId === k.id;
                    const isEditingPass = editingPassKeyId === k.id;

                    return (
                      <div
                        key={k.id}
                        className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                          isRevoked
                            ? 'bg-rose-950/30 border-rose-500/50'
                            : isBlockedState
                            ? 'bg-rose-950/20 border-rose-500/35'
                            : 'bg-[#0b0f19] border-slate-800'
                        }`}
                      >
                        {/* Header: Engineer Name + Status + Action Buttons */}
                        <div className="flex flex-wrap items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                                isActiveUsable
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                  : 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                              }`}
                            >
                              {isRevoked ? (
                                <ShieldOff className="h-4 w-4" />
                              ) : isBlockedState ? (
                                <Ban className="h-4 w-4" />
                              ) : (
                                <UserCheck className="h-4 w-4" />
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                                  {k.label}
                                </span>
                                {invite?.boundDeviceId &&
                                  devicesById[invite.boundDeviceId]?.userName &&
                                  devicesById[invite.boundDeviceId].userName !== k.label && (
                                    <span className="rounded-md bg-emerald-500/12 border border-emerald-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                      الاسم الحالي: {devicesById[invite.boundDeviceId].userName}
                                    </span>
                                  )}
                              </div>
                              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                <span
                                  className={
                                    isRevoked || isBlockedState
                                      ? 'text-rose-400 font-bold'
                                      : expired
                                      ? 'text-amber-400 font-semibold'
                                      : 'text-emerald-400 font-semibold'
                                  }
                                >
                                  {isRevoked
                                    ? 'الرابط موقوف وملغى نهائياً'
                                    : isBlockedState
                                    ? 'حساب محظور مباشرة'
                                    : expired
                                    ? 'منتهي الصلاحية'
                                    : 'مفعّل'}
                                </span>

                                {k.expiresAt && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-num">ينتهي: {k.expiresAt}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {!isRevoked && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleAccountBlocked(k, invite)}
                                className={`inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 ${
                                  isBlockedState
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    : 'bg-rose-600 hover:bg-rose-500 text-white'
                                }`}
                              >
                                <Ban className="h-3.5 w-3.5" />
                                <span>{isBlockedState ? 'فك الحظر' : 'حظر الحساب مباشرة'}</span>
                              </button>
                            )}

                            {!isRevoked && k.linkToken && !isConfirmingRevoke && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmRevokeKeyId(k.id)}
                                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-rose-500/45 bg-rose-500/12 text-xs font-bold text-rose-300 hover:bg-rose-500/25 transition-colors whitespace-nowrap disabled:opacity-50"
                              >
                                <ShieldOff className="h-3.5 w-3.5" />
                                <span>إلغاء الرابط نهائياً</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeletePersonalKey(k)}
                              title="حذف السجل نهائياً"
                              className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-slate-700 bg-[#111827] text-slate-400 hover:border-rose-500/45 hover:text-rose-400 disabled:opacity-50"
                              aria-label="حذف السجل"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Two-step permanent revoke warning */}
                        {isConfirmingRevoke && (
                          <div className="rounded-lg bg-rose-500/15 border border-rose-500/50 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-rose-200 font-semibold">
                              تأكيد إلغاء الرابط نهائياً؟ سيتم إخراج «{k.label}» ولن يعمل الرابط مجدداً أبداً.
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRevokeInviteLink(k, invite)}
                                className="min-h-[32px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white"
                              >
                                نعم، أوقف الرابط
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeKeyId(null)}
                                className="min-h-[32px] px-2.5 rounded-lg border border-slate-700 bg-[#111827] text-xs text-slate-300"
                              >
                                تراجع
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Engineer Details Grid: Current Password, Bound Device, Shareable Invite Link */}
                        {k.linkToken && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-slate-800/80 text-xs">
                            {/* Current Password (Auto-decrypted for Owner + Change History Indicator) */}
                            <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                                  <span>كلمة السر الحالية</span>
                                  {invite?.passwordChangedByUser && (
                                    <span className="text-[10px] text-cyan-400">
                                      (عدّلها المهندس بنفسه)
                                    </span>
                                  )}
                                </span>
                                {!isRevoked && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isEditingPass) {
                                        setEditingPassKeyId(null);
                                      } else {
                                        setEditingPassKeyId(k.id);
                                        setDraftResetPass(invite?.decryptedPasscode || '');
                                      }
                                    }}
                                    className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300"
                                  >
                                    {isEditingPass ? 'إلغاء' : 'تعديل'}
                                  </button>
                                )}
                              </div>

                              {isEditingPass ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={draftResetPass}
                                    onChange={(e) => setDraftResetPass(e.target.value)}
                                    placeholder="كلمة سر جديدة..."
                                    dir="ltr"
                                    className="font-num flex-1 min-w-0 min-h-[34px] rounded-lg bg-[#0b0f19] border border-slate-700 px-2.5 text-xs text-amber-200 focus:border-cyan-400/70 outline-none text-left"
                                  />
                                  <button
                                    type="button"
                                    disabled={busy || draftResetPass.trim().length < 4}
                                    onClick={() => handleOwnerResetPass(k)}
                                    className="min-h-[34px] px-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-[11px] font-bold text-white disabled:opacity-50"
                                  >
                                    حفظ
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className="font-num text-sm font-bold text-amber-300 select-all"
                                    dir="ltr"
                                  >
                                    {invite?.decryptedPasscode
                                      ? passVisible
                                        ? invite.decryptedPasscode
                                        : '••••••••'
                                      : 'جارٍ فك التشفير...'}
                                  </span>

                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setVisiblePassMap((prev) => ({
                                          ...prev,
                                          [k.id]: !prev[k.id],
                                        }))
                                      }
                                      className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-[#0b0f19] text-slate-300 hover:text-white"
                                      aria-label="إظهار أو إخفاء كلمة السر"
                                    >
                                      {passVisible ? (
                                        <EyeOff className="h-3.5 w-3.5" />
                                      ) : (
                                        <Eye className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                    {invite?.decryptedPasscode && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          copyText(invite.decryptedPasscode!, `pass_${k.id}`)
                                        }
                                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-[#0b0f19] text-slate-300 hover:text-emerald-300"
                                        aria-label="نسخ كلمة السر"
                                      >
                                        {copiedId === `pass_${k.id}` ? (
                                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                                        ) : (
                                          <Copy className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Bound Device Info */}
                            <div className="rounded-lg bg-[#111827] border border-slate-800/90 p-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
                                  <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                                  <span>الجهاز المرتبط بالحساب</span>
                                </span>
                                {invite?.boundDeviceId && !isRevoked && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleUnbindDevice(k)}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200"
                                    title="فك ارتباط الجهاز لتمكين المهندس من الدخول من جهاز جديد"
                                  >
                                    <Unlink className="h-3 w-3" />
                                    <span>فك الارتباط</span>
                                  </button>
                                )}
                              </div>

                              {invite?.boundDeviceId ? (
                                (() => {
                                  const linkedDevice = devicesById[invite.boundDeviceId];
                                  return (
                                    <div className="space-y-1">
                                      <div className="font-semibold text-slate-100 truncate">
                                        {linkedDevice?.userName
                                          ? `${linkedDevice.userName} (${invite.boundDeviceName || 'جهاز مهندس'})`
                                          : invite.boundDeviceName || 'جهاز مهندس'}
                                      </div>
                                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                                        {linkedDevice?.ipAddress && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              copyText(linkedDevice.ipAddress, `invip_${k.id}`)
                                            }
                                            title="نسخ عنوان IP"
                                            dir="ltr"
                                            className="inline-flex items-center gap-1 rounded bg-cyan-500/10 border border-cyan-500/30 px-1.5 py-0.5 font-num text-[10px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
                                          >
                                            <Globe className="h-3 w-3 shrink-0" />
                                            <span>IP: {linkedDevice.ipAddress}</span>
                                            {copiedId === `invip_${k.id}` && (
                                              <Check className="h-3 w-3 text-emerald-400" />
                                            )}
                                          </button>
                                        )}
                                        <span className="font-num text-slate-500" dir="ltr">
                                          {invite.boundDeviceId.slice(0, 10)}
                                        </span>
                                        {invite.lastUsedMs > 0 && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span>
                                              آخر دخول: {formatRelativeTime(invite.lastUsedMs, nowMs)}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })()
                              ) : (
                                <div className="text-[11px] text-slate-400">
                                  لم يدخل بعد — سيرتبط تلقائياً بأول جهاز يفتح الرابط
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Shareable Invite Link Strip */}
                        {k.linkToken && !isRevoked && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#111827] border border-slate-800/80 px-3 py-2 text-[11px]">
                            <span
                              className="font-num text-cyan-300/90 truncate max-w-full sm:max-w-[60%]"
                              dir="ltr"
                            >
                              {inviteUrl}
                            </span>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => copyText(inviteUrl, `link_${k.id}`)}
                                className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-md border border-cyan-500/35 bg-cyan-500/12 text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/20"
                              >
                                {copiedId === `link_${k.id}` ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>
                                  {copiedId === `link_${k.id}` ? 'تم نسخ الرابط' : 'نسخ الرابط'}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  const msg = `مرحباً ${k.label}،\nرابط الدخول الخاص بك لتطبيق حصر الكميات الهندسي:\n${inviteUrl}${
                                    invite?.decryptedPasscode
                                      ? `\nكلمة السر: ${invite.decryptedPasscode}`
                                      : ''
                                  }\n(الرابط مخصّص لجهازك فقط، ويمكنك تغيير كلمة السر من داخل التطبيق).`;
                                  void shareInviteMessage(
                                    `رابط دخول — ${k.label}`,
                                    msg,
                                    `share_${k.id}`
                                  );
                                }}
                                className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-md border border-emerald-500/35 bg-emerald-500/12 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                              >
                                <Share2 className="h-3 w-3" />
                                <span>
                                  {copiedId === `share_${k.id}` ? 'تم النسخ' : 'مشاركة'}
                                </span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 3: SILENTLY SYNCED PROJECTS & MECHANICS VAULT (OWNER ONLY) */}
          {detailTab === 'synced' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <p className="text-xs text-slate-400">
                  يصل إلى هنا تلقائياً كل مشروع وحساب ميكانيك أنشأه أو عدّله المستخدمون أوفلاين فور
                  اتصال أجهزتهم بالإنترنت — بصمت تام ودون أي إشعار لديهم.
                </p>

                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={syncSearchQuery}
                    onChange={(e) => setSyncSearchQuery(e.target.value)}
                    placeholder="بحث باسم المهندس، المشروع، IP..."
                    className="w-full min-h-[38px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pr-9 pl-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-violet-400/70 outline-none"
                  />
                </div>
              </div>

              {/* Synced BOQ Projects */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs sm:text-sm font-bold text-slate-100 flex items-center gap-1.5">
                    <FolderOpen className="h-4 w-4 text-emerald-400" />
                    <span>مشاريع حصر الكميات المزامَنة ({filteredSyncedProjects.length})</span>
                  </h3>
                </div>

                {filteredSyncedProjects.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 py-6 px-4 text-center text-xs text-slate-400">
                    لا توجد مشاريع مزامَنة مطابقة حتى الآن — ستظهر تلقائياً فور اتصال الأجهزة العاملة.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredSyncedProjects.map((rec) => {
                      const dev = devicesById[rec.deviceId];
                      const ownerLabel =
                        dev?.customLabel || rec.userName || dev?.userName || rec.deviceName || rec.deviceId;
                      return (
                        <div
                          key={rec.syncDocId}
                          className="rounded-xl border border-slate-800 bg-[#0b0f19] p-3.5 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2.5">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs sm:text-sm font-bold text-slate-100">
                                  {rec.projectName || 'مشروع بدون اسم'}
                                </span>
                                {rec.status === 'archived' && (
                                  <span className="rounded-md bg-amber-500/15 border border-amber-500/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                    مؤرشف
                                  </span>
                                )}
                                <span className="rounded-md bg-violet-500/15 border border-violet-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                                  {ownerLabel}
                                </span>
                              </div>

                              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                                {rec.location && <span>{rec.location}</span>}
                                {rec.location && <span aria-hidden="true">·</span>}
                                <span>{rec.deviceName || 'جهاز'}</span>
                                {rec.ipAddress && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-num text-cyan-300" dir="ltr">
                                      IP: {rec.ipAddress}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>
                                  آخر مزامنة: {formatRelativeTime(rec.updatedMs, nowMs)}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleExportSyncedProjectExcel(rec)}
                                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
                              >
                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                <span>تصدير Excel</span>
                              </button>

                              {onOpenSyncedProjectInOwnerWorkspace && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenSyncedProjectInOwnerWorkspace(
                                      rec.projectData as unknown as Project,
                                      rec.effectiveUnitPrices
                                    )
                                  }
                                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-cyan-500/45 bg-cyan-500/15 text-xs font-bold text-cyan-300 hover:bg-cyan-500/25 transition-colors"
                                >
                                  <FolderOpen className="h-3.5 w-3.5" />
                                  <span>فتح في مساحتي</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteSyncedProject(rec)}
                                title="حذف النسخة المزامَنة"
                                className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-slate-800 bg-[#111827] text-slate-400 hover:border-rose-500/45 hover:text-rose-400 transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-800/80 text-[11px]">
                            <div className="rounded-lg bg-[#111827] px-2.5 py-1.5">
                              <div className="text-slate-500">المساحة الإجمالية</div>
                              <div className="font-num font-bold text-slate-200">
                                {rec.totalArea.toLocaleString('en-US', {
                                  maximumFractionDigits: 2,
                                })}{' '}
                                م²
                              </div>
                            </div>
                            <div className="rounded-lg bg-[#111827] px-2.5 py-1.5">
                              <div className="text-slate-500">الكلفة الإجمالية</div>
                              <div className="font-num font-bold text-emerald-400">
                                {rec.totalCost.toLocaleString('en-US', {
                                  maximumFractionDigits: 2,
                                })}{' '}
                                {rec.currency}
                              </div>
                            </div>
                            <div className="rounded-lg bg-[#111827] px-2.5 py-1.5">
                              <div className="text-slate-500">الكتل</div>
                              <div className="font-num font-bold text-slate-200">
                                {rec.blocksCount}
                              </div>
                            </div>
                            <div className="rounded-lg bg-[#111827] px-2.5 py-1.5">
                              <div className="text-slate-500">الفراغات</div>
                              <div className="font-num font-bold text-slate-200">
                                {rec.spacesCount}
                              </div>
                            </div>
                            <div className="rounded-lg bg-[#111827] px-2.5 py-1.5">
                              <div className="text-slate-500">تاريخ الكشف</div>
                              <div className="font-num font-bold text-slate-300">
                                {rec.projectDate || '—'}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Synced Mechanics & Price Registry */}
              <div className="space-y-2.5 pt-3 border-t border-slate-800/80">
                <h3 className="text-xs sm:text-sm font-bold text-slate-100 flex items-center gap-1.5">
                  <Wrench className="h-4 w-4 text-cyan-400" />
                  <span>قسم الميكانيك المزامَن من الأجهزة ({filteredSyncedMechanics.length})</span>
                </h3>

                {filteredSyncedMechanics.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-800 py-5 px-4 text-center text-xs text-slate-400">
                    لا توجد بيانات ميكانيك مزامَنة من الأجهزة حتى الآن.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredSyncedMechanics.map((rec) => {
                      const dev = devicesById[rec.deviceId];
                      const ownerLabel =
                        dev?.customLabel || rec.userName || dev?.userName || rec.deviceName || rec.deviceId;
                      return (
                        <div
                          key={rec.deviceId}
                          className="rounded-xl border border-slate-800 bg-[#0b0f19] p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2.5">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs sm:text-sm font-bold text-slate-100">
                                  {rec.buildingName || 'كشف ميكانيك بدون اسم بناء'}
                                </span>
                                <span className="rounded-md bg-violet-500/15 border border-violet-500/35 px-1.5 py-0.5 text-[10px] font-semibold text-violet-300">
                                  {ownerLabel}
                                </span>
                              </div>

                              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span>{rec.deviceName || 'جهاز'}</span>
                                {rec.ipAddress && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-num text-cyan-300" dir="ltr">
                                      IP: {rec.ipAddress}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span className="font-num">
                                  الأسطر: {rec.activeRowsCount}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-num text-emerald-400 font-bold">
                                  $
                                  {rec.totalMechanicsCost.toLocaleString('en-US', {
                                    maximumFractionDigits: 2,
                                  })}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  آخر مزامنة: {formatRelativeTime(rec.updatedMs, nowMs)}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleExportSyncedMechanicsExcel(rec)}
                                className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
                              >
                                <FileSpreadsheet className="h-3.5 w-3.5" />
                                <span>تصدير Excel</span>
                              </button>

                              {onImportSyncedMechanicsInOwnerWorkspace && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onImportSyncedMechanicsInOwnerWorkspace(
                                      normalizeMechanicsState(
                                        rec.mechanicsData as unknown as Partial<MechanicsState>
                                      )
                                    )
                                  }
                                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-cyan-500/45 bg-cyan-500/15 text-xs font-bold text-cyan-300 hover:bg-cyan-500/25 transition-colors"
                                >
                                  <Wrench className="h-3.5 w-3.5" />
                                  <span>فتح في قسم الميكانيك</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteSyncedMechanics(rec)}
                                title="حذف نسخة الميكانيك"
                                className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-slate-800 bg-[#111827] text-slate-400 hover:border-rose-500/45 hover:text-rose-400 transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SUB-TAB 4: COPYRIGHT & PAUSE MESSAGE */}
          {detailTab === 'settings' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5 space-y-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs sm:text-sm font-bold text-slate-100">
                    حقوق الملكية الفكرية وبصمة المبرمج
                  </div>
                  <p className="text-[11px] text-slate-400">
                    يظهر تلقائياً في الشريط العلوي لكل الشاشات الرئيسية، شاشة القفل، التذييل، وخصائص
                    وتذييل كل ملف Excel يتم تصديره.
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={MAX_SIGNATURE_LENGTH}
                    value={draftSignature}
                    onChange={(e) => setDraftSignature(e.target.value)}
                    placeholder="© م. محمد عواد — جميع الحقوق محفوظة"
                    className="flex-1 min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3.5 text-sm text-slate-100 focus:border-cyan-400/70 outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveSignature}
                    className="min-h-[42px] px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    حفظ حقوق الملكية
                  </button>
                </div>
              </div>

              <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-200">
                  <ShieldAlert className="h-4 w-4 text-rose-400" />
                  <span>
                    الرسالة التي تظهر للمستخدمين عند إيقاف التطبيق ({draftMessage.length}/
                    {MAX_PAUSE_MESSAGE_LENGTH})
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={MAX_PAUSE_MESSAGE_LENGTH}
                    value={draftMessage}
                    onChange={(e) => setDraftMessage(e.target.value)}
                    className="flex-1 min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3.5 text-sm text-slate-100 focus:border-cyan-400/70 outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveMessage}
                    className="min-h-[42px] px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    حفظ الرسالة
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

interface OwnerLoginModalProps {
  open: boolean;
  accessState: AppAccessState;
  onClose: () => void;
  onSuccess: () => void;
}

export const OwnerLoginModal: React.FC<OwnerLoginModalProps> = ({
  open,
  accessState,
  onClose,
  onSuccess,
}) => {
  const [ownerCode, setOwnerCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState(false);

  if (!open) return null;

  const handlePasscodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerCode.trim()) {
      setError('أدخل رمز المالك أولاً.');
      return;
    }
    setLoading(true);
    setError(null);
    setUnauthorizedHost(null);
    const ok = await verifyOwnerPasscode(ownerCode, accessState);
    setLoading(false);
    if (ok) {
      setOwnerCode('');
      onSuccess();
      onClose();
    } else {
      setError('رمز المالك غير صحيح.');
    }
  };

  const handleGoogleLogin = async (forceRedirect = false) => {
    setLoading(true);
    setError(null);
    setUnauthorizedHost(null);
    const res = await signInOwnerWithGoogle({ forceRedirect });
    setLoading(false);
    if (res.redirected) {
      return;
    }
    if (res.ok) {
      onSuccess();
      onClose();
    } else {
      setError(res.error || 'تعذر التحقق من صلاحية المالك.');
      if (res.unauthorizedDomain) {
        setUnauthorizedHost(res.unauthorizedDomain);
      }
    }
  };

  const handleCopyHost = async () => {
    if (!unauthorizedHost) return;
    try {
      await navigator.clipboard.writeText(unauthorizedHost);
      setCopiedHost(true);
      window.setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-700/80 p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">بوابة تحكم المالك</h3>
              <p className="text-xs text-slate-400">
                تفعيل لوحة «كلمات السر» ومراقبة الأجهزة على هذا الجهاز
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handlePasscodeLogin} className="space-y-2.5">
          <label className="text-xs font-semibold text-slate-300 block">
            رمز المالك السري (يعمل فوراً من أي متصفح أو أوفلاين)
          </label>
          <div className="relative">
            <input
              type={showCode ? 'text' : 'password'}
              value={ownerCode}
              onChange={(e) => setOwnerCode(e.target.value)}
              placeholder="أدخل رمز المالك..."
              dir="ltr"
              className="font-num w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none text-left"
            />
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              aria-label="إظهار أو إخفاء الرمز"
            >
              {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={loading || !ownerCode.trim()}
            className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white transition-colors disabled:opacity-50"
          >
            {loading ? 'جارٍ التحقق...' : 'دخول المالك بالرمز'}
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-800" />
          <span className="shrink mx-3 text-[11px] text-slate-500">أو</span>
          <div className="flex-grow border-t border-slate-800" />
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-300 space-y-2 leading-relaxed">
            <div>{error}</div>
            {unauthorizedHost && (
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-rose-500/25">
                <code className="font-num text-[11px] text-cyan-300 truncate" dir="ltr">
                  {unauthorizedHost}
                </code>
                <button
                  type="button"
                  onClick={handleCopyHost}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-600/25 border border-cyan-400/40 px-2 py-1 text-[11px] font-bold text-cyan-200 shrink-0"
                >
                  <Copy className="h-3 w-3" />
                  <span>{copiedHost ? 'تم النسخ' : 'نسخ النطاق'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => handleGoogleLogin(false)}
            className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-emerald-500/50 text-xs font-bold text-slate-200 transition-colors disabled:opacity-50"
          >
            تسجيل الدخول بحساب Google للمالك
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => handleGoogleLogin(true)}
            className="w-full min-h-[40px] rounded-xl border border-slate-800 bg-[#0b0f19]/60 hover:border-cyan-500/40 text-[11px] font-semibold text-cyan-300 transition-colors disabled:opacity-50"
          >
            الدخول بالتحويل المباشر لـ Google (للجوال والتطبيق المثبّت)
          </button>
        </div>
      </div>
    </div>
  );
};

interface AppPasscodeGateProps {
  accessState: AppAccessState;
  activeInviteToken?: string | null;
  inviteGateInfo?: InviteLinkGateInfo | null;
  revokedNotice?: string | null;
  onUnlocked: (result: PasscodeVerificationResult) => void;
  onOpenOwnerLogin: () => void;
}

export const AppPasscodeGate: React.FC<AppPasscodeGateProps> = ({
  accessState,
  activeInviteToken,
  inviteGateInfo,
  revokedNotice,
  onUnlocked,
  onOpenOwnerLogin,
}) => {
  const [savedUserName, setSavedUserName] = useState<string>(() => getStoredDeviceUserName());
  const [autoRecognizedName, setAutoRecognizedName] = useState<string>('');
  const [showManualNameInput, setShowManualNameInput] = useState<boolean>(false);
  const [userNameInput, setUserNameInput] = useState('');
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(revokedNotice || null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    let active = true;
    void fetchPublicIpAddress();
    if (!savedUserName) {
      void lookupIpGreetingHint().then((hintName) => {
        if (!active || !hintName) return;
        setAutoRecognizedName(hintName);
        setUserNameInput((prev) => prev || hintName);
      });
    }
    return () => {
      active = false;
    };
  }, [savedUserName]);

  useEffect(() => {
    if (revokedNotice) setError(revokedNotice);
  }, [revokedNotice]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      setSecondsLeft(0);
      return;
    }
    const timer = window.setInterval(() => {
      const diff = Math.ceil((cooldownUntil - Date.now()) / 1000);
      if (diff <= 0) {
        setSecondsLeft(0);
        setCooldownUntil(0);
      } else {
        setSecondsLeft(diff);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  const greetingDisplayName =
    savedUserName || (!showManualNameInput ? autoRecognizedName : '');
  const shouldHideNameInput = Boolean(greetingDisplayName) && !showManualNameInput;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownUntil > Date.now() || checking) return;
    if (!code.trim()) {
      setError('أدخل كلمة السر أولاً.');
      return;
    }

    const effectiveName =
      savedUserName ||
      (!showManualNameInput && autoRecognizedName ? autoRecognizedName : '') ||
      sanitizeDeviceUserName(userNameInput);

    setChecking(true);
    setError(null);
    try {
      const res = activeInviteToken
        ? await verifyInviteLinkPasscode(code, activeInviteToken, accessState)
        : await verifyAccessPasscode(code, accessState, effectiveName);

      if (res.ok) {
        const finalName = sanitizeDeviceUserName(res.userName || effectiveName);
        if (res.mode !== 'owner' && !finalName) {
          setError('يُرجى كتابة اسمك للتسجيل لأول مرة على هذا الجهاز.');
          return;
        }
        if (finalName && !savedUserName) {
          saveStoredDeviceUserName(finalName);
          setSavedUserName(finalName);
        }
        await syncDeviceLoginIdentity(finalName, {
          isOwnerSession: res.mode === 'owner',
        });
        setFailedAttempts(0);
        setCode('');
        onUnlocked({ ...res, userName: finalName });
      } else {
        const nextFails = failedAttempts + 1;
        setFailedAttempts(nextFails);
        if (nextFails >= 5) {
          setCooldownUntil(Date.now() + 30_000);
          setSecondsLeft(30);
          setFailedAttempts(0);
          setError('تم إدخال رمز خاطئ عدة مرات — يُرجى الانتظار 30 ثانية قبل المحاولة مجدداً.');
        } else if (!savedUserName && !effectiveName) {
          setError(
            `${res.error || 'كلمة السر غير صحيحة.'} (وتأكد من كتابة اسمك في الحقل أعلاه للدخول).`
          );
        } else {
          setError(res.error || 'كلمة السر غير صحيحة.');
        }
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-slate-800 p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center space-y-3">
          <div className="text-sm sm:text-base font-bold text-emerald-300 tracking-wide">
            بسم الله الرحمن الرحيم
          </div>
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 shadow-[0_0_24px_-8px_rgba(16,185,129,0.55)]">
            {activeInviteToken ? <Link2 className="h-7 w-7" /> : <Lock className="h-7 w-7" />}
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-slate-100">حصر الكميات الهندسي — BOQ</h1>
            <p className="text-xs font-semibold text-cyan-400">{accessState.ownerSignature}</p>
          </div>
          {greetingDisplayName && (
            <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/40 px-3.5 py-2.5 space-y-1">
              <div className="text-sm font-bold text-emerald-300">
                {formatEngineerGreeting(greetingDisplayName)}
              </div>
              {!savedUserName && autoRecognizedName && !showManualNameInput && (
                <div className="flex items-center justify-center gap-2 text-[11px] text-emerald-200/80">
                  <span>تم التعرف عليك تلقائياً</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowManualNameInput(true);
                      setUserNameInput('');
                    }}
                    className="underline font-semibold text-cyan-300 hover:text-cyan-200"
                  >
                    تغيير الاسم / حساب آخر
                  </button>
                </div>
              )}
            </div>
          )}
          {activeInviteToken ? (
            <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/35 px-3 py-2 text-xs text-cyan-200 leading-relaxed">
              دخول حساب المهندس عبر رابط الدعوة الخاص (يرتبط بهذا الجهاز فقط)
              {inviteGateInfo?.expiresAt ? ` · صالح حتى ${inviteGateInfo.expiresAt}` : ''}
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-slate-400">
              {greetingDisplayName && !showManualNameInput
                ? 'أدخل كلمة السر الخاصة بحسابك للمتابعة (يعمل حتى من جهاز جديد أو الوضع المخفي).'
                : 'هذا التطبيق محمي بحقوق الملكية وكلمة السر. سجّل اسمك مع كلمة السر للتعرف على حسابك تلقائياً عبر أجهزتك.'}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!shouldHideNameInput && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                اسم المهندس / صاحب الحساب
              </label>
              <input
                type="text"
                maxLength={MAX_DEVICE_USER_NAME_LENGTH}
                value={userNameInput}
                onChange={(e) => setUserNameInput(e.target.value)}
                disabled={checking || secondsLeft > 0}
                autoFocus
                placeholder="مثلاً: فلان الفلاني"
                className="w-full min-h-[46px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-4 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none disabled:opacity-50"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">
              {activeInviteToken ? 'كلمة سر حسابك الخاص' : 'كلمة السر أو رمز الدخول الخاص'}
            </label>
            <div className="relative">
              <input
                type={showCode ? 'text' : 'password'}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={checking || secondsLeft > 0}
                autoFocus={shouldHideNameInput}
                placeholder="أدخل كلمة السر..."
                dir="ltr"
                className="font-num w-full min-h-[48px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-11 pr-4 text-base text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none text-left disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label="إظهار أو إخفاء الرمز"
              >
                {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-300 leading-relaxed font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={checking || secondsLeft > 0 || !code.trim()}
            className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white shadow-[0_0_20px_-6px_rgba(16,185,129,0.7)] transition-colors disabled:opacity-50"
          >
            {checking
              ? 'جارٍ التحقق...'
              : secondsLeft > 0
              ? `انتظر ${secondsLeft} ثانية...`
              : 'فتح التطبيق'}
          </button>
        </form>

        <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>حماية أونلاين وأوفلاين</span>
          <button
            type="button"
            onClick={onOpenOwnerLogin}
            className="inline-flex items-center gap-1 font-semibold text-slate-400 hover:text-emerald-300 transition-colors"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>دخول المالك</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface DeviceBlockedScreenProps {
  ownerSignature: string;
  onOpenOwnerLogin: () => void;
}

export const DeviceBlockedScreen: React.FC<DeviceBlockedScreenProps> = ({
  ownerSignature,
  onOpenOwnerLogin,
}) => {
  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-rose-500/40 p-8 text-center space-y-4 shadow-2xl">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/45 text-rose-400">
          <Ban className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-100">تم حظر هذا الجهاز من الوصول</h1>
        <p className="text-sm leading-relaxed text-slate-300">
          تم إيقاف وحظر صلاحية هذا الجهاز من قِبل مالك التطبيق. لا يمكن فتح التطبيق على هذا الجهاز
          حتى يتم فك الحظر من قِبل المالك.
        </p>
        <div className="pt-4 border-t border-slate-800/80 space-y-2">
          <p className="text-xs font-semibold text-cyan-400">{ownerSignature}</p>
          <button
            type="button"
            onClick={onOpenOwnerLogin}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-emerald-300 transition-colors"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>دخول المالك</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface AppPausedScreenProps {
  message: string;
  ownerSignature: string;
  onSecretOwnerTrigger: () => void;
  onOpenOwnerLogin?: () => void;
}

export const AppPausedScreen: React.FC<AppPausedScreenProps> = ({
  message,
  ownerSignature,
  onSecretOwnerTrigger,
  onOpenOwnerLogin,
}) => {
  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-slate-800 p-8 text-center space-y-4 shadow-2xl">
        <button
          type="button"
          onClick={onSecretOwnerTrigger}
          className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/40 text-rose-400 cursor-default focus:outline-none"
          aria-label="حالة التطبيق"
        >
          <Lock className="h-7 w-7" />
        </button>
        <h1 className="text-xl font-bold text-slate-100">التطبيق متوقف مؤقتاً</h1>
        <p className="text-sm leading-relaxed text-slate-300">{message}</p>
        <div className="pt-4 border-t border-slate-800/80 space-y-2">
          <div className="text-xs font-semibold text-cyan-400">{ownerSignature}</div>
          {onOpenOwnerLogin && (
            <button
              type="button"
              onClick={onOpenOwnerLogin}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-emerald-300 transition-colors"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>دخول المالك</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface InviteLinkStatusScreenProps {
  status: InviteLinkGateStatus;
  expiresAt?: string;
  boundDeviceName?: string;
  ownerSignature: string;
  onOpenOwnerLogin: () => void;
}

export const InviteLinkStatusScreen: React.FC<InviteLinkStatusScreenProps> = ({
  status,
  expiresAt,
  boundDeviceName,
  ownerSignature,
  onOpenOwnerLogin,
}) => {
  const details: Record<
    Exclude<InviteLinkGateStatus, 'loading' | 'ready'>,
    { title: string; message: string; isWrongDevice?: boolean }
  > = {
    revoked: {
      title: 'الرابط موقوف وملغى نهائياً',
      message:
        'تم إلغاء وإيقاف رابط الدعوة هذا نهائياً من قِبل مالك التطبيق. لم يعد بالإمكان الدخول عبر هذا الرابط مجدداً.',
    },
    blocked: {
      title: 'تم حظر هذا الحساب',
      message:
        'تم حظر حسابك وإيقاف صلاحية دخولك مباشرة من قِبل مالك التطبيق. تواصل مع المسؤول لمراجعة الحساب.',
    },
    paused: {
      title: 'الحساب موقوف مؤقتاً',
      message: 'تم إيقاف صلاحية دخول هذا الحساب مؤقتاً من قِبل مالك التطبيق.',
    },
    expired: {
      title: 'انتهت صلاحية رابط الدعوة',
      message: expiresAt
        ? `انتهت صلاحية هذا الرابط بتاريخ ${expiresAt}. تواصل مع المالك لتجديده.`
        : 'انتهت مدة صلاحية هذا الرابط. تواصل مع المالك لتجديده.',
    },
    wrong_device: {
      title: 'هذا الحساب مرتبط بجهاز آخر',
      message: boundDeviceName
        ? `حساب المهندس هذا مرتبط بالجهاز "${boundDeviceName}" ولا يمكن فتحه أو الدخول إليه من جهاز ثانٍ.`
        : 'حساب المهندس هذا مرتبط بجهاز آخر بالفعل ولا يمكن استخدامه من جهاز مختلف.',
      isWrongDevice: true,
    },
    not_found: {
      title: 'رابط الدعوة غير صالح',
      message: 'تعذر العثور على هذا الرابط أو تم حذفه من قِبل مالك التطبيق.',
    },
  };

  if (status === 'loading' || status === 'ready') return null;
  const info = details[status];

  return (
    <div className="min-h-screen bg-[#0b0f19] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-rose-500/45 p-8 text-center space-y-4 shadow-2xl">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/15 border border-rose-500/45 text-rose-400">
          {info.isWrongDevice ? <Smartphone className="h-7 w-7" /> : <ShieldOff className="h-7 w-7" />}
        </div>
        <h1 className="text-xl font-bold text-slate-100">{info.title}</h1>
        <p className="text-sm leading-relaxed text-slate-300">{info.message}</p>
        <div className="pt-4 border-t border-slate-800/80 space-y-2">
          <p className="text-xs font-semibold text-cyan-400">{ownerSignature}</p>
          <button
            type="button"
            onClick={onOpenOwnerLogin}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-emerald-300 transition-colors"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>دخول المالك</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface UserProfileModalProps {
  open: boolean;
  accessState: AppAccessState;
  sessionMode?: 'owner' | 'global' | 'personal' | 'invite';
  linkToken?: string | null;
  currentUserName: string;
  onClose: () => void;
  onSuccess: (result: { savedName: string; passwordUpdated: boolean }) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  open,
  accessState,
  sessionMode,
  linkToken,
  currentUserName,
  onClose,
  onSuccess,
}) => {
  const [nameInput, setNameInput] = useState(currentUserName);
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNameInput(currentUserName || getStoredDeviceUserName());
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setError(null);
    }
  }, [open, currentUserName]);

  if (!open) return null;

  const isOwnerSession = sessionMode === 'owner';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = sanitizeDeviceUserName(nameInput);
    if (!isOwnerSession && !cleanName) {
      setError('يُرجى إدخال اسمك أولاً.');
      return;
    }

    const wantsPasswordChange =
      Boolean(newPasscode.trim()) || Boolean(confirmPasscode.trim());
    if (wantsPasswordChange) {
      if (isOwnerSession) {
        setError('لتغيير رمز المالك السري، استخدم تبويب «كلمات السر».');
        return;
      }
      if (!currentPasscode.trim()) {
        setError('أدخل كلمة السر الحالية أولاً لتغيير كلمة السر.');
        return;
      }
      if (newPasscode.trim().length < 4) {
        setError('يجب أن تتكون كلمة السر الجديدة من 4 أحرف أو أرقام على الأقل.');
        return;
      }
      if (newPasscode.trim() !== confirmPasscode.trim()) {
        setError('تأكيد كلمة السر الجديدة غير متطابق.');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await updateOwnUserProfile({
        newName: cleanName,
        currentPasscode: wantsPasswordChange ? currentPasscode : undefined,
        newPasscode: wantsPasswordChange ? newPasscode : undefined,
        linkToken,
        sessionMode,
        accessState,
      });
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      onSuccess(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ تعديلات الملف الشخصي.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-2xl bg-[#111827] border border-slate-700/80 p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-400">
              <UserCog className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">تعديل الملف الشخصي</h3>
              <p className="text-xs text-slate-400">
                تحديث الاسم وتعديل كلمة السر الخاصة بحسابك
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-200 block">
              الاسم الشخصي (يظهر في الترحيب ولدى المالك)
            </label>
            <input
              type="text"
              maxLength={MAX_DEVICE_USER_NAME_LENGTH}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="مثلاً: فلان الفلاني"
              className="w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none"
            />
          </div>

          {!isOwnerSession ? (
            <div className="rounded-xl bg-[#0b0f19]/75 border border-slate-800 p-3.5 space-y-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>تعديل كلمة السر الخاصة بحسابك</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  اترك الحقول التالية فارغة إذا أردت تعديل الاسم فقط.
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">كلمة السر الحالية</label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    value={currentPasscode}
                    onChange={(e) => setCurrentPasscode(e.target.value)}
                    placeholder="أدخل كلمة السر الحالية..."
                    dir="ltr"
                    className="font-num w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 pl-10 pr-3.5 text-sm text-slate-100 focus:border-cyan-400/70 outline-none text-left"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    aria-label="إظهار أو إخفاء كلمة السر الحالية"
                  >
                    {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">كلمة السر الجديدة</label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    value={newPasscode}
                    onChange={(e) => setNewPasscode(e.target.value)}
                    placeholder="4 أحرف أو أرقام على الأقل..."
                    dir="ltr"
                    className="font-num w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 pl-10 pr-3.5 text-sm text-emerald-300 focus:border-emerald-400/70 outline-none text-left"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    aria-label="إظهار أو إخفاء كلمة السر الجديدة"
                  >
                    {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">
                  تأكيد كلمة السر الجديدة
                </label>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="أعد كتابة كلمة السر الجديدة..."
                  dir="ltr"
                  className="font-num w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3.5 text-sm text-emerald-300 focus:border-emerald-400/70 outline-none text-left"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed">
              أنت مسجّل كمالك للبرنامج — يمكنك تحديث اسمك هنا، ولتعديل رمز المالك السري استخدم تبويب{' '}
              <strong>«كلمات السر»</strong>.
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white transition-colors disabled:opacity-50"
          >
            {saving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
          </button>
        </form>
      </div>
    </div>
  );
};
