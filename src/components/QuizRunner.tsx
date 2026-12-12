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
  MessageSquare,
} from 'lucide-react';
import { QuestionItem, UserQuestionProgress } from '../types/quiz';
import {
  analyzeMistake,
  checkAnswerCorrectness,
  formatQuestionNumber,
  getPenaltyQuestions,
  isQuestionAiGenerated,
  isQuestionNotInLecture,
} from '../data/questions';

export type QuizSessionMode =
  | 'ticket_train'
  | 'ticket_exam'
  | 'section'
  | 'mistakes'
  | 'bookmarks'
  | 'marathon';

export interface QuestionAnswerState {
  submitted: boolean;
  selectedIds: string[];
  isCorrect: boolean;
  isPenaltyQuestion?: boolean;
}

export interface QuizSessionConfig {
  mode: QuizSessionMode;
  title: string;
  subtitle: string;
  initialQuestions: QuestionItem[];
  ticketId?: number;
  sectionId?: number;
  shuffleOptions?: boolean;
  initialIndex?: number;
  initialAnswersMap?: Record<string, QuestionAnswerState>;
  timeLimitSec?: number;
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
  onSectionStateChange?: (
    sectionId: number,
    currentIndex: number,
    answersMap: Record<string, QuestionAnswerState>
  ) => void;
  onOpenSupport?: (questionId?: string) => void;
  onFinishSection?: () => void;
  onExit: () => void;
  onRestartSession: (newQuestions?: QuestionItem[], newMode?: QuizSessionMode) => void;
}

export const QuizRunner: React.FC<QuizRunnerProps> = ({
  session,
  progressMap,
  onRecordAnswer,
  onToggleBookmark,
  onFinishTicket,
  onSectionStateChange,
  onOpenSupport,
  onFinishSection,
  onExit,
  onRestartSession,
}) => {
  const [questions, setQuestions] = useState<QuestionItem[]>(session.initialQuestions);
  const [currentIndex, setCurrentIndex] = useState<number>(session.initialIndex ?? 0);
  const [answersMap, setAnswersMap] = useState<Record<string, QuestionAnswerState>>(
    () => session.initialAnswersMap || {}
  );
  const [draftSelection, setDraftSelection] = useState<string[]>([]);
  const [shuffleOptions, setShuffleOptions] = useState<boolean>(
    session.shuffleOptions !== undefined ? session.shuffleOptions : true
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
    setAnswersMap(session.initialAnswersMap || {});
    setDraftSelection([]);
    setElapsedSec(0);
    setExamCompleted(false);
    setExamFailedReason(null);
    setPenaltyAddedCount(0);
    setShuffleOptions(
      session.shuffleOptions !== undefined ? session.shuffleOptions : true
    );
    setShuffleSeed(Date.now());
  }, [session]);

  // Persist section study progress (current question index & answered questions)
  useEffect(() => {
    if (session.mode === 'section' && session.sectionId && onSectionStateChange) {
      onSectionStateChange(session.sectionId, currentIndex, answersMap);
    }
  }, [session.mode, session.sectionId, currentIndex, answersMap, onSectionStateChange]);

  const currentQuestion = questions[currentIndex];
  const currentAnswerState = currentQuestion ? answersMap[currentQuestion.id] : undefined;

  // Compute displayed options (shuffled for single/multiple when shuffleOptions is enabled)
  const displayedOptions = useMemo(() => {
    if (!currentQuestion) return [];
    if (!shuffleOptions || currentQuestion.type === 'order' || currentQuestion.type === 'matching') {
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
      if (currentQuestion.type === 'input') {
        if (!(selectionToSubmit[0] || '').trim()) return;
      } else {
        if (selectionToSubmit.length === 0) return;
        if (
          (currentQuestion.type === 'order' || currentQuestion.type === 'matching') &&
          selectionToSubmit.length < currentQuestion.options.length
        ) {
          return;
        }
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
        submitCurrentAnswer([optionId]);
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
    [currentQuestion, currentAnswerState, submitCurrentAnswer]
  );

  // Matching interval option click handler
  const handleSelectMatchingOption = useCallback(
    (optionId: string, value: string) => {
      if (!currentQuestion || currentAnswerState?.submitted) return;
      setDraftSelection((prev) => {
        const prefix = `${optionId}:`;
        const existing = prev.find((item) => item.startsWith(prefix));
        if (existing === `${prefix}${value}`) {
          // Deselect if clicking the same interval again
          return prev.filter((item) => !item.startsWith(prefix));
        }
        const filtered = prev.filter((item) => !item.startsWith(prefix));
        return [...filtered, `${prefix}${value}`];
      });
    },
    [currentQuestion, currentAnswerState]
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
      if (
        /^[1-9]$/.test(e.key) &&
        !currentAnswerState?.submitted &&
        currentQuestion.type !== 'matching'
      ) {
        const idx = parseInt(e.key, 10) - 1;
        if (idx < displayedOptions.length) {
          e.preventDefault();
          handleSelectOption(displayedOptions[idx].id);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!currentAnswerState?.submitted) {
          const isComplete =
            currentQuestion.type === 'order' ||
            currentQuestion.type === 'matching'
              ? draftSelection.length === currentQuestion.options.length
              : draftSelection.length > 0;
          if (isComplete) {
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
            type="button"
            onClick={() =>
              session.mode === 'section' && onFinishSection
                ? onFinishSection()
                : onExit()
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>
              {session.mode === 'section' ? 'К списку разделов' : 'К списку'}
            </span>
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
            const notInLecture = isQuestionNotInLecture(q);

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
                title={`Вопрос ${idx + 1} (№ ${formatQuestionNumber(q)})${
                  st?.submitted && notInLecture ? ' · Нет в лекции' : ''
                }`}
                className={`relative min-w-[2.25rem] h-8 px-1.5 rounded-md border text-xs font-mono tabular-nums inline-flex items-center justify-center gap-0.5 transition-all cursor-pointer ${btnClasses}`}
              >
                <span>{isPenaltySlot ? `+${idx - baseCount + 1}` : idx + 1}</span>
                {statusSymbol && (
                  <span className="text-[10px] leading-none opacity-90">
                    {statusSymbol}
                  </span>
                )}
                {st?.submitted && notInLecture && (
                  <span
                    className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-amber-400"
                    title="Этого вопроса нет в конспекте лекций"
                  />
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
                    ? `Время тренировки истекло (${Math.round(maxExamTimeSec / 60)} минут)`
                    : session.mode === 'section'
                    ? stats.mistakes === 0
                      ? 'Раздел полностью пройден без единой ошибки!'
                      : `Раздел завершён: допущено ошибок — ${stats.mistakes}`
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
              {session.mode === 'section' && (
                <button
                  type="button"
                  onClick={() => (onFinishSection ? onFinishSection() : onExit())}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Завершить раздел</span>
                </button>
              )}
              {mistakeQuestionsInSession.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onRestartSession(mistakeQuestionsInSession, 'mistakes')
                  }
                  className="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                >
                  Отработать ошибки ({mistakeQuestionsInSession.length})
                </button>
              )}
              <button
                type="button"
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
              Вопрос {formatQuestionNumber(currentQuestion)}
            </span>
            {isQuestionAiGenerated(currentQuestion) && (
              <span className="ml-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                <span>Сгенерировано с ИИ</span>
              </span>
            )}
            {currentQuestion.unreliableBadge && (!isExamMode || currentAnswerState?.submitted) && (
              <span className="ml-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800 inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>{currentQuestion.unreliableBadge}</span>
              </span>
            )}
            {currentAnswerState?.submitted &&
              isQuestionNotInLecture(currentQuestion) &&
              !currentQuestion.unreliableBadge && (
                <span className="ml-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800 inline-flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Нет в лекции</span>
                </span>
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
            {onOpenSupport && (
              <button
                type="button"
                onClick={() =>
                  onOpenSupport(
                    currentQuestion.testPart === 4 ||
                      currentQuestion.id.startsWith('t3_v2_')
                      ? `Тест 3 (2 вар.) · ${formatQuestionNumber(currentQuestion)}`
                      : currentQuestion.testPart === 3 ||
                        currentQuestion.id.startsWith('t3_')
                      ? `Тест 3 (1 вар.) · ${formatQuestionNumber(currentQuestion)}`
                      : currentQuestion.id
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 transition-colors cursor-pointer"
                title="Сообщить об опечатке, предложить исправление к этому вопросу или написать в поддержку"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Ошибка в вопросе?</span>
              </button>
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
                    `Схема к вопросу ${formatQuestionNumber(currentQuestion)}`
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
                    `Рисунок к вопросу ${formatQuestionNumber(currentQuestion)}`}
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
                        <span
                          className={`text-xs font-semibold px-2 py-0.5 rounded-md inline-flex items-center gap-1 ${
                            isPositionRight
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                          }`}
                        >
                          {isPositionRight ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Верный порядок
                            </>
                          ) : (
                            <>
                              <X className="w-3.5 h-3.5" /> Неверный порядок (норма: {expectedIndex + 1})
                            </>
                          )}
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
        ) : currentQuestion.type === 'matching' ? (
          <div className="space-y-4">
            <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
              Для каждого показателя выберите соответствующий интервал реактивной мощности из предложенного списка:
            </div>

            <div className="space-y-3">
              {currentQuestion.options.map((opt) => {
                const prefix = `${opt.id}:`;
                const userSelectedPair = draftSelection.find((item) =>
                  item.startsWith(prefix)
                );
                const userSelectedValue = userSelectedPair
                  ? userSelectedPair.slice(prefix.length)
                  : null;
                const isSubmitted = Boolean(currentAnswerState?.submitted);
                const correctPair = currentQuestion.correctAnswers.find((ans) =>
                  ans.startsWith(prefix)
                );
                const expectedValue = correctPair
                  ? correctPair.slice(prefix.length)
                  : null;
                const isRowCorrect =
                  isSubmitted && userSelectedValue === expectedValue;
                const pool = currentQuestion.matchingPool || [
                  '~1,0',
                  '~0,7–0,8',
                  '0,8–0,85',
                  '0,85–0,9',
                  '0,9–0,95',
                ];

                return (
                  <div
                    key={opt.id}
                    className={`p-4 rounded-xl border transition-all ${
                      isSubmitted
                        ? isRowCorrect
                          ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800'
                          : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                      <div className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 flex items-start gap-2">
                        <span className="w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-xs font-bold flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700">
                          {opt.id}
                        </span>
                        <span>{opt.text}</span>
                      </div>

                      {isSubmitted && (
                        <div className="shrink-0 flex items-center gap-1.5 text-xs font-semibold">
                          {isRowCorrect ? (
                            <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-800">
                              <Check className="w-3.5 h-3.5" /> Верно ({expectedValue})
                            </span>
                          ) : (
                            <span className="text-rose-700 dark:text-rose-400 inline-flex items-center gap-1 bg-rose-100 dark:bg-rose-950/60 px-2 py-0.5 rounded-md border border-rose-300 dark:border-rose-800">
                              <X className="w-3.5 h-3.5" /> Ошибка (Верно: {expectedValue})
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Proposed list of intervals to choose from */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {pool.map((val) => {
                        const isChosen = userSelectedValue === val;
                        const isTheRightOne = expectedValue === val;

                        let btnStyle =
                          'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-blue-500';

                        if (isSubmitted) {
                          if (isTheRightOne) {
                            btnStyle =
                              'bg-emerald-600 text-white border-emerald-600 font-bold';
                          } else if (isChosen && !isTheRightOne) {
                            btnStyle =
                              'bg-rose-600 text-white border-rose-600 font-bold';
                          } else {
                            btnStyle =
                              'bg-slate-100/60 dark:bg-slate-800/40 text-slate-400 dark:text-slate-600 border-slate-200/50 dark:border-slate-800/50 opacity-60';
                          }
                        } else if (isChosen) {
                          btnStyle =
                            'bg-blue-600 text-white border-blue-600 font-bold shadow-xs';
                        }

                        return (
                          <button
                            key={val}
                            type="button"
                            disabled={isSubmitted}
                            onClick={() =>
                              handleSelectMatchingOption(opt.id, val)
                            }
                            className={`px-3.5 py-1.5 rounded-lg border text-xs sm:text-sm font-mono transition-all cursor-pointer ${
                              isSubmitted
                                ? 'cursor-default'
                                : 'hover:scale-[1.02]'
                            } ${btnStyle}`}
                          >
                            <span>{val}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : currentQuestion.type === 'input' ? (
          /* Open-ended short text/number input */
          <div className="space-y-3">
            <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5">
              Введите краткий ответ по рисунку или вопросу (цифру, термин или словосочетание). Регистр букв и буква «ё» значения не имеют.
            </div>
            <div className="space-y-2.5">
              <input
                type="text"
                value={draftSelection[0] ?? ''}
                disabled={Boolean(currentAnswerState?.submitted)}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftSelection(val ? [val] : []);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !currentAnswerState?.submitted) {
                    const val = (draftSelection[0] || '').trim();
                    if (val) {
                      e.preventDefault();
                      (e.currentTarget as HTMLInputElement).blur();
                      submitCurrentAnswer([val]);
                    }
                  }
                }}
                placeholder="Введите ответ..."
                className={`w-full px-4 py-3 rounded-xl border text-sm sm:text-base transition-colors focus:outline-none ${
                  currentAnswerState?.submitted
                    ? currentAnswerState.isCorrect
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500 text-emerald-900 dark:text-emerald-200 font-semibold'
                      : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-500 text-rose-900 dark:text-rose-200 font-semibold'
                    : 'bg-white dark:bg-slate-950 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:border-blue-500'
                }`}
              />
            </div>
          </div>
        ) : (
          /* Single or Multiple Choice Options */
          <div
            className={`grid gap-2.5 ${
              displayedOptions.some((o) => Boolean(o.image))
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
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
                if (isRightOption) {
                  optionStyle = isSelected
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-500 dark:border-emerald-500/80'
                    : 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-400 dark:border-emerald-600 border-dashed';
                  badgeStyle = isSelected
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border-emerald-400';
                  statusLabel = (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                      <Check className="w-4 h-4" /> Верный вариант
                    </span>
                  );
                } else {
                  optionStyle = isSelected
                    ? 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-500 dark:border-rose-500/80'
                    : 'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800/70 opacity-75';
                  badgeStyle = isSelected
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700';
                  statusLabel = (
                    <span
                      className={`inline-flex items-center gap-1 text-xs shrink-0 ${
                        isSelected
                          ? 'font-semibold text-rose-700 dark:text-rose-400'
                          : 'font-normal text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <X className="w-4 h-4" /> Неверный вариант
                    </span>
                  );
                }
              } else if (isSelected) {
                optionStyle =
                  'bg-blue-50/70 dark:bg-blue-950/40 border-blue-600 dark:border-blue-500';
                badgeStyle = 'bg-blue-600 text-white border-blue-600';
              }

              if (opt.image) {
                return (
                  <div
                    key={opt.id}
                    role="button"
                    tabIndex={isSubmitted ? -1 : 0}
                    onClick={() => !isSubmitted && handleSelectOption(opt.id)}
                    onKeyDown={(e) => {
                      if (!isSubmitted && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        handleSelectOption(opt.id);
                      }
                    }}
                    className={`w-full text-left p-3 sm:p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2.5 ${
                      isSubmitted ? 'cursor-default' : 'cursor-pointer'
                    } ${optionStyle}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-7 h-7 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 border transition-colors ${badgeStyle}`}
                        >
                          {idx + 1}
                        </span>
                        {statusLabel}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomedFigure({
                            src: opt.image!,
                            caption: `Вариант ${idx + 1} · Вопрос ${formatQuestionNumber(currentQuestion)}`,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors cursor-pointer"
                        title="Увеличить рисунок варианта"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                        <span>Увеличить</span>
                      </button>
                    </div>

                    <div className="bg-white rounded-lg p-2 border border-slate-200/80 flex items-center justify-center min-h-[160px] max-h-60 overflow-hidden">
                      <img
                        src={opt.image}
                        alt={opt.text || `Вариант ${idx + 1}`}
                        className="max-h-56 w-auto max-w-full object-contain"
                      />
                    </div>
                  </div>
                );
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
              currentQuestion.type !== 'single' && (
                <button
                  type="button"
                  onClick={() => submitCurrentAnswer(draftSelection)}
                  disabled={
                    currentQuestion.type === 'input'
                      ? !(draftSelection[0] || '').trim()
                      : draftSelection.length === 0 ||
                        ((currentQuestion.type === 'order' ||
                          currentQuestion.type === 'matching') &&
                          draftSelection.length < currentQuestion.options.length)
                  }
                  className="px-5 py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white transition-colors cursor-pointer"
                >
                  {currentQuestion.type === 'order'
                    ? `Подтвердить порядок (${draftSelection.length}/${currentQuestion.options.length})`
                    : currentQuestion.type === 'matching'
                    ? `Подтвердить ответ (${draftSelection.length}/${currentQuestion.options.length})`
                    : currentQuestion.type === 'input'
                    ? 'Проверить ответ'
                    : `Ответить (${draftSelection.length} выбр.)`}
                </button>
              )
            ) : stats.unanswered > 0 ? (
              <button
                type="button"
                onClick={goToNextQuestion}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
              >
                <span>Следующий вопрос</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : session.mode === 'section' ? (
              <button
                type="button"
                onClick={() => (onFinishSection ? onFinishSection() : onExit())}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer shadow-xs"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Завершить раздел</span>
              </button>
            ) : null}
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
            {/* Quick Result Indicator */}
            <div className="flex items-center gap-2">
              {currentAnswerState.isCorrect ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs sm:text-sm font-bold shadow-xs">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Верно</span>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs sm:text-sm font-bold shadow-xs">
                  <XCircle className="w-4 h-4" />
                  <span>Ошибка</span>
                </div>
              )}
            </div>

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

              {isQuestionNotInLecture(currentQuestion) && !currentQuestion.unreliableNote && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong>Ответа нет в конспекте лекций:</strong> вопрос составлен по внешним нормативным документам или стандартам ({currentQuestion.sourceRef}).
                  </div>
                </div>
              )}

              {currentQuestion.unreliableNote && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs sm:text-sm text-rose-900 dark:text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <strong>{currentQuestion.unreliableBadge || 'Недостоверный ответ'}:</strong>{' '}
                    {currentQuestion.unreliableNote}
                  </div>
                </div>
              )}

              <p className="text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed">
                {currentQuestion.explanation}
              </p>

              {currentQuestion.hasWarning && !currentQuestion.unreliableNote && (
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
                {zoomedFigure.caption ||
                  `Схема к вопросу ${formatQuestionNumber(currentQuestion)}`}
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
