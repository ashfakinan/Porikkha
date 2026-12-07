import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../config/firebase';
import type {
  AttemptRecord,
  BattleHistoryRecord,
  BookmarkRecord,
  LeaderboardEntry,
  MistakeRecord,
  PracticeSettings,
  Question,
  QuestionReport,
  ReportReason,
  SessionRecord,
  StudyAdviceCache,
  Subject,
  UserProfile,
} from '../types/models';
import { getIsoWeekKey, getLevelInfo } from '../utils/analytics';

const QUESTIONS_CACHE_KEY = 'porikkha_questions_cache_v1';
const SPACED_DAYS = [1, 3, 7, 14];

export function todayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function dateKeyOffset(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const currentWeek = getIsoWeekKey();
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const needsWeekReset = data.freezeResetWeek !== currentWeek || data.weeklyKey !== currentWeek;
      const streakFreezesLeft =
        data.freezeResetWeek !== currentWeek
          ? 1
          : typeof data.streakFreezesLeft === 'number'
          ? data.streakFreezesLeft
          : 1;
      const weeklyXp =
        data.weeklyKey !== currentWeek ? 0 : typeof data.weeklyXp === 'number' ? data.weeklyXp : 0;

      if (needsWeekReset) {
        await updateDoc(ref, {
          streakFreezesLeft,
          freezeResetWeek: currentWeek,
          weeklyXp,
          weeklyKey: currentWeek,
        });
      }

      return {
        uid: user.uid,
        name: data.name || user.displayName || 'Student',
        photo: data.photo || user.photoURL || '',
        streakCount: typeof data.streakCount === 'number' ? data.streakCount : 0,
        activeDates: Array.isArray(data.activeDates) ? data.activeDates : [],
        lastActiveDate: data.lastActiveDate || '',
        streakFreezesLeft,
        freezeResetWeek: currentWeek,
        lastChallengeDate: data.lastChallengeDate || '',
        xp: typeof data.xp === 'number' ? data.xp : 0,
        weeklyXp,
        weeklyKey: currentWeek,
        level: typeof data.level === 'number' ? data.level : 1,
        rewardCoins: typeof data.rewardCoins === 'number' ? data.rewardCoins : 0,
        subjectXp: data.subjectXp || {},
        leaderboardOptIn: data.leaderboardOptIn !== false,
        aiAdviceDate: data.aiAdviceDate || '',
        aiAdviceCount: typeof data.aiAdviceCount === 'number' ? data.aiAdviceCount : 0,
        aiAdviceCache: data.aiAdviceCache,
        aiExplainDate: data.aiExplainDate || '',
        aiExplainCount: typeof data.aiExplainCount === 'number' ? data.aiExplainCount : 0,
        createdAt: data.createdAt,
      };
    }

    const newProfile = {
      name: (user.displayName || 'Student').slice(0, 120),
      photo: (user.photoURL || '').slice(0, 500),
      streakCount: 0,
      activeDates: [] as string[],
      lastActiveDate: '',
      streakFreezesLeft: 1,
      freezeResetWeek: currentWeek,
      lastChallengeDate: '',
      xp: 0,
      weeklyXp: 0,
      weeklyKey: currentWeek,
      level: 1,
      rewardCoins: 0,
      subjectXp: {},
      leaderboardOptIn: true,
      aiAdviceDate: '',
      aiAdviceCount: 0,
      aiExplainDate: '',
      aiExplainCount: 0,
      createdAt: serverTimestamp(),
    };
    await setDoc(ref, newProfile);
    return {
      uid: user.uid,
      ...newProfile,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncLeaderboardProfile(profile: UserProfile): Promise<void> {
  const path = `leaderboard/${profile.uid}`;
  try {
    const ref = doc(db, 'leaderboard', profile.uid);
    if (!profile.leaderboardOptIn) {
      await deleteDoc(ref).catch(() => {});
      return;
    }
    await setDoc(ref, {
      uid: profile.uid,
      name: profile.name.slice(0, 120),
      photo: (profile.photo || '').slice(0, 500),
      xp: profile.xp || 0,
      weeklyXp: profile.weeklyXp || 0,
      weeklyKey: profile.weeklyKey || getIsoWeekKey(),
      level: profile.level || 1,
      subjectXp: profile.subjectXp || {},
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateLeaderboardOptIn(
  profile: UserProfile,
  optIn: boolean
): Promise<UserProfile> {
  const path = `users/${profile.uid}`;
  try {
    await updateDoc(doc(db, 'users', profile.uid), {
      leaderboardOptIn: optIn,
    });
    const updated = { ...profile, leaderboardOptIn: optIn };
    await syncLeaderboardProfile(updated);
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchLeaderboard(maxDocs = 50): Promise<LeaderboardEntry[]> {
  const path = 'leaderboard';
  try {
    const q = query(collection(db, 'leaderboard'), orderBy('xp', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as LeaderboardEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchQuestions(maxDocs = 500): Promise<Question[]> {
  const path = 'questions';
  try {
    const q = query(collection(db, 'questions'), orderBy('createdAt', 'desc'), limit(maxDocs));
    const snap = await getDocs(q);
    const items: Question[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        subject: data.subject,
        chapter: data.chapter,
        source: data.source,
        examName: data.examName || '',
        year: data.year || '',
        question: data.question,
        options: data.options,
        correctIndex: data.correctIndex,
        explanation: data.explanation || '',
        aiExplanation: data.aiExplanation || '',
        questionHash: data.questionHash,
        createdAt: data.createdAt,
      };
    });
    try {
      localStorage.setItem(QUESTIONS_CACHE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
    return items;
  } catch (error) {
    try {
      const cached = localStorage.getItem(QUESTIONS_CACHE_KEY);
      if (cached) {
        return JSON.parse(cached) as Question[];
      }
    } catch {
      // Ignore
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function cacheQuestionAiExplanation(
  questionId: string,
  aiExplanation: string
): Promise<void> {
  const path = `questions/${questionId}`;
  try {
    await updateDoc(doc(db, 'questions', questionId), {
      aiExplanation: aiExplanation.slice(0, 4000),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchUserMistakes(uid: string): Promise<MistakeRecord[]> {
  const path = 'mistakes';
  try {
    const q = query(
      collection(db, 'mistakes'),
      where('uid', '==', uid),
      orderBy('lastWrongAt', 'desc'),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: data.uid,
        questionId: data.questionId,
        subject: data.subject,
        chapter: data.chapter,
        wrongCount: data.wrongCount || 1,
        stage: typeof data.stage === 'number' ? data.stage : 0,
        consecutiveCorrect:
          typeof data.consecutiveCorrect === 'number' ? data.consecutiveCorrect : 0,
        lastWrongAt: data.lastWrongAt,
        nextReviewAt: data.nextReviewAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserBookmarks(uid: string): Promise<BookmarkRecord[]> {
  const path = 'bookmarks';
  try {
    const q = query(
      collection(db, 'bookmarks'),
      where('uid', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(300)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: data.uid,
        questionId: data.questionId,
        subject: data.subject,
        chapter: data.chapter,
        note: data.note || '',
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveBookmark(
  uid: string,
  question: Question,
  note: string,
  existingBookmark?: BookmarkRecord
): Promise<BookmarkRecord> {
  const id = `${uid}_${question.id}`;
  const path = `bookmarks/${id}`;
  try {
    const ref = doc(db, 'bookmarks', id);
    const cleanNote = note.trim().slice(0, 1000);
    if (existingBookmark) {
      await updateDoc(ref, {
        note: cleanNote,
        subject: question.subject,
        chapter: question.chapter,
        updatedAt: serverTimestamp(),
      });
      return { ...existingBookmark, note: cleanNote };
    }
    await setDoc(ref, {
      uid,
      questionId: question.id,
      subject: question.subject,
      chapter: question.chapter,
      note: cleanNote,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      uid,
      questionId: question.id,
      subject: question.subject,
      chapter: question.chapter,
      note: cleanNote,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBookmark(uid: string, questionId: string): Promise<void> {
  const id = `${uid}_${questionId}`;
  const path = `bookmarks/${id}`;
  try {
    await deleteDoc(doc(db, 'bookmarks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchUserSessions(uid: string): Promise<SessionRecord[]> {
  const path = 'sessions';
  try {
    const q = query(
      collection(db, 'sessions'),
      where('uid', '==', uid),
      orderBy('finishedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: data.uid,
        settings: data.settings,
        score: data.score,
        total: data.total,
        correctCount: data.correctCount ?? 0,
        wrongCount: data.wrongCount ?? 0,
        skippedCount: data.skippedCount ?? 0,
        timeTakenSec: data.timeTakenSec ?? 0,
        xpEarned: data.xpEarned ?? 0,
        startedAt: data.startedAt,
        finishedAt: data.finishedAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserAttempts(uid: string): Promise<AttemptRecord[]> {
  const path = 'attempts';
  try {
    const q = query(
      collection(db, 'attempts'),
      where('uid', '==', uid),
      orderBy('timestamp', 'desc'),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: data.uid,
        sessionId: data.sessionId,
        questionId: data.questionId,
        subject: data.subject,
        chapter: data.chapter,
        selectedIndex: data.selectedIndex,
        isCorrect: data.isCorrect,
        timeSpent: data.timeSpent,
        timestamp: data.timestamp,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveWrongMistake(
  uid: string,
  question: Question,
  existingMistakesMap?: Map<string, MistakeRecord>
): Promise<void> {
  const mistakeId = `${uid}_${question.id}`;
  const path = `mistakes/${mistakeId}`;
  try {
    const ref = doc(db, 'mistakes', mistakeId);
    const existing = existingMistakesMap?.get(question.id);
    let currentWrongCount = existing?.wrongCount ?? 0;
    let existsInDb = !!existing;
    if (!existing) {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        existsInDb = true;
        currentWrongCount = snap.data().wrongCount || 1;
      }
    }

    const nextWrongCount = currentWrongCount + 1;
    const nextReviewAt = Date.now() + SPACED_DAYS[0] * 24 * 60 * 60 * 1000;

    if (existsInDb) {
      await updateDoc(ref, {
        wrongCount: nextWrongCount,
        stage: 0,
        consecutiveCorrect: 0,
        lastWrongAt: serverTimestamp(),
        nextReviewAt,
        subject: question.subject,
        chapter: question.chapter,
      });
    } else {
      await setDoc(ref, {
        uid,
        questionId: question.id,
        subject: question.subject,
        chapter: question.chapter,
        wrongCount: 1,
        stage: 0,
        consecutiveCorrect: 0,
        lastWrongAt: serverTimestamp(),
        nextReviewAt,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeMistake(uid: string, questionId: string): Promise<void> {
  const mistakeId = `${uid}_${questionId}`;
  const path = `mistakes/${mistakeId}`;
  try {
    await deleteDoc(doc(db, 'mistakes', mistakeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function awardBattleXp(
  profile: UserProfile,
  xpDelta: number,
  subject: Subject
): Promise<UserProfile> {
  const currentWeek = getIsoWeekKey();
  const nextXp = (profile.xp || 0) + xpDelta;
  const nextWeeklyXp =
    (profile.weeklyKey === currentWeek ? profile.weeklyXp || 0 : 0) + xpDelta;
  const nextLevel = getLevelInfo(nextXp).level;
  const nextCoins = Math.floor(nextXp / 10);
  const nextSubjXp = {
    ...(profile.subjectXp || {}),
    [subject]: ((profile.subjectXp || {})[subject] || 0) + xpDelta,
  };

  await updateDoc(doc(db, 'users', profile.uid), {
    xp: nextXp,
    weeklyXp: nextWeeklyXp,
    weeklyKey: currentWeek,
    level: nextLevel,
    rewardCoins: nextCoins,
    subjectXp: nextSubjXp,
  });

  const updated: UserProfile = {
    ...profile,
    xp: nextXp,
    weeklyXp: nextWeeklyXp,
    weeklyKey: currentWeek,
    level: nextLevel,
    rewardCoins: nextCoins,
    subjectXp: nextSubjXp,
  };
  await syncLeaderboardProfile(updated);
  return updated;
}

export async function recordPracticeSession(params: {
  uid: string;
  profile: UserProfile | null;
  settings: PracticeSettings;
  questions: Question[];
  answers: number[];
  timesSpent: number[];
  totalElapsedSec: number;
  existingMistakes: MistakeRecord[];
}): Promise<{
  sessionId: string;
  score: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  xpEarned: number;
  updatedProfile?: UserProfile;
}> {
  const {
    uid,
    profile,
    settings,
    questions,
    answers,
    timesSpent,
    totalElapsedSec,
    existingMistakes,
  } = params;
  const sessionRef = doc(collection(db, 'sessions'));
  const sessionId = sessionRef.id;

  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  const subjectCorrectCounts: Partial<Record<Subject, number>> = {};

  questions.forEach((q, i) => {
    const ans = answers[i] ?? -1;
    if (ans === -1) skippedCount++;
    else if (ans === q.correctIndex) {
      correctCount++;
      subjectCorrectCounts[q.subject] = (subjectCorrectCounts[q.subject] || 0) + 1;
    } else {
      wrongCount++;
    }
  });

  const score = Number(
    (correctCount - (settings.negativeMarking ? wrongCount * 0.25 : 0)).toFixed(2)
  );
  const completionBonus = settings.isDailyChallenge ? 50 : settings.isMockExam ? 60 : 25;
  const xpEarned = correctCount * 10 + completionBonus;

  try {
    const batch = writeBatch(db);

    batch.set(sessionRef, {
      uid,
      settings: {
        subject: settings.subject,
        chapter: settings.chapter,
        source: settings.source,
        count: settings.count,
        timerMinutes: settings.timerMinutes,
        negativeMarking: settings.negativeMarking,
        isMistakeRetry: !!settings.isMistakeRetry,
        isDailyChallenge: !!settings.isDailyChallenge,
        isMockExam: !!settings.isMockExam,
        mockExamTitle: settings.mockExamTitle || '',
      },
      score,
      total: questions.length,
      correctCount,
      wrongCount,
      skippedCount,
      timeTakenSec: Math.max(0, Math.round(totalElapsedSec)),
      xpEarned,
      startedAt: serverTimestamp(),
      finishedAt: serverTimestamp(),
    });

    const mistakesMap = new Map(existingMistakes.map((m) => [m.questionId, m]));

    questions.forEach((q, i) => {
      const selected = answers[i] ?? -1;
      const isCorrect = selected === q.correctIndex;
      const attemptRef = doc(collection(db, 'attempts'));

      batch.set(attemptRef, {
        uid,
        sessionId,
        questionId: q.id,
        subject: q.subject,
        chapter: q.chapter,
        selectedIndex: selected,
        isCorrect,
        timeSpent: Math.max(0, Math.round(timesSpent[i] ?? 0)),
        timestamp: serverTimestamp(),
      });

      const mistakeId = `${uid}_${q.id}`;
      const mRef = doc(db, 'mistakes', mistakeId);
      const existingM = mistakesMap.get(q.id);

      if (selected !== -1 && !isCorrect) {
        // Wrong answer -> reset spaced repetition stage to 0 (1 day), consecutiveCorrect = 0
        const nextCount = (existingM?.wrongCount ?? 0) + 1;
        const nextReviewAt = Date.now() + SPACED_DAYS[0] * 24 * 60 * 60 * 1000;

        if (existingM) {
          batch.update(mRef, {
            wrongCount: nextCount,
            stage: 0,
            consecutiveCorrect: 0,
            lastWrongAt: serverTimestamp(),
            nextReviewAt,
            subject: q.subject,
            chapter: q.chapter,
          });
        } else {
          batch.set(mRef, {
            uid,
            questionId: q.id,
            subject: q.subject,
            chapter: q.chapter,
            wrongCount: 1,
            stage: 0,
            consecutiveCorrect: 0,
            lastWrongAt: serverTimestamp(),
            nextReviewAt,
          });
        }
      } else if (isCorrect && existingM) {
        // Correct answer on a tracked mistake -> spaced repetition progression
        const nextConsec = (existingM.consecutiveCorrect ?? 0) + 1;
        if (nextConsec >= 2) {
          batch.delete(mRef);
        } else {
          const nextStage = Math.min(3, (existingM.stage ?? 0) + 1);
          const delayDays = SPACED_DAYS[nextStage];
          batch.update(mRef, {
            stage: nextStage,
            consecutiveCorrect: nextConsec,
            nextReviewAt: Date.now() + delayDays * 24 * 60 * 60 * 1000,
          });
        }
      }
    });

    await batch.commit();

    // Update user streak (with weekly freeze), daily challenge flag, XP, and leaderboard
    let updatedProfile = profile || undefined;
    if (profile) {
      const today = todayDateKey();
      const yesterday = dateKeyOffset(1);
      const twoDaysAgo = dateKeyOffset(2);
      const currentWeek = getIsoWeekKey();

      const activeDates = Array.isArray(profile.activeDates) ? [...profile.activeDates] : [];
      let nextStreak = profile.streakCount || 0;
      let freezesLeft =
        profile.freezeResetWeek === currentWeek ? profile.streakFreezesLeft ?? 1 : 1;
      let streakBonusXp = 0;

      if (!activeDates.includes(today)) {
        activeDates.push(today);
        if (profile.lastActiveDate === yesterday) {
          nextStreak += 1;
        } else if (profile.lastActiveDate === twoDaysAgo && freezesLeft > 0) {
          // Consume 1 weekly streak freeze automatically
          freezesLeft -= 1;
          nextStreak += 1;
        } else {
          nextStreak = 1;
        }
        streakBonusXp = 15;
      }

      const trimmedDates = activeDates.slice(-90);
      const totalXpDelta = xpEarned + streakBonusXp;
      const nextXp = (profile.xp || 0) + totalXpDelta;
      const nextWeeklyXp =
        (profile.weeklyKey === currentWeek ? profile.weeklyXp || 0 : 0) + totalXpDelta;
      const nextLevel = getLevelInfo(nextXp).level;
      const nextCoins = Math.floor(nextXp / 10);

      const nextSubjXp: Partial<Record<Subject, number>> = { ...(profile.subjectXp || {}) };
      (Object.entries(subjectCorrectCounts) as [Subject, number][]).forEach(([subj, cnt]) => {
        nextSubjXp[subj] = (nextSubjXp[subj] || 0) + cnt * 10;
      });

      const nextChallengeDate = settings.isDailyChallenge ? today : profile.lastChallengeDate || '';

      await updateDoc(doc(db, 'users', uid), {
        streakCount: nextStreak,
        activeDates: trimmedDates,
        lastActiveDate: today,
        streakFreezesLeft: freezesLeft,
        freezeResetWeek: currentWeek,
        lastChallengeDate: nextChallengeDate,
        xp: nextXp,
        weeklyXp: nextWeeklyXp,
        weeklyKey: currentWeek,
        level: nextLevel,
        rewardCoins: nextCoins,
        subjectXp: nextSubjXp,
      });

      updatedProfile = {
        ...profile,
        streakCount: nextStreak,
        activeDates: trimmedDates,
        lastActiveDate: today,
        streakFreezesLeft: freezesLeft,
        freezeResetWeek: currentWeek,
        lastChallengeDate: nextChallengeDate,
        xp: nextXp,
        weeklyXp: nextWeeklyXp,
        weeklyKey: currentWeek,
        level: nextLevel,
        rewardCoins: nextCoins,
        subjectXp: nextSubjXp,
      };

      await syncLeaderboardProfile(updatedProfile);
    }

    return {
      sessionId,
      score,
      correctCount,
      wrongCount,
      skippedCount,
      xpEarned,
      updatedProfile,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sessions');
  }
}

export async function saveStudyAdviceUsage(
  profile: UserProfile,
  cache: StudyAdviceCache
): Promise<UserProfile> {
  const today = todayDateKey();
  const nextCount = profile.aiAdviceDate === today ? (profile.aiAdviceCount || 0) + 1 : 1;
  await updateDoc(doc(db, 'users', profile.uid), {
    aiAdviceDate: today,
    aiAdviceCount: nextCount,
    aiAdviceCache: cache,
  });
  return {
    ...profile,
    aiAdviceDate: today,
    aiAdviceCount: nextCount,
    aiAdviceCache: cache,
  };
}

export async function saveAiExplainUsage(profile: UserProfile): Promise<UserProfile> {
  const today = todayDateKey();
  const nextCount = profile.aiExplainDate === today ? (profile.aiExplainCount || 0) + 1 : 1;
  await updateDoc(doc(db, 'users', profile.uid), {
    aiExplainDate: today,
    aiExplainCount: nextCount,
  });
  return {
    ...profile,
    aiExplainDate: today,
    aiExplainCount: nextCount,
  };
}

export async function submitQuestionReport(params: {
  uid: string;
  question: Question;
  reason: ReportReason;
  note: string;
}): Promise<void> {
  const path = 'reports';
  try {
    await addDoc(collection(db, 'reports'), {
      uid: params.uid,
      questionId: params.question.id,
      subject: params.question.subject,
      chapter: params.question.chapter.slice(0, 120),
      reason: params.reason,
      note: params.note.trim().slice(0, 500),
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchBattleHistory(uid: string): Promise<BattleHistoryRecord[]> {
  const path = 'battleHistory';
  try {
    const q = query(
      collection(db, 'battleHistory'),
      where('playerUids', 'array-contains', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        roomCode: data.roomCode,
        subject: data.subject,
        source: data.source,
        totalQuestions: data.totalQuestions,
        playerUids: data.playerUids,
        rankings: data.rankings,
        createdAt: data.createdAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllReports(): Promise<QuestionReport[]> {
  const path = 'reports';
  try {
    const q = query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: data.uid,
        questionId: data.questionId,
        subject: data.subject,
        chapter: data.chapter,
        reason: data.reason,
        note: data.note || '',
        status: data.status,
        createdAt: data.createdAt,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
