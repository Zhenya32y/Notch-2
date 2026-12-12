export type QuestionType = 'single' | 'multiple' | 'order' | 'matching' | 'input';

export type SourceType = 'lecture' | 'external' | 'ambiguous';

export interface QuestionOption {
  id: string; // 'а', 'б', 'в', 'г', 'д', 'е', 'ж', 'з', 'и', 'к', 'л', 'м', 'н', 'о' or '1', '2', ...
  text: string;
  formula?: boolean;
  image?: string;
}

export interface QuestionItem {
  id: string; // e.g., '1.1', '13.1', 't3_1', or 't3_v2_1'
  testPart?: 2 | 3 | 4;
  sectionId: number; // 1 to 26 (Test 2), 101 to 110 (Test 3 v1), or 201 to 205 (Test 3 v2)
  numberInSection: number;
  text: string;
  type: QuestionType;
  options: QuestionOption[];
  correctAnswers: string[]; // For single/multiple: option ids; for order: ordered option ids; for matching: 'optionId:value'; for input: accepted text/number strings (first is canonical)
  sourceType: SourceType;
  sourceRef: string; // e.g. 'Лекция 1, стр. 2' or 'ПУЭ, п. 1.2.19'
  explanation: string;
  hasWarning?: boolean;
  isAiGenerated?: boolean;
  unreliableBadge?: string; // e.g. 'Недостоверный ответ', 'Нет достоверного ответа', or 'Нюанс'
  unreliableNote?: string; // Detailed explanation why answer is unverified/missing in textbook
  figure?: string; // e.g. '/assets/figures/fig_7_1.png' or '/assets/test3/img_obj16.png'
  figureCaption?: string;
  matchingPool?: string[]; // e.g. ['~1,0', '~0,7–0,8', '0,8–0,85', '0,85–0,9', '0,9–0,95']
  inputPlaceholder?: string;
}

export interface SectionInfo {
  id: number;
  testPart?: 2 | 3 | 4;
  title: string;
  questionCount: number;
  shortTag: string;
}

export type QuestionProgressStatus = 'unseen' | 'correct' | 'mistake' | 'mastered';

export interface UserQuestionProgress {
  questionId: string;
  status: QuestionProgressStatus;
  attempts: number;
  correctStreak: number;
  lastMistakeAt?: number;
  lastAnsweredAt?: number;
  bookmarked?: boolean;
  bookmarkUpdatedAt?: number;
}

export interface TicketAttemptRecord {
  ticketId: number;
  completedAt: number;
  passed: boolean;
  score: number;
  totalQuestions: number;
  mistakesCount: number;
  timeSpentSec: number;
}
