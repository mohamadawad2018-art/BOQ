import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Building2,
  Calculator,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Download,
  Edit3,
  FileSpreadsheet,
  Images,
  KeyRound,
  Lock,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Sun,
  Table2,
  Trash2,
  Upload,
  UserCog,
  Wrench,
  X,
} from 'lucide-react';
import { BlockCard } from './components/BlockCard';
import { BOQSummaryView } from './components/BOQSummaryView';
import { LiveDateTimeBadge } from './components/LiveDateTimeBadge';
import { MechanicsSection } from './components/mechanics/MechanicsSection';
import { ConfirmModal } from './components/NumericInput';
import { ThemeCustomizerModal } from './components/ThemeCustomizerModal';
import {
  AppPasscodeGate,
  AppPausedScreen,
  DeviceBlockedScreen,
  InviteLinkStatusScreen,
  OwnerLoginModal,
  PasswordsAdminView,
  UserProfileModal,
} from './components/OwnerAccessControl';
import { PhotoArchiveView } from './components/PhotoArchiveView';
import { PricingView } from './components/PricingView';
import { ProjectsRegistryView } from './components/ProjectsRegistryView';
import {
  MobileOfflineInstallBanner,
  OfflineBanner,
  PWAInstallButton,
} from './components/PWAInstallButton';
import { ResetProjectModal } from './components/ResetProjectModal';
import { TrashDrawer } from './components/TrashDrawer';
import { exportBlockToExcel, exportProjectToExcel } from './services/excelExportService';
import {
  type AppAccessState,
  captureInviteTokenFromUrl,
  clearPendingGoogleRedirect,
  fetchAccessControlFromServer,
  fetchActiveInviteLinkFromServer,
  fetchCurrentDeviceBlockedFromServer,
  fetchPersonalPassStatusFromServer,
  formatEngineerGreeting,
  getStoredDeviceUserName,
  hasPendingGoogleRedirect,
  type InviteLinkGateInfo,
  loadCachedAccessState,
  loadCachedDeviceBlocked,
  type PasscodeVerificationResult,
  registerAndWatchCurrentDevice,
  resolveOwnerGoogleRedirect,
  saveStoredInviteToken,
  setActiveProjectNameForPresence,
  subscribeToAccessControl,
  subscribeToActiveInviteLink,
  subscribeToOwnerAuth,
  subscribeToPersonalPassStatus,
} from './services/firebaseService';
import {
  flushSilentOwnerSync,
  hasPendingOwnerSync,
  scheduleSilentOwnerSync,
} from './services/offlineSyncService';
import {
  loadPersistedUnlockSession,
  loadUiResumeState,
  savePersistedUnlockSession,
  saveScrollResume,
  updateUiResumeState,
} from './services/sessionResumeService';
import {
  createBlankProject,
  createDefaultPriceRegistry,
  createNewBlock,
  storageService,
} from './services/storageService';
import {
  type AppThemeConfig,
  applyThemeToDocument,
  DARK_THEME_PRESET,
  LIGHT_THEME_PRESET,
  loadThemeConfig,
  saveThemeConfig,
} from './services/themeService';
import {
  AppWorkspaceState,
  Block,
  Floor,
  PriceChangeLogEntry,
  Project,
  Space,
  TrashItem,
} from './types/boq';
import { createId, getEffectiveUnitPrices } from './utils/calculations';
import { normalizeMechanicsState } from './utils/mechanicsDefaults';

type ActiveTab =
  | 'survey'
  | 'summary'
  | 'pricing'
  | 'mechanics'
  | 'photos'
  | 'registry'
  | 'passwords';

interface ToastMessage {
  id: string;
  text: string;
  undoTrashItem?: TrashItem;
}

export default function App() {
  const [initialUiResume] = useState(() => loadUiResumeState());
  const [workspace, setWorkspace] = useState<AppWorkspaceState>(() => storageService.load());
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => initialUiResume.activeTab || 'survey');
  const [trashOpen, setTrashOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [projectInfoExpanded, setProjectInfoExpanded] = useState(() => {
    if (typeof initialUiResume.projectInfoExpanded === 'boolean') {
      return initialUiResume.projectInfoExpanded;
    }
    const initial =
      workspace.projects.find((p) => p.id === workspace.activeProjectId) || workspace.projects[0];
    return !initial?.name?.trim();
  });
  const [toolsExpanded, setToolsExpanded] = useState(() => Boolean(initialUiResume.toolsExpanded));
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [isFirebaseOwner, setIsFirebaseOwner] = useState(false);
  const [ownerLoginOpen, setOwnerLoginOpen] = useState(false);
  const [accessState, setAccessState] = useState<AppAccessState>(() => loadCachedAccessState());
  const [isDeviceBlocked, setIsDeviceBlocked] = useState<boolean>(() => loadCachedDeviceBlocked());
  const [activeInviteToken, setActiveInviteToken] = useState<string | null>(() =>
    captureInviteTokenFromUrl()
  );
  const [inviteGateInfo, setInviteGateInfo] = useState<InviteLinkGateInfo | null>(null);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [deviceUserName, setDeviceUserName] = useState<string>(() => getStoredDeviceUserName());
  const [themeConfig, setThemeConfig] = useState<AppThemeConfig>(() => loadThemeConfig());
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  // Persisted locally with strict revocation/version checks so refresh/crash/offline reopen resumes seamlessly
  const [unlockedSession, setUnlockedSession] = useState<{
    mode: 'owner' | 'global' | 'personal' | 'invite';
    version: number;
    inviteVersion?: number;
    passLookupId?: string;
    linkToken?: string;
  } | null>(() => loadPersistedUnlockSession(accessState, isDeviceBlocked, activeInviteToken));
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);
  const [showWelcomeBanner, setShowWelcomeBanner] = useState(true);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const isOwnerSession = unlockedSession?.mode === 'owner';
  const isOwner =
    isOwnerSession ||
    (!unlockedSession && !activeInviteToken && !accessState.passcodeEnabled && isFirebaseOwner);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const secretTapCountRef = useRef<number>(0);
  const secretTapTimerRef = useRef<number | null>(null);
  const unlockedSessionRef = useRef(unlockedSession);
  const activeInviteTokenRef = useRef(activeInviteToken);
  const accessStateRef = useRef(accessState);
  accessStateRef.current = accessState;
  const initialWorkspaceRef = useRef(workspace);
  const didMutateWorkspaceRef = useRef(false);
  const hasCompletedMountRecoveryRef = useRef(false);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const projectInfoExpandedRef = useRef(projectInfoExpanded);
  projectInfoExpandedRef.current = projectInfoExpanded;
  const toolsExpandedRef = useRef(toolsExpanded);
  toolsExpandedRef.current = toolsExpanded;
  const hasRestoredScrollRef = useRef(false);
  const scrollTrackingArmedRef = useRef(false);

  useEffect(() => {
    activeInviteTokenRef.current = activeInviteToken;
  }, [activeInviteToken]);

  useEffect(() => {
    unlockedSessionRef.current = unlockedSession;
    savePersistedUnlockSession(unlockedSession);
  }, [unlockedSession]);

  useEffect(() => {
    updateUiResumeState({
      activeTab,
      projectInfoExpanded,
      toolsExpanded,
    });
  }, [activeTab, projectInfoExpanded, toolsExpanded]);

  // Apply and persist theme colors immediately
  useEffect(() => {
    applyThemeToDocument(themeConfig);
    saveThemeConfig(themeConfig);
  }, [themeConfig]);

  // Crash-recovery: if IndexedDB shadow holds a newer snapshot (e.g. abrupt power loss), restore it
  useEffect(() => {
    let cancelled = false;
    void storageService.recoverNewerFromShadow().then((recovered) => {
      hasCompletedMountRecoveryRef.current = true;
      if (!cancelled && recovered && !didMutateWorkspaceRef.current) {
        setWorkspace(recovered);
        void flushSilentOwnerSync(recovered);
      } else if (!cancelled) {
        void flushSilentOwnerSync(workspaceRef.current);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Instant 100% offline auto-save on every state change (+ silent background cloud sync queue)
  useEffect(() => {
    if (workspace === initialWorkspaceRef.current) return;
    didMutateWorkspaceRef.current = true;
    storageService.save(workspace);
    scheduleSilentOwnerSync(workspace);
  }, [workspace]);

  // Emergency synchronous persistence & scroll tracking across refresh, backgrounding, or abrupt shutdown
  useEffect(() => {
    let scrollTimer: number | null = null;
    const handleScroll = () => {
      if (!scrollTrackingArmedRef.current) return;
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
      }
      scrollTimer = window.setTimeout(() => {
        saveScrollResume(window.scrollY);
      }, 150);
    };

    const flushOnLifecycleExit = () => {
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
        scrollTimer = null;
      }
      if (didMutateWorkspaceRef.current || hasCompletedMountRecoveryRef.current) {
        storageService.save(workspaceRef.current);
      }
      updateUiResumeState({
        activeTab: activeTabRef.current,
        projectInfoExpanded: projectInfoExpandedRef.current,
        toolsExpanded: toolsExpandedRef.current,
        ...(scrollTrackingArmedRef.current
          ? { scrollY: Math.max(0, Math.round(window.scrollY)) }
          : {}),
      });
    };

    const handleVisibilityFlush = () => {
      if (document.visibilityState === 'hidden') {
        flushOnLifecycleExit();
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', flushOnLifecycleExit);
    window.addEventListener('beforeunload', flushOnLifecycleExit);
    document.addEventListener('visibilitychange', handleVisibilityFlush);

    return () => {
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
      }
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', flushOnLifecycleExit);
      window.removeEventListener('beforeunload', flushOnLifecycleExit);
      document.removeEventListener('visibilitychange', handleVisibilityFlush);
    };
  }, []);

  // Ensure non-owners can never remain on the owner-only passwords tab
  useEffect(() => {
    if (!isOwner && activeTab === 'passwords') {
      setActiveTab('survey');
    }
  }, [isOwner, activeTab]);

  // Subscribe to Firebase owner auth, global remote access control, and current device silent presence/block status
  useEffect(() => {
    const unsubAuth = subscribeToOwnerAuth((_user, ownerFlag) => {
      setIsFirebaseOwner(ownerFlag);
      if (ownerFlag && hasPendingGoogleRedirect()) {
        clearPendingGoogleRedirect();
        setRevokedNotice(null);
        setUnlockedSession({
          mode: 'owner',
          version: accessStateRef.current.passcodeVersion,
        });
        setOwnerLoginOpen(false);
        setShowWelcomeBanner(true);
        setActiveTab('passwords');
        showToast('تم تسجيل دخول المالك عبر Google بنجاح');
      }
    });
    void resolveOwnerGoogleRedirect().then((res) => {
      if (!res) return;
      if (res.ok) {
        setRevokedNotice(null);
        setUnlockedSession({
          mode: 'owner',
          version: accessStateRef.current.passcodeVersion,
        });
        setOwnerLoginOpen(false);
        setShowWelcomeBanner(true);
        setActiveTab('passwords');
        showToast('تم تسجيل دخول المالك عبر Google بنجاح');
      } else {
        setOwnerLoginOpen(true);
        showToast(res.error || 'تعذر تسجيل الدخول عبر Google');
      }
    });
    const unsubAccess = subscribeToAccessControl((nextState) => {
      setAccessState(nextState);
    });
    const unsubDevice = registerAndWatchCurrentDevice((blocked) => {
      setIsDeviceBlocked(blocked);
      if (blocked) {
        setUnlockedSession(null);
      }
    });

    // Force fresh server sync immediately on reconnect (offline -> online) or tab resume
    // so users who were offline during a "Force Logout All" are kicked out immediately with password prompt
    const syncFromServerOnReconnect = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const [freshPolicy, freshBlocked] = await Promise.all([
        fetchAccessControlFromServer(),
        fetchCurrentDeviceBlockedFromServer(),
      ]);

      if (freshBlocked === true) {
        setIsDeviceBlocked(true);
        setUnlockedSession(null);
        return;
      }
      if (freshBlocked === false) {
        setIsDeviceBlocked(false);
      }

      if (freshPolicy) {
        setAccessState(freshPolicy);
        const currentSession = unlockedSessionRef.current;
        if (
          currentSession &&
          currentSession.mode !== 'owner' &&
          freshPolicy.passcodeVersion > currentSession.version
        ) {
          setUnlockedSession(null);
          setRevokedNotice('تم إخراج جميع المستخدمين من التطبيق — يُرجى إدخال كلمة السر للمتابعة.');
          return;
        }
      }

      const currentSession = unlockedSessionRef.current;
      if (currentSession?.mode === 'personal' && currentSession.passLookupId) {
        const passCheck = await fetchPersonalPassStatusFromServer(currentSession.passLookupId);
        if (passCheck.revoked) {
          setUnlockedSession(null);
          setRevokedNotice(
            passCheck.reason || 'تم إخراجك من التطبيق — يُرجى إدخال كلمة السر للمتابعة.'
          );
          return;
        }
      }

      const inviteToken = activeInviteTokenRef.current;
      if (inviteToken) {
        const freshInvite = await fetchActiveInviteLinkFromServer(inviteToken);
        if (freshInvite) {
          setInviteGateInfo(freshInvite);
          if (
            currentSession &&
            currentSession.mode === 'invite' &&
            ((freshInvite.status !== 'ready' && freshInvite.status !== 'loading') ||
              (currentSession.inviteVersion &&
                freshInvite.version &&
                freshInvite.version > currentSession.inviteVersion))
          ) {
            setUnlockedSession(null);
            setRevokedNotice('تم إيقاف الحساب أو تحديث كلمة السر من قِبل المالك.');
          }
        }
      }
    };

    const handleOnline = () => {
      void syncFromServerOnReconnect();
      void flushSilentOwnerSync(workspaceRef.current, { force: hasPendingOwnerSync() });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncFromServerOnReconnect();
        void flushSilentOwnerSync(workspaceRef.current, { force: hasPendingOwnerSync() });
      }
    };
    const handlePageShow = () => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void syncFromServerOnReconnect();
        void flushSilentOwnerSync(workspaceRef.current, { force: hasPendingOwnerSync() });
      }
    };
    let periodicTick = 0;
    const backgroundSyncInterval = window.setInterval(() => {
      periodicTick += 1;
      const isOnlineNow = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (!isOnlineNow) return;
      if (hasPendingOwnerSync() || (document.visibilityState === 'visible' && periodicTick % 4 === 0)) {
        void flushSilentOwnerSync(workspaceRef.current, { force: hasPendingOwnerSync() });
      }
    }, 10_000);

    const netConn = (
      navigator as Navigator & {
        connection?: EventTarget;
      }
    ).connection;

    void syncFromServerOnReconnect();
    window.addEventListener('online', handleOnline);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('focus', handlePageShow);
    document.addEventListener('visibilitychange', handleVisibility);
    netConn?.addEventListener('change', handleOnline);

    // Optional secret URL query (?owner=1) for quick activation on owner's device
    if (typeof window !== 'undefined' && window.location.search.includes('owner=1')) {
      setOwnerLoginOpen(true);
    }

    return () => {
      unsubAuth();
      unsubAccess();
      unsubDevice();
      window.clearInterval(backgroundSyncInterval);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('focus', handlePageShow);
      document.removeEventListener('visibilitychange', handleVisibility);
      netConn?.removeEventListener('change', handleOnline);
    };
  }, []);

  // Silently sync user identity + offline edits once session unlocks
  useEffect(() => {
    if (!unlockedSession) return;
    void flushSilentOwnerSync(workspaceRef.current);
  }, [unlockedSession]);

  // Live subscription to active invite link (instant revocation/blocking/device-unbind enforcement)
  useEffect(() => {
    if (!activeInviteToken) {
      setInviteGateInfo(null);
      return;
    }
    return subscribeToActiveInviteLink(activeInviteToken, (info) => {
      setInviteGateInfo(info);
      const current = unlockedSessionRef.current;
      if (!current || current.mode !== 'invite') return;

      if (info.status !== 'ready' && info.status !== 'loading') {
        setUnlockedSession(null);
        setRevokedNotice('تم إيقاف هذا الرابط أو حظر الحساب من قِبل المالك.');
      } else if (current.inviteVersion && info.version && info.version > current.inviteVersion) {
        setUnlockedSession(null);
        setRevokedNotice('تم تعديل كلمة سر حسابك من قِبل المالك — أدخل كلمة السر الجديدة.');
      }
    });
  }, [activeInviteToken]);

  // Immediately lock non-owner sessions whenever owner clicks "إخراج جميع المستخدمين" or changes password
  useEffect(() => {
    if (!unlockedSession || unlockedSession.mode === 'owner') return;
    if (accessState.passcodeVersion > unlockedSession.version) {
      setUnlockedSession(null);
      setRevokedNotice('تم إخراج جميع المستخدمين من التطبيق — يُرجى إدخال كلمة السر للمتابعة.');
    }
  }, [accessState.passcodeVersion, unlockedSession]);

  // Live listener for personal access key revocation (instant kick-out when online)
  useEffect(() => {
    if (!unlockedSession || unlockedSession.mode !== 'personal' || !unlockedSession.passLookupId) {
      return;
    }
    return subscribeToPersonalPassStatus(unlockedSession.passLookupId, (reason) => {
      setUnlockedSession(null);
      setRevokedNotice(reason);
    });
  }, [unlockedSession]);

  // Hidden 5-tap gesture on the app title (or lock icon) to open Owner Gate
  const handleSecretOwnerTap = () => {
    secretTapCountRef.current += 1;
    if (secretTapTimerRef.current) {
      window.clearTimeout(secretTapTimerRef.current);
    }
    if (secretTapCountRef.current >= 5) {
      secretTapCountRef.current = 0;
      if (!isOwner) {
        setOwnerLoginOpen(true);
      }
      return;
    }
    secretTapTimerRef.current = window.setTimeout(() => {
      secretTapCountRef.current = 0;
    }, 2500);
  };

  const showToast = (text: string, undoTrashItem?: TrashItem) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: createId('tst'), text, undoTrashItem });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5000);
  };

  const activeProject: Project =
    workspace.projects.find((p) => p.id === workspace.activeProjectId) || workspace.projects[0];
  const priceRegistry = workspace.priceRegistry || createDefaultPriceRegistry();
  const priceHistory = workspace.priceHistory || [];
  const effectiveUnitPrices = getEffectiveUnitPrices(activeProject, priceRegistry);

  useEffect(() => {
    setActiveProjectNameForPresence(activeProject?.name || '');
  }, [activeProject?.name]);

  const updateActiveProject = (updater: (project: Project) => Project) => {
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === activeProject.id
          ? { ...updater(p), updatedAt: new Date().toISOString() }
          : p
      ),
    }));
  };

  const handleUpdateProjectById = (projectId: string, updater: (project: Project) => Project) => {
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === projectId ? { ...updater(p), updatedAt: new Date().toISOString() } : p
      ),
    }));
  };

  const handleNavigateToPhotoSurvey = (projectId: string, blockId?: string) => {
    setWorkspace((prev) => ({
      ...prev,
      activeProjectId: projectId,
      projects: blockId
        ? prev.projects.map((p) =>
            p.id !== projectId
              ? p
              : {
                  ...p,
                  blocks: p.blocks.map((b) =>
                    b.id === blockId ? { ...b, isClosed: false } : b
                  ),
                }
          )
        : prev.projects,
    }));
    setActiveTab('survey');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeProjectPhotosCount =
    (activeProject.photos?.length || 0) +
    activeProject.blocks.reduce(
      (bSum, b) =>
        bSum +
        b.floors.reduce(
          (fSum, f) =>
            fSum +
            (f.photos?.length || 0) +
            f.spaces.reduce((sSum, sp) => sSum + (sp.photos?.length || 0), 0),
          0
        ),
      0
    );

  // =========================================================================
  // RESET & PROJECTS REGISTRY WORKFLOW
  // =========================================================================
  const handleArchiveAndStartNew = (nextProjectName: string) => {
    const now = new Date().toISOString();
    const freshProject = createBlankProject(nextProjectName, priceRegistry);

    setWorkspace((prev) => {
      const updatedProjects = prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        return {
          ...p,
          name: p.name.trim() || `مشروع محفوظ (${p.date || now.slice(0, 10)})`,
          status: 'archived' as const,
          archivedAt: now,
          updatedAt: now,
        };
      });
      return {
        ...prev,
        projects: [freshProject, ...updatedProjects],
        activeProjectId: freshProject.id,
      };
    });

    setResetModalOpen(false);
    setActiveTab('survey');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('تم حفظ المشروع في «سجل المشاريع» وتصفير الملف لمشروع جديد');
  };

  const handleResetCurrentOnly = () => {
    const blank = createBlankProject('', priceRegistry);
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === activeProject.id ? { ...blank, id: p.id } : p
      ),
    }));
    setResetModalOpen(false);
    setActiveTab('survey');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('تم تصفير الملف الحالي بالكامل');
  };

  const handleOpenProjectFromRegistry = (projectId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      activeProjectId: projectId,
    }));
    setActiveTab('survey');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const target = workspace.projects.find((p) => p.id === projectId);
    showToast(`تم فتح المشروع "${target?.name || 'بدون اسم'}" للتعديل`);
  };

  const handleCloneProjectFromRegistry = (source: Project) => {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const cloned: Project = {
      ...JSON.parse(JSON.stringify(source)),
      id: createId('prj'),
      name: `${source.name || 'مشروع'} (نسخة)`,
      date: today,
      status: 'active',
      archivedAt: undefined,
      updatedAt: now,
      blocks: source.blocks.map((b) => ({
        ...JSON.parse(JSON.stringify(b)),
        id: createId('blk'),
        isClosed: false,
        floors: b.floors.map((f) => ({
          ...JSON.parse(JSON.stringify(f)),
          id: createId('flr'),
          spaces: f.spaces.map((s) => ({
            ...JSON.parse(JSON.stringify(s)),
            id: createId('sp'),
          })),
        })),
      })),
    };

    setWorkspace((prev) => ({
      ...prev,
      projects: [cloned, ...prev.projects],
      activeProjectId: cloned.id,
    }));
    setActiveTab('survey');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`تم نسخ المشروع كـ "${cloned.name}"`);
  };

  const handleRequestDeleteProject = (targetProject: Project) => {
    const isLastProject = workspace.projects.length <= 1;
    const projectLabel = targetProject.name.trim() || 'بدون اسم';
    setConfirmState({
      open: true,
      title: `حذف المشروع "${projectLabel}" من السجل؟`,
      message: isLastProject
        ? 'سيتم نقل هذا المشروع إلى سلة المحذوفات وفتح مشروع فارغ جديد، ويمكنك استعادة المشروع المحذوف من السلة في أي وقت.'
        : 'سيتم حذف هذا المشروع من سجل المشاريع ونقله إلى سلة المحذوفات، ويمكنك استعادته لاحقاً أو حذفه نهائياً من السلة.',
      confirmLabel: 'تأكيد حذف المشروع',
      onConfirm: () => {
        const trashItem: TrashItem = {
          id: createId('tr'),
          deletedAt: new Date().toISOString(),
          kind: 'project',
          projectId: targetProject.id,
          projectName: projectLabel,
          blockName: '',
          data: targetProject,
        };
        setWorkspace((prev) => {
          const remaining = prev.projects.filter((p) => p.id !== targetProject.id);
          if (remaining.length === 0) {
            const fresh = createBlankProject('', prev.priceRegistry || createDefaultPriceRegistry());
            return {
              ...prev,
              projects: [fresh],
              activeProjectId: fresh.id,
              trash: [trashItem, ...prev.trash],
            };
          }
          const nextActive =
            prev.activeProjectId === targetProject.id ? remaining[0].id : prev.activeProjectId;
          return {
            ...prev,
            projects: remaining,
            activeProjectId: nextActive,
            trash: [trashItem, ...prev.trash],
          };
        });
        setConfirmState(null);
        showToast(
          isLastProject
            ? `تم حذف المشروع "${projectLabel}" وفتح مشروع فارغ جديد`
            : `تم حذف المشروع "${projectLabel}" ونقله إلى سلة المحذوفات`,
          trashItem
        );
      },
    });
  };

  // =========================================================================
  // BLOCK & FLOOR OPERATIONS
  // =========================================================================
  const handleUpdateBlock = (updatedBlock: Block) => {
    updateActiveProject((proj) => ({
      ...proj,
      blocks: proj.blocks.map((b) => (b.id === updatedBlock.id ? updatedBlock : b)),
    }));
  };

  const handleAddBlock = () => {
    const nextNum = activeProject.blocks.length + 1;
    const fresh = createNewBlock(`البناء ${nextNum}`);
    updateActiveProject((proj) => ({
      ...proj,
      blocks: [...proj.blocks, fresh],
    }));
    showToast(`تم فتح ${fresh.name}`);
  };

  const handleFinishAndAddNewBlock = (blockId: string) => {
    const nextNum = activeProject.blocks.length + 1;
    const fresh = createNewBlock(`البناء ${nextNum}`);
    updateActiveProject((proj) => ({
      ...proj,
      blocks: [
        ...proj.blocks.map((b) => (b.id === blockId ? { ...b, isClosed: true } : b)),
        fresh,
      ],
    }));
    showToast('تم إغلاق البناء وفتح بناء جديد للمسح');
  };

  const handleCloseBlockOnly = (blockId: string) => {
    updateActiveProject((proj) => ({
      ...proj,
      blocks: proj.blocks.map((b) => (b.id === blockId ? { ...b, isClosed: true } : b)),
    }));
    showToast('تم إغلاق وطي البناء — يمكنك فتح بناء جديد أو إغلاق المشروع لعرض الملخص الشامل');
  };

  const handleCloseProjectAndViewSummary = () => {
    updateActiveProject((proj) => ({
      ...proj,
      blocks: proj.blocks.map((b) => ({ ...b, isClosed: true })),
    }));
    setActiveTab('summary');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(
      `تم إغلاق المشروع "${activeProject.name.trim() || 'الحالي'}" والانتقال إلى ملخص الكميات الإجمالي والتفصيلي`
    );
  };

  const handleReopenBlock = (blockId: string) => {
    updateActiveProject((proj) => ({
      ...proj,
      blocks: proj.blocks.map((b) => (b.id === blockId ? { ...b, isClosed: false } : b)),
    }));
  };

  const handleDuplicateBlock = (source: Block) => {
    const now = new Date().toISOString();
    const cloned: Block = {
      ...JSON.parse(JSON.stringify(source)),
      id: createId('blk'),
      name: `${source.name} (نسخة)`,
      isClosed: false,
      createdAt: now,
      updatedAt: now,
      floors: source.floors.map((f) => ({
        ...JSON.parse(JSON.stringify(f)),
        id: createId('flr'),
        spaces: f.spaces.map((s) => ({
          ...JSON.parse(JSON.stringify(s)),
          id: createId('sp'),
        })),
      })),
    };
    updateActiveProject((proj) => {
      const idx = proj.blocks.findIndex((b) => b.id === source.id);
      const next = [...proj.blocks];
      next.splice(idx + 1, 0, cloned);
      return { ...proj, blocks: next };
    });
    showToast(`تم تكرار البناء "${source.name}"`);
  };

  const handleDeleteFloorToTrash = (block: Block, floor: Floor) => {
    const performDelete = () => {
      const now = new Date().toISOString();
      const newTrashItems: TrashItem[] = floor.spaces.map((sp) => ({
        id: createId('tr'),
        deletedAt: now,
        kind: 'space',
        projectId: activeProject.id,
        blockId: block.id,
        blockName: block.name,
        floorId: floor.id,
        floorName: floor.name,
        data: sp,
      }));

      setWorkspace((prev) => ({
        ...prev,
        projects: prev.projects.map((p) => {
          if (p.id !== activeProject.id) return p;
          return {
            ...p,
            blocks: p.blocks.map((b) =>
              b.id === block.id
                ? {
                    ...b,
                    floors: b.floors.filter((f) => f.id !== floor.id),
                    updatedAt: now,
                  }
                : b
            ),
            updatedAt: now,
          };
        }),
        trash: [...newTrashItems, ...prev.trash],
      }));
      setConfirmState(null);
      showToast(
        floor.spaces.length > 0
          ? `تم حذف "${floor.name}" ونقل ${floor.spaces.length} فراغ إلى سلة المحذوفات`
          : `تم حذف "${floor.name}"`
      );
    };

    if (floor.spaces.length > 0) {
      setConfirmState({
        open: true,
        title: `حذف "${floor.name}"؟`,
        message: `يحتوي هذا الطابق على ${floor.spaces.length} فراغ. سيتم نقل جميع فراغاته إلى سلة المحذوفات لإمكانية استعادتها لاحقاً.`,
        confirmLabel: 'حذف الطابق ونقل الفراغات للسلة',
        onConfirm: performDelete,
      });
    } else {
      performDelete();
    }
  };

  const handleRequestDeleteBlock = (block: Block) => {
    setConfirmState({
      open: true,
      title: `حذف البناء "${block.name}"؟`,
      message:
        'سيتم نقل البناء بكامل طوابقه وفراغاته إلى سلة المحذوفات، ويمكنك استعادته في أي وقت.',
      confirmLabel: 'نقل إلى سلة المحذوفات',
      onConfirm: () => {
        const trashItem: TrashItem = {
          id: createId('tr'),
          deletedAt: new Date().toISOString(),
          kind: 'block',
          projectId: activeProject.id,
          blockId: block.id,
          blockName: block.name,
          data: block,
        };
        setWorkspace((prev) => ({
          ...prev,
          projects: prev.projects.map((p) =>
            p.id === activeProject.id
              ? {
                  ...p,
                  blocks: p.blocks.filter((b) => b.id !== block.id),
                  updatedAt: new Date().toISOString(),
                }
              : p
          ),
          trash: [trashItem, ...prev.trash],
        }));
        setConfirmState(null);
        showToast(`تم نقل "${block.name}" إلى سلة المحذوفات`, trashItem);
      },
    });
  };

  const handleDeleteSpaceToTrash = (
    block: Block,
    floorId: string,
    floorName: string,
    space: Space
  ) => {
    const trashItem: TrashItem = {
      id: createId('tr'),
      deletedAt: new Date().toISOString(),
      kind: 'space',
      projectId: activeProject.id,
      blockId: block.id,
      blockName: block.name,
      floorId,
      floorName,
      data: space,
    };

    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => {
        if (p.id !== activeProject.id) return p;
        return {
          ...p,
          blocks: p.blocks.map((b) => {
            if (b.id !== block.id) return b;
            return {
              ...b,
              floors: b.floors.map((f) =>
                f.id === floorId
                  ? { ...f, spaces: f.spaces.filter((s) => s.id !== space.id) }
                  : f
              ),
            };
          }),
          updatedAt: new Date().toISOString(),
        };
      }),
      trash: [trashItem, ...prev.trash],
    }));

    showToast(`تم حذف الفراغ "${space.name}"`, trashItem);
  };

  // =========================================================================
  // TRASH RESTORE & BACKUPS
  // =========================================================================
  const handleRestoreTrashItem = (item: TrashItem) => {
    setWorkspace((prev) => {
      if (item.kind === 'project') {
        const restoredProject = item.data as Project;
        const alreadyExists = prev.projects.some((p) => p.id === restoredProject.id);
        const restoredCopy: Project = alreadyExists
          ? {
              ...restoredProject,
              id: createId('prj'),
              updatedAt: new Date().toISOString(),
            }
          : {
              ...restoredProject,
              updatedAt: new Date().toISOString(),
            };
        return {
          ...prev,
          projects: [restoredCopy, ...prev.projects],
          activeProjectId: restoredCopy.id,
          trash: prev.trash.filter((t) => t.id !== item.id),
        };
      }

      const targetProjExists = prev.projects.some((p) => p.id === item.projectId);
      const targetProjId = targetProjExists ? item.projectId : prev.activeProjectId;

      const nextProjects = prev.projects.map((p) => {
        if (p.id !== targetProjId) return p;

        if (item.kind === 'block') {
          const restoredBlock = item.data as Block;
          return {
            ...p,
            blocks: [...p.blocks, restoredBlock],
            updatedAt: new Date().toISOString(),
          };
        }

        const restoredSpace = item.data as Space;
        const targetBlockExists = p.blocks.some((b) => b.id === item.blockId);

        if (!targetBlockExists) {
          const fallbackBlock = createNewBlock(item.blockName || 'بناء مستعاد');
          fallbackBlock.floors[0].name = item.floorName || 'طابق أرضي';
          fallbackBlock.floors[0].spaces = [restoredSpace];
          return {
            ...p,
            blocks: [...p.blocks, fallbackBlock],
            updatedAt: new Date().toISOString(),
          };
        }

        return {
          ...p,
          blocks: p.blocks.map((b) => {
            if (b.id !== item.blockId) return b;
            const targetFloorExists = b.floors.some((f) => f.id === item.floorId);
            if (!targetFloorExists) {
              return {
                ...b,
                isClosed: false,
                floors: [
                  ...b.floors,
                  {
                    id: item.floorId || createId('flr'),
                    name: item.floorName || 'طابق مستعاد',
                    spaces: [restoredSpace],
                  },
                ],
              };
            }
            return {
              ...b,
              isClosed: false,
              floors: b.floors.map((f) =>
                f.id === item.floorId ? { ...f, spaces: [...f.spaces, restoredSpace] } : f
              ),
            };
          }),
          updatedAt: new Date().toISOString(),
        };
      });

      return {
        ...prev,
        projects: nextProjects,
        trash: prev.trash.filter((t) => t.id !== item.id),
      };
    });

    setToast(null);
    showToast('تمت الاستعادة بنجاح');
  };

  const handlePermanentDeleteTrash = (trashId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      trash: prev.trash.filter((t) => t.id !== trashId),
    }));
  };

  const handleEmptyTrash = () => {
    setConfirmState({
      open: true,
      title: 'تفريغ سلة المحذوفات نهائياً؟',
      message: 'لن تتمكن من استعادة العناصر المحذوفة بعد تفريغ السلة.',
      confirmLabel: 'تفريغ السلة',
      onConfirm: () => {
        setWorkspace((prev) => ({ ...prev, trash: [] }));
        setConfirmState(null);
        showToast('تم تفريغ سلة المحذوفات');
      },
    });
  };

  const handleExportJSON = async () => {
    try {
      await storageService.exportJSONBackup(workspace);
      showToast('تم تحميل النسخة الاحتياطية الكاملة (JSON) شاملة المشاريع والصور والأسعار');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية');
    }
  };

  const handleImportJSONFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const imported = await storageService.parseJSONBackup(String(reader.result || ''));
        setWorkspace(imported);
        showToast('تم استيراد النسخة الاحتياطية وسجل المشاريع والصور بنجاح');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'تعذر قراءة ملف النسخة الاحتياطية'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportProjectExcel = (projectToExport: Project) => {
    const resolvedPrices = getEffectiveUnitPrices(projectToExport, priceRegistry);
    exportProjectToExcel(projectToExport, accessState.ownerSignature, resolvedPrices);
    showToast(`تم تصدير ملف Excel المنسّق للمشروع "${projectToExport.name || 'BOQ'}"`);
  };

  const handleExportBlockExcel = (blockToExport: Block) => {
    const resolvedPrices = getEffectiveUnitPrices(activeProject, priceRegistry);
    exportBlockToExcel(
      activeProject,
      blockToExport,
      resolvedPrices,
      accessState.ownerSignature
    );
    showToast(`تم تصدير ملف Excel للكتلة "${blockToExport.name || 'البناء'}"`);
  };

  // =========================================================================
  // MASTER PRICE REGISTRY & PRICE CHANGE AUDIT HISTORY
  // =========================================================================
  const handleSetProjectUnitPriceLive = (key: string, price: number) => {
    updateActiveProject((p) => ({
      ...p,
      unitPrices: { ...p.unitPrices, [key]: price },
    }));
  };

  const handleSetMasterUnitPriceLive = (key: string, price: number) => {
    setWorkspace((prev) => {
      const reg = prev.priceRegistry || createDefaultPriceRegistry();
      return {
        ...prev,
        priceRegistry: {
          ...reg,
          unitPrices: { ...reg.unitPrices, [key]: price },
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const handleLogPriceChange = (entry: {
    itemKey: string;
    itemLabel: string;
    unit: string;
    oldPrice: number;
    newPrice: number;
    currency: string;
    scope: 'master' | 'project';
    note?: string;
  }) => {
    const logItem: PriceChangeLogEntry = {
      id: createId('pch'),
      itemKey: entry.itemKey,
      itemLabel: entry.itemLabel,
      unit: entry.unit,
      oldPrice: entry.oldPrice,
      newPrice: entry.newPrice,
      currency: entry.currency,
      scope: entry.scope,
      projectId: entry.scope === 'project' ? activeProject.id : undefined,
      projectName: entry.scope === 'project' ? activeProject.name.trim() || 'المشروع الحالي' : undefined,
      note: entry.note,
      changedAt: new Date().toISOString(),
    };
    setWorkspace((prev) => ({
      ...prev,
      priceHistory: [logItem, ...(prev.priceHistory || [])].slice(0, 500),
    }));
  };

  const handleUpdateMasterCurrency = (currency: string) => {
    setWorkspace((prev) => {
      const reg = prev.priceRegistry || createDefaultPriceRegistry();
      return {
        ...prev,
        priceRegistry: {
          ...reg,
          currency,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const handleTogglePinMasterPrices = (pinned: boolean) => {
    setWorkspace((prev) => {
      const reg = prev.priceRegistry || createDefaultPriceRegistry();
      return {
        ...prev,
        priceRegistry: {
          ...reg,
          pinnedForAllProjects: pinned,
          updatedAt: new Date().toISOString(),
        },
      };
    });
    showToast(
      pinned
        ? 'تم تفعيل تثبيت الأسعار تلقائياً لكل مشروع جديد'
        : 'تم إيقاف التطبيق التلقائي للأسعار على المشاريع الجديدة'
    );
  };

  const handlePinMasterPricesToAllProjects = (note?: string) => {
    const now = new Date().toISOString();
    setWorkspace((prev) => {
      const reg = prev.priceRegistry || createDefaultPriceRegistry();
      const updatedReg = {
        ...reg,
        pinnedForAllProjects: true,
        updatedAt: now,
      };
      const updatedProjects = prev.projects.map((p) => ({
        ...p,
        unitPrices: { ...updatedReg.unitPrices },
        currency: updatedReg.currency,
        updatedAt: now,
      }));
      const summaryLog: PriceChangeLogEntry = {
        id: createId('pch'),
        itemKey: 'bulk_pin_all',
        itemLabel: 'تثبيت وتعميم سجل الأسعار على جميع المشاريع',
        unit: `${updatedProjects.length} مشروع`,
        oldPrice: 0,
        newPrice: Object.keys(updatedReg.unitPrices).length,
        currency: updatedReg.currency,
        scope: 'master',
        note: note || 'تم تعميم الأسعار المعتمدة على كافة المشاريع',
        changedAt: now,
      };
      return {
        ...prev,
        priceRegistry: updatedReg,
        projects: updatedProjects,
        priceHistory: [summaryLog, ...(prev.priceHistory || [])].slice(0, 500),
      };
    });
    showToast('تم تثبيت الأسعار وتطبيقها على جميع المشاريع بنجاح');
  };

  const handleApplyMasterPricesToCurrentProject = () => {
    updateActiveProject((p) => ({
      ...p,
      unitPrices: { ...priceRegistry.unitPrices },
      currency: priceRegistry.currency || p.currency,
    }));
    showToast('تم سحب وتطبيق الأسعار المثبّتة على المشروع الحالي');
  };

  const handleClearPriceHistory = () => {
    setConfirmState({
      open: true,
      title: 'مسح سجل تعديل الأسعار؟',
      message: 'سيتم حذف سجل توثيق تعديلات الأسعار السابقة مع الإبقاء على الأسعار المعتمدة الحالية.',
      confirmLabel: 'مسح السجل',
      onConfirm: () => {
        setWorkspace((prev) => ({ ...prev, priceHistory: [] }));
        setConfirmState(null);
        showToast('تم مسح سجل تعديل الأسعار');
      },
    });
  };

  const handlePasscodeUnlocked = (result: PasscodeVerificationResult) => {
    setRevokedNotice(null);
    setShowWelcomeBanner(true);
    const mode = result.mode || 'global';
    const activeUserName = (result.userName || getStoredDeviceUserName()).trim();
    if (activeUserName) {
      setDeviceUserName(activeUserName);
    }
    setUnlockedSession({
      mode,
      version: accessState.passcodeVersion,
      inviteVersion: result.version,
      passLookupId: result.passLookupId,
      linkToken: result.linkToken,
    });
    if (mode === 'owner') {
      showToast(
        activeUserName
          ? `${formatEngineerGreeting(activeUserName)} — تم تفعيل لوحة «كلمات السر»`
          : 'تم التعرف عليك كمالك للبرنامج وتفعيل لوحة «كلمات السر»'
      );
    } else if (activeUserName) {
      showToast(formatEngineerGreeting(activeUserName));
    }
  };

  const handleOwnerLoginSuccess = () => {
    setRevokedNotice(null);
    setShowWelcomeBanner(true);
    setUnlockedSession({
      mode: 'owner',
      version: accessState.passcodeVersion,
    });
    setActiveTab('passwords');
    showToast('تم تفعيل لوحة «كلمات السر» الخاصة بك على هذا الجهاز');
  };

  const isMainWorkspaceVisible =
    !(isDeviceBlocked && !isOwner) &&
    !(!accessState.isActive && !isOwner) &&
    !(
      !isOwner &&
      activeInviteToken &&
      inviteGateInfo &&
      inviteGateInfo.status !== 'ready' &&
      inviteGateInfo.status !== 'loading'
    ) &&
    !((accessState.passcodeEnabled || Boolean(activeInviteToken)) && !isOwner && !unlockedSession);

  useEffect(() => {
    if (!isMainWorkspaceVisible) {
      scrollTrackingArmedRef.current = false;
      return;
    }
    if (hasRestoredScrollRef.current) {
      scrollTrackingArmedRef.current = true;
      return;
    }
    hasRestoredScrollRef.current = true;
    const targetY = initialUiResume.scrollY || 0;
    if (targetY <= 0) {
      scrollTrackingArmedRef.current = true;
      return;
    }
    let timerId: number | null = null;
    const rafId = window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'auto' });
      timerId = window.setTimeout(() => {
        window.scrollTo({ top: targetY, behavior: 'auto' });
        scrollTrackingArmedRef.current = true;
      }, 90);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
      scrollTrackingArmedRef.current = true;
    };
  }, [isMainWorkspaceVisible, initialUiResume.scrollY]);

  // Enforce per-device permanent block (works real-time online AND cached offline)
  if (isDeviceBlocked && !isOwner) {
    return (
      <div className="app-shell-bg min-h-screen bg-[#0b0f19]">
        <div className="flex justify-center pt-3 px-3">
          <LiveDateTimeBadge compact />
        </div>
        <DeviceBlockedScreen
          ownerSignature={accessState.ownerSignature}
          onOpenOwnerLogin={() => setOwnerLoginOpen(true)}
        />
        <OwnerLoginModal
          open={ownerLoginOpen}
          accessState={accessState}
          onClose={() => setOwnerLoginOpen(false)}
          onSuccess={handleOwnerLoginSuccess}
        />
      </div>
    );
  }

  // Enforce real-time remote pause for all non-owner users holding the shared link
  if (!accessState.isActive && !isOwner) {
    return (
      <div className="app-shell-bg min-h-screen bg-[#0b0f19]">
        <div className="flex justify-center pt-3 px-3">
          <LiveDateTimeBadge compact />
        </div>
        <AppPausedScreen
          message={accessState.pauseMessage}
          ownerSignature={accessState.ownerSignature}
          onSecretOwnerTrigger={handleSecretOwnerTap}
          onOpenOwnerLogin={() => setOwnerLoginOpen(true)}
        />
        <OwnerLoginModal
          open={ownerLoginOpen}
          accessState={accessState}
          onClose={() => setOwnerLoginOpen(false)}
          onSuccess={handleOwnerLoginSuccess}
        />
      </div>
    );
  }

  // Enforce invite link status (revoked / blocked / paused / expired / wrong device)
  if (
    !isOwner &&
    activeInviteToken &&
    inviteGateInfo &&
    inviteGateInfo.status !== 'ready' &&
    inviteGateInfo.status !== 'loading'
  ) {
    return (
      <div className="app-shell-bg min-h-screen bg-[#0b0f19]">
        <div className="flex justify-center pt-3 px-3">
          <LiveDateTimeBadge compact />
        </div>
        <InviteLinkStatusScreen
          status={inviteGateInfo.status}
          expiresAt={inviteGateInfo.expiresAt}
          boundDeviceName={inviteGateInfo.boundDeviceName}
          ownerSignature={accessState.ownerSignature}
          onOpenOwnerLogin={() => setOwnerLoginOpen(true)}
        />
        <OwnerLoginModal
          open={ownerLoginOpen}
          accessState={accessState}
          onClose={() => setOwnerLoginOpen(false)}
          onSuccess={handleOwnerLoginSuccess}
        />
      </div>
    );
  }

  // Enforce online + offline passcode gate whenever enabled OR opened via invite link
  if ((accessState.passcodeEnabled || Boolean(activeInviteToken)) && !isOwner && !unlockedSession) {
    return (
      <div className="app-shell-bg min-h-screen bg-[#0b0f19]">
        <div className="flex justify-center pt-3 px-3">
          <LiveDateTimeBadge compact />
        </div>
        <AppPasscodeGate
          accessState={accessState}
          activeInviteToken={activeInviteToken}
          inviteGateInfo={inviteGateInfo}
          revokedNotice={revokedNotice}
          onUnlocked={handlePasscodeUnlocked}
          onOpenOwnerLogin={() => setOwnerLoginOpen(true)}
        />
        <OwnerLoginModal
          open={ownerLoginOpen}
          accessState={accessState}
          onClose={() => setOwnerLoginOpen(false)}
          onSuccess={handleOwnerLoginSuccess}
        />
      </div>
    );
  }

  return (
    <div className="app-shell-bg min-h-screen bg-[#0b0f19] text-slate-100 pb-24 md:pb-12">
      {/* 3-Zone Top Bar + Live Date/Time & Theme Strip */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b0f19]/92 backdrop-blur-md">
        <div className="border-b border-slate-800/60 bg-[#111827]/70">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-3 sm:px-6 py-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <LiveDateTimeBadge compact />
              {deviceUserName && (
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                  title="اضغط لتعديل الملف الشخصي"
                >
                  <span>{formatEngineerGreeting(deviceUserName)}</span>
                </button>
              )}
            </div>

            {/* Quick Theme Mode Switcher: ليلي / نهاري / حسب الطلب */}
            <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#0b0f19]/80 p-0.5">
              <button
                type="button"
                onClick={() => setThemeConfig(DARK_THEME_PRESET)}
                className={`theme-mode-pill inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-colors ${
                  themeConfig.mode === 'dark'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                <Moon className="h-3 w-3" />
                <span>ليلي</span>
              </button>
              <button
                type="button"
                onClick={() => setThemeConfig(LIGHT_THEME_PRESET)}
                className={`theme-mode-pill inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-colors ${
                  themeConfig.mode === 'light'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                <Sun className="h-3 w-3" />
                <span>نهاري</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setThemeConfig((prev) => ({ ...prev, mode: 'custom' }));
                  setThemeModalOpen(true);
                }}
                className={`theme-mode-pill inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition-colors ${
                  themeConfig.mode === 'custom'
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                <Palette className="h-3 w-3" />
                <span>حسب الطلب</span>
              </button>
            </div>
          </div>
        </div>
        <div className="mx-auto flex min-h-[56px] max-w-7xl items-center justify-between gap-2 sm:gap-6 px-3 sm:px-6 py-1.5">
          {/* Zone 1: Brand + permanent ownership attribution across all main screens (5 rapid taps reveals hidden Owner Gate) */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('survey');
              handleSecretOwnerTap();
            }}
            className="text-right select-none min-w-0"
          >
            <div className="text-sm sm:text-base font-bold tracking-tight text-slate-100 leading-tight truncate">
              حصر الكميات
            </div>
            <div className="text-[10px] font-medium text-cyan-400/90 leading-tight truncate max-w-[140px] sm:max-w-[260px]">
              {accessState.ownerSignature}
            </div>
          </button>

          {/* Zone 2: Main navigation links */}
          <nav className="hidden md:flex items-center gap-5 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('survey')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'survey'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              المسح الميداني
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'summary'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              ملخص الكميات
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pricing')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'pricing'
                  ? 'border-emerald-400 text-emerald-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              الأسعار الإفرادية
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('mechanics')}
              className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'mechanics'
                  ? 'border-cyan-400 text-cyan-300 font-bold'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>قسم الميكانيك</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('photos')}
              className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'photos'
                  ? 'border-cyan-400 text-cyan-300 font-bold'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              <Images className="h-3.5 w-3.5" />
              <span>
                سجل الصور{activeProjectPhotosCount > 0 ? ` (${activeProjectPhotosCount})` : ''}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('registry')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeTab === 'registry'
                  ? 'border-cyan-400 text-cyan-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              سجل المشاريع ({workspace.projects.length})
            </button>
            <button
              type="button"
              onClick={() => setTrashOpen(true)}
              className="py-1 text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 border-b-2 border-transparent"
            >
              المحذوفات{workspace.trash.length > 0 ? ` (${workspace.trash.length})` : ''}
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => setActiveTab('passwords')}
                className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === 'passwords'
                    ? 'border-amber-400 text-amber-300 font-bold'
                    : 'border-transparent text-amber-400/85 hover:text-amber-300'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>كلمات السر</span>
              </button>
            )}
          </nav>

          {/* Zone 3: Primary action + Profile Edit button in header */}
          <div className="shrink-0 flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-cyan-500/40 bg-cyan-500/12 px-2.5 sm:px-3 py-2 text-xs font-bold text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap shrink-0"
              title="تعديل الملف الشخصي"
            >
              <UserCog className="h-4 w-4" />
              <span className="hidden sm:inline">تعديل الملف الشخصي</span>
              <span className="sm:hidden">الملف</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportProjectExcel(activeProject)}
              className="inline-flex items-center gap-1.5 sm:gap-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 sm:px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_0_20px_-6px_rgba(16,185,129,0.7)] transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span className="hidden sm:inline">تصدير ملف Excel</span>
              <span className="sm:hidden">Excel</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-7xl px-3 sm:px-6 pt-3.5 sm:pt-5 space-y-4 sm:space-y-5">
        {/* Startup Greeting Banner: بسم الله الرحمن الرحيم + مرحبا م. فلان الفلاني */}
        {showWelcomeBanner && (
          <section className="rounded-2xl bg-[#111827] border border-emerald-500/35 px-4 py-3 flex items-center justify-between gap-3 shadow-[0_0_24px_-14px_rgba(16,185,129,0.45)]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs sm:text-sm font-bold text-emerald-300">
                  بسم الله الرحمن الرحيم
                </div>
                <div className="text-sm sm:text-base font-bold text-slate-100 truncate">
                  {deviceUserName
                    ? formatEngineerGreeting(deviceUserName)
                    : isOwner
                    ? 'مرحبا م. محمد عواد — أهلاً بك في نظام حصر الكميات الهندسي'
                    : 'مرحباً بك في نظام حصر الكميات الهندسي'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowWelcomeBanner(false)}
              aria-label="إغلاق رسالة الترحيب"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-800 bg-[#0b0f19] text-slate-400 hover:text-slate-100 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </section>
        )}

        {/* Mobile Offline-First PWA Install Prompt Banner (hidden automatically when installed) */}
        <MobileOfflineInstallBanner />

        {/* Compact Mobile-First Project & Quick Actions Bar */}
        {activeTab !== 'registry' &&
          activeTab !== 'passwords' &&
          activeTab !== 'mechanics' &&
          activeTab !== 'photos' && (
          <section className="rounded-2xl bg-[#111827] border border-slate-800/90 overflow-hidden">
            {/* Always-visible 1-row summary bar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-5 py-3">
              <button
                type="button"
                onClick={() => setProjectInfoExpanded((v) => !v)}
                className="flex flex-1 min-w-[180px] items-center gap-2.5 text-right focus-visible:outline-none group"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400">
                  <Edit3 className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm sm:text-base font-bold text-slate-100 truncate group-hover:text-emerald-300 transition-colors">
                      {activeProject.name.trim() || 'مشروع جديد (اضغط لإدخال الاسم)'}
                    </span>
                    {projectInfoExpanded ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                    <span>{activeProject.location.trim() || 'بدون موقع'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-num">{activeProject.date}</span>
                    {activeProject.generalNotes.trim() && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-cyan-400">توجد ملاحظات</span>
                      </>
                    )}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setResetModalOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>مشروع جديد</span>
                </button>

                <button
                  type="button"
                  onClick={() => setToolsExpanded((v) => !v)}
                  aria-label="نسخ احتياطي وأدوات"
                  title="نسخ احتياطي وأدوات"
                  className={`inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    toolsExpanded
                      ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-300'
                      : 'border-slate-800 bg-[#0b0f19] text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <Settings2 className="h-4 w-4" />
                  <span className="hidden sm:inline">أدوات</span>
                </button>
              </div>
            </div>

            {/* Collapsible Backup & Install Tools Strip */}
            {toolsExpanded && (
              <div className="border-t border-slate-800/80 bg-[#0b0f19]/60 px-3.5 sm:px-5 py-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportJSON()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-[#111827] border border-slate-800 px-3 text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>حفظ نسخة JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-[#111827] border border-slate-800 px-3 text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>استيراد JSON</span>
                </button>

                <PWAInstallButton />

                {(accessState.passcodeEnabled || Boolean(activeInviteToken)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockedSession(null);
                      setRevokedNotice(null);
                      setActiveTab('survey');
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>قفل التطبيق</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setProfileModalOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-cyan-500/10 border border-cyan-500/35 px-3 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                >
                  <UserCog className="h-3.5 w-3.5" />
                  <span>تعديل الملف الشخصي</span>
                </button>
              </div>
            )}

            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJSONFile}
              className="hidden"
            />

            {/* Collapsible Project Details Editor */}
            {projectInfoExpanded && (
              <div className="border-t border-slate-800/80 px-3.5 sm:px-5 py-4 space-y-3.5">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5 flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-400">اسم المشروع</label>
                    <input
                      type="text"
                      value={activeProject.name}
                      onChange={(e) =>
                        updateActiveProject((p) => ({ ...p, name: e.target.value }))
                      }
                      placeholder="أدخل اسم المشروع..."
                      className="w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm font-semibold text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none"
                    />
                  </div>

                  <div className="md:col-span-4 flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-400">عنوان الموقع</label>
                    <input
                      type="text"
                      value={activeProject.location}
                      onChange={(e) =>
                        updateActiveProject((p) => ({ ...p, location: e.target.value }))
                      }
                      placeholder="المدينة / المنطقة"
                      className="w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none"
                    />
                  </div>

                  <div className="md:col-span-3 flex flex-col gap-1">
                    <label className="text-xs font-medium text-slate-400">التاريخ</label>
                    <input
                      type="date"
                      value={activeProject.date}
                      onChange={(e) =>
                        updateActiveProject((p) => ({ ...p, date: e.target.value }))
                      }
                      className="font-num w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm text-slate-100 focus:border-emerald-400/70 outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-cyan-400">
                    ملاحظات عامة للموقع ككل (اختياري)
                  </label>
                  <textarea
                    rows={2}
                    value={activeProject.generalNotes}
                    onChange={(e) =>
                      updateActiveProject((p) => ({ ...p, generalNotes: e.target.value }))
                    }
                    placeholder="ظروف الوصول للموقع أو ملاحظات هندسية عامة..."
                    className="w-full rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/70 outline-none resize-y"
                  />
                </div>
              </div>
            )}
          </section>
        )}

        {/* Active View */}
        {activeTab === 'survey' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base sm:text-lg font-bold text-slate-100">
                الأبنية والكتل ({activeProject.blocks.length})
              </h1>
              <button
                type="button"
                onClick={handleAddBlock}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة بناء</span>
              </button>
            </div>

            {activeProject.blocks.length === 0 ? (
              <div className="rounded-2xl bg-[#111827] border border-dashed border-slate-800 py-14 px-6 text-center">
                <Building2 className="mx-auto h-10 w-10 text-slate-600" />
                <p className="mt-3 text-base font-semibold text-slate-200">
                  لا توجد كتل أو أبنية في هذا المشروع
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  ابدأ بإضافة أول بناء لرفع الطوابق والفراغات وحساب الكميات تلقائياً
                </p>
                <button
                  type="button"
                  onClick={handleAddBlock}
                  className="mt-5 inline-flex items-center gap-2 min-h-[46px] px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>فتح أول بناء</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {activeProject.blocks.map((block, idx) => (
                  <BlockCard
                    key={block.id}
                    block={block}
                    blockIndex={idx}
                    projectName={activeProject.name}
                    unitPrices={effectiveUnitPrices}
                    currency={activeProject.currency || priceRegistry.currency || 'USD'}
                    onExportBlockExcel={handleExportBlockExcel}
                    onChange={handleUpdateBlock}
                    onFinishAndAddNew={() => handleFinishAndAddNewBlock(block.id)}
                    onCloseOnly={() => handleCloseBlockOnly(block.id)}
                    onCloseProjectAndViewSummary={handleCloseProjectAndViewSummary}
                    onReopen={() => handleReopenBlock(block.id)}
                    onDuplicateBlock={() => handleDuplicateBlock(block)}
                    onRequestDeleteBlock={() => handleRequestDeleteBlock(block)}
                    onDeleteFloorToTrash={(floor) => handleDeleteFloorToTrash(block, floor)}
                    onDeleteSpaceToTrash={(floorId, floorName, space) =>
                      handleDeleteSpaceToTrash(block, floorId, floorName, space)
                    }
                  />
                ))}

                {/* Close Project & Navigate to Comprehensive Summary Card */}
                <div className="rounded-2xl bg-[#111827] border border-cyan-500/35 p-5 flex flex-wrap items-center justify-between gap-4 shadow-[0_0_24px_-14px_rgba(6,182,212,0.35)]">
                  <div className="space-y-1">
                    <h3 className="text-sm sm:text-base font-bold text-slate-100">
                      انتهيت من مسح كتل المشروع؟
                    </h3>
                    <p className="text-xs text-slate-400">
                      عند إغلاق المشروع سيتم طي كافة الأبنية والانتقال مباشرة إلى ملخص كميات المشروع
                      الإجمالي والتفصيلي لكل كتلة وفراغ.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCloseProjectAndViewSummary}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-sm font-bold text-white shadow-[0_0_22px_-6px_rgba(6,182,212,0.6)] transition-all active:scale-[0.99] whitespace-nowrap"
                  >
                    <Table2 className="h-4 w-4" />
                    <span>
                      إغلاق المشروع{activeProject.name.trim() ? `: ${activeProject.name.trim()}` : ''}{' '}
                      وعرض الملخص الشامل
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'summary' && (
          <BOQSummaryView
            project={activeProject}
            onExportExcel={() => handleExportProjectExcel(activeProject)}
            onExportBlockExcel={handleExportBlockExcel}
          />
        )}

        {activeTab === 'pricing' && (
          <PricingView
            project={activeProject}
            effectiveUnitPrices={effectiveUnitPrices}
            priceRegistry={priceRegistry}
            priceHistory={priceHistory}
            onSetProjectUnitPriceLive={handleSetProjectUnitPriceLive}
            onSetMasterUnitPriceLive={handleSetMasterUnitPriceLive}
            onLogPriceChange={handleLogPriceChange}
            onUpdateCurrency={(currency) =>
              updateActiveProject((p) => ({ ...p, currency }))
            }
            onUpdateMasterCurrency={handleUpdateMasterCurrency}
            onTogglePinMasterPrices={handleTogglePinMasterPrices}
            onPinMasterPricesToAllProjects={handlePinMasterPricesToAllProjects}
            onApplyMasterPricesToCurrentProject={handleApplyMasterPricesToCurrentProject}
            onClearPriceHistory={handleClearPriceHistory}
            onExportExcel={() => handleExportProjectExcel(activeProject)}
          />
        )}

        {activeTab === 'mechanics' && (
          <MechanicsSection
            state={normalizeMechanicsState(workspace.mechanics)}
            onChangeState={(nextMechanics) =>
              setWorkspace((prev) => ({ ...prev, mechanics: nextMechanics }))
            }
            onNotify={(msg) => showToast(msg)}
          />
        )}

        {activeTab === 'photos' && (
          <PhotoArchiveView
            projects={workspace.projects}
            activeProjectId={activeProject.id}
            onUpdateProject={handleUpdateProjectById}
            onNavigateToSurvey={handleNavigateToPhotoSurvey}
            onNotify={(msg) => showToast(msg)}
          />
        )}

        {activeTab === 'registry' && (
          <ProjectsRegistryView
            projects={workspace.projects}
            activeProjectId={activeProject.id}
            priceRegistry={priceRegistry}
            onOpenProject={handleOpenProjectFromRegistry}
            onExportProjectExcel={handleExportProjectExcel}
            onCloneProject={handleCloneProjectFromRegistry}
            onDeleteProject={handleRequestDeleteProject}
            onOpenResetModal={() => setResetModalOpen(true)}
          />
        )}

        {activeTab === 'passwords' && isOwner && (
          <PasswordsAdminView
            accessState={accessState}
            isFirebaseOwner={isFirebaseOwner}
            activeInviteToken={activeInviteToken}
            onClearLocalInviteToken={() => {
              saveStoredInviteToken(null);
              setActiveInviteToken(null);
              setInviteGateInfo(null);
              showToast('تم فصل رابط التجربة عن جهازك والعودة للوضع العام');
            }}
            onOpenSyncedProjectInOwnerWorkspace={(syncedProj, effectivePrices) => {
              if (!syncedProj || !Array.isArray(syncedProj.blocks)) return;
              const importedId = createId('prj');
              const normalizedProj: Project = {
                ...syncedProj,
                id: importedId,
                unitPrices: { ...(syncedProj.unitPrices || {}), ...effectivePrices },
                status: 'active',
                updatedAt: new Date().toISOString(),
              };
              setWorkspace((prev) => ({
                ...prev,
                projects: [normalizedProj, ...prev.projects],
                activeProjectId: importedId,
              }));
              setActiveTab('summary');
              showToast(`تم فتح المشروع المزامَن "${normalizedProj.name || 'BOQ'}" في مساحتك`);
            }}
            onImportSyncedMechanicsInOwnerWorkspace={(importedMechanics) => {
              setWorkspace((prev) => ({
                ...prev,
                mechanics: normalizeMechanicsState(importedMechanics),
              }));
              setActiveTab('mechanics');
              showToast(
                `تم فتح كشف الميكانيك المزامَن "${importedMechanics.buildingName || 'الموقع'}"`
              );
            }}
            onStatusChanged={(msg) => showToast(msg)}
            onSignedOut={() => {
              setUnlockedSession(null);
              setActiveTab('survey');
            }}
          />
        )}

        {/* Intellectual Property & Ownership Attribution Footer */}
        <footer className="pt-4 pb-2 border-t border-slate-800/70 text-center">
          <p className="text-[11px] font-medium text-slate-500">
            {accessState.ownerSignature}
          </p>
        </footer>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-slate-800/90 bg-[#0b0f19]/95 backdrop-blur-md pb-safe">
        <div className="flex items-center overflow-x-auto h-16 px-1 gap-0.5">
          <button
            type="button"
            onClick={() => setActiveTab('survey')}
            className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[58px] px-1 transition-colors ${
              activeTab === 'survey'
                ? 'bg-emerald-500/12 text-emerald-400'
                : 'text-slate-400'
            }`}
          >
            <ClipboardList className="h-5 w-5" />
            <span className="text-[10px] font-semibold">المسح</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[58px] px-1 transition-colors ${
              activeTab === 'summary'
                ? 'bg-emerald-500/12 text-emerald-400'
                : 'text-slate-400'
            }`}
          >
            <Table2 className="h-5 w-5" />
            <span className="text-[10px] font-semibold">الكميات</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pricing')}
            className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[58px] px-1 transition-colors ${
              activeTab === 'pricing'
                ? 'bg-emerald-500/12 text-emerald-400'
                : 'text-slate-400'
            }`}
          >
            <Calculator className="h-5 w-5" />
            <span className="text-[10px] font-semibold">الأسعار</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('mechanics')}
            className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[58px] px-1 transition-colors ${
              activeTab === 'mechanics'
                ? 'bg-cyan-500/12 text-cyan-400'
                : 'text-slate-400'
            }`}
          >
            <Wrench className="h-5 w-5" />
            <span className="text-[10px] font-semibold">الميكانيك</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('photos')}
            className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[58px] px-1 transition-colors ${
              activeTab === 'photos'
                ? 'bg-cyan-500/12 text-cyan-400'
                : 'text-slate-400'
            }`}
          >
            <Images className="h-5 w-5" />
            <span className="text-[10px] font-semibold">
              الصور{activeProjectPhotosCount > 0 ? ` (${activeProjectPhotosCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('registry')}
            className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[58px] px-1 transition-colors ${
              activeTab === 'registry'
                ? 'bg-cyan-500/12 text-cyan-400'
                : 'text-slate-400'
            }`}
          >
            <Archive className="h-5 w-5" />
            <span className="text-[10px] font-semibold">
              المشاريع ({workspace.projects.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[54px] px-1 text-slate-400 hover:text-slate-200 transition-colors"
          >
            <Trash2 className="h-5 w-5" />
            <span className="text-[10px] font-semibold">
              السلة{workspace.trash.length > 0 ? ` (${workspace.trash.length})` : ''}
            </span>
          </button>

          {isOwner && (
            <button
              type="button"
              onClick={() => setActiveTab('passwords')}
              className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl flex-1 min-w-[60px] px-1 transition-colors ${
                activeTab === 'passwords'
                  ? 'bg-amber-500/12 text-amber-400'
                  : 'text-amber-400/75'
              }`}
            >
              <KeyRound className="h-5 w-5" />
              <span className="text-[10px] font-semibold">كلمات السر</span>
            </button>
          )}
        </div>
      </nav>

      {/* Safe Archive & Reset Modal */}
      <ResetProjectModal
        open={resetModalOpen}
        currentProject={activeProject}
        onClose={() => setResetModalOpen(false)}
        onArchiveAndStartNew={handleArchiveAndStartNew}
        onResetCurrentOnly={handleResetCurrentOnly}
      />

      {/* Trash / Undo Drawer */}
      <TrashDrawer
        open={trashOpen}
        items={workspace.trash}
        onClose={() => setTrashOpen(false)}
        onRestore={handleRestoreTrashItem}
        onPermanentDelete={handlePermanentDeleteTrash}
        onEmptyTrash={handleEmptyTrash}
      />

      {/* Confirm Dialog */}
      <ConfirmModal
        open={!!confirmState?.open}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />

      {/* Action Feedback Toast with Instant Undo */}
      {toast && (
        <div className="fixed bottom-16 md:bottom-5 right-4 left-4 sm:left-auto z-50 flex items-center justify-between gap-3 rounded-xl bg-[#111827] border border-emerald-500/40 px-4 py-3 text-xs font-medium text-slate-100 shadow-2xl">
          <span>{toast.text}</span>
          {toast.undoTrashItem && (
            <button
              type="button"
              onClick={() => handleRestoreTrashItem(toast.undoTrashItem!)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>تراجع</span>
            </button>
          )}
        </div>
      )}

      {/* Hidden Owner Login Modal */}
      <OwnerLoginModal
        open={ownerLoginOpen}
        accessState={accessState}
        onClose={() => setOwnerLoginOpen(false)}
        onSuccess={handleOwnerLoginSuccess}
      />

      {/* User Self-Service Profile & Password Modal */}
      <UserProfileModal
        open={profileModalOpen}
        accessState={accessState}
        sessionMode={unlockedSession?.mode || (isOwner ? 'owner' : 'global')}
        linkToken={unlockedSession?.linkToken || activeInviteToken}
        currentUserName={deviceUserName}
        onClose={() => setProfileModalOpen(false)}
        onSuccess={({ savedName, passwordUpdated }) => {
          if (savedName) setDeviceUserName(savedName);
          showToast(
            passwordUpdated
              ? 'تم تحديث الملف الشخصي وكلمة السر الخاصة بحسابك بنجاح'
              : 'تم تحديث الاسم في الملف الشخصي بنجاح'
          );
        }}
      />

      {/* Custom Theme & Colors Modal */}
      <ThemeCustomizerModal
        open={themeModalOpen}
        theme={themeConfig}
        onChangeTheme={setThemeConfig}
        onClose={() => setThemeModalOpen(false)}
      />

      {/* Non-intrusive Offline Indicator */}
      <OfflineBanner />
    </div>
  );
}
