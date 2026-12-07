export type Subject = 'Physics' | 'Chemistry' | 'Math' | 'Biology';
export type QuestionSource = 'board' | 'admission';
export type SourceFilter = 'board' | 'admission' | 'both';

export const SUBJECTS: {
  id: Subject;
  colorVar: string;
  bn: string;
}[] = [
  { id: 'Physics', colorVar: 'var(--phy)', bn: 'পদার্থবিজ্ঞান' },
  { id: 'Chemistry', colorVar: 'var(--chem)', bn: 'রসায়ন' },
  { id: 'Math', colorVar: 'var(--math)', bn: 'গণিত' },
  { id: 'Biology', colorVar: 'var(--bio)', bn: 'জীববিজ্ঞান' },
];

export interface Question {
  id: string;
  subject: Subject;
  chapter: string;
  source: QuestionSource;
  examName: string;
  year: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation?: string;
  aiExplanation?: string;
  questionHash: string;
  createdAt?: unknown;
}

export interface StudyAdviceResult {
  priorities: string[];
  plan7Days: { day: string; focus: string }[];
  motivation: string;
}

export interface StudyAdviceCache {
  generatedAt: number;
  lang: 'en' | 'bn';
  data: StudyAdviceResult;
}

export interface UserProfile {
  uid: string;
  name: string;
  photo: string;
  streakCount: number;
  activeDates: string[]; // YYYY-MM-DD
  lastActiveDate?: string;
  streakFreezesLeft: number;
  freezeResetWeek?: string;
  lastChallengeDate?: string;
  xp: number;
  weeklyXp: number;
  weeklyKey: string;
  level: number;
  rewardCoins: number;
  subjectXp: Partial<Record<Subject, number>>;
  leaderboardOptIn: boolean;
  aiAdviceDate?: string;
  aiAdviceCount?: number;
  aiAdviceCache?: StudyAdviceCache;
  aiExplainDate?: string;
  aiExplainCount?: number;
  createdAt?: unknown;
}

export interface PracticeSettings {
  subject: Subject | 'Mistakes' | 'Daily' | 'Mock';
  chapter: string;
  source: SourceFilter;
  count: number;
  timerMinutes: number; // 0 = off
  negativeMarking: boolean;
  isMistakeRetry?: boolean;
  isDailyChallenge?: boolean;
  isMockExam?: boolean;
  mockExamTitle?: string;
}

export interface AttemptRecord {
  id?: string;
  uid: string;
  sessionId: string;
  questionId: string;
  subject?: Subject;
  chapter?: string;
  selectedIndex: number; // -1 for skipped
  isCorrect: boolean;
  timeSpent: number; // seconds
  timestamp?: unknown;
}

export interface SessionRecord {
  id: string;
  uid: string;
  settings: PracticeSettings;
  score: number;
  total: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  timeTakenSec?: number;
  xpEarned?: number;
  startedAt: unknown;
  finishedAt: unknown;
}

export interface MistakeRecord {
  id: string; // `${uid}_${questionId}`
  uid: string;
  questionId: string;
  subject?: Subject;
  chapter?: string;
  wrongCount: number;
  stage?: number; // 0..3 => 1, 3, 7, 14 days
  consecutiveCorrect?: number; // 0..2 => removed at 2
  lastWrongAt: unknown;
  nextReviewAt?: number; // epoch ms
}

export interface BookmarkRecord {
  id: string; // `${uid}_${questionId}`
  uid: string;
  questionId: string;
  subject: Subject;
  chapter: string;
  note: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeaderboardEntry {
  uid: string;
  name: string;
  photo: string;
  xp: number;
  weeklyXp: number;
  weeklyKey: string;
  level: number;
  subjectXp?: Partial<Record<Subject, number>>;
  updatedAt?: unknown;
}

export type ReportReason = 'Wrong answer key' | 'Typo' | 'Bad explanation';

export interface QuestionReport {
  id: string;
  uid: string;
  questionId: string;
  subject?: Subject;
  chapter?: string;
  reason: ReportReason;
  note?: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt?: unknown;
}

export interface BattleSettings {
  subject: Subject;
  chapters: string[];
  source: SourceFilter;
  count: number;
  timePerQuestion: 10 | 20 | 30;
  negativeMarking: boolean;
  maxPlayers: 2 | 3 | 4;
}

export interface BattleAnswer {
  selectedIndex: number; // -1 if timed out
  isCorrect: boolean;
  timeSpentMs: number;
  pointsEarned: number;
}

export interface BattlePlayer {
  name: string;
  photo: string;
  score: number;
  ready?: boolean;
  joinedAt?: number;
  connected?: boolean;
  answers: Record<string, BattleAnswer>;
}

export interface BattleRoom {
  code: string;
  hostUid: string;
  settings: BattleSettings;
  status: 'lobby' | 'live' | 'finished';
  questionIds: string[];
  currentIndex: number;
  phase?: 'answering' | 'reveal';
  questionStartedAt?: number;
  phaseChangedAt?: number;
  playerUids: string[];
  players: Record<string, BattlePlayer>;
  createdAt?: unknown;
  expiresAt?: unknown;
}

export interface BattleRankingEntry {
  uid: string;
  name: string;
  photo: string;
  score: number;
  correctCount: number;
  accuracy: number;
  avgResponseMs: number;
  isWinner: boolean;
}

export interface BattleHistoryRecord {
  id: string;
  roomCode: string;
  subject: Subject;
  source?: SourceFilter;
  totalQuestions: number;
  playerUids: string[];
  rankings: BattleRankingEntry[];
  createdAt?: unknown;
}
