import type { AttemptRecord, Question, Subject } from '../types/models';

export interface ChapterWeakStat {
  subject: Subject;
  chapter: string;
  attempts: number;
  correct: number;
  accuracy: number; // 0..100
  avgTimeSec: number;
  eligible: boolean; // >= 15 attempts
  status: 'weak' | 'average' | 'strong' | 'pending';
  trend: 'up' | 'down' | 'flat';
  trendDelta: number;
  slowButCorrect: boolean;
  historyPoints: number[]; // chronological bucket accuracy %
}

function toTimestampMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

/**
 * Plain-code Weak Zone analytics:
 * - Minimum 15 attempts per chapter to classify (<50% Weak, 50-75% Average, >75% Strong)
 * - Recent trend compares last 20 vs previous 20 attempts (or 2nd half vs 1st half for 15-39 attempts)
 * - Flags "slow but correct" when accuracy >= 70% and avgTimeSec >= 35s
 */
export function computeChapterWeakStats(
  attempts: AttemptRecord[],
  questionMap: Map<string, Question>
): ChapterWeakStat[] {
  const grouped = new Map<string, AttemptRecord[]>();

  attempts.forEach((a) => {
    const q = questionMap.get(a.questionId);
    const subj = a.subject || q?.subject;
    const chap = a.chapter || q?.chapter;
    if (!subj || !chap) return;
    const key = `${subj}::${chap}`;
    const list = grouped.get(key) || [];
    list.push(a);
    grouped.set(key, list);
  });

  const results: ChapterWeakStat[] = [];

  grouped.forEach((list, key) => {
    const [subjectStr, chapter] = key.split('::');
    const subject = subjectStr as Subject;

    // Sort chronologically oldest -> newest
    const sorted = [...list].sort(
      (a, b) => toTimestampMs(a.timestamp) - toTimestampMs(b.timestamp)
    );

    const total = sorted.length;
    const correct = sorted.filter((x) => x.isCorrect).length;
    const accuracy = Math.round((correct / Math.max(1, total)) * 100);
    const totalTime = sorted.reduce((acc, x) => acc + (x.timeSpent || 0), 0);
    const avgTimeSec = Number((totalTime / Math.max(1, total)).toFixed(1));
    const eligible = total >= 15;

    // Trend: last 20 vs previous 20
    let trend: 'up' | 'down' | 'flat' = 'flat';
    let trendDelta = 0;
    if (total >= 6) {
      const recentSlice = sorted.slice(-20);
      const prevSlice =
        total >= 40
          ? sorted.slice(-40, -20)
          : sorted.slice(0, Math.max(1, total - recentSlice.length));
      if (prevSlice.length > 0) {
        const rAcc =
          (recentSlice.filter((x) => x.isCorrect).length / recentSlice.length) * 100;
        const pAcc =
          (prevSlice.filter((x) => x.isCorrect).length / prevSlice.length) * 100;
        trendDelta = Math.round(rAcc - pAcc);
        if (trendDelta >= 4) trend = 'up';
        else if (trendDelta <= -4) trend = 'down';
      }
    }

    let status: ChapterWeakStat['status'] = 'pending';
    if (eligible) {
      if (accuracy < 50) status = 'weak';
      else if (accuracy <= 75) status = 'average';
      else status = 'strong';
    }

    const slowButCorrect = eligible && accuracy >= 70 && avgTimeSec >= 35;

    // Build up to 8 chronological buckets for simple line chart
    const bucketCount = Math.min(8, Math.max(2, Math.floor(total / 3)));
    const historyPoints: number[] = [];
    const chunkSize = Math.max(1, Math.floor(total / bucketCount));
    for (let i = 0; i < total; i += chunkSize) {
      const slice = sorted.slice(i, i + chunkSize);
      if (slice.length > 0) {
        const pct = Math.round(
          (slice.filter((x) => x.isCorrect).length / slice.length) * 100
        );
        historyPoints.push(pct);
      }
    }

    results.push({
      subject,
      chapter,
      attempts: total,
      correct,
      accuracy,
      avgTimeSec,
      eligible,
      status,
      trend,
      trendDelta,
      slowButCorrect,
      historyPoints: historyPoints.slice(-8),
    });
  });

  // Sort eligible worst-first, then pending chapters
  return results.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return a.accuracy - b.accuracy || b.attempts - a.attempts;
  });
}

// ISO Week key e.g. "2026-W49"
export function getIsoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getLevelInfo(xp: number): {
  level: number;
  title: string;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  const level = Math.floor(Math.sqrt(safeXp / 100)) + 1;
  const currentLevelXp = Math.pow(level - 1, 2) * 100;
  const nextLevelXp = Math.pow(level, 2) * 100;
  const span = Math.max(100, nextLevelXp - currentLevelXp);
  const progressPct = Math.min(100, Math.round(((safeXp - currentLevelXp) / span) * 100));

  const titles = [
    'Novice',
    'Scholar',
    'Contender',
    'Merit',
    'Ranker',
    'Maestro',
    'Olympian',
  ];
  const title = titles[Math.min(titles.length - 1, Math.floor((level - 1) / 2))];

  return {
    level,
    title,
    currentLevelXp,
    nextLevelXp,
    progressPct,
  };
}

// Deterministic Daily Challenge (10 mixed questions, identical for everyone on dateKey)
export function getDailyChallengeQuestions(questions: Question[], dateKey: string): Question[] {
  if (questions.length === 0) return [];

  // Mulberry32 PRNG seeded from dateKey
  let seed = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    seed ^= dateKey.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const rand = () => {
    seed += 0x6d2b79f5;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Sort deterministically by ID first so all clients start with identical array order
  const sorted = [...questions].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = sorted.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  }
  return sorted.slice(0, Math.min(10, sorted.length));
}

export interface MockExamPreset {
  id: string;
  title: string;
  subtitle: string;
  subjects: Subject[];
  totalCount: number;
  minutes: number;
  negativeMarking: boolean;
}

export const MOCK_EXAM_PRESETS: MockExamPreset[] = [
  {
    id: 'hsc-60',
    title: 'HSC Full Model Test',
    subtitle: 'Mixed Physics, Chemistry, Math & Biology',
    subjects: ['Physics', 'Chemistry', 'Math', 'Biology'],
    totalCount: 60,
    minutes: 45,
    negativeMarking: true,
  },
  {
    id: 'eng-40',
    title: 'Engineering Admission Mock',
    subtitle: 'BUET / CKRUET · Physics, Chemistry & Math',
    subjects: ['Physics', 'Chemistry', 'Math'],
    totalCount: 40,
    minutes: 35,
    negativeMarking: true,
  },
  {
    id: 'med-50',
    title: 'Medical Admission Mock',
    subtitle: 'MBBS Prep · Biology, Chemistry & Physics',
    subjects: ['Biology', 'Chemistry', 'Physics'],
    totalCount: 50,
    minutes: 40,
    negativeMarking: true,
  },
];
