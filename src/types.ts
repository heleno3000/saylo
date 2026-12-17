export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export type ExerciseTab = 'reading' | 'verbs' | 'diary' | 'doubts';

export interface ReadingPassageResponse {
  text: string;
  topicPt: string;
  wordCount: number;
}

export type QuizQuestionType =
  | 'multiple_choice'
  | 'fill_blank'
  | 'translate'
  | 'word_order';

export interface VerbSummary {
  infinitive: string;
  simplePast: string;
  pastParticiple: string;
  portugueseTranslation: string;
}

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  promptPt: string;
  promptEn?: string;
  options?: string[];
  scrambledWords?: string[];
  correctAnswer: string;
  acceptedAnswers?: string[];
  explanationPt: string;
}

export interface VerbQuizResponse {
  valid: boolean;
  message?: string;
  summary?: VerbSummary;
  questions?: QuizQuestion[];
}

export interface DiaryCorrectionResponse {
  correctedText: string;
  feedbackPt: string;
  highlights: string[];
}

export interface DiaryEntryRecord {
  id: string;
  ownerId: string;
  date: string;
  level: CefrLevel;
  originalText: string;
  correctedText: string;
  feedbackPt: string;
  highlights: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DoubtAnswerResponse {
  answerPt: string;
  examples: string[];
}

export interface DoubtEntryRecord {
  id: string;
  ownerId: string;
  level: CefrLevel;
  question: string;
  answerPt: string;
  examples: string[];
  createdAtMs: number;
}

export interface SessionProgress {
  textsRead: number;
  readingScores: number[];
  verbsPractised: string[];
}
