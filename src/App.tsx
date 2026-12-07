import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { BookOpen, Home, Swords, Target, User as UserIcon } from 'lucide-react';
import { ADMIN_EMAIL, isAdminUser } from './config/admin';
import { auth, googleProvider, testConnection } from './config/firebase';
import {
  awardBattleXp,
  cacheQuestionAiExplanation,
  deleteBookmark,
  ensureUserProfile,
  fetchAllReports,
  fetchBattleHistory,
  fetchQuestions,
  fetchUserAttempts,
  fetchUserBookmarks,
  fetchUserMistakes,
  fetchUserSessions,
  recordPracticeSession,
  removeMistake,
  saveAiExplainUsage,
  saveBookmark,
  saveWrongMistake,
  submitQuestionReport,
  todayDateKey,
} from './services/firestoreService';
import type {
  AttemptRecord,
  BattleHistoryRecord,
  BookmarkRecord,
  MistakeRecord,
  PracticeSettings,
  Question,
  QuestionReport,
  ReportReason,
  SessionRecord,
  SourceFilter,
  Subject,
  UserProfile,
} from './types/models';
import { getDailyChallengeQuestions, type MockExamPreset } from './utils/analytics';
import { copy, type Lang } from './utils/i18n';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { HomeView } from './components/student/HomeView';
import { SetupView } from './components/student/SetupView';
import { PracticeView } from './components/student/PracticeView';
import { ResultView } from './components/student/ResultView';
import { MistakesView } from './components/student/MistakesView';
import { HistoryView } from './components/student/HistoryView';
import { ProfileView } from './components/student/ProfileView';

// Lazy-loaded heavy views for mobile low-data performance
const WeakZoneView = React.lazy(() =>
  import('./components/student/WeakZoneView').then((m) => ({ default: m.WeakZoneView }))
);
const MockExamView = React.lazy(() =>
  import('./components/student/MockExamView').then((m) => ({ default: m.MockExamView }))
);
const SavedView = React.lazy(() =>
  import('./components/student/SavedView').then((m) => ({ default: m.SavedView }))
);
const LeaderboardView = React.lazy(() =>
  import('./components/student/LeaderboardView').then((m) => ({ default: m.LeaderboardView }))
);
const ProgressView = React.lazy(() =>
  import('./components/student/ProgressView').then((m) => ({ default: m.ProgressView }))
);
const BattleView = React.lazy(() =>
  import('./components/student/BattleView').then((m) => ({ default: m.BattleView }))
);
const AdminPanel = React.lazy(() =>
  import('./components/admin/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);

type NavTab = 'home' | 'weak' | 'mistakes' | 'battle' | 'profile';
type StudentScreen =
  | NavTab
  | 'setup'
  | 'practice'
  | 'result'
  | 'mock'
  | 'saved'
  | 'leaderboard'
  | 'progress'
  | 'history';

interface SavedDraftPractice {
  settings: PracticeSettings;
  questionIds: string[];
  index: number;
  answers: number[];
  times: number[];
  secondsLeft: number;
  startedAtIso: string;
}

const DRAFT_KEY = 'porikkha_active_practice_v1';
const DAILY_AI_EXPLAIN_LIMIT = 10;

const LazyFallback = () => (
  <div className="py-12 text-center font-mono-num text-sm" style={{ color: 'var(--muted)' }}>
    Loading…
  </div>
);

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const r = params.get('room');
    return r && /^[A-Za-z0-9]{6}$/.test(r) ? r.toUpperCase() : null;
  });

  // Theme & language
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('porikkha_theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });
  const [lang, setLang] = useState<Lang>(() =>
    localStorage.getItem('porikkha_lang') === 'bn' ? 'bn' : 'en'
  );

  // Auth & user data
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(true);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [battleHistory, setBattleHistory] = useState<BattleHistoryRecord[]>([]);
  const [reports, setReports] = useState<QuestionReport[]>([]);
  const [loadingUserData, setLoadingUserData] = useState(false);
  const [authError, setAuthError] = useState('');

  // Student UI state
  const [screen, setScreen] = useState<StudentScreen>(() =>
    initialRoomCode ? 'battle' : 'home'
  );
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('both');
  const [setupContext, setSetupContext] = useState<{
    subject: Subject | 'Mistakes';
    chapter: string;
    source: SourceFilter;
    pool: Question[];
    isMistakeRetry: boolean;
  } | null>(null);

  const [activePractice, setActivePractice] = useState<{
    settings: PracticeSettings;
    questions: Question[];
    index: number;
    answers: number[];
    times: number[];
    secondsLeft?: number;
    startedAt: Date;
  } | null>(null);

  const [lastResult, setLastResult] = useState<{
    questions: Question[];
    answers: number[];
    settings: PracticeSettings;
    score: number;
    correctCount: number;
    wrongCount: number;
    skippedCount: number;
    timeTakenSec: number;
    xpEarned?: number;
  } | null>(null);

  const [savedDraft, setSavedDraft] = useState<SavedDraftPractice | null>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      return raw ? (JSON.parse(raw) as SavedDraftPractice) : null;
    } catch {
      return null;
    }
  });

  const bookmarksMap = useMemo(
    () => new Map(bookmarks.map((b) => [b.questionId, b])),
    [bookmarks]
  );

  const aiExplainRemaining = useMemo(() => {
    const today = todayDateKey();
    const used = profile?.aiExplainDate === today ? profile?.aiExplainCount || 0 : 0;
    return Math.max(0, DAILY_AI_EXPLAIN_LIMIT - used);
  }, [profile]);

  // Sync theme on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('porikkha_theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    localStorage.setItem('porikkha_lang', lang);
  }, [lang]);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigatePath = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
    }
    window.scrollTo(0, 0);
  }, []);

  // Boot connection check & initial question bank fetch
  useEffect(() => {
    testConnection();
    fetchQuestions()
      .then((qs) => setQuestions(qs))
      .catch(() => {})
      .finally(() => setLoadingQuestions(false));
  }, []);

  const loadUserData = useCallback(async (u: User) => {
    setLoadingUserData(true);
    try {
      const [prof, mList, bmList, sList, aList, bList] = await Promise.all([
        ensureUserProfile(u),
        fetchUserMistakes(u.uid),
        fetchUserBookmarks(u.uid),
        fetchUserSessions(u.uid),
        fetchUserAttempts(u.uid),
        fetchBattleHistory(u.uid),
      ]);
      setProfile(prof);
      setMistakes(mList);
      setBookmarks(bmList);
      setSessions(sList);
      setAttempts(aList);
      setBattleHistory(bList);

      if (isAdminUser(u)) {
        const repList = await fetchAllReports();
        setReports(repList);
      } else {
        setReports([]);
      }
    } catch {
      // Handled gracefully by offline cache
    } finally {
      setLoadingUserData(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        loadUserData(u);
      } else {
        setProfile(null);
        setMistakes([]);
        setBookmarks([]);
        setSessions([]);
        setAttempts([]);
        setBattleHistory([]);
        setReports([]);
      }
    });
    return unsub;
  }, [loadUserData]);

  const adminAllowed = isAdminUser(user);
  const isAdminRoute = pathname === '/admin' || pathname === '/admin/';

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed');
    }
  };

  const handleSwitchAdminAccount = async () => {
    setAuthError('');
    try {
      await signOut(auth);
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setScreen('home');
    if (isAdminRoute) navigatePath('/');
  };

  const reloadAllData = async () => {
    const qs = await fetchQuestions();
    setQuestions(qs);
    if (user) {
      await loadUserData(user);
    }
  };

  // Start Setup from Home chapter tap
  const handleSelectChapter = (subject: Subject, chapter: string) => {
    const pool = questions.filter((q) => {
      if (q.subject !== subject) return false;
      if (sourceFilter !== 'both' && q.source !== sourceFilter) return false;
      if (chapter !== 'All Chapters' && q.chapter !== chapter) return false;
      return true;
    });
    setSetupContext({
      subject,
      chapter,
      source: sourceFilter,
      pool,
      isMistakeRetry: false,
    });
    setScreen('setup');
    window.scrollTo(0, 0);
  };

  // Start Setup from Mistakes retry
  const handleRetryMistakes = (
    filteredQuestions: Question[],
    subjectLabel: Subject | 'Mistakes',
    chapterLabel: string
  ) => {
    setSetupContext({
      subject: subjectLabel,
      chapter: chapterLabel,
      source: 'both',
      pool: filteredQuestions,
      isMistakeRetry: true,
    });
    setScreen('setup');
    window.scrollTo(0, 0);
  };

  const launchPracticeDirectly = (settings: PracticeSettings, picked: Question[]) => {
    setActivePractice({
      settings,
      questions: picked,
      index: 0,
      answers: Array(picked.length).fill(-1),
      times: Array(picked.length).fill(0),
      secondsLeft: settings.timerMinutes > 0 ? settings.timerMinutes * 60 : undefined,
      startedAt: new Date(),
    });
    setScreen('practice');
    window.scrollTo(0, 0);
  };

  const handleStartPractice = (settings: PracticeSettings) => {
    if (!setupContext) return;
    const shuffled = [...setupContext.pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const picked = shuffled.slice(0, settings.count);
    launchPracticeDirectly(settings, picked);
  };

  const handleStartDailyChallenge = () => {
    const today = todayDateKey();
    const dailyQs = getDailyChallengeQuestions(questions, today);
    if (dailyQs.length === 0) return;
    launchPracticeDirectly(
      {
        subject: 'Daily',
        chapter: `Daily Challenge (${today})`,
        source: 'both',
        count: dailyQs.length,
        timerMinutes: 10,
        negativeMarking: true,
        isDailyChallenge: true,
      },
      dailyQs
    );
  };

  const handleStartMockExam = (preset: MockExamPreset, picked: Question[]) => {
    if (picked.length === 0) return;
    launchPracticeDirectly(
      {
        subject: 'Mock',
        chapter: preset.title,
        source: 'both',
        count: picked.length,
        timerMinutes: preset.minutes,
        negativeMarking: true,
        isMockExam: true,
        mockExamTitle: preset.title,
      },
      picked
    );
  };

  const handleFixWeakChapter = (subject: Subject, chapter: string, fixQuestions: Question[]) => {
    if (fixQuestions.length === 0) return;
    launchPracticeDirectly(
      {
        subject,
        chapter: `Fix: ${chapter}`,
        source: 'both',
        count: fixQuestions.length,
        timerMinutes: 0,
        negativeMarking: true,
      },
      fixQuestions
    );
  };

  const handlePracticeSaved = (savedQuestions: Question[]) => {
    if (savedQuestions.length === 0) return;
    launchPracticeDirectly(
      {
        subject: 'Mock',
        chapter: 'Saved Bookmarks',
        source: 'both',
        count: savedQuestions.length,
        timerMinutes: 0,
        negativeMarking: false,
      },
      savedQuestions
    );
  };

  const handleSaveDraft = useCallback(
    (state: { index: number; answers: number[]; times: number[]; secondsLeft: number }) => {
      if (!activePractice) return;
      const draft: SavedDraftPractice = {
        settings: activePractice.settings,
        questionIds: activePractice.questions.map((q) => q.id),
        index: state.index,
        answers: state.answers,
        times: state.times,
        secondsLeft: state.secondsLeft,
        startedAtIso: activePractice.startedAt.toISOString(),
      };
      setSavedDraft(draft);
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // Ignore
      }
    },
    [activePractice]
  );

  const handleResumeDraft = () => {
    if (!savedDraft) return;
    const qMap = new Map(questions.map((q) => [q.id, q]));
    const restoredQs = savedDraft.questionIds
      .map((id) => qMap.get(id))
      .filter((q): q is Question => !!q);
    if (restoredQs.length === 0) {
      localStorage.removeItem(DRAFT_KEY);
      setSavedDraft(null);
      return;
    }
    setActivePractice({
      settings: savedDraft.settings,
      questions: restoredQs,
      index: Math.min(savedDraft.index, restoredQs.length - 1),
      answers: savedDraft.answers,
      times: savedDraft.times,
      secondsLeft: savedDraft.secondsLeft,
      startedAt: new Date(savedDraft.startedAtIso),
    });
    setScreen('practice');
    window.scrollTo(0, 0);
  };

  const handleToggleBookmark = async (q: Question, note: string) => {
    if (!user) {
      await handleSignIn();
      return;
    }
    const existing = bookmarksMap.get(q.id);
    // If called with empty note when already bookmarked and same note, update or allow saving note
    if (existing && note === '' && existing.note === '') {
      await deleteBookmark(user.uid, q.id);
      setBookmarks((prev) => prev.filter((b) => b.questionId !== q.id));
      return;
    }
    const saved = await saveBookmark(user.uid, q, note);
    setBookmarks((prev) => {
      const rest = prev.filter((b) => b.questionId !== q.id);
      return [saved, ...rest];
    });
  };

  const handleDeleteBookmark = async (questionId: string) => {
    if (!user) return;
    await deleteBookmark(user.uid, questionId);
    setBookmarks((prev) => prev.filter((b) => b.questionId !== questionId));
  };

  const handleExplainWithAi = async (q: Question): Promise<string> => {
    if (q.aiExplanation && q.aiExplanation.trim().length > 0) {
      return q.aiExplanation;
    }
    if (!user || !profile) {
      await handleSignIn();
      throw new Error('Please sign in first.');
    }
    if (aiExplainRemaining <= 0) {
      throw new Error(`Daily limit reached (${DAILY_AI_EXPLAIN_LIMIT}/day).`);
    }

    const res = await fetch('/api/ai/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uid: user.uid,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        subject: q.subject,
        chapter: q.chapter,
        lang,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Could not generate explanation');
    }

    const explanation = String(data.explanation || '').trim();
    if (!explanation) throw new Error('Empty explanation returned');

    // Cache on question doc + update local state + save daily usage count
    await cacheQuestionAiExplanation(q.id, explanation).catch(() => {});
    setQuestions((prev) =>
      prev.map((item) => (item.id === q.id ? { ...item, aiExplanation: explanation } : item))
    );
    const updatedProf = await saveAiExplainUsage(profile);
    setProfile(updatedProf);

    return explanation;
  };

  const handleFinishPractice = async (
    answers: number[],
    timesSpent: number[],
    totalElapsedSec: number
  ) => {
    if (!activePractice) return;
    localStorage.removeItem(DRAFT_KEY);
    setSavedDraft(null);

    let correctCount = 0;
    let wrongCount = 0;
    let skippedCount = 0;
    activePractice.questions.forEach((q, i) => {
      const a = answers[i] ?? -1;
      if (a === -1) skippedCount++;
      else if (a === q.correctIndex) correctCount++;
      else wrongCount++;
    });

    const score = Number(
      (
        correctCount -
        (activePractice.settings.negativeMarking ? wrongCount * 0.25 : 0)
      ).toFixed(2)
    );

    setLastResult({
      questions: activePractice.questions,
      answers,
      settings: activePractice.settings,
      score,
      correctCount,
      wrongCount,
      skippedCount,
      timeTakenSec: totalElapsedSec,
    });
    setScreen('result');
    window.scrollTo(0, 0);

    if (user) {
      try {
        const res = await recordPracticeSession({
          uid: user.uid,
          profile,
          settings: activePractice.settings,
          questions: activePractice.questions,
          answers,
          timesSpent,
          totalElapsedSec,
          existingMistakes: mistakes,
        });
        if (res.updatedProfile) setProfile(res.updatedProfile);
        setLastResult((prev) => (prev ? { ...prev, xpEarned: res.xpEarned } : prev));
        const [mList, sList, aList] = await Promise.all([
          fetchUserMistakes(user.uid),
          fetchUserSessions(user.uid),
          fetchUserAttempts(user.uid),
        ]);
        setMistakes(mList);
        setSessions(sList);
        setAttempts(aList);
      } catch {
        // Offline persistence queues Firestore writes automatically
      }
    }
  };

  // RENDER /admin ROUTE WITH STRICT GATE
  if (isAdminRoute) {
    if (!authReady) {
      return (
        <div className="min-h-screen flex items-center justify-center font-mono-num text-sm">
          Verifying admin access...
        </div>
      );
    }

    if (!user) {
      return (
        <div className="porikkha-shell">
          <OfflineIndicator />
          <main className="px-5 py-12">
            <div className="porikkha-eyebrow">Restricted Access</div>
            <h1 className="porikkha-h1 mt-1">Porikkha Admin</h1>
            <div className="porikkha-cont mt-5">
              <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                Sign in with the authorized administrator Google account (
                <span className="font-mono-num">{ADMIN_EMAIL}</span>) to continue.
              </p>
              {authError && (
                <p className="text-xs mb-3" style={{ color: 'var(--bad)' }}>
                  {authError}
                </p>
              )}
              <button type="button" className="porikkha-btn" onClick={handleSignIn}>
                Continue with Google
              </button>
              <button
                type="button"
                className="porikkha-btn ghost mt-2.5"
                onClick={() => navigatePath('/')}
              >
                Return to student app
              </button>
            </div>
          </main>
        </div>
      );
    }

    if (!adminAllowed) {
      return (
        <div className="porikkha-shell">
          <OfflineIndicator />
          <main className="px-5 py-12">
            <div className="porikkha-eyebrow" style={{ color: 'var(--bad)' }}>
              Access Denied · 403
            </div>
            <h1 className="porikkha-h1 mt-1">Unauthorized Account</h1>
            <div className="porikkha-cont mt-5">
              <p className="text-sm mb-2">
                Signed in as <span className="font-mono-num font-semibold">{user.email}</span>.
              </p>
              <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
                Only <span className="font-mono-num">{ADMIN_EMAIL}</span> is permitted to access
                the Porikkha admin panel.
              </p>
              {authError && (
                <p className="text-xs mb-3" style={{ color: 'var(--bad)' }}>
                  {authError}
                </p>
              )}
              <button
                type="button"
                className="porikkha-btn"
                onClick={handleSwitchAdminAccount}
              >
                Switch Google account
              </button>
              <button
                type="button"
                className="porikkha-btn ghost mt-2.5"
                onClick={() => navigatePath('/')}
              >
                Return to student app
              </button>
            </div>
          </main>
        </div>
      );
    }

    return (
      <>
        <OfflineIndicator />
        <Suspense fallback={<LazyFallback />}>
          <AdminPanel
            user={user}
            questions={questions}
            reports={reports}
            dark={dark}
            onToggleTheme={() => setDark(!dark)}
            onExitAdmin={() => navigatePath('/')}
            onReloadData={reloadAllData}
          />
        </Suspense>
      </>
    );
  }

  // STUDENT APP
  const t = copy[lang];
  const activeTab: NavTab =
    screen === 'setup' ||
    screen === 'practice' ||
    screen === 'result' ||
    screen === 'mock' ||
    screen === 'saved' ||
    screen === 'leaderboard' ||
    screen === 'progress' ||
    screen === 'history'
      ? 'home'
      : screen;

  const navItems: { id: NavTab; label: string; icon: typeof Home }[] = [
    { id: 'home', label: t.home, icon: Home },
    { id: 'weak', label: t.weak, icon: Target },
    { id: 'mistakes', label: t.mistakes, icon: BookOpen },
    { id: 'battle', label: t.battle, icon: Swords },
    { id: 'profile', label: t.profile, icon: UserIcon },
  ];

  return (
    <div className="porikkha-shell">
      <OfflineIndicator />
      <header className="porikkha-header">
        <button
          type="button"
          className="porikkha-logo"
          onClick={() => {
            setScreen('home');
            window.scrollTo(0, 0);
          }}
        >
          Porikkha<span>.</span>
        </button>
        <div className="flex items-center gap-1.5">
          <PWAInstallButton compact />
          <button
            type="button"
            className="porikkha-chip on"
            onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}
            aria-label="Toggle language"
          >
            {lang === 'en' ? 'EN' : 'বাং'}
          </button>
          <button
            type="button"
            className="porikkha-chip"
            onClick={() => setDark(!dark)}
            aria-label="Toggle dark mode"
          >
            {dark ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      {authError && (
        <div
          className="mx-5 mt-3 p-3 text-xs"
          style={{ border: '1px solid var(--bad)', color: 'var(--bad)' }}
        >
          {authError}
        </div>
      )}

      <main className="px-5 py-6">
        {screen === 'home' && (
          <HomeView
            user={user}
            profile={profile}
            questions={questions}
            loadingQuestions={loadingQuestions}
            mistakes={mistakes}
            bookmarksCount={bookmarks.length}
            sourceFilter={sourceFilter}
            onChangeSourceFilter={setSourceFilter}
            onSelectChapter={(subj, ch) => handleSelectChapter(subj, ch)}
            hasResumeSession={!!savedDraft}
            resumeLabel={
              savedDraft
                ? `${savedDraft.settings.subject} · ${savedDraft.settings.chapter}`
                : undefined
            }
            resumeProgress={
              savedDraft
                ? ((savedDraft.index + 1) / Math.max(1, savedDraft.questionIds.length)) * 100
                : 0
            }
            onQuickResume={handleResumeDraft}
            onStartDailyChallenge={handleStartDailyChallenge}
            onOpenMockExam={() => setScreen('mock')}
            onOpenWeakZone={() => setScreen('weak')}
            onOpenSaved={() => setScreen('saved')}
            onOpenLeaderboard={() => setScreen('leaderboard')}
            onOpenProgress={() => setScreen('progress')}
            onOpenHistory={() => setScreen('history')}
            onOpenDueMistakes={() => setScreen('mistakes')}
            lang={lang}
            isAdmin={adminAllowed}
            onOpenAdmin={() => navigatePath('/admin')}
            onSignIn={handleSignIn}
          />
        )}

        {screen === 'weak' && (
          <Suspense fallback={<LazyFallback />}>
            <WeakZoneView
              user={user}
              profile={profile}
              questions={questions}
              attempts={attempts}
              mistakes={mistakes}
              lang={lang}
              onFixChapter={handleFixWeakChapter}
              onProfileUpdated={setProfile}
              onSignIn={handleSignIn}
            />
          </Suspense>
        )}

        {screen === 'mock' && (
          <Suspense fallback={<LazyFallback />}>
            <MockExamView
              questions={questions}
              onStartMockExam={handleStartMockExam}
              onBack={() => setScreen('home')}
            />
          </Suspense>
        )}

        {screen === 'saved' && (
          <Suspense fallback={<LazyFallback />}>
            <SavedView
              bookmarks={bookmarks}
              questions={questions}
              loading={loadingUserData}
              onUpdateNote={handleToggleBookmark}
              onDeleteBookmark={handleDeleteBookmark}
              onPracticeSaved={handlePracticeSaved}
              onBack={() => setScreen('home')}
            />
          </Suspense>
        )}

        {screen === 'leaderboard' && (
          <Suspense fallback={<LazyFallback />}>
            <LeaderboardView
              user={user}
              profile={profile}
              onProfileUpdated={setProfile}
              onSignIn={handleSignIn}
              onBack={() => setScreen('home')}
            />
          </Suspense>
        )}

        {screen === 'progress' && (
          <Suspense fallback={<LazyFallback />}>
            <ProgressView
              profile={profile}
              attempts={attempts}
              sessions={sessions}
              questions={questions}
              onBack={() => setScreen('home')}
            />
          </Suspense>
        )}

        {screen === 'setup' && setupContext && (
          <SetupView
            subject={setupContext.subject}
            chapter={setupContext.chapter}
            source={setupContext.source}
            maxAvailable={setupContext.pool.length}
            isMistakeRetry={setupContext.isMistakeRetry}
            onBack={() => setScreen(setupContext.isMistakeRetry ? 'mistakes' : 'home')}
            onStart={handleStartPractice}
            lang={lang}
          />
        )}

        {screen === 'practice' && activePractice && (
          <PracticeView
            questions={activePractice.questions}
            settings={activePractice.settings}
            bookmarksMap={bookmarksMap}
            aiExplainRemaining={aiExplainRemaining}
            initialIndex={activePractice.index}
            initialAnswers={activePractice.answers}
            initialTimes={activePractice.times}
            initialSecondsLeft={activePractice.secondsLeft}
            onProgressSave={handleSaveDraft}
            onFinish={handleFinishPractice}
            onToggleBookmark={handleToggleBookmark}
            onExplainWithAi={handleExplainWithAi}
            onReportQuestion={async (q, reason: ReportReason, note: string) => {
              if (!user) {
                await handleSignIn();
                return;
              }
              await submitQuestionReport({ uid: user.uid, question: q, reason, note });
            }}
            onQuit={() => {
              localStorage.removeItem(DRAFT_KEY);
              setSavedDraft(null);
              setScreen('home');
            }}
            lang={lang}
          />
        )}

        {screen === 'result' && lastResult && (
          <ResultView
            questions={lastResult.questions}
            answers={lastResult.answers}
            settings={lastResult.settings}
            score={lastResult.score}
            correctCount={lastResult.correctCount}
            wrongCount={lastResult.wrongCount}
            skippedCount={lastResult.skippedCount}
            timeTakenSec={lastResult.timeTakenSec}
            xpEarned={lastResult.xpEarned}
            bookmarksMap={bookmarksMap}
            aiExplainRemaining={aiExplainRemaining}
            onExplainWithAi={handleExplainWithAi}
            onToggleBookmark={handleToggleBookmark}
            onReportQuestion={async (q, reason: ReportReason, note: string) => {
              if (!user) {
                await handleSignIn();
                return;
              }
              await submitQuestionReport({ uid: user.uid, question: q, reason, note });
            }}
            onGoHome={() => setScreen('home')}
            onGoMistakes={() => setScreen('mistakes')}
            onGoWeakZone={() => setScreen('weak')}
            lang={lang}
          />
        )}

        {screen === 'mistakes' && (
          <MistakesView
            mistakes={mistakes}
            questions={questions}
            loading={loadingUserData}
            onRetryMistakes={handleRetryMistakes}
            onRemoveMistake={async (qId) => {
              if (!user) return;
              await removeMistake(user.uid, qId);
              setMistakes((prev) => prev.filter((m) => m.questionId !== qId));
            }}
          />
        )}

        {screen === 'battle' && (
          <Suspense fallback={<LazyFallback />}>
            <BattleView
              user={user}
              questions={questions}
              battleHistory={battleHistory}
              initialRoomCode={initialRoomCode}
              onClearInitialRoomCode={() => {
                setInitialRoomCode(null);
                if (window.location.search.includes('room=')) {
                  window.history.replaceState({}, '', '/');
                }
              }}
              onSaveWrongMistake={async (q) => {
                if (!user) return;
                const mMap = new Map(mistakes.map((m) => [m.questionId, m]));
                await saveWrongMistake(user.uid, q, mMap);
                const updated = await fetchUserMistakes(user.uid);
                setMistakes(updated);
              }}
              onRefreshBattleHistory={async () => {
                if (!user) return;
                const bList = await fetchBattleHistory(user.uid);
                setBattleHistory(bList);
              }}
              onBattleFinishedXp={async (xpDelta, subj) => {
                if (!user || !profile) return;
                const updated = await awardBattleXp(profile, xpDelta, subj);
                setProfile(updated);
              }}
              onSignIn={handleSignIn}
            />
          </Suspense>
        )}

        {screen === 'history' && (
          <HistoryView sessions={sessions} attempts={attempts} loading={loadingUserData} />
        )}

        {screen === 'profile' && (
          <ProfileView
            user={user}
            profile={profile}
            isAdmin={adminAllowed}
            dark={dark}
            onToggleTheme={() => setDark(!dark)}
            lang={lang}
            onToggleLang={() => setLang(lang === 'en' ? 'bn' : 'en')}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onOpenAdmin={() => navigatePath('/admin')}
            onOpenProgress={() => setScreen('progress')}
            onOpenSaved={() => setScreen('saved')}
            onOpenLeaderboard={() => setScreen('leaderboard')}
            onOpenHistory={() => setScreen('history')}
            onProfileUpdated={setProfile}
            totalSessions={sessions.length}
            totalMistakes={mistakes.length}
            totalBookmarks={bookmarks.length}
          />
        )}
      </main>

      {screen !== 'practice' && (
        <nav className="porikkha-bot" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isOn = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={isOn ? 'on' : ''}
                onClick={() => {
                  setScreen(item.id);
                  window.scrollTo(0, 0);
                }}
              >
                <Icon className="w-5 h-5" strokeWidth={isOn ? 2 : 1.5} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
