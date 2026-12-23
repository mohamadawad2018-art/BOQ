import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Download,
  DraftingCompass,
  Edit3,
  FileCode2,
  FileText,
  FileUp,
  HelpCircle,
  Home,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  MoreVertical,
  Palette,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings2,
  Share2,
  Sparkles,
  Sun,
  Table2,
  Upload,
  UserCog,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { BlockCard } from './components/BlockCard';
import { BOQSummaryView } from './components/BOQSummaryView';
import { MiniCadView } from './components/cad/MiniCadView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeLauncherView } from './components/HomeLauncherView';
import { LiveDateTimeBadge } from './components/LiveDateTimeBadge';
import { MechanicsSection } from './components/mechanics/MechanicsSection';
import { ConfirmModal } from './components/NumericInput';
import { ThemeCustomizerModal } from './components/ThemeCustomizerModal';
import {
  AppPasscodeGate,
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
import { QuickMeasureBar } from './components/QuickMeasureBar';
import { ResetProjectModal } from './components/ResetProjectModal';
import { ScientificCalculatorModal } from './components/ScientificCalculatorModal';
import { TrashDrawer } from './components/TrashDrawer';
import { ProjectReportsView } from './components/ProjectReportsView';
import { DictionarySettingsModal } from './components/DictionarySettingsModal';
import { ExcelExportOptionsModal } from './components/ExcelExportOptionsModal';
import { WastageManagementView } from './components/WastageManagementView';
import { ReportScopeModal, type ReportModalIntent } from './components/ReportScopeModal';
import { TechnicalReportPreviewModal } from './components/TechnicalReportPreviewModal';
import { exportBlockToExcel, exportProjectToExcel } from './services/excelExportService';
import {
  loadWastageSettings,
  saveWastageSettings,
  subscribeWastageSettings,
  type WastageSettings,
} from './services/wastageService';
import { exportSpaceMechanicsToExcel } from './services/spaceMechanicsExcelService';
import {
  buildTechnicalReportData,
  exportTechnicalReportDocx,
  shareTechnicalReportViaNativeOrLink,
  type TechnicalReportData,
} from './services/technicalReportEngine';
import { exportTechnicalReportPdf } from './services/technicalReportPdfService';
import {
  APP_OFFLINE_VERSION,
  type AppAccessState,
  formatEngineerGreeting,
  getStoredDeviceUserName,
  loadCachedAccessState,
  type PasscodeVerificationResult,
  saveStoredDeviceUserName,
  subscribeToAccessControl,
} from './services/firebaseService';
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
  downloadStandaloneOfflineTool,
  peekNextStandaloneFilename,
  readEmbeddedReleaseMeta,
} from './utils/standaloneExport';
import {
  type MobileDownloadFallbackPayload,
  subscribeMobileDownloadFallback,
} from './utils/mobileDownload';
import { MobileDownloadModal } from './components/MobileDownloadModal';
import {
  ProjectImportModal,
  type ProjectImportModalState,
} from './components/ProjectImportModal';
import { UpdateGuideModal } from './components/UpdateGuideModal';
import {
  cloneProjectWithNewIds,
  parseProjectImportText,
  exportProjectFileDownload,
  readIncomingProjectUrl,
  restoreImportedPhotos,
  shareProjectFile,
} from './services/projectShareService';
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
  QuickMeasureItem,
  Space,
  TrashItem,
} from './types/boq';
import { createId, getEffectiveUnitPrices } from './utils/calculations';
import { cloneCadFloorPlanWithNewIds } from './utils/cadGeometry';
import { normalizeMechanicsState } from './utils/mechanicsDefaults';
import { cloneAutoLayoutWithIdMap } from './utils/wallMergeEngine';

type ActiveTab =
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
  | 'passwords'
  | 'wastage';

interface ToastMessage {
  id: string;
  text: string;
  undoTrashItem?: TrashItem;
}

export default function App() {
  const [initialUiResume] = useState(() => loadUiResumeState());
  const [workspace, setWorkspace] = useState<AppWorkspaceState>(() => storageService.load());
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => initialUiResume.activeTab || 'home');
  const [trashOpen, setTrashOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [reportScopeModal, setReportScopeModal] = useState<{
    open: boolean;
    project: Project | null;
    intent: ReportModalIntent;
  }>({ open: false, project: null, intent: 'docx' });
  const [previewReportState, setPreviewReportState] = useState<{
    report: TechnicalReportData | null;
    autoPrint: boolean;
  }>({ report: null, autoPrint: false });
  const [exportingDocx, setExportingDocx] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [swUpdateAvailable, setSwUpdateAvailable] = useState(false);

  useEffect(() => {
    const onSwUpdate = () => setSwUpdateAvailable(true);
    window.addEventListener('boq-sw-update-available', onSwUpdate);
    return () => window.removeEventListener('boq-sw-update-available', onSwUpdate);
  }, []);
  const [projectInfoExpanded, setProjectInfoExpanded] = useState(() => {
    if (typeof initialUiResume.projectInfoExpanded === 'boolean') {
      return initialUiResume.projectInfoExpanded;
    }
    const initial =
      workspace.projects.find((p) => p.id === workspace.activeProjectId) || workspace.projects[0];
    return !initial?.name?.trim();
  });
  const [toolsExpanded, setToolsExpanded] = useState(() => Boolean(initialUiResume.toolsExpanded));
  const [downloadingTool, setDownloadingTool] = useState(false);
  const [nextToolFilename, setNextToolFilename] = useState<string>(() =>
    peekNextStandaloneFilename()
  );
  const [releaseMeta] = useState(() => readEmbeddedReleaseMeta());
  const [updateGuideModal, setUpdateGuideModal] = useState<{
    open: boolean;
    mode: 'first_time' | 'update';
  }>({ open: false, mode: 'first_time' });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [ownerLoginOpen, setOwnerLoginOpen] = useState(false);
  const [accessState, setAccessState] = useState<AppAccessState>(() => loadCachedAccessState());
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [deviceUserName, setDeviceUserName] = useState<string>(() => getStoredDeviceUserName());
  const [themeConfig, setThemeConfig] = useState<AppThemeConfig>(() => loadThemeConfig());
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [dictionaryModalOpen, setDictionaryModalOpen] = useState(false);
  const [wastageSettings, setWastageSettings] = useState<WastageSettings>(() =>
    loadWastageSettings()
  );
  const [pendingExcelExport, setPendingExcelExport] = useState<
    | { kind: 'project'; project: Project }
    | { kind: 'block'; block: Block; projectOverride?: Project }
    | null
  >(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [themesMenuOpen, setThemesMenuOpen] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [selectedSummaryProjectId, setSelectedSummaryProjectId] = useState<string | null>(null);
  const [mobileDownloadPayload, setMobileDownloadPayload] =
    useState<MobileDownloadFallbackPayload | null>(null);
  // Persisted locally so refresh/crash/offline reopen resumes seamlessly
  const [unlockedSession, setUnlockedSession] = useState<{
    mode: 'owner' | 'global' | 'personal' | 'invite';
    version: number;
    inviteVersion?: number;
    passLookupId?: string;
    linkToken?: string;
  } | null>(() => loadPersistedUnlockSession(accessState, false, null));
  const [revokedNotice, setRevokedNotice] = useState<string | null>(null);
  const [showWelcomeBanner, setShowWelcomeBanner] = useState(true);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);
  const [projectImportModal, setProjectImportModal] = useState<ProjectImportModalState>({
    open: false,
    project: null,
    existingProject: null,
    error: null,
  });
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);

  const isOwner = unlockedSession?.mode === 'owner';

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const projectImportInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImportPhotosRef = useRef<Record<string, string> | undefined>(undefined);
  const handledLaunchUrlRef = useRef<string | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const secretTapCountRef = useRef<number>(0);
  const secretTapTimerRef = useRef<number | null>(null);
  const initialWorkspaceRef = useRef(workspace);
  const didMutateWorkspaceRef = useRef(false);
  const hasCompletedMountRecoveryRef = useRef(false);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const isOwnerRef = useRef(isOwner);
  isOwnerRef.current = isOwner;
  const tabHistoryRef = useRef<ActiveTab[]>([]);
  const lastBackPressAtRef = useRef<number>(0);
  const showToastRef = useRef<(text: string, undoTrashItem?: TrashItem) => void>(() => {});
  const acknowledgeUpdateGuideRef = useRef<() => void>(() => {});
  const closeTopOverlayRef = useRef<() => boolean>(() => false);
  closeTopOverlayRef.current = () => {
    if (exitConfirmOpen) {
      setExitConfirmOpen(false);
      return true;
    }
    if (projectImportModal.open) {
      pendingImportPhotosRef.current = undefined;
      setProjectImportModal({ open: false, project: null, existingProject: null, error: null });
      return true;
    }
    if (previewReportState.report) {
      setPreviewReportState({ report: null, autoPrint: false });
      return true;
    }
    if (reportScopeModal.open) {
      setReportScopeModal({ open: false, project: null, intent: 'docx' });
      return true;
    }
    if (mobileDownloadPayload) {
      setMobileDownloadPayload(null);
      return true;
    }
    if (confirmState?.open) {
      setConfirmState(null);
      return true;
    }
    if (calculatorOpen) {
      setCalculatorOpen(false);
      return true;
    }
    if (trashOpen) {
      setTrashOpen(false);
      return true;
    }
    if (resetModalOpen) {
      setResetModalOpen(false);
      return true;
    }
    if (pendingExcelExport) {
      setPendingExcelExport(null);
      return true;
    }
    if (dictionaryModalOpen) {
      setDictionaryModalOpen(false);
      return true;
    }
    if (themeModalOpen) {
      setThemeModalOpen(false);
      return true;
    }
    if (profileModalOpen) {
      setProfileModalOpen(false);
      return true;
    }
    if (ownerLoginOpen) {
      setOwnerLoginOpen(false);
      return true;
    }
    if (updateGuideModal.open) {
      acknowledgeUpdateGuideRef.current();
      return true;
    }
    if (headerMenuOpen) {
      setHeaderMenuOpen(false);
      setThemesMenuOpen(false);
      return true;
    }
    return false;
  };
  const projectInfoExpandedRef = useRef(projectInfoExpanded);
  projectInfoExpandedRef.current = projectInfoExpanded;
  const toolsExpandedRef = useRef(toolsExpanded);
  toolsExpandedRef.current = toolsExpanded;
  const hasRestoredScrollRef = useRef(false);
  const scrollTrackingArmedRef = useRef(false);

  const scrollMainToTop = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = mainScrollRef.current;
    if (el) {
      el.scrollTo({ top: 0, behavior });
    } else {
      window.scrollTo({ top: 0, behavior });
    }
  }, []);

  const ensureBackGuardHistory = useCallback(() => {
    try {
      const state = window.history.state as { boqGuard?: boolean } | null;
      if (!state?.boqGuard) {
        window.history.pushState({ boqGuard: true }, '');
      }
    } catch {
      // Ignore history API restrictions in embedded/file contexts
    }
  }, []);

  const navigateToTab = (nextTab: ActiveTab) => {
    lastBackPressAtRef.current = 0;
    const current = activeTabRef.current;
    if (nextTab === 'summary') {
      if (workspace.projects.length > 1) {
        setSelectedSummaryProjectId(null);
      } else {
        setSelectedSummaryProjectId(activeProject.id);
      }
    }
    if (nextTab === current) {
      scrollMainToTop('smooth');
      return;
    }
    if (nextTab === 'home') {
      tabHistoryRef.current = [];
    } else {
      const stack = tabHistoryRef.current;
      if (stack[stack.length - 1] !== current) {
        stack.push(current);
      }
    }
    ensureBackGuardHistory();
    setActiveTab(nextTab);
    scrollMainToTop('smooth');
  };

  const performBackStep = () => {
    const stack = tabHistoryRef.current;
    let prevTab = stack.pop();
    while (prevTab && prevTab === 'passwords' && !isOwnerRef.current) {
      prevTab = stack.pop();
    }
    const targetTab: ActiveTab = prevTab || 'home';
    if (targetTab === 'home') {
      tabHistoryRef.current = [];
    }
    setActiveTab(targetTab);
    scrollMainToTop('smooth');
  };

  const handleGoBack = () => {
    lastBackPressAtRef.current = 0;
    if (activeTabRef.current === 'home') return;
    setHeaderMenuOpen(false);
    setThemesMenuOpen(false);
    performBackStep();
  };

  const handleSystemBack = () => {
    // 1. Always close the top-most open modal/drawer/menu before navigating away
    if (closeTopOverlayRef.current()) {
      lastBackPressAtRef.current = 0;
      return;
    }

    // 2. If inside any sub-screen, step back exactly one screen in history
    if (activeTabRef.current !== 'home') {
      lastBackPressAtRef.current = 0;
      performBackStep();
      return;
    }

    // 3. On the Home screen: first press warns, second press opens Exit Confirmation modal
    const now = Date.now();
    if (now - lastBackPressAtRef.current <= 2500) {
      lastBackPressAtRef.current = 0;
      setExitConfirmOpen(true);
    } else {
      lastBackPressAtRef.current = now;
      showToastRef.current('اضغط رجوع مرة أخرى لمغادرة التطبيق');
    }
  };

  const handleConfirmExitApp = () => {
    setExitConfirmOpen(false);
    lastBackPressAtRef.current = 0;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.exitApp().catch(() => {
        // Ignore if platform rejects exit
      });
      return;
    }
    try {
      window.close();
    } catch {
      // ignore
    }
    showToastRef.current('يمكنك إغلاق نافذة التطبيق الآن');
  };

  const handleGoBackRef = useRef(handleGoBack);
  handleGoBackRef.current = handleGoBack;
  const handleSystemBackRef = useRef(handleSystemBack);
  handleSystemBackRef.current = handleSystemBack;

  // Intercept Android hardware back button, browser/WebView Back (popstate), and inward edge swipe
  useEffect(() => {
    ensureBackGuardHistory();

    const onPopState = () => {
      // Always re-push guard sentinel immediately so subsequent back presses stay inside the app
      ensureBackGuardHistory();
      handleSystemBackRef.current();
    };

    let disposed = false;
    let removeNativeBack: (() => Promise<void>) | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('backButton', () => {
        handleSystemBackRef.current();
      })
        .then((listener) => {
          if (disposed) {
            void listener.remove();
          } else {
            removeNativeBack = () => listener.remove();
          }
        })
        .catch(() => {
          // Ignore listener registration errors
        });
    }

    let swipeStartX = 0;
    let swipeStartY = 0;
    let swipeStartTime = 0;
    let edgeTracking = false;

    const isInteractiveOrScrollable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (target.closest('canvas, input, textarea, select, [contenteditable="true"], [data-no-edge-back]')) {
        return true;
      }
      let node: HTMLElement | null = target;
      while (node && node !== document.body) {
        if (node.scrollWidth > node.clientWidth + 4) {
          const ox = window.getComputedStyle(node).overflowX;
          if (ox === 'auto' || ox === 'scroll') return true;
        }
        node = node.parentElement;
      }
      return false;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (
        activeTabRef.current === 'home' ||
        activeTabRef.current === 'cad' ||
        e.touches.length !== 1 ||
        isInteractiveOrScrollable(e.target)
      ) {
        edgeTracking = false;
        return;
      }
      const touch = e.touches[0];
      const vw = window.innerWidth;
      const fromRightEdge = touch.clientX >= vw - 30;
      const fromLeftEdge = touch.clientX <= 30;
      if (fromRightEdge || fromLeftEdge) {
        edgeTracking = true;
        swipeStartX = touch.clientX;
        swipeStartY = touch.clientY;
        swipeStartTime = Date.now();
      } else {
        edgeTracking = false;
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!edgeTracking || e.changedTouches.length !== 1) return;
      edgeTracking = false;
      if (activeTabRef.current === 'home' || activeTabRef.current === 'cad') return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - swipeStartX;
      const dy = touch.clientY - swipeStartY;
      const dt = Date.now() - swipeStartTime;
      if (dt <= 550 && Math.abs(dx) >= 70 && Math.abs(dx) > Math.abs(dy) * 1.7) {
        handleGoBackRef.current();
      }
    };

    const onTouchCancel = () => {
      edgeTracking = false;
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      disposed = true;
      if (removeNativeBack) {
        void removeNativeBack();
      }
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [ensureBackGuardHistory]);

  useEffect(() => {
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

  // Close the left three-dots menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!headerMenuOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (headerMenuRef.current && target && !headerMenuRef.current.contains(target)) {
        setHeaderMenuOpen(false);
        setThemesMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHeaderMenuOpen(false);
        setThemesMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [headerMenuOpen]);

  // Crash-recovery: if IndexedDB shadow holds a newer snapshot (e.g. abrupt power loss), restore it
  useEffect(() => {
    let cancelled = false;
    void storageService.recoverNewerFromShadow().then((recovered) => {
      hasCompletedMountRecoveryRef.current = true;
      if (!cancelled && recovered && !didMutateWorkspaceRef.current) {
        setWorkspace(recovered);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Instant 100% offline auto-save on every state change (localStorage + IndexedDB)
  useEffect(() => {
    if (workspace === initialWorkspaceRef.current) return;
    didMutateWorkspaceRef.current = true;
    storageService.save(workspace);
  }, [workspace]);

  // Emergency synchronous persistence & scroll tracking across refresh, backgrounding, or abrupt shutdown
  useEffect(() => {
    let scrollTimer: number | null = null;
    const scrollEl = mainScrollRef.current;
    const getScrollY = () => (scrollEl ? scrollEl.scrollTop : window.scrollY);
    const handleScroll = () => {
      if (!scrollTrackingArmedRef.current) return;
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
      }
      scrollTimer = window.setTimeout(() => {
        saveScrollResume(getScrollY());
      }, 150);
    };

    const flushOnLifecycleExit = () => {
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
        scrollTimer = null;
      }
      if (didMutateWorkspaceRef.current || hasCompletedMountRecoveryRef.current) {
        storageService.save(workspaceRef.current, { immediate: true });
      }
      updateUiResumeState({
        activeTab: activeTabRef.current,
        projectInfoExpanded: projectInfoExpandedRef.current,
        toolsExpanded: toolsExpandedRef.current,
        ...(scrollTrackingArmedRef.current
          ? { scrollY: Math.max(0, Math.round(getScrollY())) }
          : {}),
      });
    };

    const handleVisibilityFlush = () => {
      if (document.visibilityState === 'hidden') {
        flushOnLifecycleExit();
      }
    };

    const scrollTarget: EventTarget = scrollEl || window;
    scrollTarget.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', flushOnLifecycleExit);
    window.addEventListener('beforeunload', flushOnLifecycleExit);
    document.addEventListener('visibilitychange', handleVisibilityFlush);

    return () => {
      if (scrollTimer !== null) {
        window.clearTimeout(scrollTimer);
      }
      scrollTarget.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', flushOnLifecycleExit);
      window.removeEventListener('beforeunload', flushOnLifecycleExit);
      document.removeEventListener('visibilitychange', handleVisibilityFlush);
    };
  }, [activeTab]);

  // Ensure non-owners can never remain on the owner-only passwords tab
  useEffect(() => {
    if (!isOwner && activeTab === 'passwords') {
      setActiveTab('survey');
    }
  }, [isOwner, activeTab]);

  // Listen to local access/signature updates across tabs (100% offline)
  useEffect(() => {
    const unsubAccess = subscribeToAccessControl((nextState) => {
      setAccessState(nextState);
    });
    if (typeof window !== 'undefined' && window.location.search.includes('owner=1')) {
      setOwnerLoginOpen(true);
    }
    return () => {
      unsubAccess();
    };
  }, []);

  useEffect(() => {
    return subscribeMobileDownloadFallback((payload) => {
      setMobileDownloadPayload(payload);
    });
  }, []);

  // Configure native Android/iOS StatusBar cleanly so WebView never overlaps system icons
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void (async () => {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setStyle({ style: Style.Dark });
        await StatusBar.setBackgroundColor({ color: '#0B1622' });
      } catch {
        // Ignore on unsupported platforms/webviews
      }
    })();
  }, []);

  // Lock non-owner sessions locally if passcode version is bumped
  useEffect(() => {
    if (!unlockedSession || unlockedSession.mode === 'owner') return;
    if (accessState.passcodeVersion > unlockedSession.version) {
      setUnlockedSession(null);
      setRevokedNotice('تم تحديث كلمة السر — يُرجى إدخال كلمة السر للمتابعة.');
    }
  }, [accessState.passcodeVersion, unlockedSession]);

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

  const showToast = useCallback((text: string, undoTrashItem?: TrashItem) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: createId('tst'), text, undoTrashItem });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 5000);
  }, []);
  showToastRef.current = showToast;

  const activeProject: Project =
    workspace.projects.find((p) => p.id === workspace.activeProjectId) || workspace.projects[0];
  const priceRegistry = workspace.priceRegistry || createDefaultPriceRegistry();
  const priceHistory = workspace.priceHistory || [];
  const effectiveUnitPrices = getEffectiveUnitPrices(activeProject, priceRegistry);

  const updateActiveProject = useCallback((updater: (project: Project) => Project) => {
    setWorkspace((prev) => {
      const targetId = prev.projects.some((p) => p.id === prev.activeProjectId)
        ? prev.activeProjectId
        : prev.projects[0]?.id;
      return {
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === targetId ? { ...updater(p), updatedAt: new Date().toISOString() } : p
        ),
      };
    });
  }, []);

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
    scrollMainToTop('smooth');
  };

  // =========================================================================
  // RESET & PROJECTS REGISTRY WORKFLOW
  // =========================================================================
  const handleArchiveAndStartNew = (nextProjectName: string, nextBuildingName = '') => {
    const now = new Date().toISOString();
    const freshProject = createBlankProject(nextProjectName, priceRegistry, nextBuildingName);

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
    setActiveTab((prev) => (prev === 'quick_measure' ? 'quick_measure' : 'survey'));
    if (!nextProjectName.trim() && !nextBuildingName.trim()) {
      setProjectInfoExpanded(true);
    }
    scrollMainToTop('smooth');
    showToast('تم حفظ المشروع في «سجل المشاريع» وإنشاء مشروع جديد');
  };

  const handleResetCurrentOnly = (nextProjectName = '', nextBuildingName = '') => {
    const blank = createBlankProject(nextProjectName, priceRegistry, nextBuildingName);
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === activeProject.id ? { ...blank, id: p.id } : p
      ),
    }));
    setResetModalOpen(false);
    setActiveTab((prev) => (prev === 'quick_measure' ? 'quick_measure' : 'survey'));
    if (!nextProjectName.trim() && !nextBuildingName.trim()) {
      setProjectInfoExpanded(true);
    }
    scrollMainToTop('smooth');
    showToast('تم تصفير الملف الحالي لإنشاء مشروع جديد');
  };

  const handleOpenProjectFromRegistry = (projectId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      activeProjectId: projectId,
    }));
    setActiveTab('survey');
    scrollMainToTop('smooth');
    const target = workspace.projects.find((p) => p.id === projectId);
    showToast(`تم فتح المشروع "${target?.name || 'بدون اسم'}" للتعديل`);
  };

  const cloneBlockWithNewIds = (
    source: Block,
    opts?: { name?: string; isClosed?: boolean }
  ): Block => {
    const now = new Date().toISOString();
    const rawGw = source.generalWorks;
    return {
      ...JSON.parse(JSON.stringify(source)),
      id: createId('blk'),
      name: opts?.name ?? source.name,
      isClosed: opts?.isClosed ?? false,
      createdAt: now,
      updatedAt: now,
      generalWorks: rawGw
        ? {
            ...JSON.parse(JSON.stringify(rawGw)),
            facades: (rawGw.facades || []).map((fac) => ({ ...fac, id: createId('fac') })),
            customItems: (rawGw.customItems || []).map((ci) => ({ ...ci, id: createId('ci') })),
          }
        : source.generalWorks,
      floors: (source.floors || []).map((f) => {
        const spaceIdMap = new Map<string, string>();
        const entryIdMap = new Map<string, string>();
        const clonedSpaces = (f.spaces || []).map((s) => {
          const newSpaceId = createId('sp');
          spaceIdMap.set(s.id, newSpaceId);
          return {
            ...JSON.parse(JSON.stringify(s)),
            id: newSpaceId,
            subRooms: (s.subRooms || []).map((sr) => ({ ...sr, id: createId('sr') })),
            doors: (s.doors || []).map((d) => {
              const newId = createId('dr');
              entryIdMap.set(d.id, newId);
              return { ...d, id: newId };
            }),
            windows: (s.windows || []).map((w) => {
              const newId = createId('wn');
              entryIdMap.set(w.id, newId);
              return { ...w, id: newId };
            }),
            customItems: (s.customItems || []).map((ci) => ({ ...ci, id: createId('ci') })),
            photos: [],
          };
        });
        return {
          ...JSON.parse(JSON.stringify(f)),
          id: createId('flr'),
          spaces: clonedSpaces,
          photos: [],
          cadPlan: f.cadPlan ? cloneCadFloorPlanWithNewIds(f.cadPlan) : undefined,
          autoLayout: f.autoLayout
            ? cloneAutoLayoutWithIdMap(f.autoLayout, spaceIdMap, entryIdMap)
            : undefined,
        };
      }),
    };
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
      photos: [],
      blocks: (source.blocks || []).map((b) => cloneBlockWithNewIds(b, { isClosed: false })),
      quickMeasureItems: (source.quickMeasureItems || []).map((qmi) => ({
        ...JSON.parse(JSON.stringify(qmi)),
        id: createId('qmi'),
        elements: (qmi.elements || []).map((el) => ({ ...el, id: createId('qmel') })),
      })),
    };

    setWorkspace((prev) => ({
      ...prev,
      projects: [cloned, ...prev.projects],
      activeProjectId: cloned.id,
    }));
    setActiveTab('survey');
    scrollMainToTop('smooth');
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
  const handleUpdateBlock = useCallback(
    (updatedBlock: Block) => {
      updateActiveProject((proj) => ({
        ...proj,
        blocks: proj.blocks.map((b) => (b.id === updatedBlock.id ? updatedBlock : b)),
      }));
    },
    [updateActiveProject]
  );

  const handleAddBlock = (customName?: string | React.MouseEvent): string => {
    const nextNum = activeProject.blocks.length + 1;
    const resolvedName =
      typeof customName === 'string' && customName.trim()
        ? customName.trim()
        : `البناء ${nextNum}`;
    const fresh = createNewBlock(resolvedName);
    updateActiveProject((proj) => ({
      ...proj,
      blocks: [
        ...proj.blocks.map((b) => (b.isClosed ? b : { ...b, isClosed: true })),
        fresh,
      ],
    }));
    showToast(`تم فتح ${fresh.name}`);
    return fresh.id;
  };

  const handleFinishAndAddNewBlock = (blockId: string) => {
    const nextNum = activeProject.blocks.length + 1;
    const fresh = createNewBlock(`البناء ${nextNum}`);
    updateActiveProject((proj) => ({
      ...proj,
      blocks: [
        ...proj.blocks.map((b) => (b.id === blockId || !b.isClosed ? { ...b, isClosed: true } : b)),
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
    setSelectedSummaryProjectId(activeProject.id);
    setActiveTab('summary');
    scrollMainToTop('smooth');
    showToast(
      `تم إغلاق المشروع "${activeProject.name.trim() || 'الحالي'}" والانتقال إلى ملخص الكميات الإجمالي والتفصيلي`
    );
  };

  const handleReopenBlock = (blockId: string) => {
    updateActiveProject((proj) => ({
      ...proj,
      blocks: proj.blocks.map((b) => ({ ...b, isClosed: b.id !== blockId })),
    }));
  };

  const handleDuplicateBlock = (source: Block) => {
    const cloned = cloneBlockWithNewIds(source, {
      name: `${source.name} (نسخة)`,
      isClosed: false,
    });
    updateActiveProject((proj) => {
      const idx = proj.blocks.findIndex((b) => b.id === source.id);
      const next = proj.blocks.map((b) => (b.isClosed ? b : { ...b, isClosed: true }));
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
      await storageService.exportJSONBackup(workspace, {
        deviceUserName,
        appVersion: APP_OFFLINE_VERSION,
        themeConfig,
      });
      showToast('تم تصدير النسخة الاحتياطية الكاملة (Backup) شاملة المشاريع والصور والأسعار والإعدادات');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تصدير النسخة الاحتياطية');
    }
  };

  const handleDownloadStandaloneTool = async () => {
    if (downloadingTool) return;
    setDownloadingTool(true);
    const pendingName = peekNextStandaloneFilename();
    showToast(`جارٍ تجهيز النسخة المتتابعة (${pendingName})...`);
    try {
      const result = await downloadStandaloneOfflineTool();
      setNextToolFilename(peekNextStandaloneFilename());
      showToast(
        `تم تحميل الإصدار #${String(result.sequence).padStart(2, '0')} (${result.filename}) — جاهز للإرسال`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تجهيز ملف الأداة المستقل');
    } finally {
      setDownloadingTool(false);
    }
  };

  const handleImportJSONFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const {
          workspace: imported,
          restoredUserName,
          restoredThemeConfig,
        } = await storageService.parseJSONBackup(String(reader.result || ''));
        setWorkspace(imported);
        if (restoredUserName && !deviceUserName.trim()) {
          saveStoredDeviceUserName(restoredUserName);
          setDeviceUserName(restoredUserName);
        }
        if (restoredThemeConfig) {
          setThemeConfig(restoredThemeConfig);
        }
        acknowledgeUpdateGuide();
        showToast('تمت استعادة النسخة الاحتياطية (Restore) واسترجاع جميع المشاريع والصور بنجاح');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'تعذر قراءة ملف النسخة الاحتياطية'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // =========================================================================
  // PROJECT SHARE & IMPORT (BOQ-App v1.0 JSON + Android Open With)
  // =========================================================================
  const openParsedProjectImport = useCallback((rawText: string) => {
    const parsed = parseProjectImportText(rawText);
    if (!parsed.ok) {
      pendingImportPhotosRef.current = undefined;
      setProjectImportModal({
        open: true,
        project: null,
        existingProject: null,
        error: parsed.error,
      });
      return;
    }
    pendingImportPhotosRef.current = parsed.photosData;
    const existing =
      workspaceRef.current.projects.find((p) => p.id === parsed.project.id) || null;
    setProjectImportModal({
      open: true,
      project: parsed.project,
      existingProject: existing,
      exportedAt: parsed.exportedAt,
      version: parsed.version,
      error: null,
      photosCount: parsed.photosData ? Object.keys(parsed.photosData).length : 0,
    });
  }, []);

  const handleShareProject = async (projectToShare: Project) => {
    try {
      const result = await shareProjectFile(projectToShare);
      if (result.aborted) return;
      if (result.method === 'download') {
        showToast(`تم تنزيل ملف المشروع (${result.filename}) وجاهز للمشاركة`);
      } else {
        showToast(`تم تجهيز ومشاركة ملف المشروع (${result.filename})`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر مشاركة ملف المشروع');
    }
  };

  const handleDownloadProjectFile = async (projectToExport: Project) => {
    try {
      const result = await exportProjectFileDownload(projectToExport);
      showToast(
        `تم حفظ وتصدير ملف المشروع (${result.filename}) — يمكنك إرساله عبر واتساب/تليغرام أو فتحه على الكمبيوتر`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تصدير ملف المشروع');
    }
  };

  const handleImportProjectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      openParsedProjectImport(String(reader.result || ''));
    };
    reader.onerror = () => {
      pendingImportPhotosRef.current = undefined;
      setProjectImportModal({
        open: true,
        project: null,
        existingProject: null,
        error: 'تعذر قراءة الملف المحدد. يرجى التأكد من أن الملف غير تالف وأعد المحاولة.',
      });
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleConfirmImportProjectAsNew = async () => {
    const incoming = projectImportModal.project;
    if (!incoming) return;
    const isDuplicate = Boolean(projectImportModal.existingProject);
    const { project: importedCopy, photoIdMap } = cloneProjectWithNewIds(incoming, {
      keepName: !isDuplicate,
      nameSuffix: ' (مستورد)',
    });
    const photosData = pendingImportPhotosRef.current;
    pendingImportPhotosRef.current = undefined;
    if (photosData) {
      try {
        await restoreImportedPhotos(photosData, photoIdMap);
      } catch {
        // Non-fatal: still import project data cleanly
      }
    }
    setWorkspace((prev) => ({
      ...prev,
      projects: [importedCopy, ...prev.projects],
      activeProjectId: importedCopy.id,
    }));
    setProjectImportModal({ open: false, project: null, existingProject: null, error: null });
    setActiveTab('survey');
    scrollMainToTop('smooth');
    showToast(`تم استيراد وفتح المشروع «${importedCopy.name || 'مشروع'}» بنجاح`);
  };

  const handleConfirmReplaceExistingProject = async () => {
    const incoming = projectImportModal.project;
    const existing = projectImportModal.existingProject;
    if (!incoming || !existing) return;
    const photosData = pendingImportPhotosRef.current;
    pendingImportPhotosRef.current = undefined;
    if (photosData) {
      try {
        await restoreImportedPhotos(photosData);
      } catch {
        // Non-fatal
      }
    }
    const updatedProject: Project = {
      ...incoming,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    setWorkspace((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id === existing.id ? updatedProject : p)),
      activeProjectId: existing.id,
    }));
    setProjectImportModal({ open: false, project: null, existingProject: null, error: null });
    setActiveTab('survey');
    scrollMainToTop('smooth');
    showToast(`تم تحديث المشروع «${updatedProject.name || 'مشروع'}» ببيانات الملف المستورد`);
  };

  // Listen for Android "Open With" intents (WhatsApp, Telegram, Files) via @capacitor/app
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let removeListener: (() => Promise<void>) | null = null;

    const handleIncomingUrl = async (incomingUrl: string | undefined | null) => {
      if (!incomingUrl || disposed) return;
      const trimmed = incomingUrl.trim();
      if (
        !trimmed ||
        (!trimmed.startsWith('content://') &&
          !trimmed.startsWith('file://') &&
          !trimmed.toLowerCase().endsWith('.json'))
      ) {
        return;
      }
      if (handledLaunchUrlRef.current === trimmed) return;
      handledLaunchUrlRef.current = trimmed;
      try {
        const rawText = await readIncomingProjectUrl(trimmed);
        if (!disposed) {
          openParsedProjectImport(rawText);
        }
      } catch (err) {
        if (!disposed) {
          pendingImportPhotosRef.current = undefined;
          setProjectImportModal({
            open: true,
            project: null,
            existingProject: null,
            error:
              err instanceof Error
                ? err.message
                : 'تعذر فتح الملف الوارد. جرّب حفظه واستيراده يدوياً من الشاشة الرئيسية.',
          });
        }
      }
    };

    void CapacitorApp.getLaunchUrl()
      .then((launch) => {
        if (launch?.url) {
          void handleIncomingUrl(launch.url);
        }
      })
      .catch(() => {
        // Ignore when launch URL is unavailable
      });

    void CapacitorApp.addListener('appUrlOpen', (event) => {
      // Reset dedupe so re-opening the same file path via WhatsApp/Telegram works again
      handledLaunchUrlRef.current = null;
      void handleIncomingUrl(event?.url);
    })
      .then((listener) => {
        if (disposed) {
          void listener.remove();
        } else {
          removeListener = () => listener.remove();
        }
      })
      .catch(() => {
        // Ignore listener errors
      });

    return () => {
      disposed = true;
      if (removeListener) {
        void removeListener();
      }
    };
  }, [openParsedProjectImport]);

  useEffect(() => {
    return subscribeWastageSettings(setWastageSettings);
  }, []);

  const updateWastageSettings = useCallback((next: WastageSettings) => {
    setWastageSettings(saveWastageSettings(next));
  }, []);

  const executeProjectExcelExport = async (
    projectToExport: Project,
    includeWastage: boolean
  ) => {
    try {
      const resolvedPrices = getEffectiveUnitPrices(projectToExport, priceRegistry);
      const res = await exportProjectToExcel(
        projectToExport,
        accessState.ownerSignature,
        resolvedPrices,
        {
          includeWastage,
          wastagePercentages: wastageSettings.percentages,
        }
      );
      showToast(
        res.savedToDownloads
          ? `تم حفظ ملف Excel في التنزيلات (Downloads/BOQ): "${projectToExport.name || 'BOQ'}"`
          : res.needsManualSheet
          ? `ملف Excel جاهز للحفظ أو المشاركة: "${projectToExport.name || 'BOQ'}"`
          : `تم تصدير ملف Excel المنسّق للمشروع "${projectToExport.name || 'BOQ'}"`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر تصدير ملف Excel على هذا الجهاز'
      );
    }
  };

  const executeBlockExcelExport = async (
    blockToExport: Block,
    projectOverride: Project | undefined,
    includeWastage: boolean
  ) => {
    try {
      const targetProject = projectOverride || activeProject;
      const resolvedPrices = getEffectiveUnitPrices(targetProject, priceRegistry);
      const res = await exportBlockToExcel(
        targetProject,
        blockToExport,
        resolvedPrices,
        accessState.ownerSignature,
        {
          includeWastage,
          wastagePercentages: wastageSettings.percentages,
        }
      );
      showToast(
        res.savedToDownloads
          ? `تم حفظ ملف Excel في التنزيلات (Downloads/BOQ): "${blockToExport.name || 'البناء'}"`
          : res.needsManualSheet
          ? `ملف Excel جاهز للحفظ أو المشاركة للكتلة "${blockToExport.name || 'البناء'}"`
          : `تم تصدير ملف Excel للكتلة "${blockToExport.name || 'البناء'}"`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر تصدير ملف Excel للكتلة'
      );
    }
  };

  const handleExportProjectExcel = async (projectToExport: Project) => {
    setPendingExcelExport({ kind: 'project', project: projectToExport });
  };

  const handleExportBlockExcel = async (blockToExport: Block, projectOverride?: Project) => {
    setPendingExcelExport({ kind: 'block', block: blockToExport, projectOverride });
  };

  const handleExportSpaceMechanicsExcel = async () => {
    try {
      const cfg = normalizeMechanicsState(workspace.mechanics).config;
      const res = await exportSpaceMechanicsToExcel(
        activeProject,
        cfg,
        accessState.ownerSignature
      );
      showToast(
        res.savedToDownloads
          ? `تم حفظ ملف Excel الميكانيك والصحية في التنزيلات (Downloads/BOQ): "${activeProject.name || 'BOQ'}"`
          : res.needsManualSheet
          ? `ملف Excel الميكانيك والصحية جاهز للحفظ أو المشاركة: "${activeProject.name || 'BOQ'}"`
          : `تم تصدير ملف Excel الميكانيك والصحية للمشروع "${activeProject.name || 'BOQ'}"`
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'تعذر تصدير ملف Excel الميكانيك والصحية'
      );
    }
  };

  const handleExportReportDocx = async (report: TechnicalReportData) => {
    setExportingDocx(true);
    try {
      const res = await exportTechnicalReportDocx(report);
      showToast(
        res.savedToDownloads
          ? `تم حفظ تقرير Word في التنزيلات: "${report.suggestedBaseFilename}.docx"`
          : res.needsManualSheet
          ? `تقرير Word جاهز للحفظ أو المشاركة: "${report.buildingLabel}"`
          : `تم تصدير تقرير Word (.docx): "${report.buildingLabel}"`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر تصدير تقرير Word (.docx)'
      );
    } finally {
      setExportingDocx(false);
    }
  };

  const handleExportReportPdf = async (report: TechnicalReportData) => {
    setExportingPdf(true);
    showToast(`جاري تجهيز ملف PDF للتقرير "${report.buildingLabel}"...`);
    try {
      const res = await exportTechnicalReportPdf(report);
      showToast(
        res.savedToDownloads
          ? `تم حفظ تقرير PDF في التنزيلات: "${report.suggestedBaseFilename}.pdf"`
          : res.needsManualSheet
          ? `تقرير PDF جاهز للحفظ أو المشاركة: "${report.buildingLabel}"`
          : `تم تصدير تقرير PDF: "${report.buildingLabel}"`
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذر تصدير تقرير PDF'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleShareTechnicalReport = async (
    report: TechnicalReportData,
    channel: 'native' | 'whatsapp' | 'telegram' | 'copy'
  ) => {
    try {
      const res = await shareTechnicalReportViaNativeOrLink(report, channel);
      showToast(res.message);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'تعذرت مشاركة التقرير'
      );
    }
  };

  const handleUpdateProjectReportMeta = (
    projectId: string,
    patch: { rehabType?: 'partial' | 'full'; engineers?: string }
  ) => {
    handleUpdateProjectById(projectId, (p) => ({
      ...p,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateBlockRehabType = (
    projectId: string,
    blockId: string,
    rehabType: 'partial' | 'full'
  ) => {
    handleUpdateProjectById(projectId, (p) => ({
      ...p,
      blocks: p.blocks.map((b) =>
        b.id === blockId ? { ...b, rehabType, updatedAt: new Date().toISOString() } : b
      ),
      updatedAt: new Date().toISOString(),
    }));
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

  const handleUpdateQuickMeasureItems = (nextItems: QuickMeasureItem[]) => {
    updateActiveProject((p) => ({
      ...p,
      quickMeasureItems: nextItems,
    }));
  };

  const handleUpdateQuickMeasureBuildingName = (buildingName: string) => {
    updateActiveProject((p) => ({
      ...p,
      quickMeasureBuildingName: buildingName,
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
    navigateToTab('passwords');
    showToast('تم تفعيل لوحة «كلمات السر» الخاصة بك على هذا الجهاز');
  };

  const isMainWorkspaceVisible = !(accessState.passcodeEnabled && !isOwner && !unlockedSession);

  const releaseToken = `${releaseMeta.version}#${releaseMeta.sequence}`;

  const acknowledgeUpdateGuide = () => {
    setUpdateGuideModal((prev) => ({ ...prev, open: false }));
    try {
      window.localStorage.setItem('boq_acked_release_token_v2', releaseToken);
      window.localStorage.setItem('boq_last_seen_release_token_v2', releaseToken);
    } catch {
      // ignore storage errors
    }
  };
  acknowledgeUpdateGuideRef.current = acknowledgeUpdateGuide;

  // Show First-Time Guide on baseline launch, or Update Guide whenever a newer version/sequence opens
  useEffect(() => {
    if (!isMainWorkspaceVisible) return;
    try {
      const acked = window.localStorage.getItem('boq_acked_release_token_v2');
      const prevSeen = window.localStorage.getItem('boq_last_seen_release_token_v2');
      window.localStorage.setItem('boq_last_seen_release_token_v2', releaseToken);
      if (acked === releaseToken) return;
      const detectedUpdate =
        releaseMeta.isUpdate || (Boolean(prevSeen) && prevSeen !== releaseToken);
      setUpdateGuideModal({
        open: true,
        mode: detectedUpdate ? 'update' : 'first_time',
      });
    } catch {
      // ignore storage errors
    }
  }, [isMainWorkspaceVisible, releaseToken, releaseMeta.isUpdate]);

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
      const el = mainScrollRef.current;
      if (el) {
        el.scrollTo({ top: targetY, behavior: 'auto' });
      } else {
        window.scrollTo({ top: targetY, behavior: 'auto' });
      }
      timerId = window.setTimeout(() => {
        const elLater = mainScrollRef.current;
        if (elLater) {
          elLater.scrollTo({ top: targetY, behavior: 'auto' });
        } else {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        }
        scrollTrackingArmedRef.current = true;
      }, 90);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
      scrollTrackingArmedRef.current = true;
    };
  }, [isMainWorkspaceVisible, initialUiResume.scrollY]);

  // Enforce local offline passcode gate whenever enabled
  if (accessState.passcodeEnabled && !isOwner && !unlockedSession) {
    return (
      <div className="app-shell-bg app-shell-container bg-[#0b0f19] pt-safe pb-safe px-safe">
        <div className="app-scroll-area">
          <div className="flex justify-center pt-3 px-3">
            <LiveDateTimeBadge compact />
          </div>
          <AppPasscodeGate
            accessState={accessState}
            revokedNotice={revokedNotice}
            onUnlocked={handlePasscodeUnlocked}
            onOpenOwnerLogin={() => setOwnerLoginOpen(true)}
          />
        </div>
        <OwnerLoginModal
          open={ownerLoginOpen}
          accessState={accessState}
          onClose={() => setOwnerLoginOpen(false)}
          onSuccess={handleOwnerLoginSuccess}
        />
        {toast && (
          <div className="fixed bottom-6 right-4 left-4 sm:left-auto z-50 flex items-center justify-between gap-3 rounded-xl bg-[#111827] border border-emerald-500/40 px-4 py-3 text-xs font-medium text-slate-100 shadow-2xl">
            <span>{toast.text}</span>
          </div>
        )}
        {exitConfirmOpen && (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setExitConfirmOpen(false);
                lastBackPressAtRef.current = 0;
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="تأكيد مغادرة التطبيق"
              className="modal-scroll-safe w-full max-w-sm rounded-2xl border border-slate-700/90 bg-[#111827] p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-300">
                  <LogOut className="h-5 w-5" />
                </span>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-100">تأكيد مغادرة التطبيق</h2>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    أنت على وشك مغادرة تطبيق BOQ. جميع بياناتك محفوظة تلقائياً على جهازك — هل تريد المتابعة؟
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmExitApp}
                  className="inline-flex flex-1 items-center justify-center gap-2 min-h-[46px] rounded-xl bg-rose-600 hover:bg-rose-500 px-4 text-sm font-bold text-white transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                  <span>تأكيد الخروج</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExitConfirmOpen(false);
                    lastBackPressAtRef.current = 0;
                  }}
                  className="inline-flex flex-1 items-center justify-center min-h-[46px] rounded-xl border border-slate-700 bg-[#0b0f19] px-4 text-sm font-semibold text-slate-200 hover:bg-slate-800 transition-colors"
                >
                  التراجع
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="app-shell-bg app-shell-container bg-[#0b0f19] text-slate-100">
      {/* Centered Logo + Centered Date/Time & Copyright + Left Three-Dots Menu */}
      <header className="app-header-safe z-30 border-b border-slate-800/90 bg-[#0B1622] px-safe backdrop-blur-md">
        <div className="border-b border-slate-800/60 bg-[#0B1622]/95">
          <div className="mx-auto max-w-7xl px-3 sm:px-6 py-2">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
              {/* Right side (RTL start): Back button when inside any section + optional engineer profile greeting */}
              <div className="min-w-0 justify-self-start flex items-center gap-1.5">
                {activeTab !== 'home' && (
                  <button
                    type="button"
                    onClick={handleGoBack}
                    aria-label="رجوع"
                    title="رجوع"
                    className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/12 px-3 text-xs sm:text-sm font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0 shadow-[0_0_16px_-6px_rgba(16,185,129,0.45)]"
                  >
                    <ArrowRight className="h-4 w-4 shrink-0" />
                    <span>رجوع</span>
                  </button>
                )}
                {deviceUserName ? (
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(true)}
                    className={`${
                      activeTab !== 'home' ? 'hidden sm:inline-flex' : 'inline-flex'
                    } max-w-full items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors`}
                    title="اضغط لتعديل الملف الشخصي"
                  >
                    <span className="truncate">{formatEngineerGreeting(deviceUserName)}</span>
                  </button>
                ) : (
                  activeTab === 'home' && <span aria-hidden="true" />
                )}
              </div>

              {/* Center: Brand Logo directly above Date, Time & Copyright (5 rapid taps reveals hidden Owner Gate) */}
              <button
                type="button"
                onClick={() => {
                  navigateToTab('home');
                  handleSecretOwnerTap();
                }}
                aria-label="العودة للرئيسية"
                className="justify-self-center flex items-center justify-center select-none"
              >
                <img
                  src="./logo.png"
                  alt="شعار BOQ"
                  className="h-11 w-11 sm:h-12 sm:w-12 shrink-0 rounded-xl border border-amber-400/40 bg-[#052f25] object-cover shadow-sm"
                />
              </button>

              {/* Left side (RTL end): Three-Dots Menu */}
              <div ref={headerMenuRef} className="relative justify-self-end shrink-0 flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    setHeaderMenuOpen((prev) => {
                      const next = !prev;
                      if (!next) {
                        setThemesMenuOpen(false);
                      }
                      return next;
                    });
                  }}
                  aria-expanded={headerMenuOpen}
                  aria-haspopup="menu"
                  aria-label="القائمة"
                  title="القائمة"
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                    headerMenuOpen
                      ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-300 shadow-[0_0_16px_-4px_rgba(16,185,129,0.5)]'
                      : 'border-slate-700/80 bg-[#111827] text-slate-200 hover:border-emerald-500/45 hover:text-emerald-300'
                  }`}
                >
                  <MoreVertical className="h-5 w-5" />
                </button>

                {headerMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full mt-2 z-50 w-64 rounded-2xl border border-emerald-500/35 bg-[#111827] p-2 shadow-[0_18px_45px_-12px_rgba(0,0,0,0.85)] space-y-1"
                  >
                    {/* 1. السيمات (يتفرع إلى: ليلي / نهاري / حسب الطلب) */}
                    <div>
                      <button
                        type="button"
                        role="menuitem"
                        aria-expanded={themesMenuOpen}
                        onClick={() => setThemesMenuOpen((prev) => !prev)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors ${
                          themesMenuOpen
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'text-slate-100 hover:bg-slate-800/80 border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Palette className="h-4 w-4 text-cyan-400" />
                          <span>السيمات</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                          <span>
                            {themeConfig.mode === 'dark'
                              ? 'ليلي'
                              : themeConfig.mode === 'light'
                                ? 'نهاري'
                                : 'حسب الطلب'}
                          </span>
                          {themesMenuOpen ? (
                            <ChevronDown className="h-4 w-4 text-emerald-300" />
                          ) : (
                            <ChevronLeft className="h-4 w-4 text-slate-400" />
                          )}
                        </span>
                      </button>

                      {themesMenuOpen && (
                        <div className="mt-1.5 mr-3 pr-2.5 border-r border-emerald-500/30 space-y-1">
                          <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={themeConfig.mode === 'dark'}
                            onClick={() => {
                              setThemeConfig(DARK_THEME_PRESET);
                              setThemesMenuOpen(false);
                              setHeaderMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                              themeConfig.mode === 'dark'
                                ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/40'
                                : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <Moon className="h-3.5 w-3.5 text-emerald-400" />
                              <span>ليلي</span>
                            </span>
                            {themeConfig.mode === 'dark' && (
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                          </button>

                          <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={themeConfig.mode === 'light'}
                            onClick={() => {
                              setThemeConfig(LIGHT_THEME_PRESET);
                              setThemesMenuOpen(false);
                              setHeaderMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                              themeConfig.mode === 'light'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <Sun className="h-3.5 w-3.5 text-amber-400" />
                              <span>نهاري</span>
                            </span>
                            {themeConfig.mode === 'light' && (
                              <Check className="h-3.5 w-3.5 text-amber-400" />
                            )}
                          </button>

                          <button
                            type="button"
                            role="menuitemradio"
                            aria-checked={themeConfig.mode === 'custom'}
                            onClick={() => {
                              setThemeConfig((prev) => ({ ...prev, mode: 'custom' }));
                              setThemeModalOpen(true);
                              setThemesMenuOpen(false);
                              setHeaderMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                              themeConfig.mode === 'custom'
                                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                                : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <Palette className="h-3.5 w-3.5 text-cyan-400" />
                              <span>حسب الطلب</span>
                            </span>
                            {themeConfig.mode === 'custom' && (
                              <Check className="h-3.5 w-3.5 text-cyan-400" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="my-1 border-t border-slate-800" />

                    {/* 2. الملف الشخصي */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        setProfileModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-cyan-300 hover:bg-cyan-500/15 transition-colors"
                    >
                      <UserCog className="h-4 w-4 text-cyan-400" />
                      <span>تعديل الملف الشخصي</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        setDictionaryModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-cyan-200 hover:bg-cyan-500/15 transition-colors"
                    >
                      <Wand2 className="h-4 w-4 text-cyan-400" />
                      <span>قاموس الإملاء الصوتي (Auto-Replace)</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        navigateToTab('wastage');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-amber-300 hover:bg-amber-500/15 transition-colors"
                    >
                      <Percent className="h-4 w-4 text-amber-400" />
                      <span>إدارة نسب الهدر</span>
                    </button>

                    {/* 3. تصدير ملف Excel */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        void handleExportProjectExcel(activeProject);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-emerald-300 hover:bg-emerald-500/15 transition-colors"
                    >
                      <img
                        src="./excel-logo.png"
                        alt="تصدير ملف Excel"
                        className="h-4 w-4 object-contain"
                      />
                      <span>تصدير ملف Excel</span>
                    </button>

                    {/* 3a. مشاركة واستيراد المشروع */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        void handleShareProject(activeProject);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-cyan-300 hover:bg-cyan-500/15 transition-colors"
                    >
                      <Share2 className="h-4 w-4 text-cyan-400" />
                      <span>مشاركة المشروع</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        void handleDownloadProjectFile(activeProject);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-cyan-200 hover:bg-cyan-500/15 transition-colors"
                    >
                      <Download className="h-4 w-4 text-cyan-400" />
                      <span>تصدير ملف للكمبيوتر (.boq.json)</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        projectImportInputRef.current?.click();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-100 hover:bg-slate-800/80 transition-colors"
                    >
                      <FileUp className="h-4 w-4 text-emerald-400" />
                      <span>توريد / استيراد ملف مشروع</span>
                    </button>

                    {/* 3b. تنقل سريع للموبايل: التقارير والميكانيك والأسعار */}
                    <div className="my-1 border-t border-slate-800" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        navigateToTab('reports');
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors ${
                        activeTab === 'reports'
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'text-cyan-300 hover:bg-cyan-500/15'
                      }`}
                    >
                      <FileText className="h-4 w-4 text-cyan-400" />
                      <span>تقارير المشاريع (Word / PDF)</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        navigateToTab('mechanics');
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors ${
                        activeTab === 'mechanics'
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'text-emerald-300 hover:bg-emerald-500/15'
                      }`}
                    >
                      <Wrench className="h-4 w-4 text-emerald-400" />
                      <span>قسم الميكانيك والصحية</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        navigateToTab('pricing');
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors ${
                        activeTab === 'pricing'
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'text-amber-300 hover:bg-amber-500/15'
                      }`}
                    >
                      <img
                        src="./pricing-logo.png"
                        alt="الأسعار الإفرادية"
                        className="h-4 w-4 object-contain"
                      />
                      <span>الأسعار الإفرادية والميكانيك</span>
                    </button>

                    {/* 3c. الحاسبة */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        setCalculatorOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-100 hover:bg-slate-800/80 transition-colors"
                    >
                      <img
                        src="./calculator-logo.png"
                        alt="الحاسبة"
                        className="h-4 w-4 object-contain"
                      />
                      <span>الحاسبة</span>
                    </button>

                    {/* 4. كلمات السر */}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setHeaderMenuOpen(false);
                        setThemesMenuOpen(false);
                        if (isOwner) {
                          navigateToTab('passwords');
                        } else {
                          setOwnerLoginOpen(true);
                        }
                      }}
                      className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold transition-colors ${
                        activeTab === 'passwords' && isOwner
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : 'text-amber-300 hover:bg-amber-500/15 border border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <KeyRound className="h-4 w-4 text-amber-400" />
                        <span>كلمات السر</span>
                      </span>
                      {!isOwner && <Lock className="h-3.5 w-3.5 text-amber-400/75" />}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Centered Date, Time, Active Building & Copyright notice right below the Logo */}
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-center">
              {(activeProject.quickMeasureBuildingName?.trim() ||
                activeProject.blocks[0]?.name?.trim()) && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300 leading-tight">
                  <Building2 className="h-3 w-3 shrink-0" />
                  <span className="truncate max-w-[180px]">
                    {activeProject.quickMeasureBuildingName?.trim() ||
                      activeProject.blocks.map((b) => b.name).join('، ')}
                  </span>
                </span>
              )}
              <LiveDateTimeBadge compact />
              {activeTab !== 'cad' && (
                <span className="text-[11px] font-medium text-cyan-400/90 leading-tight">
                  {accessState.ownerSignature}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Desktop Navigation Links (centered cleanly below the header strip) */}
        <nav className="hidden md:flex mx-auto max-w-7xl items-center justify-center gap-6 px-6 py-2 text-sm font-medium">
          <button
            type="button"
            onClick={() => navigateToTab('home')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'home'
                ? 'border-emerald-400 text-emerald-300 font-bold'
                : 'border-transparent text-slate-300 hover:text-slate-100'
            }`}
          >
            <Home className="h-4 w-4" />
            <span>الرئيسية</span>
          </button>
          <button
            type="button"
            onClick={() => navigateToTab('survey')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'survey'
                ? 'border-emerald-400 text-emerald-300 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            <img
              src="./survey-logo.png"
              alt="المسح الميداني"
              className="h-4 w-4 object-contain"
            />
            <span>المسح الميداني</span>
          </button>
          <button
            type="button"
            onClick={() => navigateToTab('cad')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'cad'
                ? 'border-cyan-400 text-cyan-300 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            <DraftingCompass className="h-4 w-4 text-cyan-400" />
            <span>دفتر الرسم (CAD)</span>
          </button>
          <button
            type="button"
            onClick={() => navigateToTab('reports')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'reports'
                ? 'border-cyan-400 text-cyan-300 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            <FileText className="h-4 w-4 text-cyan-400" />
            <span>تقارير المشاريع</span>
          </button>
          <button
            type="button"
            onClick={() => navigateToTab('registry')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'registry'
                ? 'border-emerald-400 text-emerald-300 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            <img
              src="./registry-logo.png"
              alt="سجل المشاريع"
              className="h-4 w-4 object-contain"
            />
            <span>
              سجل المشاريع
              {workspace.projects.length > 0 ? ` (${workspace.projects.length})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => navigateToTab('summary')}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              activeTab === 'summary'
                ? 'border-emerald-400 text-emerald-300 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            <img
              src="./summary-logo.png"
              alt="ملخص الكميات"
              className="h-4 w-4 object-contain"
            />
            <span>ملخص الكميات</span>
          </button>
          <button
            type="button"
            onClick={() => setCalculatorOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
              calculatorOpen
                ? 'border-emerald-400 text-emerald-300 font-bold'
                : 'border-transparent text-slate-400 hover:text-slate-100'
            }`}
          >
            <img
              src="./calculator-logo.png"
              alt="الحاسبة"
              className="h-4 w-4 object-contain"
            />
            <span>الحاسبة</span>
          </button>
        </nav>
      </header>

      {/* Main Content Container (sole scrollable region between fixed header and fixed bottom nav) */}
      <main
        ref={mainScrollRef}
        className={
          activeTab === 'cad'
            ? 'flex flex-1 min-h-0 w-full flex-col overflow-hidden overscroll-none px-safe'
            : 'app-scroll-area w-full'
        }
      >
        <div
          className={
            activeTab === 'cad'
              ? 'flex flex-1 min-h-0 w-full flex-col overflow-hidden'
              : 'mx-auto max-w-7xl px-safe-page pt-3.5 sm:pt-5 pb-6 space-y-4 sm:space-y-5'
          }
        >
        {/* Startup Greeting Banner: بسم الله الرحمن الرحيم + مرحبا م. فلان الفلاني */}
        {showWelcomeBanner && activeTab !== 'cad' && (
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

        {/* Global hidden JSON import inputs (workspace backup + single project .boq.json) */}
        <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleImportJSONFile}
          className="hidden"
        />
        <input
          ref={projectImportInputRef}
          type="file"
          accept=".json,.boq.json,application/json,text/plain,application/octet-stream"
          onChange={handleImportProjectFile}
          className="hidden"
        />

        {/* Mobile Offline-First PWA Install Prompt Banner (hidden automatically when installed or drawing) */}
        {activeTab !== 'cad' && <MobileOfflineInstallBanner />}

        {/* Instant 1-tap PWA update banner so mobile devices never stay stuck on an old cached version */}
        {swUpdateAvailable && activeTab !== 'cad' && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-emerald-400/50 bg-emerald-500/15 px-4 py-3 text-xs sm:text-sm text-emerald-100 shadow-lg">
            <div className="flex items-center gap-2 font-bold">
              <RefreshCw className="h-4 w-4 shrink-0 text-emerald-300" />
              <span>يتوفر تحديث جديد للتطبيق (v{APP_OFFLINE_VERSION}) يشمل جميع الميزات الجديدة</span>
            </div>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('boq-apply-sw-update'));
                window.setTimeout(() => window.location.reload(), 600);
              }}
              className="min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-xs font-bold text-white transition-colors whitespace-nowrap"
            >
              تحديث الآن
            </button>
          </div>
        )}

        {/* Compact Mobile-First Project & Create New Project Bar (shown right after entering Field Survey or Quick Measure) */}
        {(activeTab === 'survey' || activeTab === 'quick_measure') && (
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
                      {activeProject.name.trim() || 'إنشاء مشروع جديد (اضغط لإدخال الاسم)'}
                    </span>
                    {projectInfoExpanded ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                    {activeTab === 'quick_measure' &&
                      activeProject.quickMeasureBuildingName?.trim() && (
                        <>
                          <span className="font-semibold text-cyan-300">
                            البناء: {activeProject.quickMeasureBuildingName.trim()}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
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

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleShareProject(activeProject)}
                  aria-label="مشاركة المشروع"
                  title="مشاركة المشروع كملف BOQ"
                  className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-cyan-500/45 bg-cyan-500/12 px-3 text-xs font-bold text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>مشاركة المشروع</span>
                </button>

                <button
                  type="button"
                  onClick={() => setResetModalOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>إنشاء مشروع جديد</span>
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
                  onClick={() => void handleDownloadProjectFile(activeProject)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-cyan-600/20 border border-cyan-500/45 px-3 text-xs font-bold text-cyan-200 hover:bg-cyan-600/30 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تصدير ملف للكمبيوتر (.boq.json)</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareProject(activeProject)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-cyan-600/15 border border-cyan-500/35 px-3 text-xs font-bold text-cyan-200 hover:bg-cyan-600/25 transition-colors whitespace-nowrap"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>مشاركة (واتساب / تليغرام)</span>
                </button>

                <button
                  type="button"
                  onClick={() => projectImportInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-emerald-600/15 border border-emerald-500/40 px-3 text-xs font-bold text-emerald-300 hover:bg-emerald-600/25 transition-colors whitespace-nowrap"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  <span>توريد / استيراد ملف مشروع</span>
                </button>

                <button
                  type="button"
                  disabled={downloadingTool}
                  onClick={() => void handleDownloadStandaloneTool()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-emerald-600/20 border border-emerald-500/45 px-3 text-xs font-bold text-emerald-300 hover:bg-emerald-600/30 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>
                    {downloadingTool
                      ? 'جارٍ التجهيز...'
                      : `تحميل للإرسال (${nextToolFilename})`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleExportJSON()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-[#111827] border border-slate-800 px-3 text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>تصدير نسخة احتياطية (Backup)</span>
                </button>

                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-[#111827] border border-slate-800 px-3 text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>استعادة نسخة احتياطية (Restore)</span>
                </button>

                <PWAInstallButton />

                {accessState.passcodeEnabled && (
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

                <button
                  type="button"
                  onClick={() => setDictionaryModalOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-cyan-500/10 border border-cyan-500/35 px-3 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>قاموس الإملاء الصوتي (Auto-Replace)</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigateToTab('wastage')}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-amber-500/10 border border-amber-500/35 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                >
                  <Percent className="h-3.5 w-3.5" />
                  <span>إدارة نسب الهدر</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setUpdateGuideModal({
                      open: true,
                      mode: releaseMeta.isUpdate ? 'update' : 'first_time',
                    })
                  }
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-[#111827] border border-slate-800 px-3 text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  <span>دليل التحديث</span>
                </button>

                <span className="font-num text-[11px] font-semibold text-emerald-300/90 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                  v{releaseMeta.version} · #{String(releaseMeta.sequence).padStart(2, '0')} · أوفلاين 100%
                </span>
              </div>
            )}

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
        {activeTab === 'home' && (
          <HomeLauncherView
            onSelectTab={(tab) => navigateToTab(tab)}
            onOpenCalculator={() => setCalculatorOpen(true)}
            onOpenTrash={() => setTrashOpen(true)}
            onCreateNewProject={() => setResetModalOpen(true)}
            onImportProject={() => projectImportInputRef.current?.click()}
          />
        )}

        {activeTab === 'cad' && (
          <ErrorBoundary
            compact
            title="حدث خطأ مؤقت في لوحة الرسم الهندسي"
            resetLabel="إعادة فتح لوحة الرسم"
          >
            <MiniCadView
              project={activeProject}
              ownerSignature={accessState.ownerSignature}
              onUpdateBlock={handleUpdateBlock}
              onAddBlock={handleAddBlock}
              onOpenQuickMeasure={() => navigateToTab('quick_measure')}
              onExportExcel={() => void handleExportProjectExcel(activeProject)}
              onNotify={showToast}
            />
          </ErrorBoundary>
        )}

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
                    mechanicsConfig={normalizeMechanicsState(workspace.mechanics).config}
                    onExportBlockExcel={handleExportBlockExcel}
                    onExportMechanicsExcel={() => void handleExportSpaceMechanicsExcel()}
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

        {activeTab === 'quick_measure' && (
          <QuickMeasureBar
            open
            project={activeProject}
            effectiveUnitPrices={effectiveUnitPrices}
            onUpdateQuickMeasureItems={handleUpdateQuickMeasureItems}
            onUpdateBuildingName={handleUpdateQuickMeasureBuildingName}
            onSetUnitPrice={handleSetProjectUnitPriceLive}
            onExportExcel={() => void handleExportProjectExcel(activeProject)}
            onNavigateToSummary={() => navigateToTab('summary')}
            onNotify={showToast}
          />
        )}

        {activeTab === 'summary' && (() => {
          const resolvedSummaryProjectId =
            selectedSummaryProjectId &&
            workspace.projects.some((p) => p.id === selectedSummaryProjectId)
              ? selectedSummaryProjectId
              : workspace.projects.length <= 1
              ? activeProject.id
              : null;
          const summaryTargetProject =
            (resolvedSummaryProjectId
              ? workspace.projects.find((p) => p.id === resolvedSummaryProjectId)
              : undefined) || activeProject;
          return (
            <BOQSummaryView
              project={summaryTargetProject}
              projects={workspace.projects}
              activeProjectId={activeProject.id}
              selectedProjectId={resolvedSummaryProjectId}
              onSelectProject={(projectId) => {
                setSelectedSummaryProjectId(projectId);
                scrollMainToTop('smooth');
              }}
              onExportExcel={() => handleExportProjectExcel(summaryTargetProject)}
              onExportBlockExcel={(block) => handleExportBlockExcel(block, summaryTargetProject)}
            />
          );
        })()}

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
            mechanicsConfig={normalizeMechanicsState(workspace.mechanics).config}
            onChangeMechanicsConfig={(nextConfig) =>
              setWorkspace((prev) => ({
                ...prev,
                mechanics: {
                  ...normalizeMechanicsState(prev.mechanics),
                  config: nextConfig,
                },
              }))
            }
            onExportMechanicsExcel={() => void handleExportSpaceMechanicsExcel()}
          />
        )}

        {activeTab === 'mechanics' && (
          <MechanicsSection
            state={normalizeMechanicsState(workspace.mechanics)}
            ownerSignature={accessState.ownerSignature}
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

        {activeTab === 'reports' && (
          <ProjectReportsView
            projects={workspace.projects}
            activeProjectId={activeProject.id}
            priceRegistry={priceRegistry}
            mechanicsConfig={normalizeMechanicsState(workspace.mechanics).config}
            ownerSignature={accessState.ownerSignature}
            onPreviewReport={(report, autoPrint = false) =>
              setPreviewReportState({ report, autoPrint })
            }
            onExportDocx={(report) => void handleExportReportDocx(report)}
            onExportPdf={(report) => void handleExportReportPdf(report)}
            exportingPdf={exportingPdf}
            onShareReport={(report, channel) =>
              void handleShareTechnicalReport(report, channel)
            }
            onUpdateBlockRehabType={handleUpdateBlockRehabType}
          />
        )}

        {activeTab === 'registry' && (
          <ProjectsRegistryView
            projects={workspace.projects}
            activeProjectId={activeProject.id}
            priceRegistry={priceRegistry}
            onOpenProject={handleOpenProjectFromRegistry}
            onExportProjectExcel={handleExportProjectExcel}
            onShareProject={(proj) => void handleShareProject(proj)}
            onDownloadProjectFile={(proj) => void handleDownloadProjectFile(proj)}
            onImportProject={() => projectImportInputRef.current?.click()}
            onCloneProject={handleCloneProjectFromRegistry}
            onDeleteProject={handleRequestDeleteProject}
            onOpenResetModal={() => setResetModalOpen(true)}
            onOpenReportModal={(proj, intent) =>
              setReportScopeModal({ open: true, project: proj, intent })
            }
          />
        )}

        {activeTab === 'wastage' && (
          <WastageManagementView
            project={activeProject}
            settings={wastageSettings}
            onChangeSettings={updateWastageSettings}
            onNotify={showToast}
          />
        )}

        {activeTab === 'passwords' && isOwner && (
          <PasswordsAdminView
            accessState={accessState}
            onExportJSON={() => void handleExportJSON()}
            onTriggerImportJSON={() => importInputRef.current?.click()}
            onDownloadStandaloneTool={() => void handleDownloadStandaloneTool()}
            downloadingTool={downloadingTool}
            nextToolFilename={nextToolFilename}
            onStatusChanged={(msg) => showToast(msg)}
            onSignedOut={() => {
              setUnlockedSession(null);
              setActiveTab('survey');
            }}
          />
        )}

        {/* Intellectual Property, Version & Offline Attribution Footer */}
        {activeTab !== 'cad' && (
          <footer className="pt-4 pb-2 border-t border-slate-800/70 text-center space-y-1">
            <p className="text-[11px] font-medium text-slate-500">
              {accessState.ownerSignature}
            </p>
            <p className="font-num text-[11px] font-semibold text-slate-400">
              الإصدار v{APP_OFFLINE_VERSION} · أوفلاين 100%
            </p>
          </footer>
        )}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar (fixed flex child below scroll area, hidden in Mini-CAD mode) */}
      {activeTab !== 'cad' && (
        <nav className="md:hidden app-bottom-safe z-30 border-t border-slate-800/90 bg-[#0B1622]/95 backdrop-blur-md px-safe">
          <div className="grid grid-cols-6 h-16 px-1 gap-0.5 items-center">
            <button
              type="button"
              onClick={() => navigateToTab('home')}
              className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl px-0.5 transition-colors ${
                activeTab === 'home'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'text-slate-300'
              }`}
            >
              <Home className="h-5 w-5" />
              <span className="text-[9.5px] font-bold truncate max-w-full">الرئيسية</span>
            </button>

            <button
              type="button"
              onClick={() => navigateToTab('survey')}
              className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl px-0.5 transition-colors ${
                activeTab === 'survey'
                  ? 'bg-emerald-500/12 text-emerald-400'
                  : 'text-slate-400'
              }`}
            >
              <img
                src="./survey-logo.png"
                alt="المسح الميداني"
                className="h-5 w-5 object-contain"
              />
              <span className="text-[9.5px] font-semibold truncate max-w-full">المسح</span>
            </button>

            <button
              type="button"
              onClick={() => navigateToTab('cad')}
              className="flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl px-0.5 transition-colors text-cyan-300 hover:bg-cyan-500/10"
            >
              <DraftingCompass className="h-5 w-5" />
              <span className="text-[9.5px] font-bold truncate max-w-full">الرسم</span>
            </button>

            <button
              type="button"
              onClick={() => navigateToTab('reports')}
              className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl px-0.5 transition-colors ${
                activeTab === 'reports'
                  ? 'bg-cyan-500/15 text-cyan-300'
                  : 'text-slate-300'
              }`}
            >
              <FileText className="h-5 w-5" />
              <span className="text-[9.5px] font-bold truncate max-w-full">التقارير</span>
            </button>

            <button
              type="button"
              onClick={() => navigateToTab('registry')}
              className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl px-0.5 transition-colors ${
                activeTab === 'registry'
                  ? 'bg-emerald-500/12 text-emerald-400'
                  : 'text-slate-400'
              }`}
            >
              <img
                src="./registry-logo.png"
                alt="سجل المشاريع"
                className="h-5 w-5 object-contain"
              />
              <span className="text-[9.5px] font-semibold truncate max-w-full">
                المشاريع
                {workspace.projects.length > 0 ? ` (${workspace.projects.length})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateToTab('summary')}
              className={`flex flex-col items-center justify-center gap-0.5 h-14 rounded-xl px-0.5 transition-colors ${
                activeTab === 'summary'
                  ? 'bg-emerald-500/12 text-emerald-400'
                  : 'text-slate-400'
              }`}
            >
              <img
                src="./summary-logo.png"
                alt="ملخص الكميات"
                className="h-5 w-5 object-contain"
              />
              <span className="text-[9.5px] font-semibold truncate max-w-full">الكميات</span>
            </button>
          </div>
        </nav>
      )}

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
        <div className="fixed bottom-20 md:bottom-5 right-4 left-4 sm:left-auto z-50 flex items-center justify-between gap-3 rounded-xl bg-[#111827] border border-emerald-500/40 px-4 py-3 text-xs font-medium text-slate-100 shadow-2xl">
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

      {/* Offline Arabic Voice Dictation Auto-Replace Dictionary Settings */}
      <DictionarySettingsModal
        open={dictionaryModalOpen}
        onClose={() => setDictionaryModalOpen(false)}
        onNotify={showToast}
      />

      {/* Excel Export Options Modal (optional wastage toggle, default OFF) */}
      <ExcelExportOptionsModal
        open={Boolean(pendingExcelExport)}
        targetTitle={
          pendingExcelExport?.kind === 'block'
            ? `الكتلة: ${pendingExcelExport.block.name || 'بناء'}`
            : `المشروع: ${pendingExcelExport?.project.name || 'BOQ'}`
        }
        includeWastage={wastageSettings.includeInExcelExport}
        configuredWastageCount={
          Object.values(wastageSettings.percentages).filter((v) => Number.isFinite(v) && v > 0)
            .length
        }
        onToggleIncludeWastage={(next) =>
          updateWastageSettings({ ...wastageSettings, includeInExcelExport: next })
        }
        onOpenWastageManager={() => navigateToTab('wastage')}
        onConfirmExport={() => {
          const job = pendingExcelExport;
          const incWastage = wastageSettings.includeInExcelExport;
          setPendingExcelExport(null);
          if (!job) return;
          if (job.kind === 'block') {
            void executeBlockExcelExport(job.block, job.projectOverride, incWastage);
          } else {
            void executeProjectExcelExport(job.project, incWastage);
          }
        }}
        onClose={() => setPendingExcelExport(null)}
      />

      {/* First-Time Onboarding / Per-Update Instructions Modal */}
      <UpdateGuideModal
        open={updateGuideModal.open}
        mode={updateGuideModal.mode}
        releaseMeta={releaseMeta}
        onClose={acknowledgeUpdateGuide}
        onExportJSON={() => void handleExportJSON()}
        onImportJSON={() => importInputRef.current?.click()}
      />

      {/* Mobile / WebView Offline Save & Share Sheet */}
      <MobileDownloadModal
        payload={mobileDownloadPayload}
        onClose={() => setMobileDownloadPayload(null)}
        onNotify={showToast}
      />

      {/* Mobile-First Scientific Calculator Overlay */}
      <ScientificCalculatorModal
        open={calculatorOpen}
        onClose={() => setCalculatorOpen(false)}
        onNotify={showToast}
      />

      {/* Technical Inspection Report Scope Picker (Project / Block / Floor) */}
      <ReportScopeModal
        open={reportScopeModal.open}
        project={reportScopeModal.project}
        intent={reportScopeModal.intent}
        onClose={() => setReportScopeModal({ open: false, project: null, intent: 'docx' })}
        onUpdateProjectMeta={handleUpdateProjectReportMeta}
        onConfirm={({ scope, rehabType, engineers, channel }) => {
          const targetProject = reportScopeModal.project;
          const intent = reportScopeModal.intent;
          setReportScopeModal({ open: false, project: null, intent: 'docx' });
          if (!targetProject) return;
          const report = buildTechnicalReportData({
            project: targetProject,
            scope,
            priceRegistry,
            mechanicsConfig: normalizeMechanicsState(workspace.mechanics).config,
            ownerSignature: accessState.ownerSignature,
            rehabTypeOverride: rehabType,
            engineersOverride: engineers,
          });
          if (intent === 'docx') {
            void handleExportReportDocx(report);
          } else if (intent === 'pdf') {
            void handleExportReportPdf(report);
          } else if (intent === 'share') {
            void handleShareTechnicalReport(report, channel || 'native');
          } else {
            setPreviewReportState({ report, autoPrint: false });
          }
        }}
      />

      {/* Print-ready RTL A4 Technical Report Preview & PDF Export */}
      <TechnicalReportPreviewModal
        report={previewReportState.report}
        autoPrint={previewReportState.autoPrint}
        exportingDocx={exportingDocx}
        exportingPdf={exportingPdf}
        onClose={() => setPreviewReportState({ report: null, autoPrint: false })}
        onExportDocx={() => {
          if (previewReportState.report) {
            void handleExportReportDocx(previewReportState.report);
          }
        }}
        onExportPdf={() => {
          if (previewReportState.report) {
            void handleExportReportPdf(previewReportState.report);
          }
        }}
        onShareChannel={(channel) => {
          if (previewReportState.report) {
            void handleShareTechnicalReport(previewReportState.report, channel);
          }
        }}
      />

      {/* Project Import Confirmation / Error Modal */}
      <ProjectImportModal
        state={projectImportModal}
        onClose={() => {
          pendingImportPhotosRef.current = undefined;
          setProjectImportModal({ open: false, project: null, existingProject: null, error: null });
        }}
        onImportAsNew={() => void handleConfirmImportProjectAsNew()}
        onReplaceExisting={() => void handleConfirmReplaceExistingProject()}
      />

      {/* Exit App Confirmation Modal (shown after double-pressing Back on Home) */}
      {exitConfirmOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setExitConfirmOpen(false);
              lastBackPressAtRef.current = 0;
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="تأكيد مغادرة التطبيق"
            className="modal-scroll-safe w-full max-w-sm rounded-2xl border border-slate-700/90 bg-[#111827] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 bg-rose-500/15 text-rose-300">
                <LogOut className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-100">
                  تأكيد مغادرة التطبيق
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  أنت على وشك مغادرة تطبيق BOQ. جميع بياناتك محفوظة تلقائياً على جهازك — هل تريد المتابعة؟
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={handleConfirmExitApp}
                className="inline-flex flex-1 items-center justify-center gap-2 min-h-[46px] rounded-xl bg-rose-600 hover:bg-rose-500 px-4 text-sm font-bold text-white transition-colors"
              >
                <LogOut className="h-4 w-4" />
                <span>تأكيد الخروج</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExitConfirmOpen(false);
                  lastBackPressAtRef.current = 0;
                }}
                className="inline-flex flex-1 items-center justify-center min-h-[46px] rounded-xl border border-slate-700 bg-[#0b0f19] px-4 text-sm font-semibold text-slate-200 hover:bg-slate-800 transition-colors"
              >
                التراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-intrusive Offline Indicator */}
      <OfflineBanner />
    </div>
  );
}
