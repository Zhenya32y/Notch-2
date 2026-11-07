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
} from 'lucide-react';
import {
  auth,
  googleProvider,
  FIREBASE_PROJECT_ID,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  sanitizeDisplayName,
  isUserAdmin,
  User,
} from '../lib/firebase';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  lastSyncedAt: number | null;
  onForceSync: () => Promise<void>;
  onUserUpdated: () => void;
  onOpenAdminUsers?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  syncStatus,
  lastSyncedAt,
  onForceSync,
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

  if (!isOpen) return null;

  const translateAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code: unknown }).code)
        : '';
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
      return 'Окно авторизации было закрыто до завершения входа.';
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
        const cred = await createUserWithEmailAndPassword(
          auth,
          trimmedEmail,
          password
        );
        const cleanName = sanitizeDisplayName(displayName, trimmedEmail);
        await updateProfile(cred.user, { displayName: cleanName });
        await sendEmailVerification(cred.user);
        onUserUpdated();
        setInfoMessage(
          `Аккаунт создан! Мы отправили ссылку для подтверждения на ${trimmedEmail}. Подтвердите почту, чтобы включить облачную запись прогресса.`
        );
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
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
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onUserUpdated();
      onClose();
    } catch (err) {
      setErrorMessage(translateAuthError(err));
    } finally {
      setLoading(false);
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
      onUserUpdated();
      if (auth.currentUser.emailVerified) {
        await onForceSync();
        setInfoMessage('Почта подтверждена! Ваш прогресс синхронизирован с облаком.');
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
      await signOut(auth);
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
            ) : (
              <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 rounded-xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs sm:text-sm">
                  <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Облачная синхронизация активна
                  </span>
                  <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                    {syncStatus === 'syncing'
                      ? 'Сохранение...'
                      : syncStatus === 'synced'
                      ? 'Синхронизировано ✓'
                      : 'Готово'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Все ваши решённые билеты, изученные разделы, избранные вопросы и
                  ошибки автоматически сохраняются в облаке и доступны при входе с
                  телефона, планшета или компьютера.
                </p>
                {lastSyncedAt && (
                  <p className="text-[11px] font-mono text-slate-500">
                    Последнее обновление:{' '}
                    {new Date(lastSyncedAt).toLocaleTimeString('ru-RU')}
                  </p>
                )}
              </div>
            )}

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
              {currentUser.emailVerified && (
                <button
                  type="button"
                  disabled={loading || syncStatus === 'syncing'}
                  onClick={onForceSync}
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
              по всем 417 вопросам и 21 билету автоматически синхронизировался между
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
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                  {errorMessage}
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
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/80 transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
            >
              <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>Продолжить через почту Google (1 клик)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
