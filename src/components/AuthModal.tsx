import React, { useState } from 'react';
import {
  X,
  Mail,
  Lock,
  User as UserIcon,
  Cloud,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  LogOut,
  ExternalLink,
  KeyRound,
  Users,
  ArrowUpRight,
  Copy,
  QrCode,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  auth,
  googleProvider,
  FIREBASE_PROJECT_ID,
  signInWithPopup,
  signInWithRedirect,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  sanitizeDisplayName,
  isUserAdmin,
  savePersistedAuthUser,
  savePersistedEmailCredentials,
  clearPersistedAuthSession,
  User,
} from '../lib/firebase';
import { buildProgressQrUrl } from '../lib/qrSync';
import { TicketAttemptRecord, UserQuestionProgress } from '../types/quiz';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  isCloudSessionActive: boolean;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  syncErrorReason?: string | null;
  lastSyncedAt: number | null;
  progressMap: Record<string, UserQuestionProgress>;
  ticketRecords: Record<number, TicketAttemptRecord>;
  allQuestionIds: string[];
  onImportTransferCode: (rawCode: string) => boolean;
  onForceSync: () => Promise<{ ok: boolean; reason?: string }>;
  onReconnectSession: () => void;
  onUserUpdated: () => void;
  onOpenAdminUsers?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  isCloudSessionActive,
  syncStatus,
  syncErrorReason,
  lastSyncedAt,
  progressMap,
  ticketRecords,
  allQuestionIds,
  onImportTransferCode,
  onForceSync,
  onReconnectSession,
  onUserUpdated,
  onOpenAdminUsers,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [needsProviderEnableHelp, setNeedsProviderEnableHelp] =
    useState<boolean>(false);
  const [popupErrorHint, setPopupErrorHint] = useState<boolean>(false);
  const [networkErrorHint, setNetworkErrorHint] = useState<boolean>(false);
  const [transferPanelOpen, setTransferPanelOpen] = useState<boolean>(false);
  const [transferCodeInput, setTransferCodeInput] = useState<string>('');
  const [copiedTransferCode, setCopiedTransferCode] = useState<boolean>(false);

  if (!isOpen) return null;

  const translateAuthError = (err: unknown): string => {
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    const code =
      (typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '') ||
      (rawMsg.includes('auth/network-request-failed') ||
      rawMsg.includes('network-request-failed')
        ? 'auth/network-request-failed'
        : '') ||
      (rawMsg.includes('auth/popup-closed-by-user')
        ? 'auth/popup-closed-by-user'
        : '') ||
      (rawMsg.includes('auth/popup-blocked')
        ? 'auth/popup-blocked'
        : '') ||
      (rawMsg.includes('auth/cancelled-popup-request')
        ? 'auth/cancelled-popup-request'
        : '') ||
      (rawMsg.includes('auth/operation-not-allowed')
        ? 'auth/operation-not-allowed'
        : '') ||
      (rawMsg.includes('auth/email-already-in-use')
        ? 'auth/email-already-in-use'
        : '') ||
      (rawMsg.includes('auth/invalid-credential')
        ? 'auth/invalid-credential'
        : '') ||
      (rawMsg.includes('auth/wrong-password')
        ? 'auth/wrong-password'
        : '') ||
      (rawMsg.includes('auth/user-not-found')
        ? 'auth/user-not-found'
        : '') ||
      (rawMsg.includes('auth/weak-password')
        ? 'auth/weak-password'
        : '') ||
      (rawMsg.includes('auth/invalid-email')
        ? 'auth/invalid-email'
        : '') ||
      (rawMsg.includes('auth/unauthorized-domain')
        ? 'auth/unauthorized-domain'
        : '') ||
      (rawMsg.includes('auth/too-many-requests')
        ? 'auth/too-many-requests'
        : '');

    if (code === 'auth/operation-not-allowed') {
      setNeedsProviderEnableHelp(true);
      return 'Вход по паролю ещё не включён в настройках Firebase Console. Включите провайдер Email/Password по инструкции ниже или войдите через Google в 1 клик.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'Аккаунт с такой почтой уже зарегистрирован. Переключитесь на вкладку «Вход».';
    }
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found'
    ) {
      return 'Неверный адрес электронной почты или пароль.';
    }
    if (code === 'auth/weak-password') {
      return 'Слишком простой пароль — используйте не менее 6 символов.';
    }
    if (code === 'auth/invalid-email') {
      return 'Укажите корректный адрес электронной почты.';
    }
    if (code === 'auth/popup-closed-by-user') {
      setPopupErrorHint(true);
      return 'Окно авторизации Google было закрыто до завершения входа. Браузер, блокировщик рекламы или мобильное ограничение могли закрыть окно. Попробуйте ещё раз или зарегистрируйтесь через форму по почте выше.';
    }
    if (code === 'auth/popup-blocked') {
      setPopupErrorHint(true);
      return 'Браузер заблокировал всплывающее окно Google. Разрешите всплывающие окна в адресной строке или воспользуйтесь регистрацией по почте выше (работает без окон).';
    }
    if (code === 'auth/cancelled-popup-request') {
      setPopupErrorHint(true);
      return 'Предыдущий запрос авторизации Google был отменён. Нажмите кнопку ещё раз.';
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'Аккаунт с такой почтой уже зарегистрирован другим способом. Войдите через форму Email и пароля выше.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'Данный домен пока не внесён в список доверенных в настройках Firebase Authentication. Воспользуйтесь регистрацией по Email и паролю выше.';
    }
    if (code === 'auth/network-request-failed') {
      setNetworkErrorHint(true);
      return 'Сетевая ошибка: нет соединения с сервером авторизации Google. Проверьте VPN или мобильную сеть (подробности и решения ниже).';
    }
    if (code === 'auth/too-many-requests') {
      return 'Слишком много попыток. Пожалуйста, подождите минуту и попробуйте снова.';
    }
    return err instanceof Error ? err.message : 'Произошла ошибка авторизации.';
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);
    setNeedsProviderEnableHelp(false);
    setPopupErrorHint(false);
    setNetworkErrorHint(false);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Введите адрес электронной почты.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setInfoMessage(
          `Письмо для сброса пароля отправлено на ${trimmedEmail}. Проверьте входящие и папку «Спам».`
        );
      } else if (mode === 'register') {
        if (password.length < 6) {
          setErrorMessage('Пароль должен содержать минимум 6 символов.');
          setLoading(false);
          return;
        }
        try {
          const cred = await createUserWithEmailAndPassword(
            auth,
            trimmedEmail,
            password
          );
          const cleanName = sanitizeDisplayName(displayName, trimmedEmail);
          await updateProfile(cred.user, { displayName: cleanName });
          savePersistedAuthUser(auth.currentUser || cred.user);
          savePersistedEmailCredentials(trimmedEmail, password);
          await sendEmailVerification(cred.user).catch(() => {});
          onUserUpdated();
          setInfoMessage(
            `Аккаунт создан! Мы отправили ссылку для подтверждения на ${trimmedEmail}. Подтвердите почту, чтобы включить облачную запись прогресса.`
          );
        } catch (regErr) {
          const regMsg = regErr instanceof Error ? regErr.message : String(regErr || '');
          if (regMsg.includes('auth/email-already-in-use')) {
            // Automatically sign in if the account already exists with this password
            const cred = await signInWithEmailAndPassword(
              auth,
              trimmedEmail,
              password
            );
            savePersistedAuthUser(cred.user);
            savePersistedEmailCredentials(trimmedEmail, password);
            onUserUpdated();
            onClose();
            return;
          }
          throw regErr;
        }
      } else {
        const cred = await signInWithEmailAndPassword(
          auth,
          trimmedEmail,
          password
        );
        savePersistedAuthUser(cred.user);
        savePersistedEmailCredentials(trimmedEmail, password);
        onUserUpdated();
        onClose();
      }
    } catch (err) {
      setErrorMessage(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    setPopupErrorHint(false);
    setNetworkErrorHint(false);

    // If opened on bare networkstest.tech (without www.), redirect to www.networkstest.tech which is authorized in Firebase
    if (
      typeof window !== 'undefined' &&
      window.location.hostname === 'networkstest.tech'
    ) {
      window.location.replace(
        'https://www.networkstest.tech' +
          window.location.pathname +
          window.location.search +
          window.location.hash
      );
      return;
    }

    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      savePersistedAuthUser(cred.user);
      onUserUpdated();
      onClose();
    } catch (err) {
      // In Safari / Chrome with Cross-Origin-Opener-Policy (COOP), the popup can close
      // a few milliseconds before auth.currentUser finishes populating. Wait briefly and check:
      await new Promise((resolve) => setTimeout(resolve, 500));
      if (auth.currentUser) {
        savePersistedAuthUser(auth.currentUser);
        onUserUpdated();
        onClose();
        return;
      }

      const rawMsg = err instanceof Error ? err.message : String(err || '');
      const isPopupClosedOrBlocked =
        rawMsg.includes('auth/popup-closed-by-user') ||
        rawMsg.includes('auth/cancelled-popup-request') ||
        rawMsg.includes('auth/popup-blocked');

      if (isPopupClosedOrBlocked) {
        // Show the dedicated recovery card right below the Google button without polluting the Email form above
        setPopupErrorHint(true);
      } else {
        setErrorMessage(translateAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      setErrorMessage(translateAuthError(err));
      setLoading(false);
    }
  };

  const handleManualSync = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    const res = await onForceSync();
    if (res.ok) {
      setInfoMessage('Прогресс успешно синхронизирован с облаком.');
    } else if (res.reason === 'quota-exceeded') {
      setErrorMessage(
        'Исчерпан дневной лимит бесплатных операций записи в облачную базу Firestore. Лимит обновится завтра; весь ваш прогресс надёжно сохраняется локально на устройстве.'
      );
    } else if (res.reason === 'no-auth') {
      setErrorMessage(
        'Сессия облачной авторизации на этом устройстве устарела. Нажмите «Переподключить аккаунт», чтобы войти заново и объединить прогресс.'
      );
    } else if (res.reason === 'offline') {
      setErrorMessage(
        'Нет связи с сервером облака. Проверьте интернет или VPN и попробуйте снова.'
      );
    } else {
      setErrorMessage('Не удалось выполнить синхронизацию. Попробуйте ещё раз.');
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      savePersistedAuthUser(auth.currentUser);
      onUserUpdated();
      if (auth.currentUser.emailVerified) {
        const res = await onForceSync();
        if (res.ok) {
          setInfoMessage('Почта подтверждена! Ваш прогресс синхронизирован с облаком.');
        }
      } else {
        setErrorMessage(
          'Почта ещё не подтверждена. Перейдите по ссылке из письма и нажмите эту кнопку снова.'
        );
      }
    } catch (err) {
      setErrorMessage(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setInfoMessage(
        `Повторное письмо с подтверждением отправлено на ${auth.currentUser.email}.`
      );
    } catch (err) {
      setErrorMessage(translateAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      clearPersistedAuthSession();
      await signOut(auth).catch(() => {});
      onUserUpdated();
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const consoleAuthUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3.5">
          <div className="flex items-center gap-2">
            <Cloud className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              {currentUser
                ? 'Личный кабинет и синхронизация'
                : 'Аккаунт и облачное сохранение'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* IF USER IS SIGNED IN */}
        {currentUser ? (
          <div className="space-y-4">
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Вы вошли как:
                </span>
                <span
                  className={`text-xs font-semibold inline-flex items-center gap-1 ${
                    currentUser.emailVerified
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {currentUser.emailVerified ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Почта подтверждена
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" /> Ожидает подтверждения
                    </>
                  )}
                </span>
              </div>

              <div className="font-bold text-slate-900 dark:text-slate-100 text-base truncate">
                {currentUser.displayName || 'Студент ЭЭСиС'}
              </div>
              <div className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate">
                {currentUser.email}
              </div>
            </div>

            {/* Email Verification Notice (if registered via Email/Password and not yet verified) */}
            {!currentUser.emailVerified ? (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-4 space-y-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                <p className="leading-relaxed">
                  <strong>Подтвердите ваш e-mail для записи в облако:</strong> Для
                  защиты вашего аккаунта облачная база данных сохраняет прогресс
                  только после подтверждения почты. Проверьте письмо от Firebase на{' '}
                  <strong className="font-mono">{currentUser.email}</strong>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleRefreshVerification}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors cursor-pointer"
                  >
                    Я подтвердил почту — проверить
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleResendVerification}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 hover:bg-amber-100/50 transition-colors cursor-pointer"
                  >
                    Отправить письмо повторно
                  </button>
                </div>
              </div>
            ) : !isCloudSessionActive ? (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-4 space-y-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    Облачная сессия приостановлена
                  </span>
                  <span className="font-mono text-xs text-amber-700 dark:text-amber-300">
                    Требуется вход
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200/90">
                  В этом браузере (например, во встроенном браузере Telegram или Safari)
                  сбросился токен авторизации, поэтому прогресс сохраняется только локально
                  и не обменивается данными с другими устройствами.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMessage(null);
                    setInfoMessage(
                      'Локальный прогресс на этом устройстве сохранён. Войдите заново, чтобы объединить его с облаком.'
                    );
                    onReconnectSession();
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors cursor-pointer"
                >
                  Войти заново для синхронизации
                </button>
              </div>
            ) : (
              <div
                className={`rounded-xl p-4 space-y-2 border ${
                  syncStatus === 'error'
                    ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/80'
                    : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
                }`}
              >
                <div className="flex items-center justify-between text-xs sm:text-sm">
                  <span
                    className={`font-semibold ${
                      syncStatus === 'error'
                        ? 'text-rose-900 dark:text-rose-200'
                        : 'text-emerald-900 dark:text-emerald-200'
                    }`}
                  >
                    {syncStatus === 'error'
                      ? 'Синхронизация не выполнена'
                      : 'Облачная синхронизация активна'}
                  </span>
                  <span
                    className={`font-mono text-xs ${
                      syncStatus === 'error'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {syncStatus === 'syncing'
                      ? 'Синхронизация...'
                      : syncStatus === 'synced'
                      ? 'Синхронизировано ✓'
                      : syncErrorReason === 'quota-exceeded'
                      ? 'Лимит базы на сегодня'
                      : syncStatus === 'error'
                      ? 'Ошибка связи'
                      : 'Ожидание сети'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {syncErrorReason === 'quota-exceeded'
                    ? 'Дневной бесплатный лимит записей Firestore временно исчерпан и сбросится завтра. Весь прогресс сохраняется на устройстве, а перенести его на телефон прямо сейчас можно по QR-коду ниже.'
                    : 'Все ваши решённые билеты, изученные разделы, избранные вопросы и ошибки автоматически объединяются в облаке и доступны при входе с телефона, планшета или компьютера.'}
                </p>
                {lastSyncedAt && (
                  <p className="text-[11px] font-mono text-slate-500">
                    Последнее обновление:{' '}
                    {new Date(lastSyncedAt).toLocaleTimeString('ru-RU')}
                  </p>
                )}
              </div>
            )}

            {/* Instant QR Transfer (camera scan opens URL and merges automatically) */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 bg-slate-50/70 dark:bg-slate-950/60 space-y-2.5">
              <button
                type="button"
                onClick={() => setTransferPanelOpen((prev) => !prev)}
                className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>Перенести прогресс по QR-коду (ПК ↔ Телефон)</span>
                </span>
                <span className="text-[11px] text-blue-600 dark:text-blue-400">
                  {transferPanelOpen ? 'Скрыть' : 'Показать QR'}
                </span>
              </button>

              {transferPanelOpen && (() => {
                const qrUrl = buildProgressQrUrl(
                  progressMap,
                  ticketRecords,
                  allQuestionIds
                );
                return (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                    <div className="flex flex-col items-center gap-2">
                      <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                        <QRCodeSVG value={qrUrl} size={196} level="L" />
                      </div>
                      <p className="text-[11px] text-center text-slate-600 dark:text-slate-300 leading-snug max-w-xs">
                        Наведите камеру телефона на QR-код и откройте предложенную ссылку — весь прогресс перенесётся автоматически.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(qrUrl);
                          setCopiedTransferCode(true);
                          setErrorMessage(null);
                          setInfoMessage(
                            'Короткая ссылка переноса скопирована! Откройте её на другом устройстве.'
                          );
                          window.setTimeout(() => setCopiedTransferCode(false), 2500);
                        } catch {
                          setTransferCodeInput(qrUrl);
                        }
                      }}
                      className="w-full py-1.5 px-3 rounded-lg font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>
                        {copiedTransferCode
                          ? 'Ссылка скопирована ✓'
                          : 'Скопировать ссылку переноса'}
                      </span>
                    </button>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={transferCodeInput}
                        onChange={(e) => setTransferCodeInput(e.target.value)}
                        placeholder="Или вставьте ссылку / код сюда..."
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMessage(null);
                          setInfoMessage(null);
                          if (!transferCodeInput.trim()) {
                            setErrorMessage('Вставьте ссылку или код переноса.');
                            return;
                          }
                          const ok = onImportTransferCode(transferCodeInput);
                          if (ok) {
                            setTransferCodeInput('');
                            setInfoMessage(
                              'Прогресс с другого устройства успешно объединён!'
                            );
                          } else {
                            setErrorMessage(
                              'Не удалось распознать ссылку или код переноса.'
                            );
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg font-semibold bg-blue-600 hover:bg-blue-700 text-white shrink-0 cursor-pointer"
                      >
                        Загрузить
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {errorMessage && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200">
                {errorMessage}
              </div>
            )}

            {infoMessage && (
              <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-800 dark:text-blue-200">
                {infoMessage}
              </div>
            )}

            {isUserAdmin(currentUser) && onOpenAdminUsers && (
              <div className="p-3.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/80 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    Доступ администратора
                  </div>
                  <div>Просмотр и выгрузка всех аккаунтов (CSV / JSON)</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAdminUsers();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 shrink-0 cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>База аккаунтов</span>
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              {currentUser.emailVerified && isCloudSessionActive && (
                <button
                  type="button"
                  disabled={loading || syncStatus === 'syncing'}
                  onClick={handleManualSync}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      syncStatus === 'syncing' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>Синхронизировать сейчас</span>
                </button>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors ml-auto cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Выйти из аккаунта</span>
              </button>
            </div>
          </div>
        ) : (
          /* IF USER IS NOT SIGNED IN: Registration / Login Form */
          <div className="space-y-4">
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Войдите или зарегистрируйтесь по электронной почте, чтобы ваш прогресс
              по всем 651 вопросу (Тест 2 и Тест 3) автоматически синхронизировался между
              всеми вашими устройствами.
            </p>

            {/* Mode Switch Tabs */}
            <div className="grid grid-cols-2 rounded-xl border border-slate-200 dark:border-slate-800 p-1 bg-slate-50 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMessage(null);
                  setInfoMessage(null);
                  setPopupErrorHint(false);
                  setNetworkErrorHint(false);
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Вход по почте
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMessage(null);
                  setInfoMessage(null);
                  setPopupErrorHint(false);
                  setNetworkErrorHint(false);
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Регистрация по почте
              </button>
            </div>

            {/* Email & Password Form */}
            <form onSubmit={handleEmailAuth} className="space-y-3">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ваше имя или никнейм
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      maxLength={100}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Например: Алексей"
                      className="w-full pl-9 pr-3.5 py-2 rounded-lg text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Электронная почта (E-mail)
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="student@example.com"
                    className="w-full pl-9 pr-3.5 py-2 rounded-lg text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Пароль
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setErrorMessage(null);
                          setInfoMessage(null);
                        }}
                        className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Забыли пароль?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Не менее 6 символов"
                      className="w-full pl-9 pr-3.5 py-2 rounded-lg text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}

              {errorMessage && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 leading-relaxed font-medium">
                  {errorMessage}
                </div>
              )}

              {/* Actionable guidance if network connection to Google Auth failed */}
              {networkErrorHint && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-950 dark:text-amber-200 space-y-2.5">
                  <div className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>Сервер Google временно недоступен — как решить:</span>
                  </div>
                  <p className="leading-relaxed text-[11px] sm:text-xs text-slate-700 dark:text-slate-300">
                    Серверы аутентификации Google (<code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[10px]">googleapis.com</code>) иногда блокируются или замедляются операторами связи в РФ, либо сбоит текущее VPN-соединение.
                  </p>
                  <ul className="list-disc list-inside space-y-1.5 text-[11px] sm:text-xs text-slate-700 dark:text-slate-300">
                    <li>
                      <strong>Если включён VPN</strong> (значок 🔑 в строке состояния): временно отключите его или переключите локацию/сервер.
                    </li>
                    <li>
                      <strong>Если VPN выключен</strong>: наоборот, попробуйте включить надёжный VPN, если мобильный оператор блокирует доступ к Google.
                    </li>
                    <li>
                      Переключитесь с мобильной сети на <strong>Wi-Fi</strong> (или наоборот).
                    </li>
                    <li>
                      <strong>💡 Вы можете готовиться без аккаунта:</strong> Закройте это окно крестиком — все 651 вопрос (Тест 2 и Тест 3), режим теста, статистика и ошибки уже сохраняются прямо в памяти вашего телефона!
                    </li>
                  </ul>
                </div>
              )}

              {infoMessage && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed">
                  {infoMessage}
                </div>
              )}

              {/* Step-by-step assistant if Email/Password needs to be toggled on in Firebase Console */}
              {needsProviderEnableHelp && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Как включить вход по Email и паролю в Firebase (за 15 сек):</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                    <li>
                      Откройте раздел провайдеров вашего проекта Firebase по ссылке ниже.
                    </li>
                    <li>
                      Нажмите <strong>«Add new provider»</strong> (или выберите{' '}
                      <strong>Email/Password</strong>).
                    </li>
                    <li>
                      Переключите тумблер <strong>Enable</strong> и нажмите{' '}
                      <strong>Save</strong>.
                    </li>
                  </ol>
                  <a
                    href={consoleAuthUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors"
                  >
                    <span>Открыть настройки Authentication в Firebase</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
              >
                {loading
                  ? 'Подождите...'
                  : mode === 'register'
                  ? 'Зарегистрироваться по почте'
                  : mode === 'reset'
                  ? 'Отправить ссылку для сброса пароля'
                  : 'Войти в аккаунт'}
              </button>
            </form>

            {/* Divider */}
            <div className="relative flex py-1 items-center">
              <div className="grow border-t border-slate-200 dark:border-slate-800" />
              <span className="shrink-0 mx-3 text-xs text-slate-400">
                или быстрый вход по почте Google
              </span>
              <div className="grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            {/* One-Click Google Sign-In */}
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-2xs"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>{loading ? 'Подключение к Google...' : 'Войти через аккаунт Google (1 клик)'}</span>
            </button>

            {/* Popup Issue Explanation & Quick Recovery Card */}
            {popupErrorHint ? (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2.5">
                <div className="font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>Почему окно Google закрылось?</span>
                </div>
                <p className="leading-relaxed text-[11px] sm:text-xs text-slate-700 dark:text-slate-300">
                  Встроенный браузер (Telegram / Safari на iPad и iPhone) закрывает всплывающие окна, либо вы зашли по адресу <code className="font-mono">networkstest.tech</code> без <code className="font-mono">www.</code>
                </p>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleGoogleRedirectSignIn}
                    className="w-full py-2 px-3 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer text-center flex items-center justify-center gap-1.5"
                  >
                    <span>Войти через Google в текущем окне (без всплывающих окон)</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setErrorMessage(null);
                      setPopupErrorHint(false);
                    }}
                    className="w-full py-2 px-3 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer text-center flex items-center justify-center gap-1.5"
                  >
                    <span>Зарегистрироваться по почте и паролю (работает везде)</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center leading-tight">
                💡 Если вы открыли сайт внутри Telegram или Safari блокирует окно — используйте вход по почте выше.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
