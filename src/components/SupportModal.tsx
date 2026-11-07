import React, { useState, useEffect } from 'react';
import {
  X,
  MessageSquare,
  Send,
  CheckCircle2,
  Clock,
  AlertCircle,
  Mail,
  User as UserIcon,
  HelpCircle,
  Wrench,
  Sparkles,
  Reply,
} from 'lucide-react';
import {
  User,
  ADMIN_EMAIL,
  isUserAdmin,
  SupportTicketCategory,
  SupportTicketRecord,
  createSupportTicket,
  subscribeToSupportTickets,
  replyToSupportTicketAsAdmin,
} from '../lib/firebase';

interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  initialQuestionRef?: string;
  onOpenAuthModal?: () => void;
}

const CATEGORY_LABELS: Record<
  SupportTicketCategory,
  { label: string; desc: string }
> = {
  question_issue: {
    label: 'Вопрос / неточность в тесте',
    desc: 'Опечатка в условии, формуле, рисунке или комментарии',
  },
  technical: {
    label: 'Техническая проблема',
    desc: 'Проблема со входом, синхронизацией или отображением',
  },
  suggestion: {
    label: 'Предложение / идея',
    desc: 'Пожелание по новым функциям или материалам для Теста 3',
  },
};

export const SupportModal: React.FC<SupportModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  initialQuestionRef = '',
  onOpenAuthModal,
}) => {
  const isAdmin = isUserAdmin(currentUser);
  const [activeTab, setActiveTab] = useState<'new' | 'list'>('new');

  // Form state
  const [category, setCategory] =
    useState<SupportTicketCategory>('question_issue');
  const [questionRef, setQuestionRef] = useState<string>(initialQuestionRef);
  const [displayName, setDisplayName] = useState<string>('');
  const [contactInfo, setContactInfo] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitSuccess, setSubmitSuccess] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Tickets list state
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replySavingId, setReplySavingId] = useState<string | null>(null);

  // Pre-fill user details and initialQuestionRef when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSubmitSuccess(false);
    setErrorMsg(null);
    if (initialQuestionRef) {
      setQuestionRef(initialQuestionRef);
      setCategory('question_issue');
      setActiveTab('new');
    }
    if (currentUser) {
      setDisplayName(
        currentUser.displayName || currentUser.email?.split('@')[0] || ''
      );
      setContactInfo((prev) => prev || currentUser.email || '');
    }
  }, [isOpen, initialQuestionRef, currentUser]);

  // Subscribe to support tickets
  useEffect(() => {
    if (!isOpen) return;
    const unsub = subscribeToSupportTickets(currentUser, (list) => {
      setTickets(list);
    });
    return () => unsub();
  }, [isOpen, currentUser]);

  if (!isOpen) return null;

  const openTicketsCount = tickets.filter((t) => t.status === 'open').length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedMsg = message.trim();
    const trimmedContact = (contactInfo.trim() || currentUser?.email || '').trim();

    if (!trimmedMsg) {
      setErrorMsg('Пожалуйста, опишите ваш вопрос или сообщение.');
      return;
    }
    if (!trimmedContact) {
      setErrorMsg(
        'Укажите ваш Email или Telegram, чтобы мы могли прислать вам ответ.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await createSupportTicket({
        user: currentUser,
        displayName: displayName.trim() || undefined,
        contactInfo: trimmedContact,
        category,
        questionRef: questionRef.trim(),
        message: trimmedMsg,
      });
      setMessage('');
      setSubmitSuccess(true);
    } catch {
      setErrorMsg(
        'Не удалось отправить обращение в облако, но оно сохранено локально.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminSendReply = async (
    ticket: SupportTicketRecord,
    nextStatus: 'resolved' | 'open' = 'resolved'
  ) => {
    const replyText =
      replyDrafts[ticket.ticketId] !== undefined
        ? replyDrafts[ticket.ticketId]
        : ticket.adminReply;

    setReplySavingId(ticket.ticketId);
    try {
      await replyToSupportTicketAsAdmin(
        ticket.ticketId,
        replyText,
        nextStatus
      );
      // Update local state immediately for snappy UI
      setTickets((prev) =>
        prev.map((item) =>
          item.ticketId === ticket.ticketId
            ? {
                ...item,
                adminReply: replyText.trim(),
                status: nextStatus,
                updatedAtMs: Date.now(),
              }
            : item
        )
      );
    } finally {
      setReplySavingId(null);
    }
  };

  const mailtoSubject = encodeURIComponent(
    `[Тренажер ЭЭСиС] ${CATEGORY_LABELS[category].label}${
      questionRef ? ` (Вопрос ${questionRef})` : ''
    }`
  );
  const mailtoBody = encodeURIComponent(
    `${message || 'Здравствуйте! Хочу задать вопрос по тренажёру:'}\n\n---\nКонтакт для связи: ${
      contactInfo || currentUser?.email || ''
    }`
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-900/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Окно поддержки и обратной связи
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Сообщите об ошибке в вопросе, задайте технический вопрос или предложите идею
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs inside Support Modal */}
        <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setActiveTab('new');
                setSubmitSuccess(false);
              }}
              className={`pb-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'new'
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Написать сообщение
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className={`pb-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'list'
                  ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>
                {isAdmin
                  ? `Все обращения пользователей (${tickets.length})`
                  : `Мои обращения (${tickets.length})`}
              </span>
              {isAdmin && openTicketsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold bg-amber-500 text-white">
                  +{openTicketsCount}
                </span>
              )}
            </button>
          </div>

          <a
            href={`mailto:${ADMIN_EMAIL}?subject=${mailtoSubject}&body=${mailtoBody}`}
            className="hidden sm:inline-flex items-center gap-1.5 pb-2.5 text-xs text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            title="Открыть почтовый клиент для прямой отправки письма"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>{ADMIN_EMAIL}</span>
          </a>
        </div>

        {/* Body Content */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {activeTab === 'new' ? (
            submitSuccess ? (
              <div className="py-8 px-4 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    Ваше обращение отправлено!
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Администратор тренажёра рассмотрит ваше сообщение. Вы можете
                    отслеживать статус и ответ прямо во вкладке{' '}
                    <strong>«Мои обращения»</strong>.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitSuccess(false);
                      setActiveTab('list');
                    }}
                    className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                  >
                    Перейти к моим обращениям
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubmitSuccess(false)}
                    className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                  >
                    Отправить ещё одно
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Cloud status notice for unauthenticated users */}
                {(!currentUser || !currentUser.emailVerified) && (
                  <div className="p-3.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="text-amber-900 dark:text-amber-200 leading-relaxed">
                      <strong>Совет:</strong> Войдите в подтверждённый аккаунт, чтобы
                      ваше обращение мгновенно попало в облачную базу поддержки и вы
                      получили ответ прямо на сайте.
                    </div>
                    {onOpenAuthModal && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAuthModal();
                        }}
                        className="px-3 py-1.5 rounded-lg font-semibold bg-amber-600 hover:bg-amber-700 text-white shrink-0 self-start sm:self-center cursor-pointer"
                      >
                        Войти в аккаунт
                      </button>
                    )}
                  </div>
                )}

                {/* Category Selection */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Тема обращения
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        ['question_issue', HelpCircle],
                        ['technical', Wrench],
                        ['suggestion', Sparkles],
                      ] as const
                    ).map(([catKey, Icon]) => {
                      const active = category === catKey;
                      const info = CATEGORY_LABELS[catKey];
                      return (
                        <button
                          key={catKey}
                          type="button"
                          onClick={() => setCategory(catKey)}
                          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2 font-semibold text-xs text-slate-900 dark:text-slate-100">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                active
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-slate-400'
                              }`}
                            />
                            <span>{info.label}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                            {info.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Contact Info + Question Number */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Ваш Email или Telegram для обратной связи *
                    </label>
                    <input
                      type="text"
                      value={contactInfo}
                      onChange={(e) => setContactInfo(e.target.value)}
                      placeholder="например: student@mail.ru или @username"
                      maxLength={200}
                      required
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Номер вопроса (если есть)
                    </label>
                    <input
                      type="text"
                      value={questionRef}
                      onChange={(e) => setQuestionRef(e.target.value)}
                      placeholder="напр. 4.6 или 14.12"
                      maxLength={30}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs sm:text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                {/* Message Textarea */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Текст сообщения *
                    </label>
                    <span className="text-[11px] font-mono text-slate-400">
                      {message.length}/1500
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Подробно опишите ваш вопрос, найденную неточность в тесте или предложение..."
                    maxLength={1500}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500 resize-y"
                  />
                </div>

                {errorMsg && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* Submit Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <a
                    href={`mailto:${ADMIN_EMAIL}?subject=${mailtoSubject}&body=${mailtoBody}`}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>Написать напрямую на {ADMIN_EMAIL}</span>
                  </a>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {submitting ? 'Отправка...' : 'Отправить в поддержку'}
                    </span>
                  </button>
                </div>
              </form>
            )
          ) : (
            /* TAB 2: LIST OF TICKETS (USER'S OWN OR ALL FOR ADMIN) */
            <div className="space-y-3">
              {tickets.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <MessageSquare className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Обращений пока нет
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                    Когда вы отправите вопрос или замечание через форму поддержки, оно
                    отобразится здесь вместе со статусом и ответом администратора.
                  </p>
                </div>
              ) : (
                tickets.map((t) => {
                  const catInfo =
                    CATEGORY_LABELS[t.category] ||
                    CATEGORY_LABELS.question_issue;
                  const draftReply =
                    replyDrafts[t.ticketId] !== undefined
                      ? replyDrafts[t.ticketId]
                      : t.adminReply;

                  return (
                    <div
                      key={t.ticketId}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              t.status === 'resolved'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20'
                            }`}
                          >
                            {t.status === 'resolved' ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Отвечено</span>
                              </>
                            ) : (
                              <>
                                <Clock className="w-3 h-3" />
                                <span>В обработке</span>
                              </>
                            )}
                          </span>

                          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {catInfo.label}
                          </span>

                          {t.questionRef && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-blue-600/10 text-blue-600 dark:text-blue-400">
                              Вопрос {t.questionRef}
                            </span>
                          )}
                        </div>

                        <span className="text-[11px] font-mono text-slate-400">
                          {new Date(t.createdAtMs).toLocaleString('ru-RU', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      {/* Sender meta */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <UserIcon className="w-3.5 h-3.5" />
                          <strong className="text-slate-700 dark:text-slate-300">
                            {t.displayName}
                          </strong>
                        </span>
                        <span>Контакт: {t.contactInfo}</span>
                      </div>

                      {/* Message body */}
                      <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {t.message}
                      </div>

                      {/* Existing Admin Reply (for regular user or admin) */}
                      {t.adminReply && !isAdmin && (
                        <div className="p-3 rounded-lg bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/80 space-y-1">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                            <Reply className="w-3.5 h-3.5" />
                            <span>Ответ администратора:</span>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                            {t.adminReply}
                          </p>
                        </div>
                      )}

                      {/* Admin inline reply box */}
                      {isAdmin && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                          <label className="block text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                            Ответ администратора пользователю ({t.contactInfo}):
                          </label>
                          <textarea
                            rows={2}
                            value={draftReply}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [t.ticketId]: e.target.value,
                              }))
                            }
                            placeholder="Напишите ответ студенту (он увидит его в своих обращениях)..."
                            maxLength={1500}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
                          />
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {t.status === 'resolved' && (
                              <button
                                type="button"
                                disabled={replySavingId === t.ticketId}
                                onClick={() =>
                                  handleAdminSendReply(t, 'open')
                                }
                                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:opacity-90 cursor-pointer"
                              >
                                Вернуть в «Открытые»
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={replySavingId === t.ticketId}
                              onClick={() =>
                                handleAdminSendReply(t, 'resolved')
                              }
                              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                            >
                              {replySavingId === t.ticketId
                                ? 'Сохранение...'
                                : 'Сохранить ответ и закрыть вопрос'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
