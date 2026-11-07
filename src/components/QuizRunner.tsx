import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Check,
  X,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Clock,
  AlertTriangle,
  BookOpen,
  Lightbulb,
  ZoomIn,
  ArrowUp,
  ArrowDown,
  Sparkles,
  CheckCircle2,
  XCircle,
  HelpCircle,
} from 'lucide-react';
import { QuestionItem, UserQuestionProgress } from '../types/quiz';
import {
  analyzeMistake,
  checkAnswerCorrectness,
  getPenaltyQuestions,
} from '../data/questions';
import { SECTIONS } from '../data/sections';

export type QuizSessionMode =
  | 'ticket_train'
  | 'ticket_exam'
  | 'section'
  | 'mistakes'
  | 'bookmarks'
  | 'marathon';

export interface QuizSessionConfig {
  mode: QuizSessionMode;
  title: string;
  subtitle: string;
  initialQuestions: QuestionItem[];
  ticketId?: number;
  sectionId?: number;
  shuffleOptions?: boolean;
  initialIndex?: number;
  timeLimitSec?: number;
}

interface QuestionAnswerState {
  submitted: boolean;
  selectedIds: string[];
  isCorrect: boolean;
  isPenaltyQuestion?: boolean;
}

interface QuizRunnerProps {
  session: QuizSessionConfig;
  progressMap: Record<string, UserQuestionProgress>;
  onRecordAnswer: (questionId: string, isCorrect: boolean) => void;
  onToggleBookmark: (questionId: string) => void;
  onFinishTicket?: (result: {
    ticketId: number;
    passed: boolean;
    score: number;
    totalQuestions: number;
    mistakesCount: number;
    timeSpentSec: number;
  }) => void;
  onExit: () => void;
  onRestartSession: (newQuestions?: QuestionItem[], newMode?: QuizSessionMode) => void;
}

export const QuizRunner: React.FC<QuizRunnerProps> = ({
  session,
  progressMap,
  onRecordAnswer,
  onToggleBookmark,
  onFinishTicket,
  onExit,
  onRestartSession,
}) => {
  const [questions, setQuestions] = useState<QuestionItem[]>(session.initialQuestions);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [answersMap, setAnswersMap] = useState<Record<string, QuestionAnswerState>>({});
  const [draftSelection, setDraftSelection] = useState<string[]>([]);
  const [instantSingleSubmit, setInstantSingleSubmit] = useState<boolean>(true);
  const [shuffleOptions, setShuffleOptions] = useState<boolean>(
    Boolean(session.shuffleOptions)
  );
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Date.now());
  const [showExplanationInExam, setShowExplanationInExam] = useState<boolean>(true);
  const [zoomedFigure, setZoomedFigure] = useState<{
    src: string;
    caption?: string;
  } | null>(null);

  // Exam / Timed session timer & state
  const isExamMode = session.mode === 'ticket_exam';
  const hasTimeLimit =
    isExamMode || Boolean(session.timeLimitSec && session.timeLimitSec > 0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [examCompleted, setExamCompleted] = useState<boolean>(false);
  const [examFailedReason, setExamFailedReason] = useState<string | null>(null);
  const [penaltyAddedCount, setPenaltyAddedCount] = useState<number>(0);

  const baseCount = session.initialQuestions.length;
  const maxExamTimeSec =
    session.timeLimitSec && session.timeLimitSec > 0
      ? session.timeLimitSec
      : Math.max(20, baseCount) * 60;

  // Reset state when session changes
  useEffect(() => {
    setQuestions(session.initialQuestions);
    setCurrentIndex(session.initialIndex ?? 0);
    setAnswersMap({});
    setDraftSelection([]);
    setElapsedSec(0);
    setExamCompleted(false);
    setExamFailedReason(null);
    setPenaltyAddedCount(0);
    if (session.shuffleOptions !== undefined) {
      setShuffleOptions(session.shuffleOptions);
    }
    setShuffleSeed(Date.now());
  }, [session]);

  const currentQuestion = questions[currentIndex];
  const currentAnswerState = currentQuestion ? answersMap[currentQuestion.id] : undefined;

  // Compute displayed options (shuffled for single/multiple when shuffleOptions is enabled)
  const displayedOptions = useMemo(() => {
    if (!currentQuestion) return [];
    if (!shuffleOptions || currentQuestion.type === 'order') {
      return currentQuestion.options;
    }
    const copy = [...currentQuestion.options];
    // Deterministic seeded shuffle per question & session so options don't jump while clicking
    let hash = shuffleSeed;
    for (let i = 0; i < currentQuestion.id.length; i++) {
      hash = (hash * 31 + currentQuestion.id.charCodeAt(i)) >>> 0;
    }
    for (let i = copy.length - 1; i > 0; i--) {
      hash = (hash * 1664525 + 1013904223) >>> 0;
      const j = hash % (i + 1);
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }, [currentQuestion, shuffleOptions, shuffleSeed]);

  // Sync draft selection when switching questions
  useEffect(() => {
    if (!currentQuestion) return;
    const saved = answersMap[currentQuestion.id];
    if (saved) {
      setDraftSelection(saved.selectedIds);
    } else {
      setDraftSelection([]);
    }
  }, [currentIndex, currentQuestion, answersMap]);

  // Timer tick
  useEffect(() => {
    if (examCompleted) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (hasTimeLimit && next >= maxExamTimeSec && !examCompleted) {
          setExamCompleted(true);
          setExamFailedReason(
            `Истекло время тренировки (${Math.round(maxExamTimeSec / 60)} минут).`
          );
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasTimeLimit, examCompleted, maxExamTimeSec]);

  // Statistics
  const stats = useMemo(() => {
    let answered = 0;
    let correct = 0;
    let mistakes = 0;
    let penaltyMistakes = 0;

    questions.forEach((q, idx) => {
      const st = answersMap[q.id];
      if (st?.submitted) {
        answered++;
        if (st.isCorrect) {
          correct++;
        } else {
          mistakes++;
          if (idx >= baseCount || st.isPenaltyQuestion) {
            penaltyMistakes++;
          }
        }
      }
    });

    return {
      total: questions.length,
      answered,
      correct,
      mistakes,
      penaltyMistakes,
      unanswered: questions.length - answered,
    };
  }, [questions, answersMap]);

  // Submit handler
  const submitCurrentAnswer = useCallback(
    (selectionToSubmit: string[]) => {
      if (!currentQuestion || currentAnswerState?.submitted || examCompleted) return;
      if (selectionToSubmit.length === 0) return;
      if (
        currentQuestion.type === 'order' &&
        selectionToSubmit.length < currentQuestion.options.length
      ) {
        return;
      }

      const isCorrect = checkAnswerCorrectness(currentQuestion, selectionToSubmit);
      const isPenalty = currentIndex >= baseCount;

      const newAnswerState: QuestionAnswerState = {
        submitted: true,
        selectedIds: selectionToSubmit,
        isCorrect,
        isPenaltyQuestion: isPenalty,
      };

      const updatedAnswers = {
        ...answersMap,
        [currentQuestion.id]: newAnswerState,
      };

      setAnswersMap(updatedAnswers);
      onRecordAnswer(currentQuestion.id, isCorrect);

      let updatedQuestionsList = questions;

      // Exam Rules:
      // 1 or 2 mistakes in main 20 questions -> +5 penalty questions per mistake (max +10)
      // 3rd mistake in main questions OR any mistake in penalty block -> Immediate fail
      if (isExamMode) {
        const newMistakesCount = Object.values(updatedAnswers).filter(
          (a) => a.submitted && !a.isCorrect
        ).length;

        if (!isCorrect) {
          if (isPenalty) {
            setExamCompleted(true);
            setExamFailedReason(
              'Допущена ошибка в дополнительном блоке вопросов (в дополнительных вопросах ошибки не допускаются).'
            );
            if (session.ticketId && onFinishTicket) {
              onFinishTicket({
                ticketId: session.ticketId,
                passed: false,
                score: Object.values(updatedAnswers).filter((a) => a.isCorrect).length,
                totalQuestions: updatedQuestionsList.length,
                mistakesCount: newMistakesCount,
                timeSpentSec: elapsedSec,
              });
            }
            return;
          } else if (newMistakesCount >= 3) {
            setExamCompleted(true);
            setExamFailedReason(
              'Допущено 3 ошибки в основном блоке теста (максимально допустимо 2 ошибки с назначением доп. вопросов).'
            );
            if (session.ticketId && onFinishTicket) {
              onFinishTicket({
                ticketId: session.ticketId,
                passed: false,
                score: Object.values(updatedAnswers).filter((a) => a.isCorrect).length,
                totalQuestions: updatedQuestionsList.length,
                mistakesCount: newMistakesCount,
                timeSpentSec: elapsedSec,
              });
            }
            return;
          } else {
            // Add 5 penalty questions from the same thematic section
            const existingIds = new Set(questions.map((q) => q.id));
            const penaltyQs = getPenaltyQuestions(
              currentQuestion.sectionId,
              existingIds,
              5
            );
            if (penaltyQs.length > 0) {
              updatedQuestionsList = [...questions, ...penaltyQs];
              setQuestions(updatedQuestionsList);
              setPenaltyAddedCount((prev) => prev + penaltyQs.length);
            }
          }
        }
      }

      // Check if all questions are now answered
      const allAnswered = updatedQuestionsList.every(
        (q) => updatedAnswers[q.id]?.submitted
      );

      if (allAnswered) {
        setExamCompleted(true);
        const totalMistakes = Object.values(updatedAnswers).filter(
          (a) => a.submitted && !a.isCorrect
        ).length;
        const totalCorrect = Object.values(updatedAnswers).filter(
          (a) => a.submitted && a.isCorrect
        ).length;
        const passed = isExamMode ? totalMistakes <= 2 : totalMistakes === 0;

        if (session.ticketId && onFinishTicket) {
          onFinishTicket({
            ticketId: session.ticketId,
            passed,
            score: totalCorrect,
            totalQuestions: updatedQuestionsList.length,
            mistakesCount: totalMistakes,
            timeSpentSec: elapsedSec,
          });
        }
      }
    },
    [
      currentQuestion,
      currentAnswerState,
      examCompleted,
      currentIndex,
      answersMap,
      onRecordAnswer,
      questions,
      isExamMode,
      session.ticketId,
      onFinishTicket,
      elapsedSec,
    ]
  );

  // Option click handler
  const handleSelectOption = useCallback(
    (optionId: string) => {
      if (!currentQuestion || currentAnswerState?.submitted) return;

      if (currentQuestion.type === 'single') {
        setDraftSelection([optionId]);
        if (instantSingleSubmit) {
          submitCurrentAnswer([optionId]);
        }
      } else if (currentQuestion.type === 'multiple') {
        setDraftSelection((prev) =>
          prev.includes(optionId)
            ? prev.filter((id) => id !== optionId)
            : [...prev, optionId]
        );
      } else if (currentQuestion.type === 'order') {
        setDraftSelection((prev) =>
          prev.includes(optionId)
            ? prev.filter((id) => id !== optionId)
            : [...prev, optionId]
        );
      }
    },
    [currentQuestion, currentAnswerState, instantSingleSubmit, submitCurrentAnswer]
  );

  // Move item in order question
  const handleMoveOrderItem = (index: number, direction: -1 | 1) => {
    if (currentAnswerState?.submitted) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= draftSelection.length) return;
    const copy = [...draftSelection];
    const temp = copy[index];
    copy[index] = copy[targetIndex];
    copy[targetIndex] = temp;
    setDraftSelection(copy);
  };

  // Navigate to next unanswered or next index
  const goToNextQuestion = useCallback(() => {
    // First look for next unanswered after currentIndex
    for (let i = currentIndex + 1; i < questions.length; i++) {
      if (!answersMap[questions[i].id]?.submitted) {
        setCurrentIndex(i);
        return;
      }
    }
    // Then look from beginning
    for (let i = 0; i < currentIndex; i++) {
      if (!answersMap[questions[i].id]?.submitted) {
        setCurrentIndex(i);
        return;
      }
    }
    // Otherwise just go to next sequential
    if (currentIndex < questions.length - 1) {
      setCurrentIndex(currentIndex + 1);
    }
  }, [currentIndex, questions, answersMap]);

  // Keyboard shortcuts (1-9 for options, Enter/Space to submit/advance, Arrows to navigate)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (zoomedFigure) {
        if (e.key === 'Escape') setZoomedFigure(null);
        return;
      }
      if (!currentQuestion) return;

      // Number keys 1..9 -> select option
      if (/^[1-9]$/.test(e.key) && !currentAnswerState?.submitted) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx < displayedOptions.length) {
          e.preventDefault();
          handleSelectOption(displayedOptions[idx].id);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!currentAnswerState?.submitted) {
          if (draftSelection.length > 0) {
            submitCurrentAnswer(draftSelection);
          }
        } else {
          goToNextQuestion();
        }
      } else if (e.key === 'ArrowRight') {
        if (currentIndex < questions.length - 1) {
          setCurrentIndex((prev) => prev + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        if (currentIndex > 0) {
          setCurrentIndex((prev) => prev - 1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentQuestion,
    displayedOptions,
    currentAnswerState,
    draftSelection,
    zoomedFigure,
    currentIndex,
    questions.length,
    handleSelectOption,
    submitCurrentAnswer,
    goToNextQuestion,
  ]);

  if (!currentQuestion) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4 text-center">
        <p className="text-slate-600 dark:text-slate-400 mb-4">
          В выбранном режиме нет доступных вопросов.
        </p>
        <button
          onClick={onExit}
          className="px-4 py-2 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 transition-colors cursor-pointer"
        >
          Вернуться к списку
        </button>
      </div>
    );
  }

  const sectionInfo = SECTIONS.find((s) => s.id === currentQuestion.sectionId);
  const isBookmarked = Boolean(progressMap[currentQuestion.id]?.bookmarked);
  const questionProgress = progressMap[currentQuestion.id];

  const diagnosticReport = useMemo(() => {
    if (!currentAnswerState?.submitted) return null;
    return analyzeMistake(currentQuestion, currentAnswerState.selectedIds);
  }, [currentQuestion, currentAnswerState]);

  const formatTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const remainingExamSec = Math.max(0, maxExamTimeSec - elapsedSec);

  const mistakeQuestionsInSession = questions.filter(
    (q) => answersMap[q.id]?.submitted && !answersMap[q.id]?.isCorrect
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top Session Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>К списку</span>
          </button>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
              {session.title}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {session.subtitle}
              {penaltyAddedCount > 0 && (
                <span className="text-amber-600 dark:text-amber-400 font-medium">
                  {' '}
                  · Назначено +{penaltyAddedCount} доп. вопросов за ошибку
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Right Controls: Timer, Instant-click toggle, Shuffle options toggle, Restart */}
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={shuffleOptions}
              onChange={(e) => {
                setShuffleOptions(e.target.checked);
                setShuffleSeed(Date.now());
              }}
              className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
            />
            <span>Перемешать варианты</span>
          </label>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={instantSingleSubmit}
              onChange={(e) => setInstantSingleSubmit(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
            />
            <span>Ответ в 1 клик</span>
          </label>

          {isExamMode && (
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={showExplanationInExam}
                onChange={(e) => setShowExplanationInExam(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
              />
              <span>Разбор сразу</span>
            </label>
          )}

          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border ${
              hasTimeLimit && remainingExamSec < 180
                ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 font-semibold'
                : hasTimeLimit
                ? 'border-blue-200 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold'
                : 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
            }`}
            title={
              hasTimeLimit
                ? `Обратный отсчёт времени (${Math.round(maxExamTimeSec / 60)} мин)`
                : 'Затраченное время'
            }
          >
            <Clock className="w-3.5 h-3.5" />
            <span>
              {hasTimeLimit
                ? `Осталось: ${formatTime(remainingExamSec)}`
                : formatTime(elapsedSec)}
            </span>
          </div>

          <button
            onClick={() => onRestartSession()}
            title="Начать заново"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Сбросить</span>
          </button>
        </div>
      </div>

      {/* Question Number Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
          <span>
            Шкала вопросов ({stats.answered} из {stats.total} · верно:{' '}
            <strong className="text-emerald-600 dark:text-emerald-400 tabular-nums">
              {stats.correct}
            </strong>{' '}
            · ошибок:{' '}
            <strong className="text-rose-600 dark:text-rose-400 tabular-nums">
              {stats.mistakes}
            </strong>
            )
          </span>
          <span className="hidden sm:inline text-slate-400 dark:text-slate-500">
            Клавиши: 1–9 выбор · Enter далее · ←/→ переключение
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
          {questions.map((q, idx) => {
            const st = answersMap[q.id];
            const isCurrent = idx === currentIndex;
            const isPenaltySlot =
              idx >= baseCount &&
              (session.mode === 'ticket_exam' || session.mode === 'ticket_train');

            let btnClasses =
              'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500';
            let statusSymbol = '';

            if (st?.submitted) {
              if (st.isCorrect) {
                btnClasses =
                  'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-600 dark:border-emerald-500 font-semibold';
                statusSymbol = '✓';
              } else {
                btnClasses =
                  'bg-rose-600 text-white border-rose-600 dark:bg-rose-600 dark:border-rose-500 font-semibold';
                statusSymbol = '✕';
              }
            } else if (isPenaltySlot) {
              btnClasses =
                'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800';
            }

            if (isCurrent) {
              btnClasses +=
                ' ring-2 ring-blue-600 dark:ring-blue-400 ring-offset-1 dark:ring-offset-slate-900';
            }

            return (
              <button
                key={`${q.id}-${idx}`}
                onClick={() => setCurrentIndex(idx)}
                title={`Вопрос ${idx + 1} (№ ${q.id})`}
                className={`min-w-[2.25rem] h-8 px-1.5 rounded-md border text-xs font-mono tabular-nums inline-flex items-center justify-center gap-0.5 transition-all cursor-pointer ${btnClasses}`}
              >
                <span>{isPenaltySlot ? `+${idx - baseCount + 1}` : idx + 1}</span>
                {statusSymbol && (
                  <span className="text-[10px] leading-none opacity-90">
                    {statusSymbol}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Exam Completion Banner (if finished or failed) */}
      {examCompleted && (
        <div
          className={`rounded-xl border p-5 ${
            examFailedReason || (isExamMode && stats.mistakes > 2) || (!isExamMode && stats.mistakes > 0)
              ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/80'
              : 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {examFailedReason || (isExamMode && stats.mistakes > 2) ? (
                  <XCircle className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0" />
                ) : stats.mistakes === 0 ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0" />
                )}
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {isExamMode
                    ? examFailedReason || stats.mistakes > 2
                      ? 'Экзамен не сдан'
                      : 'Экзамен успешно сдан!'
                    : examFailedReason
                    ? 'Время тренировки истекло (25 минут)'
                    : stats.mistakes === 0
                    ? 'Все вопросы пройдены без единой ошибки!'
                    : `Тренировка завершена: допущено ошибок — ${stats.mistakes}`}
                </h2>
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {examFailedReason ? (
                  <span>{examFailedReason} </span>
                ) : null}
                Правильных ответов:{' '}
                <strong className="font-mono tabular-nums">
                  {stats.correct} из {stats.total}
                </strong>{' '}
                ({Math.round((stats.correct / Math.max(1, stats.total)) * 100)}%) ·
                Затрачено времени:{' '}
                <strong className="font-mono tabular-nums">
                  {formatTime(elapsedSec)}
                </strong>
                . Вы можете нажать на любой красный номер выше, чтобы изучить подробный
                комментарий к ошибке.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {mistakeQuestionsInSession.length > 0 && (
                <button
                  onClick={() =>
                    onRestartSession(mistakeQuestionsInSession, 'mistakes')
                  }
                  className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                >
                  Отработать ошибки ({mistakeQuestionsInSession.length})
                </button>
              )}
              <button
                onClick={() => onRestartSession()}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Пройти заново
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Question Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-xs space-y-5">
        {/* Question Metadata Line (Unboxed typography with · separators per design rules) */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pb-3 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
              Вопрос {currentQuestion.id}
            </span>
            <span>·</span>
            <span>
              Раздел {currentQuestion.sectionId} ({sectionInfo?.shortTag})
            </span>
            <span>·</span>
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {currentQuestion.type === 'single'
                ? 'Один верный ответ'
                : currentQuestion.type === 'multiple'
                ? `Несколько ответов (выберите все верные)`
                : 'Установите правильную последовательность (1 → 4)'}
            </span>
            {currentQuestion.hasWarning && (
              <>
                <span>·</span>
                <span className="text-amber-600 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> Особая формулировка
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3">
            {questionProgress && questionProgress.attempts > 0 && (
              <span className="text-xs text-slate-400 dark:text-slate-500 font-mono tabular-nums">
                Статус:{' '}
                {questionProgress.status === 'mastered'
                  ? '★ Изучено'
                  : questionProgress.status === 'correct'
                  ? '✓ Решено'
                  : '✕ В ошибках'}
              </span>
            )}
            <button
              onClick={() => onToggleBookmark(currentQuestion.id)}
              className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                isBookmarked
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
              title="Добавить вопрос в избранное для повторения"
            >
              <Bookmark
                className="w-4 h-4"
                fill={isBookmarked ? 'currentColor' : 'none'}
              />
              <span>{isBookmarked ? 'В избранном' : 'В избранное'}</span>
            </button>
          </div>
        </div>

        {/* Question Prompt Text */}
        <div className="space-y-4">
          <h2 className="text-lg sm:text-xl font-semibold text-slate-900 dark:text-slate-100 leading-snug">
            {currentQuestion.text}
          </h2>

          {/* Embedded PDF Figure / Schematic Diagram */}
          {currentQuestion.figure && (
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col items-center gap-2.5">
              <div className="relative group max-w-full overflow-hidden rounded-lg bg-white p-2 border border-slate-200/80">
                <img
                  src={currentQuestion.figure}
                  alt={
                    currentQuestion.figureCaption ||
                    `Схема к вопросу ${currentQuestion.id}`
                  }
                  className="max-h-72 sm:max-h-80 w-auto object-contain mx-auto cursor-zoom-in"
                  onClick={() =>
                    setZoomedFigure({
                      src: currentQuestion.figure!,
                      caption: currentQuestion.figureCaption,
                    })
                  }
                />
              </div>
              <div className="flex items-center justify-between w-full max-w-lg text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {currentQuestion.figureCaption ||
                    `Рисунок к вопросу ${currentQuestion.id}`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setZoomedFigure({
                      src: currentQuestion.figure!,
                      caption: currentQuestion.figureCaption,
                    })
                  }
                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  <span>Увеличить схему</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Interactive Options Area */}
        {currentQuestion.type === 'order' ? (
          <div className="space-y-4">
            <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
              Нажимайте на варианты ниже в нужном порядке (от 1-го места к 4-му). Вы
              можете менять порядок стрелками вверх/вниз перед отправкой ответа.
            </div>

            {/* Available options to click */}
            <div className="grid grid-cols-1 gap-2.5">
              {currentQuestion.options.map((opt, idx) => {
                const orderPosition = draftSelection.indexOf(opt.id);
                const isSelected = orderPosition !== -1;
                const isSubmitted = Boolean(currentAnswerState?.submitted);
                const expectedIndex = currentQuestion.correctAnswers.indexOf(opt.id);
                const isPositionRight =
                  isSubmitted && orderPosition === expectedIndex;

                let cardStyle =
                  'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500';
                if (isSubmitted) {
                  if (isPositionRight) {
                    cardStyle =
                      'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500 dark:border-emerald-500/80';
                  } else {
                    cardStyle =
                      'bg-rose-50/70 dark:bg-rose-950/30 border-rose-500 dark:border-rose-500/80';
                  }
                } else if (isSelected) {
                  cardStyle =
                    'bg-blue-50/60 dark:bg-blue-950/30 border-blue-500 dark:border-blue-500';
                }

                return (
                  <div
                    key={opt.id}
                    onClick={() => !isSubmitted && handleSelectOption(opt.id)}
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all ${
                      isSubmitted ? 'cursor-default' : 'cursor-pointer'
                    } ${cardStyle}`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {isSelected ? `${orderPosition + 1}` : opt.id}
                      </span>
                      <span className="text-sm sm:text-base text-slate-900 dark:text-slate-100">
                        <strong className="font-mono mr-1.5">{opt.id})</strong>
                        {opt.text}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isSubmitted && isSelected && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveOrderItem(orderPosition, -1);
                            }}
                            disabled={orderPosition === 0}
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Выше"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMoveOrderItem(orderPosition, 1);
                            }}
                            disabled={orderPosition === draftSelection.length - 1}
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Ниже"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {isSubmitted && (
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          Ваш: {orderPosition !== -1 ? orderPosition + 1 : '—'} ·
                          Норма: {expectedIndex + 1}
                        </span>
                      )}

                      <span className="hidden sm:inline text-[11px] font-mono text-slate-400 ml-1">
                        [{idx + 1}]
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Single or Multiple Choice Options */
          <div className="grid grid-cols-1 gap-2.5">
            {displayedOptions.map((opt, idx) => {
              const isSelected = draftSelection.includes(opt.id);
              const isSubmitted = Boolean(currentAnswerState?.submitted);
              const isRightOption = currentQuestion.correctAnswers.includes(opt.id);
              const revealAnswer =
                isSubmitted && (!isExamMode || showExplanationInExam || examCompleted);

              let optionStyle =
                'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-slate-50/70 dark:hover:bg-slate-800/40';
              let badgeStyle =
                'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
              let statusLabel: React.ReactNode = null;

              if (revealAnswer) {
                if (isSelected && isRightOption) {
                  optionStyle =
                    'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-500 dark:border-emerald-500/80';
                  badgeStyle =
                    'bg-emerald-600 text-white border-emerald-600';
                  statusLabel = (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                      <Check className="w-4 h-4" /> Верно выбрано
                    </span>
                  );
                } else if (isSelected && !isRightOption) {
                  optionStyle =
                    'bg-rose-50/80 dark:bg-rose-950/35 border-rose-500 dark:border-rose-500/80';
                  badgeStyle = 'bg-rose-600 text-white border-rose-600';
                  statusLabel = (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 shrink-0">
                      <X className="w-4 h-4" /> Ошибочный выбор
                    </span>
                  );
                } else if (!isSelected && isRightOption) {
                  optionStyle =
                    'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-400 dark:border-emerald-600 border-dashed';
                  badgeStyle =
                    'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border-emerald-400';
                  statusLabel = (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                      <Check className="w-4 h-4" /> Правильный ответ
                    </span>
                  );
                } else {
                  optionStyle =
                    'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800/70 opacity-75';
                }
              } else if (isSelected) {
                optionStyle =
                  'bg-blue-50/70 dark:bg-blue-950/40 border-blue-600 dark:border-blue-500';
                badgeStyle = 'bg-blue-600 text-white border-blue-600';
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isSubmitted}
                  onClick={() => handleSelectOption(opt.id)}
                  className={`w-full text-left p-3.5 sm:p-4 rounded-xl border transition-all flex items-start justify-between gap-3 ${
                    isSubmitted ? 'cursor-default' : 'cursor-pointer'
                  } ${optionStyle}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 border mt-0.5 transition-colors ${badgeStyle}`}
                    >
                      {opt.id}
                    </span>
                    <span
                      className={`text-sm sm:text-base leading-relaxed text-slate-900 dark:text-slate-100 ${
                        opt.formula ? 'font-mono text-sm sm:text-[15px]' : ''
                      }`}
                    >
                      {opt.text}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 mt-0.5">
                    {statusLabel}
                    {!isSubmitted && idx < 9 && (
                      <span className="hidden sm:inline text-[11px] font-mono text-slate-400 dark:text-slate-500">
                        [{idx + 1}]
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Action Row: Submit Button (when not auto-submitted) & Prev/Next Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              disabled={currentIndex === 0}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Назад</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setCurrentIndex((prev) => Math.min(questions.length - 1, prev + 1))
              }
              disabled={currentIndex === questions.length - 1}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <span>Вперёд</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            {!currentAnswerState?.submitted ? (
              <button
                type="button"
                onClick={() => submitCurrentAnswer(draftSelection)}
                disabled={
                  draftSelection.length === 0 ||
                  (currentQuestion.type === 'order' &&
                    draftSelection.length < currentQuestion.options.length)
                }
                className="px-5 py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white transition-colors cursor-pointer"
              >
                {currentQuestion.type === 'order'
                  ? `Подтвердить порядок (${draftSelection.length}/${currentQuestion.options.length})`
                  : `Ответить (${draftSelection.length} выбр.)`}
              </button>
            ) : (
              stats.unanswered > 0 && (
                <button
                  type="button"
                  onClick={goToNextQuestion}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                >
                  <span>Следующий вопрос</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Detailed Commentary & Mistake Analysis Panel */}
      {currentAnswerState?.submitted &&
        diagnosticReport &&
        (!isExamMode || showExplanationInExam || examCompleted) && (
          <div
            className={`rounded-xl border p-5 sm:p-6 space-y-4 transition-all ${
              currentAnswerState.isCorrect
                ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/70'
                : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/70'
            }`}
          >
            {/* Status Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-800">
              <div className="flex items-start gap-2.5">
                {currentAnswerState.isCorrect ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <h3
                    className={`text-base sm:text-lg font-bold ${
                      currentAnswerState.isCorrect
                        ? 'text-emerald-900 dark:text-emerald-200'
                        : 'text-rose-900 dark:text-rose-200'
                    }`}
                  >
                    {diagnosticReport.headline}
                  </h3>
                  <p className="text-sm text-slate-700 dark:text-slate-300 mt-0.5">
                    {diagnosticReport.summaryReason}
                  </p>
                </div>
              </div>

              <div className="text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5 text-slate-700 dark:text-slate-300 shrink-0">
                Эталонный ключ:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {currentQuestion.type === 'order'
                    ? currentQuestion.correctAnswers.join(' → ')
                    : currentQuestion.correctAnswers.join(', ')}
                </strong>
              </div>
            </div>

            {/* Option-by-Option Mistake Breakdown (shown whenever user made an error or in multiple/order questions) */}
            {(!currentAnswerState.isCorrect ||
              currentQuestion.type !== 'single') && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 text-rose-500" />
                  <span>Детальный разбор по пунктам ответа</span>
                </h4>
                <div className="space-y-2">
                  {diagnosticReport.optionDiagnostics.map((diag, i) => {
                    const isErrorItem =
                      diag.kind === 'wrong_selected' ||
                      diag.kind === 'correct_missed' ||
                      diag.kind === 'order_mismatch';

                    return (
                      <div
                        key={`${diag.optionId}-${i}`}
                        className={`p-3 rounded-lg border text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          isErrorItem
                            ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/80 text-rose-950 dark:text-rose-100'
                            : 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-800/50 text-emerald-950 dark:text-emerald-100'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold">
                            {diag.kind === 'order_match' ||
                            diag.kind === 'order_mismatch' ? (
                              <span>
                                Позиция {diag.positionIndex}: {diag.optionText}
                              </span>
                            ) : (
                              <span>
                                Вариант «{diag.optionId}) {diag.optionText}»
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            {diag.note}
                          </div>
                        </div>

                        <span
                          className={`text-xs font-mono font-semibold shrink-0 ${
                            diag.kind === 'wrong_selected'
                              ? 'text-rose-600 dark:text-rose-400'
                              : diag.kind === 'correct_missed'
                              ? 'text-amber-700 dark:text-amber-400'
                              : diag.kind === 'order_mismatch'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {diag.kind === 'wrong_selected'
                            ? '✕ Лишний выбор'
                            : diag.kind === 'correct_missed'
                            ? '! Не отмечено (пропущено)'
                            : diag.kind === 'order_mismatch'
                            ? `✕ Должно быть: ${diag.expectedOptionId}`
                            : '✓ Верно'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Official Lecture & Normative Explanation from PDF */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  <BookOpen className="w-4 h-4" />
                  <span>Комментарий по конспекту лекций и нормативам</span>
                </div>
                <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
                  Источник: <strong>{currentQuestion.sourceRef}</strong> (
                  {currentQuestion.sourceType === 'lecture'
                    ? 'Конспект лекций'
                    : currentQuestion.sourceType === 'external'
                    ? 'ПУЭ / ГОСТ / НТД'
                    : 'Спорная формулировка'}
                  )
                </span>
              </div>

              <p className="text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed">
                {currentQuestion.explanation}
              </p>

              {currentQuestion.hasWarning && (
                <div className="mt-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Обратите внимание на тест:</strong> В официальном ключе
                    оценочных материалов этот вопрос содержит неоднозначность или
                    особенность округления/формулировки. Запомните указанный эталонный
                    ответ <strong>[{currentQuestion.correctAnswers.join(', ')}]</strong>.
                  </span>
                </div>
              )}
            </div>

            {/* Section Memory Rule */}
            <div className="bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-start gap-3">
              <Lightbulb className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs sm:text-sm">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Памятка по теме ({diagnosticReport.sectionTitle}):
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {diagnosticReport.memoryRule}
                </p>
              </div>
            </div>
          </div>
        )}

      {/* Lightbox Modal for Figure Zoom */}
      {zoomedFigure && (
        <div
          onClick={() => setZoomedFigure(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full p-4 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {zoomedFigure.caption || `Схема к вопросу ${currentQuestion.id}`}
              </h3>
              <button
                onClick={() => setZoomedFigure(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-white rounded-xl p-4 flex justify-center overflow-auto max-h-[75vh]">
              <img
                src={zoomedFigure.src}
                alt={zoomedFigure.caption || 'Схема'}
                className="max-w-full h-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
