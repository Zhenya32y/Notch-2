import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  CheckCircle2,
  XCircle,
  BookOpen,
  Shuffle,
  Bookmark,
  AlertTriangle,
  Sun,
  Moon,
  RotateCcw,
  Award,
  Layers,
  Zap,
  Image as ImageIcon,
  CheckSquare,
  Cloud,
  User as UserIcon,
  Users,
  Search,
  X,
  MessageSquare,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  QuestionItem,
  TicketAttemptRecord,
  UserQuestionProgress,
} from './types/quiz';
import {
  ALL_QUESTIONS,
  TEST2_QUESTIONS,
  TEST3_QUESTIONS,
  TEST3_V2_QUESTIONS,
  EXAM_TICKETS,
  QUESTIONS_BY_ID,
  formatQuestionNumber,
  getQuestionsBySection,
  generateRandomTestAcrossSections,
  isQuestionAiGenerated,
  isQuestionNotInLecture,
} from './data/questions';
import {
  SECTIONS,
  TEST3_SECTIONS,
  TEST3_V2_SECTIONS,
  ALL_SECTIONS,
} from './data/sections';

function getDisplaySectionId(sectionId: number): number {
  if (sectionId > 200) return sectionId - 200;
  if (sectionId > 100) return sectionId - 100;
  return sectionId;
}

function getTestPartLabel(part: 2 | 3 | 4): string {
  if (part === 2) return 'Тест 2';
  if (part === 3) return 'Тест 3 · 1 вар.';
  return 'Тест 3 · 2 вар.';
}
import {
  QuizRunner,
  QuizSessionConfig,
  QuizSessionMode,
  QuestionAnswerState,
} from './components/QuizRunner';
import { AuthModal } from './components/AuthModal';
import { AdminUsersView } from './components/AdminUsersView';
import { SearchModal } from './components/SearchModal';
import { SupportModal } from './components/SupportModal';
import {
  auth,
  db,
  doc,
  onSnapshot,
  saveUserProgressToCloud,
  syncUserProgressWithCloud,
  mergeQuestionProgressMaps,
  mergeTicketRecordsMaps,
  handleFirestoreError,
  isOfflineFirestoreError,
  isQuotaExceededError,
  areSerializedMapsEqual,
  OperationType,
  isUserAdmin,
  savePersistedAuthUser,
  loadPersistedAuthUser,
  loadPersistedEmailCredentials,
  clearPersistedAuthSession,
  signInWithEmailAndPassword,
  User,
} from './lib/firebase';
import { decodeProgressQrPayload } from './lib/qrSync';

const ALL_QUESTION_IDS = ALL_QUESTIONS.map((q) => q.id);

type NavTab =
  | 'test'
  | 'sections'
  | 'mistakes'
  | 'bookmarks'
  | 'marathon'
  | 'admin_users';

const STORAGE_PROGRESS_KEY = 'eesis_pdd_progress_v1';
const STORAGE_TICKETS_KEY = 'eesis_pdd_tickets_v1';
const STORAGE_THEME_KEY = 'eesis_pdd_theme_v1';
const STORAGE_SECTION_SESSIONS_KEY = 'eesis_pdd_section_sessions_v1';

interface SavedSectionSession {
  sectionId: number;
  currentIndex: number;
  answersMap: Record<string, QuestionAnswerState>;
  updatedAt: number;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('test');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [progressMap, setProgressMap] = useState<
    Record<string, UserQuestionProgress>
  >(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PROGRESS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [ticketRecords, setTicketRecords] = useState<
    Record<number, TicketAttemptRecord>
  >(() => {
    try {
      const raw = localStorage.getItem(STORAGE_TICKETS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [sectionSessionsMap, setSectionSessionsMap] = useState<
    Record<number, SavedSectionSession>
  >(() => {
    try {
      const raw = localStorage.getItem(STORAGE_SECTION_SESSIONS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const [sectionResumeModalSecId, setSectionResumeModalSecId] = useState<
    number | null
  >(null);

  const [selectedTestPart, setSelectedTestPart] = useState<2 | 3 | 4>(2);
  const [prioritizeUnlearnedInTest, setPrioritizeUnlearnedInTest] =
    useState<boolean>(true);
  const [shuffleSectionsInTest, setShuffleSectionsInTest] =
    useState<boolean>(false);
  const [shuffleOptionsInTest, setShuffleOptionsInTest] =
    useState<boolean>(true);
  const [searchModalOpen, setSearchModalOpen] = useState<boolean>(false);
  const [supportModalOpen, setSupportModalOpen] = useState<boolean>(false);
  const [supportQuestionRef, setSupportQuestionRef] = useState<string>('');
  const [activeSession, setActiveSession] =
    useState<QuizSessionConfig | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState<boolean>(false);

  // Firebase Auth & Cloud Sync State (restored synchronously from localStorage so session never drops on site close)
  const [currentUser, setCurrentUser] = useState<User | null>(() =>
    loadPersistedAuthUser()
  );
  const [firebaseLiveUid, setFirebaseLiveUid] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'error'
  >('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncErrorReason, setSyncErrorReason] = useState<string | null>(null);
  const [qrImportNotice, setQrImportNotice] = useState<string | null>(null);
  const initialCloudMergeDoneRef = React.useRef<string | null>(null);
  const hasPendingCloudWriteRef = React.useRef<boolean>(false);
  const cloudSaveTimerRef = React.useRef<number | null>(null);
  const progressMapRef = React.useRef(progressMap);
  const ticketRecordsRef = React.useRef(ticketRecords);
  const currentUserRef = React.useRef(currentUser);
  const firebaseLiveUidRef = React.useRef(firebaseLiveUid);
  progressMapRef.current = progressMap;
  ticketRecordsRef.current = ticketRecords;
  currentUserRef.current = currentUser;
  firebaseLiveUidRef.current = firebaseLiveUid;
  const previousUidRef = React.useRef<string | null>(
    loadPersistedAuthUser()?.uid || null
  );

  const clearLocalSessionStateOnSignOut = React.useCallback(() => {
    if (cloudSaveTimerRef.current !== null) {
      window.clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = null;
    }
    hasPendingCloudWriteRef.current = false;
    setProgressMap({});
    setTicketRecords({});
    setSectionSessionsMap({});
    try {
      localStorage.removeItem(STORAGE_PROGRESS_KEY);
      localStorage.removeItem(STORAGE_TICKETS_KEY);
      localStorage.removeItem(STORAGE_SECTION_SESSIONS_KEY);
    } catch {
      // ignore storage errors
    }
    setActiveSession((prev) => {
      if (!prev) return null;
      if (prev.mode === 'mistakes' || prev.mode === 'bookmarks') {
        return null;
      }
      // Clone session object so QuizRunner resets all answered questions on screen to clean state
      return { ...prev, initialIndex: 0, initialAnswersMap: {} };
    });
  }, []);

  // Track Firebase Auth State & guarantee persistent login until explicit sign-out
  useEffect(() => {
    let reauthAttempted = false;
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) {
        const prevUid = previousUidRef.current;
        if (prevUid && prevUid !== user.uid) {
          // Switched directly to another account -> clear previous user's local cache before loading new user
          clearLocalSessionStateOnSignOut();
        }
        previousUidRef.current = user.uid;
        savePersistedAuthUser(user);
        setCurrentUser(user);
        setFirebaseLiveUid(user.uid);
        setAuthReady(true);
        return;
      }

      // If Firebase returned null (e.g. offline, VPN off, or browser cleared IndexedDB),
      // keep the user signed in from their persistent localStorage session!
      const persistedUser = loadPersistedAuthUser();
      if (persistedUser) {
        previousUidRef.current = persistedUser.uid;
        setCurrentUser(persistedUser);
        setFirebaseLiveUid(null);
        setAuthReady(true);

        if (!reauthAttempted) {
          reauthAttempted = true;
          const savedCreds = loadPersistedEmailCredentials();
          if (savedCreds) {
            signInWithEmailAndPassword(
              auth,
              savedCreds.email,
              savedCreds.password
            ).catch(() => {});
          }
        }
        return;
      }

      // Only if the user explicitly signed out (no persisted session left)
      if (previousUidRef.current) {
        clearLocalSessionStateOnSignOut();
      }
      previousUidRef.current = null;
      setCurrentUser(null);
      setFirebaseLiveUid(null);
      setAuthReady(true);
      initialCloudMergeDoneRef.current = null;
      setSyncStatus('idle');
      setLastSyncedAt(null);
    });
    return () => unsub();
  }, [clearLocalSessionStateOnSignOut]);

  // Read-only Firestore listener & one-time initial merge per session
  useEffect(() => {
    if (!authReady || !currentUser) return;

    if (firebaseLiveUid !== currentUser.uid) {
      setSyncStatus('idle');
      setSyncErrorReason(null);
      return;
    }

    let cancelled = false;
    const docPath = `userProgress/${currentUser.uid}`;
    const docRef = doc(db, 'userProgress', currentUser.uid);

    // 1. Once on connect: pull from server, merge with local, push only if local has extras
    if (
      currentUser.emailVerified &&
      initialCloudMergeDoneRef.current !== currentUser.uid
    ) {
      setSyncStatus('syncing');
      syncUserProgressWithCloud(
        currentUser,
        progressMapRef.current,
        ticketRecordsRef.current,
        false,
        true
      )
        .then((res) => {
          if (cancelled) return;
          initialCloudMergeDoneRef.current = currentUser.uid;
          setProgressMap((prev) =>
            areSerializedMapsEqual(prev, res.mergedQuestions)
              ? prev
              : res.mergedQuestions
          );
          setTicketRecords((prev) =>
            areSerializedMapsEqual(prev, res.mergedTickets)
              ? prev
              : res.mergedTickets
          );
          if (res.syncedToServer) {
            hasPendingCloudWriteRef.current = false;
            setSyncErrorReason(null);
            setSyncStatus('synced');
            setLastSyncedAt(Date.now());
          } else {
            if (res.reason === 'quota-exceeded') {
              hasPendingCloudWriteRef.current = true;
            }
            setSyncErrorReason(res.reason || null);
            setSyncStatus(res.reason === 'offline' ? 'idle' : 'error');
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSyncErrorReason('error');
            setSyncStatus('error');
          }
        });
    }

    // 2. Read-only live listener for updates made on other devices
    const unsub = onSnapshot(
      docRef,
      (snapshot) => {
        if (cancelled || !snapshot.exists()) return;

        const data = snapshot.data();
        const cloudQuestions = (data.questionsProgress || {}) as Record<
          string,
          UserQuestionProgress
        >;
        const cloudTickets = (data.ticketsProgress || {}) as Record<
          string,
          TicketAttemptRecord
        >;

        setProgressMap((prevLocal) => {
          const merged = mergeQuestionProgressMaps(prevLocal, cloudQuestions);
          return areSerializedMapsEqual(prevLocal, merged) ? prevLocal : merged;
        });
        setTicketRecords((prevLocalTickets) => {
          const merged = mergeTicketRecordsMaps(prevLocalTickets, cloudTickets);
          return areSerializedMapsEqual(prevLocalTickets, merged)
            ? prevLocalTickets
            : merged;
        });

        if (!snapshot.metadata.fromCache) {
          initialCloudMergeDoneRef.current = currentUser.uid;
          setSyncErrorReason(null);
          setSyncStatus('synced');
          setLastSyncedAt(Date.now());
        }
      },
      (error) => {
        if (cancelled) return;
        if (isOfflineFirestoreError(error)) {
          setSyncStatus('idle');
          return;
        }
        if (isQuotaExceededError(error)) {
          setSyncErrorReason('quota-exceeded');
          setSyncStatus('error');
          return;
        }
        setSyncErrorReason('error');
        setSyncStatus('error');
        handleFirestoreError(error, OperationType.GET, docPath);
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [authReady, currentUser, firebaseLiveUid]);

  // Global keyboard shortcut Ctrl+K / Cmd+K to open fast search modal
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchModalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Persist user progress to localStorage & Cloud
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(progressMap));
    } catch {
      // ignore storage errors
    }
  }, [progressMap]);

  // Persist ticket records to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TICKETS_KEY, JSON.stringify(ticketRecords));
    } catch {
      // ignore storage errors
    }
  }, [ticketRecords]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_SECTION_SESSIONS_KEY,
        JSON.stringify(sectionSessionsMap)
      );
    } catch {
      // ignore storage errors
    }
  }, [sectionSessionsMap]);

  const handleSectionStateChange = React.useCallback(
    (
      sectionId: number,
      currentIndex: number,
      answersMap: Record<string, QuestionAnswerState>
    ) => {
      const answeredCount = Object.values(answersMap).filter(
        (a) => a?.submitted
      ).length;
      if (currentIndex === 0 && answeredCount === 0) {
        return;
      }
      setSectionSessionsMap((prev) => ({
        ...prev,
        [sectionId]: {
          sectionId,
          currentIndex,
          answersMap,
          updatedAt: Date.now(),
        },
      }));
    },
    []
  );

  const flushCloudSave = React.useCallback(async () => {
    if (cloudSaveTimerRef.current !== null) {
      window.clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = null;
    }
    const user = currentUserRef.current;
    const liveUid = firebaseLiveUidRef.current;
    if (
      !user ||
      !user.emailVerified ||
      liveUid !== user.uid ||
      initialCloudMergeDoneRef.current !== user.uid ||
      !hasPendingCloudWriteRef.current
    ) {
      return;
    }

    hasPendingCloudWriteRef.current = false;
    setSyncStatus('syncing');
    try {
      const res = await saveUserProgressToCloud(
        user,
        progressMapRef.current,
        ticketRecordsRef.current
      );
      if (res.syncedToServer) {
        setSyncErrorReason(null);
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
      } else {
        hasPendingCloudWriteRef.current = true;
        setSyncErrorReason(res.reason || null);
        setSyncStatus(res.reason === 'offline' ? 'idle' : 'error');
      }
    } catch {
      hasPendingCloudWriteRef.current = true;
      setSyncErrorReason('error');
      setSyncStatus('error');
    }
  }, []);

  const scheduleCloudSave = React.useCallback(() => {
    hasPendingCloudWriteRef.current = true;
    if (cloudSaveTimerRef.current !== null) {
      window.clearTimeout(cloudSaveTimerRef.current);
    }
    cloudSaveTimerRef.current = window.setTimeout(() => {
      void flushCloudSave();
    }, 5000);
  }, [flushCloudSave]);

  // Flush pending changes immediately when the user switches apps or closes tab
  useEffect(() => {
    const onHiddenOrLeave = () => {
      if (
        document.visibilityState === 'hidden' &&
        hasPendingCloudWriteRef.current
      ) {
        void flushCloudSave();
      }
    };
    document.addEventListener('visibilitychange', onHiddenOrLeave);
    window.addEventListener('pagehide', onHiddenOrLeave);
    return () => {
      document.removeEventListener('visibilitychange', onHiddenOrLeave);
      window.removeEventListener('pagehide', onHiddenOrLeave);
    };
  }, [flushCloudSave]);

  const handleForceCloudSync = async (): Promise<{
    ok: boolean;
    reason?: string;
  }> => {
    if (!currentUser) return { ok: false, reason: 'no-auth' };
    if (cloudSaveTimerRef.current !== null) {
      window.clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = null;
    }
    setSyncStatus('syncing');
    try {
      const res = await syncUserProgressWithCloud(
        currentUser,
        progressMapRef.current,
        ticketRecordsRef.current,
        true
      );
      if (res.syncedToServer) {
        initialCloudMergeDoneRef.current = currentUser.uid;
        hasPendingCloudWriteRef.current = false;
        setSyncErrorReason(null);
        setProgressMap((prev) =>
          areSerializedMapsEqual(prev, res.mergedQuestions)
            ? prev
            : res.mergedQuestions
        );
        setTicketRecords((prev) =>
          areSerializedMapsEqual(prev, res.mergedTickets)
            ? prev
            : res.mergedTickets
        );
        setSyncStatus('synced');
        setLastSyncedAt(Date.now());
        return { ok: true };
      }
      setSyncErrorReason(res.reason || null);
      setSyncStatus(res.reason === 'offline' ? 'idle' : 'error');
      return { ok: false, reason: res.reason };
    } catch {
      setSyncErrorReason('error');
      setSyncStatus('error');
      return { ok: false, reason: 'error' };
    }
  };

  const handleReconnectSession = () => {
    clearPersistedAuthSession();
    setFirebaseLiveUid(null);
    initialCloudMergeDoneRef.current = null;
    setSyncStatus('idle');
    setSyncErrorReason(null);
    setCurrentUser(null);
  };

  const handleImportTransferCode = (rawCode: string): boolean => {
    const decoded = decodeProgressQrPayload(rawCode, ALL_QUESTION_IDS);
    if (!decoded) return false;
    const mergedQ = mergeQuestionProgressMaps(
      progressMapRef.current,
      decoded.questions
    );
    const mergedT = mergeTicketRecordsMaps(
      ticketRecordsRef.current,
      decoded.tickets
    );
    setProgressMap(mergedQ);
    setTicketRecords(mergedT);
    scheduleCloudSave();
    return true;
  };

  // Auto-import progress when opened via QR code link (?sync=Q1...)
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const syncParam = url.searchParams.get('sync');
      if (!syncParam) return;

      const decoded = decodeProgressQrPayload(syncParam, ALL_QUESTION_IDS);
      url.searchParams.delete('sync');
      window.history.replaceState(
        {},
        '',
        url.pathname + url.search + url.hash
      );

      if (!decoded) return;
      const mergedQ = mergeQuestionProgressMaps(
        progressMapRef.current,
        decoded.questions
      );
      const mergedT = mergeTicketRecordsMaps(
        ticketRecordsRef.current,
        decoded.tickets
      );
      setProgressMap(mergedQ);
      setTicketRecords(mergedT);
      try {
        localStorage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(mergedQ));
        localStorage.setItem(STORAGE_TICKETS_KEY, JSON.stringify(mergedT));
      } catch {
        // ignore
      }
      const solvedAfter = Object.values(mergedQ).filter(
        (p) => p.status === 'correct' || p.status === 'mastered'
      ).length;
      setQrImportNotice(
        `Прогресс успешно перенесён по QR-коду! Освоено вопросов: ${solvedAfter}`
      );
    } catch {
      // ignore URL errors
    }
  }, []);

  // Record an answer for a question
  const handleRecordAnswer = (questionId: string, isCorrect: boolean) => {
    setProgressMap((prev) => {
      const existing = prev[questionId] || {
        questionId,
        status: 'unseen',
        attempts: 0,
        correctStreak: 0,
        bookmarked: false,
      };

      const nextAttempts = existing.attempts + 1;
      const nextStreak = isCorrect ? existing.correctStreak + 1 : 0;

      let nextStatus = existing.status;
      if (!isCorrect) {
        nextStatus = 'mistake';
      } else if (nextStreak >= 2) {
        nextStatus = 'mastered';
      } else {
        nextStatus = 'correct';
      }

      return {
        ...prev,
        [questionId]: {
          ...existing,
          status: nextStatus,
          attempts: nextAttempts,
          correctStreak: nextStreak,
          lastAnsweredAt: Date.now(),
          lastMistakeAt: !isCorrect ? Date.now() : existing.lastMistakeAt,
        },
      };
    });
    scheduleCloudSave();
  };

  // Toggle bookmark
  const handleToggleBookmark = (questionId: string) => {
    setProgressMap((prev) => {
      const existing = prev[questionId] || {
        questionId,
        status: 'unseen',
        attempts: 0,
        correctStreak: 0,
        bookmarked: false,
      };
      return {
        ...prev,
        [questionId]: {
          ...existing,
          bookmarked: !existing.bookmarked,
          bookmarkUpdatedAt: Date.now(),
        },
      };
    });
    scheduleCloudSave();
  };

  // Record finished ticket
  const handleFinishTicket = (result: {
    ticketId: number;
    passed: boolean;
    score: number;
    totalQuestions: number;
    mistakesCount: number;
    timeSpentSec: number;
  }) => {
    setTicketRecords((prev) => ({
      ...prev,
      [result.ticketId]: {
        ...result,
        completedAt: Date.now(),
      },
    }));
    scheduleCloudSave();
  };

  const partQuestions = useMemo(
    () =>
      selectedTestPart === 2
        ? TEST2_QUESTIONS
        : selectedTestPart === 3
        ? TEST3_QUESTIONS
        : TEST3_V2_QUESTIONS,
    [selectedTestPart]
  );

  const partSections = useMemo(
    () =>
      selectedTestPart === 2
        ? SECTIONS
        : selectedTestPart === 3
        ? TEST3_SECTIONS
        : TEST3_V2_SECTIONS,
    [selectedTestPart]
  );

  const partStats = useMemo(() => {
    let seen = 0;
    let correctOrMastered = 0;
    let mastered = 0;
    let mistakes = 0;
    let bookmarked = 0;

    partQuestions.forEach((q) => {
      const p = progressMap[q.id];
      if (!p) return;
      if (p.bookmarked) bookmarked++;
      if (p.status !== 'unseen') seen++;
      if (p.status === 'correct' || p.status === 'mastered') {
        correctOrMastered++;
      }
      if (p.status === 'mastered') mastered++;
      if (p.status === 'mistake') mistakes++;
    });

    const passedTickets = Object.values(ticketRecords).filter(
      (r) => r.passed
    ).length;

    return {
      total: partQuestions.length,
      seen,
      correctOrMastered,
      mastered,
      mistakes,
      bookmarked,
      passedTickets,
    };
  }, [partQuestions, progressMap, ticketRecords]);

  // Lists of mistake & bookmarked questions scoped to active test part
  const partMistakeQuestions = useMemo(
    () => partQuestions.filter((q) => progressMap[q.id]?.status === 'mistake'),
    [partQuestions, progressMap]
  );

  const partBookmarkedQuestions = useMemo(
    () => partQuestions.filter((q) => progressMap[q.id]?.bookmarked),
    [partQuestions, progressMap]
  );

  // Start a random test with questions from each section of the selected test part
  const startRandomCrossSectionTest = (part: 2 | 3 | 4 = selectedTestPart) => {
    const targetQuestions =
      part === 2
        ? TEST2_QUESTIONS
        : part === 3
        ? TEST3_QUESTIONS
        : TEST3_V2_QUESTIONS;
    const unlearnedSet = new Set<string>(
      targetQuestions
        .filter(
          (q) =>
            !progressMap[q.id] ||
            progressMap[q.id].status === 'unseen' ||
            progressMap[q.id].status === 'mistake'
        )
        .map((q) => q.id)
    );

    const perSection = part === 4 ? 2 : 1;
    const qs = generateRandomTestAcrossSections({
      testPart: part,
      questionsPerSection: perSection,
      shuffleOrder: shuffleSectionsInTest,
      prioritizeUnlearnedIds: prioritizeUnlearnedInTest
        ? unlearnedSet
        : undefined,
    });

    const nextTestId = Object.keys(ticketRecords).length + 1;
    const timeMinutes = part === 2 ? 25 : 15;
    const topicsCount =
      part === 2
        ? SECTIONS.length
        : part === 3
        ? TEST3_SECTIONS.length
        : TEST3_V2_SECTIONS.length;

    setActiveSession({
      mode: 'ticket_train',
      title: `Итоговый тест (${getTestPartLabel(part)}) по всем разделам (${qs.length} вопр.)`,
      subtitle: `По ${perSection} случайному вопросу из каждого из ${topicsCount} разделов · Таймер ${timeMinutes} минут · Мгновенная проверка и разбор`,
      initialQuestions: qs,
      ticketId: Math.min(25, nextTestId),
      shuffleOptions: shuffleOptionsInTest,
      timeLimitSec: timeMinutes * 60,
    });
  };

  const test3NonAiQuestions = useMemo(
    () => TEST3_QUESTIONS.filter((q) => !isQuestionAiGenerated(q)),
    []
  );

  const startTest3NonAiQuestionsSession = (shuffled = shuffleSectionsInTest) => {
    const orderedQuestions = shuffled
      ? [...test3NonAiQuestions].sort(() => Math.random() - 0.5)
      : test3NonAiQuestions;

    setActiveSession({
      mode: 'marathon',
      title: `Только вопросы без ИИ (${orderedQuestions.length} вопр.)`,
      subtitle: 'Исходный костяк Теста 3 без вопросов, сгенерированных ИИ',
      initialQuestions: orderedQuestions,
      shuffleOptions: shuffleOptionsInTest,
    });
  };

  // Compute saved progress & resume question for a section
  const getSectionResumeInfo = (sectionId: number) => {
    const allSecQs = getQuestionsBySection(sectionId);
    const saved = sectionSessionsMap[sectionId];

    let effectiveAnswersMap: Record<string, QuestionAnswerState> = {};
    if (saved && Object.keys(saved.answersMap || {}).length > 0) {
      effectiveAnswersMap = saved.answersMap;
    } else {
      allSecQs.forEach((q) => {
        const p = progressMap[q.id];
        if (p && p.status !== 'unseen') {
          const isCorrect = p.status === 'correct' || p.status === 'mastered';
          effectiveAnswersMap[q.id] = {
            submitted: true,
            selectedIds: isCorrect ? q.correctAnswers : [],
            isCorrect,
          };
        }
      });
    }

    const answeredCount = allSecQs.filter(
      (q) => effectiveAnswersMap[q.id]?.submitted
    ).length;

    let resumeIndex = 0;
    if (saved) {
      const boundedIdx = Math.min(
        Math.max(0, saved.currentIndex),
        Math.max(0, allSecQs.length - 1)
      );
      const qAtSaved = allSecQs[boundedIdx];
      if (qAtSaved && !effectiveAnswersMap[qAtSaved.id]?.submitted) {
        resumeIndex = boundedIdx;
      } else {
        let foundNext = -1;
        for (let i = boundedIdx + 1; i < allSecQs.length; i++) {
          if (!effectiveAnswersMap[allSecQs[i].id]?.submitted) {
            foundNext = i;
            break;
          }
        }
        if (foundNext === -1) {
          for (let i = 0; i < boundedIdx; i++) {
            if (!effectiveAnswersMap[allSecQs[i].id]?.submitted) {
              foundNext = i;
              break;
            }
          }
        }
        resumeIndex = foundNext !== -1 ? foundNext : boundedIdx;
      }
    } else if (answeredCount > 0) {
      const firstUnanswered = allSecQs.findIndex(
        (q) => !effectiveAnswersMap[q.id]?.submitted
      );
      resumeIndex = firstUnanswered !== -1 ? firstUnanswered : 0;
    }

    const hasSavedProgress =
      answeredCount > 0 || Boolean(saved && saved.currentIndex > 0);
    const resumeQuestion = allSecQs[resumeIndex] || allSecQs[0];

    return {
      hasSavedProgress,
      answeredCount,
      totalCount: allSecQs.length,
      resumeIndex,
      resumeQuestion,
      effectiveAnswersMap,
    };
  };

  // Start a section
  const startSectionSession = (
    sectionId: number,
    onlyUnlearned = false,
    startQuestionId?: string,
    modeChoice?: 'resume' | 'restart'
  ) => {
    const sec = ALL_SECTIONS.find((s) => s.id === sectionId);
    const displaySecId = getDisplaySectionId(sectionId);
    const allSecQs = getQuestionsBySection(sectionId);
    const filteredQs = onlyUnlearned
      ? allSecQs.filter(
          (q) =>
            !progressMap[q.id] ||
            progressMap[q.id].status === 'unseen' ||
            progressMap[q.id].status === 'mistake'
        )
      : allSecQs;

    const finalQs = filteredQs.length > 0 ? filteredQs : allSecQs;

    let initialIndex = 0;
    let initialAnswersMap: Record<string, QuestionAnswerState> = {};

    if (startQuestionId) {
      const info = getSectionResumeInfo(sectionId);
      initialIndex = Math.max(
        0,
        finalQs.findIndex((q) => q.id === startQuestionId)
      );
      initialAnswersMap = info.effectiveAnswersMap;
    } else if (!onlyUnlearned && modeChoice === 'resume') {
      const info = getSectionResumeInfo(sectionId);
      initialIndex = info.resumeIndex;
      initialAnswersMap = info.effectiveAnswersMap;
    } else if (!onlyUnlearned && modeChoice === 'restart') {
      // Clear saved session & reset progress statuses for this section (keeping bookmarks)
      setSectionSessionsMap((prev) => {
        const next = { ...prev };
        delete next[sectionId];
        return next;
      });
      setProgressMap((prev) => {
        const next = { ...prev };
        allSecQs.forEach((q) => {
          if (next[q.id]) {
            if (next[q.id].bookmarked) {
              next[q.id] = {
                questionId: q.id,
                status: 'unseen',
                attempts: 0,
                correctStreak: 0,
                bookmarked: true,
              };
            } else {
              delete next[q.id];
            }
          }
        });
        return next;
      });
      initialIndex = 0;
      initialAnswersMap = {};
    }

    setActiveSession({
      mode: 'section',
      title: `Раздел ${displaySecId}. ${sec?.title || ''}`,
      subtitle: `${finalQs.length} вопр. · ${
        sec?.testPart === 4
          ? 'Тест 3 (2 вар.) · Пошаговое заучивание со схемами и разборами'
          : sec?.testPart === 3
          ? 'Тест 3 (1 вар.) · Пошаговое заучивание со схемами и разборами'
          : 'Пошаговое заучивание с комментариями по конспекту лекций'
      }`,
      initialQuestions: finalQs,
      sectionId,
      shuffleOptions: true,
      initialIndex,
      initialAnswersMap,
    });
  };

  // Click handler for opening a section: asks whether to resume or start over if saved progress exists
  const handleOpenSectionWithPrompt = (sectionId: number) => {
    const info = getSectionResumeInfo(sectionId);
    if (info.hasSavedProgress) {
      setSectionResumeModalSecId(sectionId);
    } else {
      startSectionSession(sectionId, false, undefined, 'restart');
    }
  };

  // Reset progress ONLY for the active test part (Test 2 or Test 3)
  const handleResetActivePartProgress = () => {
    if (cloudSaveTimerRef.current !== null) {
      window.clearTimeout(cloudSaveTimerRef.current);
      cloudSaveTimerRef.current = null;
    }
    hasPendingCloudWriteRef.current = false;

    const partQuestionIds = new Set(
      (selectedTestPart === 2
        ? TEST2_QUESTIONS
        : selectedTestPart === 3
        ? TEST3_QUESTIONS
        : TEST3_V2_QUESTIONS
      ).map((q) => q.id)
    );
    const partSectionIds = new Set(
      (selectedTestPart === 2
        ? SECTIONS
        : selectedTestPart === 3
        ? TEST3_SECTIONS
        : TEST3_V2_SECTIONS
      ).map((s) => s.id)
    );

    const nextProgressMap: Record<string, UserQuestionProgress> = {};
    Object.entries(progressMapRef.current).forEach(([qId, entry]) => {
      if (!partQuestionIds.has(qId)) {
        nextProgressMap[qId] = entry;
      }
    });

    const nextSectionSessionsMap: typeof sectionSessionsMap = {};
    Object.entries(sectionSessionsMap).forEach(([secIdStr, sess]) => {
      const secId = Number(secIdStr);
      if (!partSectionIds.has(secId)) {
        nextSectionSessionsMap[secId] = sess;
      }
    });

    const nextTicketRecords: Record<number, TicketAttemptRecord> =
      selectedTestPart === 2 ? {} : ticketRecordsRef.current;

    setProgressMap(nextProgressMap);
    setTicketRecords(nextTicketRecords);
    setSectionSessionsMap(nextSectionSessionsMap);
    setConfirmResetOpen(false);

    try {
      if (Object.keys(nextProgressMap).length === 0) {
        localStorage.removeItem(STORAGE_PROGRESS_KEY);
      } else {
        localStorage.setItem(
          STORAGE_PROGRESS_KEY,
          JSON.stringify(nextProgressMap)
        );
      }
      if (Object.keys(nextTicketRecords).length === 0) {
        localStorage.removeItem(STORAGE_TICKETS_KEY);
      } else {
        localStorage.setItem(
          STORAGE_TICKETS_KEY,
          JSON.stringify(nextTicketRecords)
        );
      }
      if (Object.keys(nextSectionSessionsMap).length === 0) {
        localStorage.removeItem(STORAGE_SECTION_SESSIONS_KEY);
      } else {
        localStorage.setItem(
          STORAGE_SECTION_SESSIONS_KEY,
          JSON.stringify(nextSectionSessionsMap)
        );
      }
    } catch {
      // ignore
    }

    if (
      currentUser &&
      currentUser.emailVerified &&
      firebaseLiveUid === currentUser.uid
    ) {
      saveUserProgressToCloud(currentUser, nextProgressMap, nextTicketRecords, {
        forceReplace: true,
      })
        .then((res) => {
          if (res.syncedToServer) {
            setSyncErrorReason(null);
            setSyncStatus('synced');
            setLastSyncedAt(Date.now());
          }
        })
        .catch(() => {});
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {qrImportNotice && (
        <div className="bg-emerald-600 text-white px-4 py-2.5 text-xs sm:text-sm font-medium flex items-center justify-between gap-3">
          <span className="max-w-7xl mx-auto flex-1 text-center">
            ✓ {qrImportNotice}
          </span>
          <button
            type="button"
            onClick={() => setQrImportNotice(null)}
            className="p-1 rounded hover:bg-emerald-700 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Top Bar Contract: Single-row <header> with 3 distinct zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Identity (Single text element, whitespace-nowrap shrink-0) */}
          <button
            type="button"
            onClick={() => {
              setActiveSession(null);
              setActiveTab('test');
            }}
            className="not-italic font-bold font-[system-ui] text-[19px] tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Тренажер
          </button>

          {/* Zone 2: Primary Navigation (5 text links, single-line) */}
          <nav className="hidden md:flex items-center gap-6 overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setActiveTab('test');
              }}
              className={`text-sm font-medium whitespace-nowrap shrink-0 py-5 border-b-2 transition-colors cursor-pointer ${
                !activeSession && activeTab === 'test'
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {getTestPartLabel(selectedTestPart)}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setActiveTab('sections');
              }}
              className={`text-sm font-medium whitespace-nowrap shrink-0 py-5 border-b-2 transition-colors cursor-pointer ${
                !activeSession && activeTab === 'sections'
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {`Разделы (${partSections.length})`}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setActiveTab('mistakes');
              }}
              className={`text-sm font-medium whitespace-nowrap shrink-0 py-5 border-b-2 transition-colors cursor-pointer ${
                !activeSession && activeTab === 'mistakes'
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Ошибки ({partStats.mistakes})
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setActiveTab('bookmarks');
              }}
              className={`text-sm font-medium whitespace-nowrap shrink-0 py-5 border-b-2 transition-colors cursor-pointer ${
                !activeSession && activeTab === 'bookmarks'
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Избранное ({partStats.bookmarked})
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSession(null);
                setActiveTab('marathon');
              }}
              className={`text-sm font-medium whitespace-nowrap shrink-0 py-5 border-b-2 transition-colors cursor-pointer ${
                !activeSession && activeTab === 'marathon'
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {`Марафон ${partQuestions.length}`}
            </button>
          </nav>

          {/* Zone 3: Support & Account Login / Profile */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSupportQuestionRef('');
                setSupportModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 whitespace-nowrap transition-colors cursor-pointer"
              title="Написать в поддержку (предложения по исправлению вопросов или жалобы в Telegram)"
            >
              <MessageSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Поддержка</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {currentUser
                ? `${
                    currentUser.displayName ||
                    currentUser.email?.split('@')[0] ||
                    'Аккаунт'
                  }${currentUser.emailVerified ? ' ✓' : ''}`
                : 'Войти в аккаунт'}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Strip */}
        <div className="flex md:hidden items-center justify-around border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 bg-slate-50 dark:bg-slate-900 text-xs overflow-x-auto">
          {(
            [
              ['test', getTestPartLabel(selectedTestPart)],
              ['sections', `Разделы (${partSections.length})`],
              ['mistakes', `Ошибки (${partStats.mistakes})`],
              ['bookmarks', `Избранное (${partStats.bookmarked})`],
              ['marathon', `Марафон ${partQuestions.length}`],
            ] as const
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              onClick={() => {
                setActiveSession(null);
                setActiveTab(tabKey);
              }}
              className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap ${
                !activeSession && activeTab === tabKey
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Active Quiz Session View OR Main Dashboard */}
      {activeSession ? (
        <main className="flex-1">
          <QuizRunner
            session={activeSession}
            progressMap={progressMap}
            onRecordAnswer={handleRecordAnswer}
            onToggleBookmark={handleToggleBookmark}
            onFinishTicket={handleFinishTicket}
            onSectionStateChange={handleSectionStateChange}
            onOpenSupport={(questionId) => {
              setSupportQuestionRef(questionId || '');
              setSupportModalOpen(true);
            }}
            onFinishSection={() => {
              setActiveSession(null);
              setActiveTab('sections');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onExit={() => setActiveSession(null)}
            onRestartSession={(customQuestions, customMode) => {
              if (customQuestions && customMode) {
                setActiveSession({
                  mode: customMode,
                  title: 'Отработка ошибок текущей сессии',
                  subtitle: `Вопросов к исправлению: ${customQuestions.length}`,
                  initialQuestions: customQuestions,
                });
              } else if (
                activeSession.mode === 'ticket_train' ||
                activeSession.mode === 'ticket_exam'
              ) {
                startRandomCrossSectionTest();
              } else if (
                activeSession.mode === 'section' &&
                activeSession.sectionId
              ) {
                startSectionSession(
                  activeSession.sectionId,
                  false,
                  undefined,
                  'restart'
                );
              } else {
                setActiveSession({
                  ...activeSession,
                  initialIndex: 0,
                  initialAnswersMap: {},
                });
              }
            }}
          />
        </main>
      ) : (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* Workspace Secondary Sub-Toolbar: Test Part Switcher + Stats Progress + Theme Switch */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 flex-1">
              {/* Switcher between Тест 2, Тест 3 (1 вар.) and Тест 3 (2 вар.) */}
              <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 self-start gap-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSession(null);
                    setConfirmResetOpen(false);
                    setSelectedTestPart(2);
                    setShuffleSectionsInTest(false);
                    setShuffleOptionsInTest(true);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                    selectedTestPart === 2
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Тест 2
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSession(null);
                    setConfirmResetOpen(false);
                    setSelectedTestPart(3);
                    setShuffleSectionsInTest(false);
                    setShuffleOptionsInTest(true);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                    selectedTestPart === 3
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Тест 3 (1 вар.)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSession(null);
                    setConfirmResetOpen(false);
                    setSelectedTestPart(4);
                    setShuffleSectionsInTest(false);
                    setShuffleOptionsInTest(true);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                    selectedTestPart === 4
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Тест 3 (2 вар.)
                </button>
              </div>

              <div className="space-y-1.5 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Прогресс изучения ({getTestPartLabel(selectedTestPart)}):
                  </span>
                  <span className="font-mono tabular-nums">
                    Освоено вопросов:{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {partStats.correctOrMastered}
                    </strong>{' '}
                    / {partStats.total} (
                    {partStats.total > 0
                      ? Math.round((partStats.correctOrMastered / partStats.total) * 100)
                      : 0}
                    %)
                  </span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">
                    Ошибок:{' '}
                    <strong className="text-rose-600 dark:text-rose-400">
                      {partStats.mistakes}
                    </strong>
                  </span>
                  <span>·</span>
                  <span className="font-mono tabular-nums">
                    В избранном:{' '}
                    <strong className="text-amber-600 dark:text-amber-400">
                      {partStats.bookmarked}
                    </strong>
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                  <div
                    className="bg-emerald-500 h-full transition-all duration-300"
                    style={{
                      width: `${
                        partStats.total > 0
                          ? (partStats.correctOrMastered / partStats.total) * 100
                          : 0
                      }%`,
                    }}
                  />
                  <div
                    className="bg-rose-500 h-full transition-all duration-300"
                    style={{
                      width: `${
                        partStats.total > 0
                          ? (partStats.mistakes / partStats.total) * 100
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Right Workspace Controls */}
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setSearchModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                title={`Быстрый поиск по всем ${ALL_QUESTIONS.length} вопросам (Ctrl + K)`}
              >
                <Search className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>Поиск по вопросам</span>
                <span className="hidden sm:inline font-mono text-[10px] text-slate-400 ml-0.5">
                  Ctrl+K
                </span>
              </button>

              {isUserAdmin(currentUser) && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSession(null);
                    setActiveTab(
                      activeTab === 'admin_users' ? 'test' : 'admin_users'
                    );
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'admin_users'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>База аккаунтов (Экспорт)</span>
                </button>
              )}

              {partStats.mistakes > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveSession({
                      mode: 'mistakes',
                      title: `Работа над ошибками (${getTestPartLabel(selectedTestPart)})`,
                      subtitle: `Вопросов, в которых была допущена ошибка: ${partMistakeQuestions.length}`,
                      initialQuestions: partMistakeQuestions,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Исправить ошибки ({partStats.mistakes})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setDarkMode((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                title="Переключить тему оформления"
              >
                {darkMode ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>Светлая</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-slate-600" />
                    <span>Тёмная</span>
                  </>
                )}
              </button>

              {!confirmResetOpen ? (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                  title={`Сбросить прогресс (${getTestPartLabel(selectedTestPart)})`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-2.5 py-1 text-xs">
                  <span className="text-rose-800 dark:text-rose-200 font-medium">
                    Сбросить {getTestPartLabel(selectedTestPart)}?
                  </span>
                  <button
                    type="button"
                    onClick={handleResetActivePartProgress}
                    className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold cursor-pointer"
                  >
                    Да
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    Отмена
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Warning Notice & Google Drive Materials Link on Main Screen */}
          {activeTab !== 'admin_users' && (
            <div className="bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200/90 dark:border-amber-800/60 rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm text-amber-950 dark:text-amber-200">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  {selectedTestPart === 3 ? (
                    <>
                      <span className="font-semibold">
                        Внимание! Все вопросы в «Тесте 3» — это продукт воображения ИИ, составленный на основе учебника «Конструкции воздушных линий электропередачи электроэнергетических систем».
                      </span>{' '}
                      Формулировки, ответы и пояснения могут содержать неточности — обязательно сверяйте их с учебником, конспектами лекций, ПУЭ и ГОСТ в папке с материалами. Если заметите ошибку, сообщите через кнопку{' '}
                    </>
                  ) : (
                    <>
                      <span className="font-semibold">
                        Важно: ответы и пояснения на сайте могут быть неверными.
                      </span>{' '}
                      Обязательно читайте и сверяйте спорные вопросы с учебником, конспектами лекций, ПУЭ и ГОСТ в папке с материалами. Если заметите ошибку, сообщите через кнопку{' '}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSupportQuestionRef('');
                      setSupportModalOpen(true);
                    }}
                    className="font-semibold underline decoration-amber-500/70 hover:text-amber-700 dark:hover:text-amber-100 cursor-pointer"
                  >
                    «Поддержка»
                  </button>
                  .
                </div>
              </div>

              <a
                href="https://drive.google.com/drive/folders/1LvcVQeeLYJs9antsxa5mnfg4HBeb_g66?usp=sharing"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-2xs whitespace-nowrap shrink-0 transition-colors self-start sm:self-center"
              >
                <span>Материалы на Google Диске</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
          )}

          {/* TAB 1: MAIN PAGE — RANDOM TEST FROM EACH SECTION */}
          {activeTab === 'test' && (
            <div className="space-y-6">
              {/* Hero Random Test Card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2 max-w-2xl">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      <Shuffle className="w-4 h-4" />
                      <span>
                        {selectedTestPart === 2
                          ? 'Тест 2 · Генератор комплексного тестирования · 26 тем · 25 минут'
                          : selectedTestPart === 3
                          ? 'Тест 3 (1 вар.) · Генератор комплексного тестирования · 10 тем · 15 минут'
                          : 'Тест 3 (2 вар.) · Реальная база ЭЭС_2021_Валянский · 62 вопроса · 15 минут'}
                      </span>
                    </div>
                    <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
                      {getTestPartLabel(selectedTestPart)}: случайные вопросы из каждого раздела
                    </h1>
                    <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                      {selectedTestPart === 2 ? (
                        <>
                          При каждом запуске система формирует новый вариант теста, выбирая
                          случайным образом по одному вопросу из всех{' '}
                          <strong>26 тематических разделов</strong> курса (26 вопросов). К
                          каждому ответу и ошибке даётся развёрнутый комментарий по конспекту
                          лекций, ПУЭ и ГОСТ.
                        </>
                      ) : selectedTestPart === 3 ? (
                        <>
                          При каждом запуске система формирует новый вариант теста, выбирая
                          случайным образом по одному вопросу из всех{' '}
                          <strong>10 тематических разделов</strong> 3-й части курса (10 вопросов).
                          База включает {TEST3_QUESTIONS.length} вопросов (включая схемы, задачи
                          с ручным вводом и разборы).
                        </>
                      ) : (
                        <>
                          Второй вариант 3-го теста (<strong>{TEST3_V2_QUESTIONS.length} вопроса</strong>{' '}
                          из оригинала ЭЭС_2021_Валянский, включая задания с выбором опор и кабелей
                          по рисункам). Случайный тест выбирает по 2 вопроса из каждого из{' '}
                          <strong>5 разделов</strong> (10 вопросов).
                        </>
                      )}
                    </p>
                  </div>

                  {/* Quick Part Switcher inside Hero Card */}
                  <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 self-start gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTestPart(2);
                        setShuffleSectionsInTest(false);
                        setShuffleOptionsInTest(true);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                        selectedTestPart === 2
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Тест 2
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTestPart(3);
                        setShuffleSectionsInTest(false);
                        setShuffleOptionsInTest(true);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                        selectedTestPart === 3
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Тест 3 (1 вар.)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTestPart(4);
                        setShuffleSectionsInTest(false);
                        setShuffleOptionsInTest(true);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                        selectedTestPart === 4
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      Тест 3 (2 вар.)
                    </button>
                  </div>
                </div>

                {/* Test Parameters Checkboxes (3 options) */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={prioritizeUnlearnedInTest}
                      onChange={(e) =>
                        setPrioritizeUnlearnedInTest(e.target.checked)
                      }
                      className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="text-xs sm:text-sm">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Приоритет новым и ошибочным вопросам
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 text-xs mt-0.5">
                        Сначала выбираются вопросы, на которые вы ещё не отвечали или где
                        допускали ошибку
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={shuffleSectionsInTest}
                      onChange={(e) =>
                        setShuffleSectionsInTest(e.target.checked)
                      }
                      className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="text-xs sm:text-sm">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Перемешать порядок разделов
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 text-xs mt-0.5">
                        Подавать вопросы в случайном порядке тем (от 1-го к{' '}
                        {partSections.length}-му)
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={shuffleOptionsInTest}
                      onChange={(e) =>
                        setShuffleOptionsInTest(e.target.checked)
                      }
                      className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                    />
                    <div className="text-xs sm:text-sm">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Перемешивать варианты ответа
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 text-xs mt-0.5">
                        Менять местами порядок вариантов (а, б, в, г) внутри каждого
                        вопроса
                      </div>
                    </div>
                  </label>
                </div>

                {/* Launch Button */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => startRandomCrossSectionTest()}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl text-sm sm:text-base font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {selectedTestPart === 2
                        ? 'Начать Тест 2 (26 вопросов · 25 минут)'
                        : selectedTestPart === 3
                        ? 'Начать Тест 3 · 1 вар. (10 вопросов · 15 минут)'
                        : 'Начать Тест 3 · 2 вар. (10 вопросов · 15 минут)'}
                    </span>
                  </button>

                  {selectedTestPart === 3 && (
                    <button
                      type="button"
                      onClick={() => startTest3NonAiQuestionsSession()}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm sm:text-base font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>
                        Прорешать только вопросы без ИИ ({test3NonAiQuestions.length})
                      </span>
                    </button>
                  )}

                  {selectedTestPart === 4 && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSession({
                          mode: 'marathon',
                          title: `Все ${TEST3_V2_QUESTIONS.length} вопроса (Тест 3 · 2 вар.)`,
                          subtitle: 'Полный проход всех вопросов второго варианта по порядку 1 → 62',
                          initialQuestions: shuffleSectionsInTest
                            ? [...TEST3_V2_QUESTIONS].sort(() => Math.random() - 0.5)
                            : TEST3_V2_QUESTIONS,
                          shuffleOptions: shuffleOptionsInTest,
                        })
                      }
                      className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm sm:text-base font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>
                        Прорешать все {TEST3_V2_QUESTIONS.length} вопроса подряд
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Overview of Sections Included in the Random Test */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                    Охват разделов в {getTestPartLabel(selectedTestPart)} ({partSections.length} тем)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('sections')}
                    className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Перейти к изучению по разделам →
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {partSections.map((sec) => {
                    const displaySecId = getDisplaySectionId(sec.id);
                    const secQs = getQuestionsBySection(sec.id);
                    const solvedCount = secQs.filter(
                      (q) =>
                        progressMap[q.id]?.status === 'correct' ||
                        progressMap[q.id]?.status === 'mastered'
                    ).length;
                    const mistakeCount = secQs.filter(
                      (q) => progressMap[q.id]?.status === 'mistake'
                    ).length;

                    return (
                      <div
                        key={sec.id}
                        onClick={() => handleOpenSectionWithPrompt(sec.id)}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 rounded-xl p-3.5 flex flex-col justify-between gap-2.5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                            <span className="font-mono text-blue-600 dark:text-blue-400 mr-1">
                              {displaySecId}.
                            </span>
                            {sec.shortTag}
                          </div>
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                            {solvedCount}/{sec.questionCount}
                          </span>
                        </div>

                        <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                          <div
                            className="bg-emerald-500 h-full"
                            style={{
                              width: `${(solvedCount / sec.questionCount) * 100}%`,
                            }}
                          />
                          <div
                            className="bg-rose-500 h-full"
                            style={{
                              width: `${(mistakeCount / sec.questionCount) * 100}%`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: BY SECTIONS */}
          {activeTab === 'sections' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Обучение по {partSections.length} тематическим разделам
                </h1>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {partSections.map((sec) => {
                  const displaySecId = getDisplaySectionId(sec.id);
                  const secQs = getQuestionsBySection(sec.id);
                  const solvedCount = secQs.filter(
                    (q) =>
                      progressMap[q.id]?.status === 'correct' ||
                      progressMap[q.id]?.status === 'mastered'
                  ).length;
                  const mistakeCount = secQs.filter(
                    (q) => progressMap[q.id]?.status === 'mistake'
                  ).length;
                  const resumeInfo = getSectionResumeInfo(sec.id);

                  return (
                    <div
                      key={sec.id}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                            <span className="font-mono text-blue-600 dark:text-blue-400 mr-1.5">
                              {displaySecId}.
                            </span>
                            {sec.title}
                          </h2>
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                            {solvedCount}/{sec.questionCount}
                          </span>
                        </div>

                        <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                          <div
                            className="bg-emerald-500 h-full"
                            style={{
                              width: `${(solvedCount / sec.questionCount) * 100}%`,
                            }}
                          />
                          <div
                            className="bg-rose-500 h-full"
                            style={{
                              width: `${(mistakeCount / sec.questionCount) * 100}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                          <div>
                            Вопросов: <strong>{sec.questionCount}</strong>
                            {mistakeCount > 0 && (
                              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                {' '}
                                · Ошибок: {mistakeCount}
                              </span>
                            )}
                          </div>
                          {resumeInfo.hasSavedProgress &&
                            resumeInfo.answeredCount < resumeInfo.totalCount && (
                              <div className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                                Остановились на вопросе №{resumeInfo.resumeIndex + 1} (
                                {resumeInfo.resumeQuestion
                                  ? formatQuestionNumber(resumeInfo.resumeQuestion)
                                  : ''}
                                )
                              </div>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenSectionWithPrompt(sec.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            <span>
                              {resumeInfo.hasSavedProgress &&
                              resumeInfo.answeredCount < resumeInfo.totalCount
                                ? `Продолжить (${resumeInfo.answeredCount}/${resumeInfo.totalCount})`
                                : 'Учить раздел'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: MISTAKES (РАБОТА НАД ОШИБКАМИ) */}
          {activeTab === 'mistakes' && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                    Работа над ошибками — {getTestPartLabel(selectedTestPart)} ({partMistakeQuestions.length})
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                    Сюда автоматически попадают все вопросы, в которых вы ошиблись при
                    прохождении тестов или разделов. Ответьте на вопрос правильно в режиме
                    отработки, чтобы закрыть ошибку.
                  </p>
                </div>

                {partMistakeQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSession({
                        mode: 'mistakes',
                        title: `Тренировка: Работа над ошибками (${getTestPartLabel(selectedTestPart)})`,
                        subtitle: `Вопросов к исправлению: ${partMistakeQuestions.length}`,
                        initialQuestions: partMistakeQuestions,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>Отработать все ошибки ({partMistakeQuestions.length})</span>
                  </button>
                )}
              </div>

              {partMistakeQuestions.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    У вас нет неотработанных ошибок!
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                    Начните проходить случайный тест на главной странице или любой
                    тематический раздел — если вы допустите ошибку, вопрос вместе с
                    подробным разбором появится здесь.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {partMistakeQuestions.map((q) => {
                    const sec = ALL_SECTIONS.find((s) => s.id === q.sectionId);
                    const displaySecId =
                      q.sectionId > 100 ? q.sectionId - 100 : q.sectionId;
                    const isBookmarked = Boolean(progressMap[q.id]?.bookmarked);
                    return (
                      <div
                        key={q.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                              Вопрос {formatQuestionNumber(q)}
                            </span>
                            <span>
                              · Раздел {displaySecId} ({sec?.shortTag}) ·
                            </span>
                            <span>{q.sourceRef}</span>
                            {isQuestionAiGenerated(q) && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                                <span>Сгенерировано с ИИ</span>
                              </span>
                            )}
                            {q.unreliableBadge && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800 inline-flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                                <span>{q.unreliableBadge}</span>
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                              Правильный ответ:{' '}
                              {q.type === 'order'
                                ? q.correctAnswers.join(' → ')
                                : q.type === 'matching'
                                ? q.correctAnswers
                                    .map((ca) => {
                                      const [optId, val] = ca.split(':');
                                      return `${optId}: ${val}`;
                                    })
                                    .join('; ')
                                : q.type === 'input'
                                ? q.correctAnswers[0]
                                : q.correctAnswers.join(', ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleBookmark(q.id)}
                              className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
                                isBookmarked
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                              }`}
                            >
                              <Bookmark
                                className="w-4 h-4"
                                fill={isBookmarked ? 'currentColor' : 'none'}
                              />
                            </button>
                          </div>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {q.text}
                        </h3>

                        {q.figure && (
                          <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex justify-center">
                            <img
                              src={q.figure}
                              alt={q.figureCaption || `Схема к вопросу ${formatQuestionNumber(q)}`}
                              className="max-h-52 w-auto object-contain bg-white p-1.5 rounded"
                            />
                          </div>
                        )}

                        {q.type === 'input' ? (
                          <div className="px-3.5 py-2.5 rounded-lg border bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 text-sm font-medium text-slate-900 dark:text-slate-100">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400 mr-1.5">
                              Эталонный ответ (ввод):
                            </span>
                            {q.correctAnswers[0]}
                          </div>
                        ) : q.type === 'matching' ? (
                          <div className="space-y-1.5 text-sm">
                            {q.options.map((opt) => {
                              const matchPair = q.correctAnswers.find((ca) =>
                                ca.startsWith(`${opt.id}:`)
                              );
                              const val = matchPair
                                ? matchPair.slice(opt.id.length + 1)
                                : '';
                              return (
                                <div
                                  key={opt.id}
                                  className="px-3 py-2 rounded-lg border bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 font-medium text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2"
                                >
                                  <div>
                                    <span className="font-mono font-bold mr-1.5">
                                      {opt.id})
                                    </span>
                                    {opt.text}
                                  </div>
                                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                                    → {val}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="space-y-1.5 text-sm">
                            {q.options.map((opt) => {
                              const isRight = q.correctAnswers.includes(opt.id);
                              return (
                                <div
                                  key={opt.id}
                                  className={`px-3 py-2 rounded-lg border ${
                                    isRight
                                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 font-medium text-slate-900 dark:text-slate-100'
                                      : 'border-slate-200/60 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  <span className="font-mono font-bold mr-1.5">
                                    {opt.id})
                                  </span>
                                  {opt.text}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {q.unreliableNote && (
                          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs sm:text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            <div>
                              <strong>{q.unreliableBadge || 'Недостоверный ответ'}:</strong>{' '}
                              {q.unreliableNote}
                            </div>
                          </div>
                        )}

                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                          <strong className="text-slate-900 dark:text-slate-100">
                            Пояснение ({q.sourceRef}):{' '}
                          </strong>
                          {q.explanation}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: BOOKMARKS (ИЗБРАННЫЕ ВОПРОСЫ) */}
          {activeTab === 'bookmarks' && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                    Избранные вопросы — {getTestPartLabel(selectedTestPart)} ({partBookmarkedQuestions.length})
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                    Вопросы, которые вы отметили закладкой для быстрого повторения и
                    закрепления перед зачётом или экзаменом.
                  </p>
                </div>

                {partBookmarkedQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSession({
                        mode: 'bookmarks',
                        title: `Тренировка по избранным вопросам (${getTestPartLabel(selectedTestPart)})`,
                        subtitle: `Вопросов в избранном: ${partBookmarkedQuestions.length}`,
                        initialQuestions: partBookmarkedQuestions,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>Решать избранное ({partBookmarkedQuestions.length})</span>
                  </button>
                )}
              </div>

              {partBookmarkedQuestions.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
                  <Bookmark className="w-10 h-10 text-amber-500 mx-auto" />
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Список избранных вопросов пока пуст
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                    Нажимайте кнопку «В избранное» в правом верхнем углу карточки любого
                    вопроса во время прохождения теста, раздела или марафона.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {partBookmarkedQuestions.map((q) => {
                    const sec = ALL_SECTIONS.find((s) => s.id === q.sectionId);
                    const displaySecId =
                      q.sectionId > 100 ? q.sectionId - 100 : q.sectionId;
                    return (
                      <div
                        key={q.id}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                              Вопрос {formatQuestionNumber(q)}
                            </span>
                            <span>
                              · Раздел {displaySecId} ({sec?.shortTag}) ·
                            </span>
                            <span>{q.sourceRef}</span>
                            {isQuestionAiGenerated(q) && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                                <span>Сгенерировано с ИИ</span>
                              </span>
                            )}
                            {q.unreliableBadge && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800 inline-flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                                <span>{q.unreliableBadge}</span>
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                              Правильный ответ:{' '}
                              {q.type === 'order'
                                ? q.correctAnswers.join(' → ')
                                : q.type === 'matching'
                                ? q.correctAnswers
                                    .map((ca) => {
                                      const [optId, val] = ca.split(':');
                                      return `${optId}: ${val}`;
                                    })
                                    .join('; ')
                                : q.type === 'input'
                                ? q.correctAnswers[0]
                                : q.correctAnswers.join(', ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleBookmark(q.id)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:opacity-80 cursor-pointer"
                              title="Убрать из избранного"
                            >
                              <Bookmark className="w-4 h-4" fill="currentColor" />
                              <span>Убрать</span>
                            </button>
                          </div>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {q.text}
                        </h3>

                        {q.figure && (
                          <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex justify-center">
                            <img
                              src={q.figure}
                              alt={q.figureCaption || `Схема к вопросу ${formatQuestionNumber(q)}`}
                              className="max-h-52 w-auto object-contain bg-white p-1.5 rounded"
                            />
                          </div>
                        )}

                        {q.type === 'input' ? (
                          <div className="px-3.5 py-2.5 rounded-lg border bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 text-sm font-medium text-slate-900 dark:text-slate-100">
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400 mr-1.5">
                              Эталонный ответ (ввод):
                            </span>
                            {q.correctAnswers[0]}
                          </div>
                        ) : q.type === 'matching' ? (
                          <div className="space-y-1.5 text-sm">
                            {q.options.map((opt) => {
                              const matchPair = q.correctAnswers.find((ca) =>
                                ca.startsWith(`${opt.id}:`)
                              );
                              const val = matchPair
                                ? matchPair.slice(opt.id.length + 1)
                                : '';
                              return (
                                <div
                                  key={opt.id}
                                  className="px-3 py-2 rounded-lg border bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 font-medium text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2"
                                >
                                  <div>
                                    <span className="font-mono font-bold mr-1.5">
                                      {opt.id})
                                    </span>
                                    {opt.text}
                                  </div>
                                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                                    → {val}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="space-y-1.5 text-sm">
                            {q.options.map((opt) => {
                              const isRight = q.correctAnswers.includes(opt.id);
                              return (
                                <div
                                  key={opt.id}
                                  className={`px-3 py-2 rounded-lg border ${
                                    isRight
                                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 font-medium text-slate-900 dark:text-slate-100'
                                      : 'border-slate-200/60 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  <span className="font-mono font-bold mr-1.5">
                                    {opt.id})
                                  </span>
                                  {opt.text}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {q.unreliableNote && (
                          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs sm:text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            <div>
                              <strong>{q.unreliableBadge || 'Недостоверный ответ'}:</strong>{' '}
                              {q.unreliableNote}
                            </div>
                          </div>
                        )}

                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                          <strong className="text-slate-900 dark:text-slate-100">
                            Пояснение ({q.sourceRef}):{' '}
                          </strong>
                          {q.explanation}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: MARATHON & SPECIALIZED DRILLS */}
          {activeTab === 'marathon' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Марафон {partQuestions.length} и специализированные тренажёры
                </h1>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Card 1: Full Sequential Marathon */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-semibold text-sm">
                      <Layers className="w-4 h-4" />
                      <span>
                        Классический марафон (
                        {selectedTestPart === 2
                          ? '1.1 → 26.12'
                          : selectedTestPart === 3
                          ? '1.1 → 10.10'
                          : 'В2.1 → В2.62'}
                        )
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      Все {partQuestions.length} вопросов по порядку
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Последовательное прохождение всей базы ({getTestPartLabel(selectedTestPart)}) от 1-го вопроса до конца с мгновенным комментарием к каждому ответу.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveSession({
                        mode: 'marathon',
                        title: `Марафон ${partQuestions.length} (${getTestPartLabel(selectedTestPart)} · по порядку)`,
                        subtitle: `Все ${partQuestions.length} вопросов курса по порядку`,
                        initialQuestions: partQuestions,
                      })
                    }
                    className="w-full py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                  >
                    Начать полный марафон ({partQuestions.length} вопросов)
                  </button>
                </div>

                {/* Card 2: Shuffled Marathon */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold text-sm">
                      <Shuffle className="w-4 h-4" />
                      <span>Случайный порядок</span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      Перемешанный марафон ({partQuestions.length} вопросов)
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Исключает механическое запоминание порядка номеров — вопросы из всех{' '}
                      {partSections.length} разделов подаются в случайной последовательности.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = [...partQuestions].sort(
                        () => Math.random() - 0.5
                      );
                      setActiveSession({
                        mode: 'marathon',
                        title: `Марафон ${partQuestions.length} (${getTestPartLabel(selectedTestPart)} · перемешанный)`,
                        subtitle: `Все ${partQuestions.length} вопросов в случайном порядке`,
                        initialQuestions: shuffled,
                      });
                    }}
                    className="w-full py-2.5 rounded-lg text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                  >
                    Запустить перемешанный марафон
                  </button>
                </div>

                {/* Card 3: Only Questions with Figures & Schemes */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-semibold text-sm">
                      <ImageIcon className="w-4 h-4" />
                      <span>Графики, схемы и конструкции</span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      Тренажёр по рисункам и схемам (
                      {
                        partQuestions.filter(
                          (q) => q.figure || q.options.some((o) => Boolean(o.image))
                        ).length
                      }{' '}
                      вопр.)
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {selectedTestPart === 2
                        ? 'Все вопросы с графиками нагрузок, моментами машин, P-Q-диаграммой генератора, схемами включения КУ и кривыми потерь.'
                        : selectedTestPart === 3
                        ? 'Вопросы 1-го варианта Теста 3 с чертежами пролётов, проводами, опорами, элементами кабелей и схемами замещения.'
                        : 'Вопросы 2-го варианта Теста 3 с выбором опор ВЛ, конструкций кабелей и определением их элементов по рисункам.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const figQs = partQuestions.filter(
                        (q) => q.figure || q.options.some((o) => Boolean(o.image))
                      );
                      setActiveSession({
                        mode: 'marathon',
                        title: `Тренажёр по рисункам и схемам (${getTestPartLabel(selectedTestPart)})`,
                        subtitle: `Вопросы с иллюстрациями: ${figQs.length} шт.`,
                        initialQuestions: figQs,
                      });
                    }}
                    className="w-full py-2.5 rounded-lg text-sm font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Тренировать вопросы со схемами
                  </button>
                </div>

                {/* Card 4: Hard Multiple-Choice, Ordering & Text Input Questions */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold text-sm">
                      <CheckSquare className="w-4 h-4" />
                      <span>
                        {selectedTestPart === 2
                          ? 'Сложные вопросы с несколькими ответами'
                          : 'Задачи с ручным вводом и множественным выбором'}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {selectedTestPart === 2
                        ? `Множественный выбор и ранжирование (${
                            partQuestions.filter(
                              (q) => q.type === 'multiple' || q.type === 'order'
                            ).length
                          } вопр.)`
                        : `Несколько ответов и ручной ввод (${
                            partQuestions.filter(
                              (q) => q.type === 'multiple' || q.type === 'input'
                            ).length
                          } вопр.)`}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {selectedTestPart === 2
                        ? 'Вопросы, где чаще всего теряют баллы: выбор нескольких правильных вариантов из 4–14 пунктов и ранжирование мощностей (9.7–9.10).'
                        : 'Вопросы с открытым вводом числа или термина без подсказок, а также задания на множественный выбор.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const hardQs = partQuestions.filter(
                        (q) =>
                          q.type === 'multiple' ||
                          q.type === 'order' ||
                          q.type === 'input'
                      );
                      setActiveSession({
                        mode: 'marathon',
                        title:
                          selectedTestPart === 2
                            ? 'Тренажёр: Множественный выбор и порядок'
                            : 'Тренажёр: Несколько ответов и ручной ввод (Тест 3)',
                        subtitle: `Сложные вопросы: ${hardQs.length} шт.`,
                        initialQuestions: hardQs,
                      });
                    }}
                    className="w-full py-2.5 rounded-lg text-sm font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    Тренировать сложные вопросы
                  </button>
                </div>

                {/* Card 5: Questions Not from Lectures / Unverified */}
                <div
                  className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4 ${
                    selectedTestPart === 2 ? 'md:col-span-2' : ''
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-semibold text-sm">
                      <AlertTriangle className="w-4 h-4" />
                      <span>ПУЭ, ГОСТ и внешние материалы</span>
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      Вопросы не из лекций ({partQuestions.filter(isQuestionNotInLecture).length} вопр.)
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {selectedTestPart === 2
                        ? 'Вопросы, ответов на которые нет напрямую в конспекте лекций: требования ПУЭ (категории надёжности, ПУЭ-6/7), ГОСТ 32144 на качество электроэнергии, географические шкалы напряжений РФ, статистика потерь и нормы проектирования.'
                        : 'Вопросы, ответов на которые нет напрямую в основном учебнике и лекциях либо формулировка содержит неоднозначный/недостоверный ключ.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const notInLectureQs = partQuestions.filter(isQuestionNotInLecture);
                      setActiveSession({
                        mode: 'marathon',
                        title: 'Тренажёр: Вопросы не из лекций',
                        subtitle: `Вопросы по ПУЭ, ГОСТ и нормативам: ${notInLectureQs.length} шт.`,
                        initialQuestions: notInLectureQs,
                      });
                    }}
                    className="w-full sm:w-auto self-start px-6 py-2.5 rounded-lg text-sm font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors cursor-pointer"
                  >
                    Тренировать вопросы не из лекций ({partQuestions.filter(isQuestionNotInLecture).length} вопросов)
                  </button>
                </div>

                {/* Card 6: Core Non-AI Questions (Test 3 only) */}
                {selectedTestPart === 3 && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-semibold text-sm">
                        <BookOpen className="w-4 h-4" />
                        <span>Исходный костяк</span>
                      </div>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                        Только вопросы без ИИ ({test3NonAiQuestions.length} вопр.)
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400">
                        Только {test3NonAiQuestions.length} исходных вопросов базы без заданий, сгенерированных ИИ — удобно для быстрой отработки основного костяка.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startTest3NonAiQuestionsSession(false)}
                      className="w-full py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                    >
                      Прорешать вопросы без ИИ ({test3NonAiQuestions.length} вопросов)
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: ADMIN USERS DIRECTORY & EXPORT */}
          {activeTab === 'admin_users' && isUserAdmin(currentUser) && (
            <AdminUsersView
              totalQuestionsCount={ALL_QUESTIONS.length}
              test2TotalCount={TEST2_QUESTIONS.length}
              test3TotalCount={TEST3_QUESTIONS.length + TEST3_V2_QUESTIONS.length}
              onEnsureSync={async () => {
                await handleForceCloudSync();
              }}
            />
          )}
        </main>
      )}

      {/* Section Resume or Start From Beginning Choice Modal */}
      {sectionResumeModalSecId !== null && (() => {
        const sec = ALL_SECTIONS.find((s) => s.id === sectionResumeModalSecId);
        const info = getSectionResumeInfo(sectionResumeModalSecId);
        if (!sec) return null;
        const displaySecId = getDisplaySectionId(sec.id);
        const totalSecInPart =
          sec.id > 200
            ? TEST3_V2_SECTIONS.length
            : sec.id > 100
            ? TEST3_SECTIONS.length
            : SECTIONS.length;

        return (
          <div
            onClick={() => setSectionResumeModalSecId(null)}
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <div className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400">
                    Раздел {displaySecId} из {totalSecInPart}
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug mt-0.5">
                    {sec.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSectionResumeModalSecId(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs sm:text-sm">
                  <span className="text-slate-600 dark:text-slate-400">
                    Сохранённый прогресс раздела:
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {info.answeredCount} из {info.totalCount} вопр.
                  </span>
                </div>

                <div className="w-full h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        (info.answeredCount / Math.max(1, info.totalCount)) * 100
                      )}%`,
                    }}
                  />
                </div>

                {info.resumeQuestion && (
                  <div className="pt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Точка продолжения — вопрос №{info.resumeIndex + 1} (
                      {formatQuestionNumber(info.resumeQuestion)}):
                    </span>{' '}
                    <span className="line-clamp-2 italic">
                      «{info.resumeQuestion.text}»
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const targetSecId = sectionResumeModalSecId;
                    setSectionResumeModalSecId(null);
                    startSectionSession(targetSecId, false, undefined, 'resume');
                  }}
                  className="w-full py-3 px-4 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <Play className="w-4 h-4 fill-current shrink-0" />
                  <span>
                    Продолжить с вопроса №{info.resumeIndex + 1} (
                    {info.resumeQuestion
                      ? formatQuestionNumber(info.resumeQuestion)
                      : ''}
                    )
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const targetSecId = sectionResumeModalSecId;
                    setSectionResumeModalSecId(null);
                    startSectionSession(targetSecId, false, undefined, 'restart');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>Начать заново (с 1-го вопроса)</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Fast Search Across All Questions Modal */}
      <SearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        questions={ALL_QUESTIONS}
        progressMap={progressMap}
        onToggleBookmark={handleToggleBookmark}
        onStartFromQuestion={(q) => {
          setSelectedTestPart(
            q.testPart || (q.sectionId > 200 ? 4 : q.sectionId > 100 ? 3 : 2)
          );
          startSectionSession(q.sectionId, false, q.id);
        }}
      />

      {/* Account Registration, Login & Cloud Sync Modal */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        currentUser={currentUser}
        isCloudSessionActive={Boolean(
          currentUser && firebaseLiveUid === currentUser.uid
        )}
        syncStatus={syncStatus}
        syncErrorReason={syncErrorReason}
        lastSyncedAt={lastSyncedAt}
        progressMap={progressMap}
        ticketRecords={ticketRecords}
        allQuestionIds={ALL_QUESTION_IDS}
        onImportTransferCode={handleImportTransferCode}
        onForceSync={handleForceCloudSync}
        onReconnectSession={handleReconnectSession}
        onOpenAdminUsers={() => {
          setActiveSession(null);
          setActiveTab('admin_users');
        }}
        onUserUpdated={() => {
          const persisted = loadPersistedAuthUser();
          if (!auth.currentUser && !persisted) {
            previousUidRef.current = null;
            setFirebaseLiveUid(null);
            clearLocalSessionStateOnSignOut();
            setCurrentUser(null);
            if (activeTab === 'admin_users') {
              setActiveTab('test');
            }
          } else if (auth.currentUser) {
            savePersistedAuthUser(auth.currentUser);
            setFirebaseLiveUid(auth.currentUser.uid);
            setCurrentUser(auth.currentUser);
          } else if (persisted) {
            setCurrentUser(persisted);
          }
        }}
      />

      {/* Support & Question Correction Modal (Direct Telegram Bot Delivery) */}
      <SupportModal
        isOpen={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
        currentUser={currentUser}
        initialQuestionRef={supportQuestionRef}
      />
    </div>
  );
}
