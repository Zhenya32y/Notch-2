import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  X,
  Bookmark,
  Play,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import { QuestionItem, UserQuestionProgress } from '../types/quiz';
import { SECTIONS, TEST3_SECTIONS, TEST3_V2_SECTIONS, ALL_SECTIONS } from '../data/sections';
import {
  formatQuestionNumber,
  isQuestionAiGenerated,
  isQuestionNotInLecture,
} from '../data/questions';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  questions: QuestionItem[];
  progressMap: Record<string, UserQuestionProgress>;
  onToggleBookmark: (questionId: string) => void;
  onStartFromQuestion: (question: QuestionItem) => void;
}

const QUESTIONS_PER_PAGE = 30;

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  onClose,
  questions,
  progressMap,
  onToggleBookmark,
  onStartFromQuestion,
}) => {
  const [query, setQuery] = useState<string>('');
  const [selectedSectionId, setSelectedSectionId] = useState<number>(0);
  const [onlyWithFigures, setOnlyWithFigures] = useState<boolean>(false);
  const [onlyNotInLecture, setOnlyNotInLecture] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultsContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Reset to page 1 when search query or filters change
  useEffect(() => {
    setCurrentPage(1);
    resultsContainerRef.current?.scrollTo({ top: 0 });
  }, [query, selectedSectionId, onlyWithFigures, onlyNotInLecture]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filteredQuestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return questions.filter((item) => {
      if (selectedSectionId !== 0 && item.sectionId !== selectedSectionId) {
        return false;
      }
      if (
        onlyWithFigures &&
        !item.figure &&
        !item.options.some((opt) => Boolean(opt.image))
      ) {
        return false;
      }
      if (onlyNotInLecture && !isQuestionNotInLecture(item)) {
        return false;
      }
      if (!q) return true;

      if (formatQuestionNumber(item).toLowerCase().includes(q)) return true;
      if (item.id.toLowerCase().includes(q)) return true;
      if (item.text.toLowerCase().includes(q)) return true;
      if (item.explanation.toLowerCase().includes(q)) return true;
      if (item.sourceRef.toLowerCase().includes(q)) return true;
      if (item.correctAnswers.some((ca) => ca.toLowerCase().includes(q))) return true;
      if (item.options.some((opt) => opt.text.toLowerCase().includes(q))) {
        return true;
      }
      return false;
    });
  }, [questions, query, selectedSectionId, onlyWithFigures, onlyNotInLecture]);

  if (!isOpen) return null;

  const totalPages = Math.max(
    1,
    Math.ceil(filteredQuestions.length / QUESTIONS_PER_PAGE)
  );
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * QUESTIONS_PER_PAGE;
  const endIndex = Math.min(
    startIndex + QUESTIONS_PER_PAGE,
    filteredQuestions.length
  );
  const displayedResults = filteredQuestions.slice(startIndex, endIndex);

  const goToPage = (page: number) => {
    const target = Math.min(Math.max(1, page), totalPages);
    setCurrentPage(target);
    resultsContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
      >
        {/* Sticky Search Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-blue-600 dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Поиск по всем ${questions.length} вопросам: введите слово, номер (14.3 или 8.12), термин или ответ...`}
                className="w-full pl-10 pr-9 py-2.5 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              title="Закрыть (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Filter Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(Number(e.target.value))}
                className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 focus:outline-none focus:border-blue-500 max-w-xs truncate"
              >
                <option value={0}>Все разделы Теста 2 и 3 ({questions.length} вопр.)</option>
                <optgroup label="Тест 2 (26 разделов)">
                  {SECTIONS.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      Т2 · {sec.id}. {sec.shortTag} ({sec.questionCount})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Тест 3 · 1 вар. (10 разделов)">
                  {TEST3_SECTIONS.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      Т3(1) · {sec.id - 100}. {sec.shortTag} ({sec.questionCount})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Тест 3 · 2 вар. (5 разделов)">
                  {TEST3_V2_SECTIONS.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      Т3(2) · {sec.id - 200}. {sec.shortTag} ({sec.questionCount})
                    </option>
                  ))}
                </optgroup>
              </select>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyWithFigures}
                  onChange={(e) => setOnlyWithFigures(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                />
                <ImageIcon className="w-3.5 h-3.5 text-amber-500" />
                <span>Только со схемами</span>
              </label>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyNotInLecture}
                  onChange={(e) => setOnlyNotInLecture(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-amber-600"
                />
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                <span>Нет в лекции</span>
              </label>
            </div>

            <div className="text-slate-500 dark:text-slate-400 font-mono">
              Найдено: <strong>{filteredQuestions.length}</strong>
              {filteredQuestions.length > 0 && (
                <span>
                  {' '}
                  (показаны {startIndex + 1}–{endIndex}, стр. {safePage}/
                  {totalPages})
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Results Scrollable Area */}
        <div
          ref={resultsContainerRef}
          className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50/60 dark:bg-slate-950/60"
        >
          {displayedResults.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Search className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                По вашему запросу ничего не найдено
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Попробуйте ввести другое ключевое слово или сбросить фильтр раздела.
              </p>
            </div>
          ) : (
            displayedResults.map((q) => {
              const sec = ALL_SECTIONS.find((s) => s.id === q.sectionId);
              const isBookmarked = Boolean(progressMap[q.id]?.bookmarked);
              const isTest3V2 =
                q.testPart === 4 || q.id.startsWith('t3_v2_') || q.sectionId > 200;
              const isTest3 =
                !isTest3V2 && (q.testPart === 3 || q.id.startsWith('t3_'));
              const displaySecId =
                q.sectionId > 200
                  ? q.sectionId - 200
                  : q.sectionId > 100
                  ? q.sectionId - 100
                  : q.sectionId;

              return (
                <div
                  key={q.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3"
                >
                  {/* Header of Question Card */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                        Вопрос {formatQuestionNumber(q)}
                      </span>
                      <span>·</span>
                      <span>
                        {isTest3V2 ? 'Т3 (2 вар.) · ' : isTest3 ? 'Т3 (1 вар.) · ' : 'Т2 · '}Раздел {displaySecId} ({sec?.shortTag})
                      </span>
                      <span>·</span>
                      <span>{q.sourceRef}</span>
                      {isQuestionAiGenerated(q) && (
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                          <span>Сгенерировано с ИИ</span>
                        </span>
                      )}
                      {q.unreliableBadge ? (
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                          <span>{q.unreliableBadge}</span>
                        </span>
                      ) : (
                        isQuestionNotInLecture(q) && (
                          <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                            <span>Нет в лекции</span>
                          </span>
                        )
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onToggleBookmark(q.id)}
                        className={`inline-flex items-center gap-1 text-xs font-medium cursor-pointer ${
                          isBookmarked
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                      >
                        <Bookmark
                          className="w-3.5 h-3.5"
                          fill={isBookmarked ? 'currentColor' : 'none'}
                        />
                        <span>{isBookmarked ? 'В избранном' : 'В избранное'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onStartFromQuestion(q);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white transition-colors cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Решать в тренажёре</span>
                      </button>
                    </div>
                  </div>

                  {/* Question Text */}
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    {q.text}
                  </h3>

                  {/* Figure if any */}
                  {q.figure && (
                    <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 flex justify-center">
                      <img
                        src={q.figure}
                        alt={
                          q.figureCaption ||
                          `Схема к вопросу ${formatQuestionNumber(q)}`
                        }
                        className="max-h-48 w-auto object-contain bg-white p-1.5 rounded"
                      />
                    </div>
                  )}

                  {/* Options with Correct Answer Highlighted */}
                  {q.type === 'input' ? (
                    <div className="px-3 py-2.5 rounded-lg border bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 text-xs sm:text-sm space-y-1">
                      <div className="flex items-center justify-between gap-2 font-medium text-slate-900 dark:text-slate-100">
                        <span>
                          <span className="text-slate-500 dark:text-slate-400 mr-1.5">
                            Ответ:
                          </span>
                          <strong>{q.correctAnswers[0]}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Ввод текста
                        </span>
                      </div>
                      {q.correctAnswers.length > 1 && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Также засчитываются: {q.correctAnswers.slice(1).join(', ')}
                        </div>
                      )}
                    </div>
                  ) : q.type === 'matching' ? (
                    <div className="space-y-1.5 text-xs sm:text-sm">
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
                            className="px-3 py-2 rounded-lg border flex items-center justify-between gap-2 bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 font-medium text-slate-900 dark:text-slate-100"
                          >
                            <div>
                              <span className="font-mono font-bold mr-1.5">
                                {opt.id})
                              </span>
                              {opt.text}
                            </div>
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {val}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div
                      className={
                        q.options.some((o) => Boolean(o.image))
                          ? 'grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm'
                          : 'space-y-1.5 text-xs sm:text-sm'
                      }
                    >
                      {q.options.map((opt) => {
                        const isRight = q.correctAnswers.includes(opt.id);
                        const orderPos =
                          q.type === 'order'
                            ? q.correctAnswers.indexOf(opt.id) + 1
                            : null;
                        return (
                          <div
                            key={opt.id}
                            className={`px-3 py-2 rounded-lg border flex flex-col gap-1.5 ${
                              isRight
                                ? 'bg-emerald-50/75 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700 font-medium text-slate-900 dark:text-slate-100'
                                : 'border-slate-200/60 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="font-mono font-bold mr-1.5">
                                  {opt.id})
                                </span>
                                {!opt.image && opt.text}
                              </div>
                              {isRight && (
                                <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {orderPos ? `Место ${orderPos}` : 'Верно'}
                                </span>
                              )}
                            </div>
                            {opt.image && (
                              <div className="bg-white rounded p-1.5 border border-slate-200/70 flex justify-center">
                                <img
                                  src={opt.image}
                                  alt={opt.text}
                                  className="max-h-36 w-auto object-contain"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.unreliableNote && (
                    <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-200 flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <strong>{q.unreliableBadge || 'Недостоверный ответ'}:</strong>{' '}
                        {q.unreliableNote}
                      </div>
                    </div>
                  )}

                  {/* Detailed Explanation */}
                  <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    <strong className="text-slate-900 dark:text-slate-100">
                      Разбор ({q.sourceRef}):{' '}
                    </strong>
                    {q.explanation}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Pagination Bar (30 questions per page) */}
        {filteredQuestions.length > 0 && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => goToPage(safePage - 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
              title="Предыдущая страница"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Назад</span>
            </button>

            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-mono text-slate-600 dark:text-slate-300">
              <span>
                Страница <strong>{safePage}</strong> из{' '}
                <strong>{totalPages}</strong>
              </span>
              <span className="hidden sm:inline text-slate-400">
                ({startIndex + 1}–{endIndex} из {filteredQuestions.length})
              </span>
            </div>

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => goToPage(safePage + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
              title="Следующая страница"
            >
              <span>Вперёд</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
