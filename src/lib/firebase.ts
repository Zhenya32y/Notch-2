import { initializeApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  browserLocalPersistence,
  indexedDBLocalPersistence,
  browserPopupRedirectResolver,
  setPersistence,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  setLogLevel,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
  query,
  where,
  disableNetwork,
  enableNetwork,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { TicketAttemptRecord, UserQuestionProgress } from '../types/quiz';

// Silence internal Firestore SDK transport timeout noise; app-level handleFirestoreError logs structured errors
try {
  setLogLevel('silent');
} catch {
  // Ignore in case of environment limitation
}

const app = initializeApp(firebaseConfig);

// Use auto-detect long polling + memory cache so WebChannel connects fast without stalling 10s on forced long-polling
try {
  initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      localCache: memoryLocalCache(),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  // Already initialized
}

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Pause Firestore network when the browser is offline so it doesn't stall for 10s waiting on backend
if (typeof window !== 'undefined') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    disableNetwork(db).catch(() => {});
  }
  window.addEventListener('offline', () => {
    disableNetwork(db).catch(() => {});
  });
  window.addEventListener('online', () => {
    if (!isQuotaCooldownActive()) {
      enableNetwork(db).catch(() => {});
    }
  });
}

// Validate initial Firestore server reachability cleanly
async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      // Handled gracefully by localStorage fallback
    }
  }
}
void testConnection();

// Initialize Auth with browserLocalPersistence first so sessions survive browser/tab restarts indefinitely
function createPersistentAuth() {
  try {
    return initializeAuth(app, {
      persistence: [browserLocalPersistence, indexedDBLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    const existingAuth = getAuth(app);
    setPersistence(existingAuth, browserLocalPersistence).catch(() => {});
    return existingAuth;
  }
}

export const auth = createPersistentAuth();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});
// Handle redirect result if user signed in via signInWithRedirect on mobile/in-app browser
getRedirectResult(auth)
  .then((res) => {
    if (res?.user) {
      savePersistedAuthUser(res.user);
    }
  })
  .catch(() => {});
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const ADMIN_EMAIL = 'akimovzont@gmail.com';
const LOCAL_ACCOUNTS_MIRROR_KEY = 'eesis_accounts_mirror_v1';
const PERSISTED_AUTH_USER_KEY = 'eesis_persisted_auth_user_v1';
const PERSISTED_AUTH_CREDS_KEY = 'eesis_persisted_auth_creds_v1';

export function savePersistedAuthUser(user: User | null | undefined): void {
  if (!user || !user.uid) return;
  try {
    const snapshot = {
      uid: user.uid,
      email: user.email || null,
      displayName: user.displayName || null,
      emailVerified: Boolean(user.emailVerified),
      isAnonymous: Boolean(user.isAnonymous),
      providerData: Array.isArray(user.providerData)
        ? user.providerData.map((p) => ({
            providerId: p?.providerId || 'password',
            email: p?.email || user.email || null,
            displayName: p?.displayName || user.displayName || null,
          }))
        : [],
    };
    localStorage.setItem(PERSISTED_AUTH_USER_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage errors
  }
}

export function loadPersistedAuthUser(): User | null {
  try {
    const raw = localStorage.getItem(PERSISTED_AUTH_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid) return null;
    return parsed as unknown as User;
  } catch {
    return null;
  }
}

export function savePersistedEmailCredentials(
  email: string,
  password: string
): void {
  try {
    if (!email || !password) return;
    localStorage.setItem(
      PERSISTED_AUTH_CREDS_KEY,
      JSON.stringify({ email, password })
    );
  } catch {
    // ignore storage errors
  }
}

export function loadPersistedEmailCredentials(): {
  email: string;
  password: string;
} | null {
  try {
    const raw = localStorage.getItem(PERSISTED_AUTH_CREDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.email === 'string' &&
      typeof parsed.password === 'string'
    ) {
      return { email: parsed.email, password: parsed.password };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPersistedAuthSession(): void {
  try {
    localStorage.removeItem(PERSISTED_AUTH_USER_KEY);
    localStorage.removeItem(PERSISTED_AUTH_CREDS_KEY);
  } catch {
    // ignore storage errors
  }
}

export function isUserAdmin(user: User | null | undefined): boolean {
  return Boolean(
    user &&
      user.email &&
      user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );
}

export interface UserAccountRecord {
  userId: string;
  email: string;
  displayName: string;
  authProvider: string;
  solvedCount: number;
  mistakesCount: number;
  bookmarkedCount: number;
  test2SolvedCount?: number;
  test2MistakesCount?: number;
  test2BookmarkedCount?: number;
  test3SolvedCount?: number;
  test3MistakesCount?: number;
  test3BookmarkedCount?: number;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

export function computeDetailedQuestionStats(
  qMap: Record<string, UserQuestionProgress>
): {
  boundedSolved: number;
  boundedMistakes: number;
  boundedBookmarked: number;
  test2SolvedCount: number;
  test2MistakesCount: number;
  test2BookmarkedCount: number;
  test3SolvedCount: number;
  test3MistakesCount: number;
  test3BookmarkedCount: number;
} {
  let solvedCount = 0;
  let mistakesCount = 0;
  let bookmarkedCount = 0;
  let test2SolvedCount = 0;
  let test2MistakesCount = 0;
  let test2BookmarkedCount = 0;
  let test3SolvedCount = 0;
  let test3MistakesCount = 0;
  let test3BookmarkedCount = 0;

  Object.entries(qMap || {}).forEach(([qId, p]) => {
    if (!p) return;
    const isT3 = qId.startsWith('t3_') || p.questionId?.startsWith('t3_');
    const isSolved = p.status === 'correct' || p.status === 'mastered';
    const isMistake = p.status === 'mistake';
    const isBookmarked = Boolean(p.bookmarked);

    if (isSolved) {
      solvedCount++;
      if (isT3) test3SolvedCount++;
      else test2SolvedCount++;
    }
    if (isMistake) {
      mistakesCount++;
      if (isT3) test3MistakesCount++;
      else test2MistakesCount++;
    }
    if (isBookmarked) {
      bookmarkedCount++;
      if (isT3) test3BookmarkedCount++;
      else test2BookmarkedCount++;
    }
  });

  return {
    boundedSolved: Math.min(1000, solvedCount),
    boundedMistakes: Math.min(1000, mistakesCount),
    boundedBookmarked: Math.min(1000, bookmarkedCount),
    test2SolvedCount: Math.min(1000, test2SolvedCount),
    test2MistakesCount: Math.min(1000, test2MistakesCount),
    test2BookmarkedCount: Math.min(1000, test2BookmarkedCount),
    test3SolvedCount: Math.min(1000, test3SolvedCount),
    test3MistakesCount: Math.min(1000, test3MistakesCount),
    test3BookmarkedCount: Math.min(1000, test3BookmarkedCount),
  };
}

export function loadLocalAccountsMirror(): Record<string, UserAccountRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_MIRROR_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function upsertLocalAccountMirror(record: UserAccountRecord): void {
  try {
    const current = loadLocalAccountsMirror();
    const existing = current[record.userId];
    current[record.userId] = {
      ...record,
      createdAtMs: existing?.createdAtMs || record.createdAtMs || Date.now(),
      updatedAtMs: record.updatedAtMs || Date.now(),
    };
    localStorage.setItem(LOCAL_ACCOUNTS_MIRROR_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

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

export function isOfflineFirestoreError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object' && error !== null) {
    const errObj = error as Record<string, unknown>;
    const code = String(errObj.code || '').toLowerCase();
    if (
      code === 'unavailable' ||
      code === 'failed-precondition' ||
      code === 'deadline-exceeded' ||
      code === 'cancelled' ||
      code.includes('offline') ||
      code.includes('network')
    ) {
      return true;
    }
  }
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('unavailable') ||
    msg.includes('network-request-failed') ||
    msg.includes('the operation could not be completed') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('connection failed') ||
    msg.includes('failed to fetch')
  );
}

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object' && error !== null) {
    const errObj = error as Record<string, unknown>;
    const code = String(errObj.code || '').toLowerCase();
    if (code === 'resource-exhausted' || code.includes('resource-exhausted')) {
      return true;
    }
  }
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily write units') ||
    msg.includes('free daily read units')
  );
}

const QUOTA_COOLDOWN_STORAGE_KEY = 'eesis_firestore_write_cooldown_v1';

let quotaCooldownUntilMs = (() => {
  try {
    const raw = localStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
})();

export function markQuotaExceeded(): void {
  quotaCooldownUntilMs = Date.now() + 60 * 60 * 1000;
  try {
    localStorage.setItem(
      QUOTA_COOLDOWN_STORAGE_KEY,
      String(quotaCooldownUntilMs)
    );
  } catch {
    // ignore
  }
  // Immediately stop Firestore SDK internal 36s backoff retry loops
  disableNetwork(db).catch(() => {});
}

export function clearQuotaCooldown(): void {
  quotaCooldownUntilMs = 0;
  try {
    localStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isQuotaCooldownActive(): boolean {
  return Date.now() < quotaCooldownUntilMs;
}

async function runWriteWithBackoffGuard<T>(writePromise: Promise<T>): Promise<T> {
  return Promise.race([
    writePromise,
    new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject({
          code: 'resource-exhausted',
          message: 'Firestore write timed out in quota backoff',
        });
      }, 6000);
    }),
  ]);
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isOfflineFirestoreError(error)) {
    console.warn(`[Firestore] Operating in offline/cached fallback for ${operationType} on ${path || 'unknown'}`);
    return undefined as never;
  }

  if (isQuotaExceededError(error)) {
    markQuotaExceeded();
    console.warn(`[Firestore] Daily quota exceeded for ${operationType} on ${path || 'unknown'}; pausing cloud writes.`);
    return undefined as never;
  }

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

// Validation constants synced verbatim with firebase-blueprint.json & firestore.rules
export const USER_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const MAX_USER_ID_LENGTH = 128;
export const MAX_DISPLAY_NAME_LENGTH = 100;
export const MAX_QUESTIONS_MAP_SIZE = 1000;
export const MAX_TICKETS_MAP_SIZE = 30;

export function sanitizeDisplayName(rawName?: string | null, email?: string | null): string {
  const base = (rawName || email?.split('@')[0] || 'Студент ЭЭСиС').trim();
  if (base.length === 0) return 'Студент ЭЭСиС';
  return base.slice(0, MAX_DISPLAY_NAME_LENGTH);
}

export function sanitizeAuthProvider(user: User): string {
  const rawProvider = user.providerData?.[0]?.providerId || 'password';
  return rawProvider.slice(0, 50) || 'password';
}

export function sanitizeQuestionsProgressMap(
  map: Record<string, UserQuestionProgress>
): Record<string, UserQuestionProgress> {
  const entries = Object.entries(map).slice(0, MAX_QUESTIONS_MAP_SIZE);
  const cleaned: Record<string, UserQuestionProgress> = {};
  for (const [key, val] of entries) {
    if (!val || typeof val !== 'object') continue;
    cleaned[key] = {
      questionId: String(val.questionId || key).slice(0, 20),
      status: val.status || 'unseen',
      attempts: Math.max(0, Math.min(10000, Math.trunc(Number(val.attempts) || 0))),
      correctStreak: Math.max(0, Math.min(10000, Math.trunc(Number(val.correctStreak) || 0))),
      bookmarked: Boolean(val.bookmarked),
      ...(val.lastAnsweredAt ? { lastAnsweredAt: Number(val.lastAnsweredAt) } : {}),
      ...(val.lastMistakeAt ? { lastMistakeAt: Number(val.lastMistakeAt) } : {}),
      ...(val.bookmarkUpdatedAt ? { bookmarkUpdatedAt: Number(val.bookmarkUpdatedAt) } : {}),
    };
  }
  return cleaned;
}

export function sanitizeTicketsProgressMap(
  map: Record<number, TicketAttemptRecord>
): Record<string, TicketAttemptRecord> {
  const entries = Object.entries(map).slice(0, MAX_TICKETS_MAP_SIZE);
  const cleaned: Record<string, TicketAttemptRecord> = {};
  for (const [key, val] of entries) {
    if (!val || typeof val !== 'object') continue;
    cleaned[String(key)] = {
      ticketId: Math.max(1, Math.min(30, Math.trunc(Number(val.ticketId) || Number(key) || 1))),
      completedAt: Number(val.completedAt) || Date.now(),
      passed: Boolean(val.passed),
      score: Math.max(0, Math.min(50, Math.trunc(Number(val.score) || 0))),
      totalQuestions: Math.max(1, Math.min(50, Math.trunc(Number(val.totalQuestions) || 20))),
      mistakesCount: Math.max(0, Math.min(50, Math.trunc(Number(val.mistakesCount) || 0))),
      timeSpentSec: Math.max(0, Math.min(86400, Math.trunc(Number(val.timeSpentSec) || 0))),
    };
  }
  return cleaned;
}

/**
 * Merges local progress with cloud progress so the user never loses solved questions
 * or bookmarks across devices.
 */
export function mergeQuestionProgressMaps(
  localMap: Record<string, UserQuestionProgress>,
  cloudMap: Record<string, UserQuestionProgress>
): Record<string, UserQuestionProgress> {
  const merged: Record<string, UserQuestionProgress> = { ...cloudMap };

  for (const [qId, localItem] of Object.entries(localMap)) {
    const cloudItem = merged[qId];
    if (!cloudItem) {
      merged[qId] = localItem;
      continue;
    }

    const localTime = localItem.lastAnsweredAt || 0;
    const cloudTime = cloudItem.lastAnsweredAt || 0;
    const localHasAnswer = localItem.status !== 'unseen' || (localItem.attempts || 0) > 0;
    const cloudHasAnswer = cloudItem.status !== 'unseen' || (cloudItem.attempts || 0) > 0;

    let newer: UserQuestionProgress;
    if (localTime !== cloudTime) {
      newer = localTime > cloudTime ? localItem : cloudItem;
    } else if (localHasAnswer !== cloudHasAnswer) {
      newer = localHasAnswer ? localItem : cloudItem;
    } else {
      newer = (localItem.attempts || 0) >= (cloudItem.attempts || 0) ? localItem : cloudItem;
    }

    const localBmTime = localItem.bookmarkUpdatedAt || 0;
    const cloudBmTime = cloudItem.bookmarkUpdatedAt || 0;
    let bookmarked: boolean;
    let bookmarkUpdatedAt: number | undefined;

    if (localBmTime > 0 || cloudBmTime > 0) {
      if (localBmTime >= cloudBmTime) {
        bookmarked = Boolean(localItem.bookmarked);
        bookmarkUpdatedAt = localBmTime;
      } else {
        bookmarked = Boolean(cloudItem.bookmarked);
        bookmarkUpdatedAt = cloudBmTime;
      }
    } else {
      bookmarked = Boolean(localItem.bookmarked || cloudItem.bookmarked);
    }

    merged[qId] = {
      ...newer,
      attempts: Math.max(localItem.attempts || 0, cloudItem.attempts || 0),
      bookmarked,
      ...(bookmarkUpdatedAt ? { bookmarkUpdatedAt } : {}),
    };
  }

  return merged;
}

export function mergeTicketRecordsMaps(
  localTickets: Record<number, TicketAttemptRecord>,
  cloudTicketsRaw: Record<string, TicketAttemptRecord>
): Record<number, TicketAttemptRecord> {
  const merged: Record<number, TicketAttemptRecord> = {};

  for (const [k, v] of Object.entries(cloudTicketsRaw || {})) {
    const numKey = Number(k);
    if (!Number.isNaN(numKey) && v) {
      merged[numKey] = v;
    }
  }

  for (const [k, localRec] of Object.entries(localTickets || {})) {
    const numKey = Number(k);
    const existing = merged[numKey];
    if (!existing) {
      merged[numKey] = localRec;
    } else if (
      (localRec.passed && !existing.passed) ||
      (localRec.completedAt || 0) > (existing.completedAt || 0)
    ) {
      merged[numKey] = localRec;
    }
  }

  return merged;
}

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalStringify).join(',') + ']';
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return (
    '{' +
    keys
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalStringify((value as Record<string, unknown>)[k])}`)
      .join(',') +
    '}'
  );
}

export function areSerializedMapsEqual(a: unknown, b: unknown): boolean {
  try {
    return canonicalStringify(a) === canonicalStringify(b);
  } catch {
    return false;
  }
}

export interface SyncProgressResult {
  syncedToServer: boolean;
  hasLocalUnsynced?: boolean;
  reason?: 'invalid-user' | 'unverified' | 'no-auth' | 'offline' | 'quota-exceeded';
  mergedQuestions: Record<string, UserQuestionProgress>;
  mergedTickets: Record<number, TicketAttemptRecord>;
}

const lastSyncedAccountSigByUid = new Map<string, string>();

export async function saveUserProgressToCloud(
  user: User,
  progressMap: Record<string, UserQuestionProgress>,
  ticketRecords: Record<number, TicketAttemptRecord>,
  options?: {
    forceReplace?: boolean;
    fetchFromServer?: boolean;
    bypassCooldown?: boolean;
    syncAccountSummary?: boolean;
    readOnly?: boolean;
  }
): Promise<SyncProgressResult> {
  if (
    !user ||
    !user.uid ||
    user.uid.length > MAX_USER_ID_LENGTH ||
    !USER_ID_REGEX.test(user.uid)
  ) {
    return {
      syncedToServer: false,
      reason: 'invalid-user',
      mergedQuestions: progressMap,
      mergedTickets: ticketRecords,
    };
  }

  const computeStats = (
    qMap: Record<string, UserQuestionProgress>,
    tMap: Record<string, TicketAttemptRecord>
  ) => {
    const detailed = computeDetailedQuestionStats(qMap);
    return {
      ...detailed,
      passedTicketsCount: Math.min(
        25,
        Object.values(tMap).filter((t) => t.passed).length
      ),
    };
  };

  const initialSanitizedQ = sanitizeQuestionsProgressMap(progressMap);
  const initialSanitizedT = sanitizeTicketsProgressMap(ticketRecords);
  const initialStats = computeStats(initialSanitizedQ, initialSanitizedT);
  const displayName = sanitizeDisplayName(user.displayName, user.email);
  const authProvider = sanitizeAuthProvider(user);

  // Always update local account mirror immediately (works even offline or before email verification)
  if (user.email) {
    upsertLocalAccountMirror({
      userId: user.uid,
      email: user.email,
      displayName,
      authProvider,
      solvedCount: initialStats.boundedSolved,
      mistakesCount: initialStats.boundedMistakes,
      bookmarkedCount: initialStats.boundedBookmarked,
      test2SolvedCount: initialStats.test2SolvedCount,
      test2MistakesCount: initialStats.test2MistakesCount,
      test2BookmarkedCount: initialStats.test2BookmarkedCount,
      test3SolvedCount: initialStats.test3SolvedCount,
      test3MistakesCount: initialStats.test3MistakesCount,
      test3BookmarkedCount: initialStats.test3BookmarkedCount,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
  }

  if (!user.emailVerified) {
    return {
      syncedToServer: false,
      reason: 'unverified',
      mergedQuestions: progressMap,
      mergedTickets: ticketRecords,
    };
  }

  if (!auth.currentUser || auth.currentUser.uid !== user.uid) {
    return {
      syncedToServer: false,
      reason: 'no-auth',
      mergedQuestions: progressMap,
      mergedTickets: ticketRecords,
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      syncedToServer: false,
      reason: 'offline',
      mergedQuestions: progressMap,
      mergedTickets: ticketRecords,
    };
  }

  if (options?.bypassCooldown) {
    await enableNetwork(db).catch(() => {});
  } else if (!options?.fetchFromServer && isQuotaCooldownActive()) {
    return {
      syncedToServer: false,
      reason: 'quota-exceeded',
      mergedQuestions: progressMap,
      mergedTickets: ticketRecords,
    };
  }

  const docPath = `userProgress/${user.uid}`;
  const docRef = doc(db, 'userProgress', user.uid);

  let snap;
  try {
    snap = options?.fetchFromServer
      ? await getDocFromServer(docRef)
      : await getDoc(docRef);
  } catch (error) {
    if (isQuotaExceededError(error)) {
      markQuotaExceeded();
      return {
        syncedToServer: false,
        reason: 'quota-exceeded',
        mergedQuestions: progressMap,
        mergedTickets: ticketRecords,
      };
    }
    if (isOfflineFirestoreError(error)) {
      return {
        syncedToServer: false,
        reason: 'offline',
        mergedQuestions: progressMap,
        mergedTickets: ticketRecords,
      };
    }
    handleFirestoreError(error, OperationType.GET, docPath);
    throw error;
  }

  let finalQuestionsMap = progressMap;
  let finalTicketsMap = ticketRecords;
  let hasLocalUnsynced = false;

  if (!snap.exists()) {
    const hasAnyLocal =
      Object.keys(initialSanitizedQ).length > 0 ||
      Object.keys(initialSanitizedT).length > 0;
    if (options?.readOnly) {
      hasLocalUnsynced = hasAnyLocal;
    } else {
      if (!options?.bypassCooldown && isQuotaCooldownActive()) {
        return {
          syncedToServer: false,
          reason: 'quota-exceeded',
          mergedQuestions: progressMap,
          mergedTickets: ticketRecords,
        };
      }
      try {
        await runWriteWithBackoffGuard(
          setDoc(docRef, {
            userId: user.uid,
            displayName,
            questionsProgress: initialSanitizedQ,
            ticketsProgress: initialSanitizedT,
            solvedCount: initialStats.boundedSolved,
            mistakesCount: initialStats.boundedMistakes,
            passedTicketsCount: initialStats.passedTicketsCount,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        clearQuotaCooldown();
      } catch (error) {
        if (isQuotaExceededError(error)) {
          markQuotaExceeded();
          return {
            syncedToServer: false,
            reason: 'quota-exceeded',
            mergedQuestions: progressMap,
            mergedTickets: ticketRecords,
          };
        }
        if (isOfflineFirestoreError(error)) {
          return {
            syncedToServer: false,
            reason: 'offline',
            mergedQuestions: progressMap,
            mergedTickets: ticketRecords,
          };
        }
        handleFirestoreError(error, OperationType.CREATE, docPath);
      }
    }
  } else {
    const cloudData = snap.data() || {};
    const cloudQuestions = (cloudData.questionsProgress || {}) as Record<
      string,
      UserQuestionProgress
    >;
    const cloudTickets = (cloudData.ticketsProgress || {}) as Record<
      string,
      TicketAttemptRecord
    >;

    if (!options?.forceReplace) {
      finalQuestionsMap = mergeQuestionProgressMaps(progressMap, cloudQuestions);
      finalTicketsMap = mergeTicketRecordsMaps(ticketRecords, cloudTickets);
    }

    const sanitizedMergedQ = sanitizeQuestionsProgressMap(finalQuestionsMap);
    const sanitizedMergedT = sanitizeTicketsProgressMap(finalTicketsMap);
    const sanitizedCloudQ = sanitizeQuestionsProgressMap(cloudQuestions);
    const sanitizedCloudT = sanitizeTicketsProgressMap(cloudTickets);
    const mergedStats = computeStats(sanitizedMergedQ, sanitizedMergedT);

    const needsCloudUpdate =
      options?.forceReplace ||
      !areSerializedMapsEqual(sanitizedMergedQ, sanitizedCloudQ) ||
      !areSerializedMapsEqual(sanitizedMergedT, sanitizedCloudT) ||
      cloudData.displayName !== displayName;

    if (needsCloudUpdate) {
      if (options?.readOnly) {
        hasLocalUnsynced = true;
      } else {
        if (!options?.bypassCooldown && isQuotaCooldownActive()) {
          return {
            syncedToServer: false,
            reason: 'quota-exceeded',
            mergedQuestions: finalQuestionsMap,
            mergedTickets: finalTicketsMap,
          };
        }
        try {
          await runWriteWithBackoffGuard(
            updateDoc(docRef, {
              displayName,
              questionsProgress: sanitizedMergedQ,
              ticketsProgress: sanitizedMergedT,
              solvedCount: mergedStats.boundedSolved,
              mistakesCount: mergedStats.boundedMistakes,
              passedTicketsCount: mergedStats.passedTicketsCount,
              updatedAt: serverTimestamp(),
            })
          );
          clearQuotaCooldown();
        } catch (error) {
          if (isQuotaExceededError(error)) {
            markQuotaExceeded();
            return {
              syncedToServer: false,
              reason: 'quota-exceeded',
              mergedQuestions: finalQuestionsMap,
              mergedTickets: finalTicketsMap,
            };
          }
          if (isOfflineFirestoreError(error)) {
            return {
              syncedToServer: false,
              reason: 'offline',
              mergedQuestions: finalQuestionsMap,
              mergedTickets: finalTicketsMap,
            };
          }
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      }
    }
  }

  const finalSanitizedQ = sanitizeQuestionsProgressMap(finalQuestionsMap);
  const finalSanitizedT = sanitizeTicketsProgressMap(finalTicketsMap);
  const finalStats = computeStats(finalSanitizedQ, finalSanitizedT);

  if (user.email) {
    upsertLocalAccountMirror({
      userId: user.uid,
      email: user.email,
      displayName,
      authProvider,
      solvedCount: finalStats.boundedSolved,
      mistakesCount: finalStats.boundedMistakes,
      bookmarkedCount: finalStats.boundedBookmarked,
      test2SolvedCount: finalStats.test2SolvedCount,
      test2MistakesCount: finalStats.test2MistakesCount,
      test2BookmarkedCount: finalStats.test2BookmarkedCount,
      test3SolvedCount: finalStats.test3SolvedCount,
      test3MistakesCount: finalStats.test3MistakesCount,
      test3BookmarkedCount: finalStats.test3BookmarkedCount,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    });
  }

  // Sync UserAccount summary only during initial session connect or explicit manual sync (never in readOnly mode)
  if (
    !options?.readOnly &&
    options?.syncAccountSummary &&
    user.email &&
    user.email.length >= 3 &&
    user.email.length <= 254
  ) {
    const accountSig = `${displayName}|${authProvider}|${finalStats.boundedSolved}|${finalStats.boundedMistakes}|${finalStats.boundedBookmarked}`;
    if (lastSyncedAccountSigByUid.get(user.uid) !== accountSig) {
      const accountPath = `userAccounts/${user.uid}`;
      const accountRef = doc(db, 'userAccounts', user.uid);

      try {
        const accSnap = options?.fetchFromServer
          ? await getDocFromServer(accountRef)
          : await getDoc(accountRef);

        if (!accSnap.exists()) {
          await setDoc(accountRef, {
            userId: user.uid,
            email: user.email,
            displayName,
            authProvider,
            solvedCount: finalStats.boundedSolved,
            mistakesCount: finalStats.boundedMistakes,
            bookmarkedCount: finalStats.boundedBookmarked,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const accData = accSnap.data() || {};
          const accMatches =
            accData.displayName === displayName &&
            accData.authProvider === authProvider &&
            Number(accData.solvedCount) === finalStats.boundedSolved &&
            Number(accData.mistakesCount) === finalStats.boundedMistakes &&
            Number(accData.bookmarkedCount) === finalStats.boundedBookmarked;
          if (!accMatches) {
            await updateDoc(accountRef, {
              displayName,
              authProvider,
              solvedCount: finalStats.boundedSolved,
              mistakesCount: finalStats.boundedMistakes,
              bookmarkedCount: finalStats.boundedBookmarked,
              updatedAt: serverTimestamp(),
            });
          }
        }
        lastSyncedAccountSigByUid.set(user.uid, accountSig);
      } catch (error) {
        if (isQuotaExceededError(error)) {
          markQuotaExceeded();
          return {
            syncedToServer: false,
            reason: 'quota-exceeded',
            mergedQuestions: finalQuestionsMap,
            mergedTickets: finalTicketsMap,
          };
        }
        if (!isOfflineFirestoreError(error)) {
          handleFirestoreError(error, OperationType.WRITE, accountPath);
        }
      }
    }
  }

  return {
    syncedToServer: true,
    hasLocalUnsynced,
    mergedQuestions: finalQuestionsMap,
    mergedTickets: finalTicketsMap,
  };
}

export async function syncUserProgressWithCloud(
  user: User,
  progressMap: Record<string, UserQuestionProgress>,
  ticketRecords: Record<number, TicketAttemptRecord>,
  bypassCooldown = false,
  readOnly = false
): Promise<SyncProgressResult> {
  return saveUserProgressToCloud(user, progressMap, ticketRecords, {
    fetchFromServer: true,
    bypassCooldown,
    syncAccountSummary: !readOnly,
    readOnly,
  });
}

export function encodeProgressTransferCode(
  progressMap: Record<string, UserQuestionProgress>,
  ticketRecords: Record<number, TicketAttemptRecord>
): string {
  const compactQ: Record<string, unknown[]> = {};
  for (const [id, item] of Object.entries(progressMap)) {
    if (!item) continue;
    if (item.status === 'unseen' && !item.bookmarked && (item.attempts || 0) === 0) continue;
    compactQ[id] = [
      item.status,
      item.attempts || 0,
      item.correctStreak || 0,
      item.bookmarked ? 1 : 0,
      item.lastAnsweredAt || 0,
      item.lastMistakeAt || 0,
      item.bookmarkUpdatedAt || 0,
    ];
  }
  const payload = JSON.stringify({
    v: 1,
    q: compactQ,
    t: sanitizeTicketsProgressMap(ticketRecords),
  });
  const bytes = new TextEncoder().encode(payload);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return 'EESIS1:' + btoa(bin);
}

export function decodeProgressTransferCode(rawCode: string): {
  questions: Record<string, UserQuestionProgress>;
  tickets: Record<string, TicketAttemptRecord>;
} | null {
  try {
    const trimmed = rawCode.trim();
    if (!trimmed.startsWith('EESIS1:')) return null;
    const b64 = trimmed.slice('EESIS1:'.length);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const jsonStr = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(jsonStr);
    if (!parsed || parsed.v !== 1 || typeof parsed.q !== 'object') return null;

    const questions: Record<string, UserQuestionProgress> = {};
    for (const [id, arr] of Object.entries(parsed.q as Record<string, unknown[]>)) {
      if (!Array.isArray(arr)) continue;
      const status =
        arr[0] === 'correct' || arr[0] === 'mastered' || arr[0] === 'mistake'
          ? arr[0]
          : 'unseen';
      questions[id] = {
        questionId: id,
        status,
        attempts: Number(arr[1]) || 0,
        correctStreak: Number(arr[2]) || 0,
        bookmarked: Boolean(arr[3]),
        ...(Number(arr[4]) ? { lastAnsweredAt: Number(arr[4]) } : {}),
        ...(Number(arr[5]) ? { lastMistakeAt: Number(arr[5]) } : {}),
        ...(Number(arr[6]) ? { bookmarkUpdatedAt: Number(arr[6]) } : {}),
      };
    }

    return {
      questions: sanitizeQuestionsProgressMap(questions),
      tickets: sanitizeTicketsProgressMap(parsed.t || {}),
    };
  } catch {
    return null;
  }
}

function extractTimestampMs(val: unknown): number | null {
  if (!val || typeof val !== 'object') return null;
  if ('toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if ('seconds' in val && typeof (val as { seconds: number }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  return null;
}

export function subscribeToAllUserAccountsForAdmin(
  onData: (accounts: UserAccountRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let unsubAccounts: (() => void) | null = null;
  let unsubProgress: (() => void) | null = null;
  let cancelled = false;

  const accountsMap = new Map<string, UserAccountRecord>();
  const progressMap = new Map<string, Partial<UserAccountRecord>>();

  const emitMerged = () => {
    if (cancelled) return;
    const localMirror = loadLocalAccountsMirror();
    const allUids = new Set<string>([
      ...Object.keys(localMirror),
      ...accountsMap.keys(),
      ...progressMap.keys(),
    ]);
    if (auth.currentUser?.uid) {
      allUids.add(auth.currentUser.uid);
    }

    const list: UserAccountRecord[] = [];

    allUids.forEach((uid) => {
      const acc = accountsMap.get(uid);
      const prog = progressMap.get(uid);
      const loc = localMirror[uid];
      const isCurrentUser = auth.currentUser?.uid === uid;

      if (acc) {
        const mergedRecord: UserAccountRecord = {
          ...acc,
          solvedCount: prog
            ? prog.solvedCount ?? acc.solvedCount
            : Math.max(acc.solvedCount, loc?.solvedCount ?? 0),
          mistakesCount: prog
            ? prog.mistakesCount ?? acc.mistakesCount
            : Math.max(acc.mistakesCount, loc?.mistakesCount ?? 0),
          bookmarkedCount: prog
            ? prog.bookmarkedCount ?? acc.bookmarkedCount
            : Math.max(acc.bookmarkedCount, loc?.bookmarkedCount ?? 0),
          test2SolvedCount: prog?.test2SolvedCount ?? loc?.test2SolvedCount ?? 0,
          test2MistakesCount:
            prog?.test2MistakesCount ?? loc?.test2MistakesCount ?? 0,
          test2BookmarkedCount:
            prog?.test2BookmarkedCount ?? loc?.test2BookmarkedCount ?? 0,
          test3SolvedCount: prog?.test3SolvedCount ?? loc?.test3SolvedCount ?? 0,
          test3MistakesCount:
            prog?.test3MistakesCount ?? loc?.test3MistakesCount ?? 0,
          test3BookmarkedCount:
            prog?.test3BookmarkedCount ?? loc?.test3BookmarkedCount ?? 0,
          updatedAtMs:
            Math.max(
              acc.updatedAtMs || 0,
              prog?.updatedAtMs || 0,
              loc?.updatedAtMs || 0
            ) || Date.now(),
          createdAtMs:
            acc.createdAtMs || prog?.createdAtMs || loc?.createdAtMs || null,
        };
        upsertLocalAccountMirror(mergedRecord);
        list.push(mergedRecord);
      } else if (prog || loc || isCurrentUser) {
        const email =
          loc?.email ||
          (isCurrentUser ? auth.currentUser?.email || '' : '') ||
          prog?.email ||
          'Скрыто (профиль до обновления)';
        const displayName =
          prog?.displayName ||
          loc?.displayName ||
          (isCurrentUser
            ? sanitizeDisplayName(
                auth.currentUser?.displayName,
                auth.currentUser?.email
              )
            : 'Студент ЭЭСиС');
        const authProvider =
          loc?.authProvider ||
          (isCurrentUser && auth.currentUser
            ? sanitizeAuthProvider(auth.currentUser)
            : 'email / google');

        list.push({
          userId: uid,
          email,
          displayName,
          authProvider,
          solvedCount: prog?.solvedCount ?? loc?.solvedCount ?? 0,
          mistakesCount: prog?.mistakesCount ?? loc?.mistakesCount ?? 0,
          bookmarkedCount: prog?.bookmarkedCount ?? loc?.bookmarkedCount ?? 0,
          test2SolvedCount: prog?.test2SolvedCount ?? loc?.test2SolvedCount ?? 0,
          test2MistakesCount:
            prog?.test2MistakesCount ?? loc?.test2MistakesCount ?? 0,
          test2BookmarkedCount:
            prog?.test2BookmarkedCount ?? loc?.test2BookmarkedCount ?? 0,
          test3SolvedCount: prog?.test3SolvedCount ?? loc?.test3SolvedCount ?? 0,
          test3MistakesCount:
            prog?.test3MistakesCount ?? loc?.test3MistakesCount ?? 0,
          test3BookmarkedCount:
            prog?.test3BookmarkedCount ?? loc?.test3BookmarkedCount ?? 0,
          createdAtMs: prog?.createdAtMs ?? loc?.createdAtMs ?? Date.now(),
          updatedAtMs: prog?.updatedAtMs ?? loc?.updatedAtMs ?? Date.now(),
        });
      }
    });

    list.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
    onData(list);
  };

  // Emit cached/local records immediately so the UI never hangs waiting for network
  emitMerged();

  const startListeners = async () => {
    try {
      if (auth.currentUser) {
        await auth.currentUser.reload();
        await auth.currentUser.getIdToken(true);
      }
    } catch {
      // ignore token refresh failure when offline
    }
    if (cancelled) return;

    // Firestore security rules require email_verified == true for admin list queries
    if (!auth.currentUser || !auth.currentUser.emailVerified) {
      emitMerged();
      return;
    }

    const accountsColRef = collection(db, 'userAccounts');
    unsubAccounts = onSnapshot(
      accountsColRef,
      (snap) => {
        accountsMap.clear();
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const uid = String(d.userId || docSnap.id);
          accountsMap.set(uid, {
            userId: uid,
            email: String(d.email || ''),
            displayName: String(d.displayName || 'Студент ЭЭСиС'),
            authProvider: String(d.authProvider || 'password'),
            solvedCount: Number(d.solvedCount) || 0,
            mistakesCount: Number(d.mistakesCount) || 0,
            bookmarkedCount: Number(d.bookmarkedCount) || 0,
            createdAtMs: extractTimestampMs(d.createdAt),
            updatedAtMs: extractTimestampMs(d.updatedAt),
          });
        });
        emitMerged();
      },
      (error) => {
        if (isOfflineFirestoreError(error)) {
          emitMerged();
          return;
        }
        if (onError) onError(error);
        handleFirestoreError(error, OperationType.LIST, 'userAccounts');
      }
    );

    const progressColRef = collection(db, 'userProgress');
    unsubProgress = onSnapshot(
      progressColRef,
      (snap) => {
        progressMap.clear();
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const uid = String(d.userId || docSnap.id);
          const qMap = (d.questionsProgress || {}) as Record<
            string,
            UserQuestionProgress
          >;
          const detailed = computeDetailedQuestionStats(qMap);
          progressMap.set(uid, {
            userId: uid,
            displayName: String(d.displayName || 'Студент ЭЭСиС'),
            solvedCount:
              Object.keys(qMap).length > 0
                ? detailed.boundedSolved
                : Number(d.solvedCount) || 0,
            mistakesCount:
              Object.keys(qMap).length > 0
                ? detailed.boundedMistakes
                : Number(d.mistakesCount) || 0,
            bookmarkedCount: detailed.boundedBookmarked,
            test2SolvedCount: detailed.test2SolvedCount,
            test2MistakesCount: detailed.test2MistakesCount,
            test2BookmarkedCount: detailed.test2BookmarkedCount,
            test3SolvedCount: detailed.test3SolvedCount,
            test3MistakesCount: detailed.test3MistakesCount,
            test3BookmarkedCount: detailed.test3BookmarkedCount,
            createdAtMs: extractTimestampMs(d.createdAt),
            updatedAtMs: extractTimestampMs(d.updatedAt),
          });
        });
        emitMerged();
      },
      () => {
        // Ignore secondary progress list errors if accounts succeeded
      }
    );
  };

  startListeners();

  return () => {
    cancelled = true;
    if (unsubAccounts) unsubAccounts();
    if (unsubProgress) unsubProgress();
  };
}

export type SupportTicketCategory = 'question_issue' | 'technical' | 'suggestion';
export type SupportTicketStatus = 'open' | 'resolved';

export interface SupportTicketRecord {
  ticketId: string;
  userId: string;
  displayName: string;
  contactInfo: string;
  testPart?: '2' | '3';
  category: SupportTicketCategory;
  questionRef: string;
  message: string;
  status: SupportTicketStatus;
  adminReply: string;
  createdAtMs: number;
  updatedAtMs: number;
}

const LOCAL_SUPPORT_TICKETS_MIRROR_KEY = 'eesis_support_tickets_mirror_v1';

export function loadLocalSupportTicketsMirror(): Record<string, SupportTicketRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_SUPPORT_TICKETS_MIRROR_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function upsertLocalSupportTicketMirror(record: SupportTicketRecord): void {
  try {
    const current = loadLocalSupportTicketsMirror();
    current[record.ticketId] = record;
    localStorage.setItem(LOCAL_SUPPORT_TICKETS_MIRROR_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export async function createSupportTicket(params: {
  user: User | null;
  displayName?: string;
  contactInfo: string;
  testPart: '2' | '3';
  category: SupportTicketCategory;
  questionRef?: string;
  message: string;
}): Promise<SupportTicketRecord> {
  const now = Date.now();
  const randomSuffix = Math.random().toString(36).slice(2, 9);
  const ticketId = `ticket_${now}_${randomSuffix}`;

  const rawUid = params.user?.uid || `guest_${randomSuffix}`;
  const cleanUserId = USER_ID_REGEX.test(rawUid)
    ? rawUid.slice(0, MAX_USER_ID_LENGTH)
    : `user_${now}`;

  const cleanDisplayName = sanitizeDisplayName(
    params.displayName || params.user?.displayName,
    params.user?.email || params.contactInfo
  );
  const cleanContact = (
    params.contactInfo.trim() ||
    params.user?.email ||
    'Не указан'
  ).slice(0, 200);
  const cleanQuestionRef = (params.questionRef || '').trim().slice(0, 30);
  const cleanMessage = params.message.trim().slice(0, 1500);
  const validCategories: SupportTicketCategory[] = [
    'question_issue',
    'technical',
    'suggestion',
  ];
  const cleanCategory: SupportTicketCategory = validCategories.includes(
    params.category
  )
    ? params.category
    : 'question_issue';

  const localRecord: SupportTicketRecord = {
    ticketId,
    userId: cleanUserId,
    displayName: cleanDisplayName,
    contactInfo: cleanContact,
    testPart: params.testPart === '3' ? '3' : '2',
    category: cleanCategory,
    questionRef: cleanQuestionRef,
    message: cleanMessage,
    status: 'open',
    adminReply: '',
    createdAtMs: now,
    updatedAtMs: now,
  };

  // Always save to local mirror immediately
  upsertLocalSupportTicketMirror(localRecord);

  // Sync to Cloud Firestore if user is authenticated and emailVerified
  if (
    params.user &&
    params.user.emailVerified &&
    auth.currentUser &&
    auth.currentUser.uid === params.user.uid &&
    USER_ID_REGEX.test(params.user.uid)
  ) {
    const docPath = `supportTickets/${ticketId}`;
    const docRef = doc(db, 'supportTickets', ticketId);
    try {
      await setDoc(docRef, {
        ticketId,
        userId: params.user.uid,
        displayName: cleanDisplayName,
        contactInfo: cleanContact,
        testPart: params.testPart === '3' ? '3' : '2',
        category: cleanCategory,
        questionRef: cleanQuestionRef,
        message: cleanMessage,
        status: 'open',
        adminReply: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (!isOfflineFirestoreError(error)) {
        handleFirestoreError(error, OperationType.CREATE, docPath);
      }
    }
  }

  return localRecord;
}

export async function replyToSupportTicketAsAdmin(
  ticketId: string,
  adminReply: string,
  status: SupportTicketStatus = 'resolved'
): Promise<void> {
  const cleanReply = adminReply.trim().slice(0, 1500);
  const cleanStatus: SupportTicketStatus =
    status === 'open' ? 'open' : 'resolved';

  const mirror = loadLocalSupportTicketsMirror();
  if (mirror[ticketId]) {
    upsertLocalSupportTicketMirror({
      ...mirror[ticketId],
      adminReply: cleanReply,
      status: cleanStatus,
      updatedAtMs: Date.now(),
    });
  }

  if (!auth.currentUser || !auth.currentUser.emailVerified || !isUserAdmin(auth.currentUser)) {
    return;
  }

  const docPath = `supportTickets/${ticketId}`;
  const docRef = doc(db, 'supportTickets', ticketId);
  try {
    await updateDoc(docRef, {
      adminReply: cleanReply,
      status: cleanStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (!isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }
}

export function subscribeToSupportTickets(
  user: User | null,
  onData: (tickets: SupportTicketRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  const cloudMap = new Map<string, SupportTicketRecord>();

  const emitMerged = () => {
    if (cancelled) return;
    const localMirror = loadLocalSupportTicketsMirror();
    const isAdmin = isUserAdmin(user);
    const mergedMap = new Map<string, SupportTicketRecord>();

    Object.values(localMirror).forEach((rec) => {
      if (isAdmin || !user || rec.userId === user.uid || rec.userId.startsWith('guest_')) {
        mergedMap.set(rec.ticketId, rec);
      }
    });

    cloudMap.forEach((rec, id) => {
      mergedMap.set(id, rec);
      upsertLocalSupportTicketMirror(rec);
    });

    const list = Array.from(mergedMap.values()).sort(
      (a, b) => b.createdAtMs - a.createdAtMs
    );
    onData(list);
  };

  emitMerged();

  if (
    user &&
    user.emailVerified &&
    auth.currentUser &&
    auth.currentUser.uid === user.uid &&
    USER_ID_REGEX.test(user.uid)
  ) {
    const colRef = collection(db, 'supportTickets');
    const q = isUserAdmin(user)
      ? colRef
      : query(colRef, where('userId', '==', user.uid));

    unsub = onSnapshot(
      q,
      (snap) => {
        cloudMap.clear();
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const tId = String(d.ticketId || docSnap.id);
          const catRaw = String(d.category || 'question_issue');
          const cat: SupportTicketCategory =
            catRaw === 'technical' || catRaw === 'suggestion'
              ? catRaw
              : 'question_issue';
          const stRaw = String(d.status || 'open');
          const st: SupportTicketStatus =
            stRaw === 'resolved' ? 'resolved' : 'open';

          cloudMap.set(tId, {
            ticketId: tId,
            userId: String(d.userId || ''),
            displayName: String(d.displayName || 'Студент ЭЭСиС'),
            contactInfo: String(d.contactInfo || ''),
            category: cat,
            questionRef: String(d.questionRef || ''),
            message: String(d.message || ''),
            status: st,
            adminReply: String(d.adminReply || ''),
            createdAtMs: extractTimestampMs(d.createdAt) || Date.now(),
            updatedAtMs: extractTimestampMs(d.updatedAt) || Date.now(),
          });
        });
        emitMerged();
      },
      (error) => {
        if (isOfflineFirestoreError(error)) {
          emitMerged();
          return;
        }
        if (onError) onError(error);
      }
    );
  }

  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}

export async function loadCloudTelegramChatIds(): Promise<string[]> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'telegram'));
    if (!snap.exists()) return [];
    const data = snap.data();
    if (!data || !Array.isArray(data.chatIds)) return [];
    return data.chatIds
      .map((id) => String(id).trim())
      .filter((id) => id.length >= 1 && id.length <= 40)
      .slice(0, 10);
  } catch (error) {
    if (isOfflineFirestoreError(error)) return [];
    return [];
  }
}

export async function saveCloudTelegramChatIds(chatIds: string[]): Promise<boolean> {
  if (
    !auth.currentUser ||
    !auth.currentUser.emailVerified ||
    !isUserAdmin(auth.currentUser)
  ) {
    return false;
  }

  const cleaned = Array.from(
    new Set(
      chatIds
        .map((id) => String(id).trim())
        .filter((id) => id.length >= 1 && id.length <= 40)
    )
  ).slice(0, 10);

  if (cleaned.length === 0) return false;

  const docPath = 'appConfig/telegram';
  const docRef = doc(db, 'appConfig', 'telegram');
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      await setDoc(docRef, {
        configId: 'telegram',
        chatIds: cleaned,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        chatIds: cleaned,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    if (!isOfflineFirestoreError(error)) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
    return false;
  }
}

export {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  onSnapshot,
  doc,
};
export type { User };
