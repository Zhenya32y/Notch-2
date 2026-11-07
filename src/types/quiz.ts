export type QuestionType = 'single' | 'multiple' | 'order';

export type SourceType = 'lecture' | 'external' | 'ambiguous';

export interface QuestionOption {
  id: string; // 'а', 'б', 'в', 'г', 'д', 'е', 'ж', 'з', 'и', 'к', 'л', 'м', 'н', 'о'
  text: string;
  formula?: boolean;
}

export interface QuestionItem {
  id: string; // e.g., '1.1', '13.1'
  sectionId: number; // 1 to 26
  numberInSection: number;
  text: string;
  type: QuestionType;
  options: QuestionOption[];
  correctAnswers: string[]; // For single/multiple: array of correct option ids; for order: ordered array of option ids from 1st to last
  sourceType: SourceType;
  sourceRef: string; // e.g. 'Лекция 1, стр. 2' or 'ПУЭ, п. 1.2.19'
  explanation: string;
  hasWarning?: boolean;
  figure?: string; // e.g. '/assets/figures/fig_7_1.png'
  figureCaption?: string;
}

export interface SectionInfo {
  id: number;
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
