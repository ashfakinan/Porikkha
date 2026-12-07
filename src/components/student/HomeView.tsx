import React, { useMemo, useState } from 'react';
import {
  BarChart2,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Target,
  Timer,
  Trophy,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  SUBJECTS,
  type MistakeRecord,
  type Question,
  type SourceFilter,
  type Subject,
  type UserProfile,
} from '../../types/models';
import { copy, type Lang } from '../../utils/i18n';
import { getLevelInfo } from '../../utils/analytics';
import { todayDateKey } from '../../services/firestoreService';

interface HomeViewProps {
  user: User | null;
  profile: UserProfile | null;
  questions: Question[];
  loadingQuestions: boolean;
  mistakes: MistakeRecord[];
  bookmarksCount: number;
  sourceFilter: SourceFilter;
  onChangeSourceFilter: (s: SourceFilter) => void;
  onSelectChapter: (subject: Subject, chapter: string, availableCount: number) => void;
  onQuickResume?: () => void;
  hasResumeSession: boolean;
  resumeLabel?: string;
  resumeProgress?: number;
  onStartDailyChallenge: () => void;
  onOpenMockExam: () => void;
  onOpenWeakZone: () => void;
  onOpenSaved: () => void;
  onOpenLeaderboard: () => void;
  onOpenProgress: () => void;
  onOpenHistory: () => void;
  onOpenDueMistakes: () => void;
  lang: Lang;
  isAdmin: boolean;
  onOpenAdmin: () => void;
  onSignIn: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  user,
  profile,
  questions,
  loadingQuestions,
  mistakes,
  bookmarksCount,
  sourceFilter,
  onChangeSourceFilter,
  onSelectChapter,
  onQuickResume,
  hasResumeSession,
  resumeLabel,
  resumeProgress = 0,
  onStartDailyChallenge,
  onOpenMockExam,
  onOpenWeakZone,
  onOpenSaved,
  onOpenLeaderboard,
  onOpenProgress,
  onOpenHistory,
  onOpenDueMistakes,
  lang,
  isAdmin,
  onOpenAdmin,
  onSignIn,
}) => {
  const [expandedSubject, setExpandedSubject] = useState<Subject | null>(null);
  const t = copy[lang];
  const todayStr = todayDateKey();

  const filteredQuestions = useMemo(() => {
    if (sourceFilter === 'both') return questions;
    return questions.filter((q) => q.source === sourceFilter);
  }, [questions, sourceFilter]);

  const subjectStats = useMemo(() => {
    return SUBJECTS.map((subj) => {
      const qs = filteredQuestions.filter((q) => q.subject === subj.id);
      const chapterMap = new Map<string, number>();
      qs.forEach((q) => {
        chapterMap.set(q.chapter, (chapterMap.get(q.chapter) || 0) + 1);
      });
      const chapters = Array.from(chapterMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return {
        ...subj,
        totalCount: qs.length,
        chapters,
      };
    });
  }, [filteredQuestions]);

  const dueMistakesCount = useMemo(() => {
    const now = Date.now();
    return mistakes.filter((m) => !m.nextReviewAt || m.nextReviewAt <= now).length;
  }, [mistakes]);

  const firstName = profile?.name?.split(' ')[0] || user?.displayName?.split(' ')[0] || 'Student';
  const streak = profile?.streakCount ?? 0;
  const freezesLeft = profile?.streakFreezesLeft ?? 1;
  const dailyDone = profile?.lastChallengeDate === todayStr;
  const levelInfo = getLevelInfo(profile?.xp ?? 0);

  // Build last 28 days calendar grid
  const calendarDays = useMemo(() => {
    const activeSet = new Set(profile?.activeDates || []);
    const cells: { key: string; active: boolean; isToday: boolean }[] = [];
    for (let i = 27; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      cells.push({
        key,
        active: activeSet.has(key),
        isToday: key === todayStr,
      });
    }
    return cells;
  }, [profile, todayStr]);

  return (
    <div className="screen-in">
      {/* Top status bar: Fire Streak + Freeze + XP/Level */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <div className="porikkha-stamp mb-0 inline-flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span>{t.streak(streak)}</span>
          </div>
          {user && (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-mono-num px-2 py-0.5"
              style={{
                border: '1px solid var(--line)',
                background: 'var(--surface)',
                color: freezesLeft > 0 ? 'var(--math)' : 'var(--muted)',
              }}
              title="Weekly streak freeze (1 per week)"
            >
              <Snowflake className="w-3 h-3" />
              <span>{freezesLeft} freeze</span>
            </span>
          )}
        </div>

        {user && (
          <button
            type="button"
            onClick={onOpenProgress}
            className="text-xs font-mono-num px-2 py-1 flex items-center gap-1.5"
            style={{
              border: '1px solid var(--ink)',
              background: 'var(--surface)',
              borderRadius: '2px',
            }}
          >
            <span className="font-semibold" style={{ color: 'var(--accent)' }}>
              Lv.{levelInfo.level}
            </span>
            <span>{levelInfo.title}</span>
            <span style={{ color: 'var(--muted)' }}>· {profile?.xp ?? 0} XP</span>
          </button>
        )}
      </div>

      <h1 className="porikkha-h1 whitespace-pre-line">
        {t.greeting(firstName, dueMistakesCount)}
      </h1>

      {!user && (
        <div className="porikkha-cont">
          <div className="porikkha-eyebrow mb-1">Google Sign-In</div>
          <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
            {t.signInPrompt}
          </p>
          <button type="button" className="porikkha-btn" onClick={onSignIn}>
            {t.signInGoogle}
          </button>
        </div>
      )}

      {user && hasResumeSession && onQuickResume && (
        <div className="porikkha-cont">
          <div className="flex justify-between items-baseline gap-3">
            <div>
              <div className="porikkha-eyebrow">Continue</div>
              <h2 className="porikkha-h2">{resumeLabel || 'In-progress practice'}</h2>
            </div>
            <span className="font-mono-num text-sm" style={{ color: 'var(--muted)' }}>
              {Math.round(resumeProgress)}%
            </span>
          </div>
          <div className="porikkha-bar">
            <i style={{ width: `${resumeProgress}%` }} />
          </div>
          <button type="button" className="porikkha-btn" onClick={onQuickResume}>
            Resume practice
          </button>
        </div>
      )}

      {/* Daily Challenge & Due Mistakes */}
      <div className="grid grid-cols-1 gap-3 my-4">
        <div
          className="p-4"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="porikkha-eyebrow inline-flex items-center gap-1" style={{ color: 'var(--accent)' }}>
                <Sparkles className="w-3 h-3" />
                <span>{t.dailyChallengeTitle} · {todayStr}</span>
              </div>
              <div className="font-serif-display text-lg font-semibold mt-0.5">
                10 Mixed Questions
              </div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                {dailyDone
                  ? 'Completed today (+50 XP bonus claimed)'
                  : 'Same 10 questions for everyone today · 10 min · +50 XP bonus'}
              </p>
            </div>
            {dailyDone && (
              <span
                className="porikkha-tag shrink-0"
                style={{ color: 'var(--ok)', borderColor: 'var(--ok)' }}
              >
                {t.completedToday}
              </span>
            )}
          </div>
          <button
            type="button"
            className={`porikkha-btn sm mt-3 ${dailyDone ? 'ghost' : ''}`}
            disabled={questions.length === 0}
            onClick={onStartDailyChallenge}
          >
            {dailyDone ? 'Replay today’s set' : t.startDaily}
          </button>
        </div>

        {dueMistakesCount > 0 && (
          <button
            type="button"
            onClick={onOpenDueMistakes}
            className="p-3.5 text-left flex items-center justify-between gap-3 min-h-[52px]"
            style={{
              border: '1px solid var(--bad)',
              background: 'var(--surface)',
              borderRadius: '2px',
            }}
          >
            <div>
              <div className="porikkha-eyebrow" style={{ color: 'var(--bad)' }}>
                {t.dueToday} · Spaced Repetition
              </div>
              <div className="font-semibold text-sm mt-0.5">
                {dueMistakesCount} mistake{dueMistakesCount > 1 ? 's' : ''} scheduled for review today
              </div>
            </div>
            <span className="font-mono-num text-xs font-semibold shrink-0" style={{ color: 'var(--bad)' }}>
              Review →
            </span>
          </button>
        )}
      </div>

      {/* Quick Study Tools Grid */}
      <div className="grid grid-cols-2 gap-2.5 my-4">
        <button
          type="button"
          onClick={onOpenMockExam}
          className="p-3 text-left flex flex-col justify-between min-h-[76px]"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center justify-between">
            <Timer className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span className="font-mono-num text-[10px]" style={{ color: 'var(--muted)' }}>
              TIMED
            </span>
          </div>
          <div>
            <div className="font-semibold text-sm">{t.mockExam}</div>
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              60 MCQ full paper
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenWeakZone}
          className="p-3 text-left flex flex-col justify-between min-h-[76px]"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center justify-between">
            <Target className="w-4 h-4" style={{ color: 'var(--bad)' }} />
            <span className="font-mono-num text-[10px]" style={{ color: 'var(--muted)' }}>
              STATS
            </span>
          </div>
          <div>
            <div className="font-semibold text-sm">{t.weak}</div>
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              Heatmap &amp; AI plan
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenSaved}
          className="p-3 text-left flex flex-col justify-between min-h-[76px]"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center justify-between">
            <Bookmark className="w-4 h-4" style={{ color: 'var(--chem)' }} />
            <span className="font-mono-num text-[10px]" style={{ color: 'var(--muted)' }}>
              {bookmarksCount}
            </span>
          </div>
          <div>
            <div className="font-semibold text-sm">{t.saved}</div>
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              Bookmarks &amp; notes
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenLeaderboard}
          className="p-3 text-left flex flex-col justify-between min-h-[76px]"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center justify-between">
            <Trophy className="w-4 h-4" style={{ color: 'var(--ok)' }} />
            <span className="font-mono-num text-[10px]" style={{ color: 'var(--muted)' }}>
              WEEKLY
            </span>
          </div>
          <div>
            <div className="font-semibold text-sm">{t.leaderboard}</div>
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              Global &amp; subject
            </div>
          </div>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5 mb-5">
        <button
          type="button"
          onClick={onOpenProgress}
          className="porikkha-btn ghost sm justify-start"
        >
          <BarChart2 className="w-3.5 h-3.5" />
          <span>{t.progress}</span>
        </button>
        <button
          type="button"
          onClick={onOpenHistory}
          className="porikkha-btn ghost sm justify-start"
        >
          <Clock className="w-3.5 h-3.5" />
          <span>{t.history}</span>
        </button>
      </div>

      {isAdmin && (
        <div
          className="my-4 p-3 flex items-center justify-between gap-3"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center gap-2 text-sm">
            <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>Admin access enabled</span>
          </div>
          <button type="button" className="porikkha-btn ghost sm" onClick={onOpenAdmin}>
            Open /admin
          </button>
        </div>
      )}

      <div className="porikkha-eyebrow mt-6 mb-2">{t.subjects}</div>
      <div className="porikkha-seg" role="group" aria-label="Question source filter">
        {(['board', 'admission', 'both'] as SourceFilter[]).map((src) => (
          <button
            key={src}
            type="button"
            className={sourceFilter === src ? 'on' : ''}
            onClick={() => onChangeSourceFilter(src)}
          >
            {src === 'board' ? t.board : src === 'admission' ? t.admission : t.both}
          </button>
        ))}
      </div>

      {loadingQuestions ? (
        <div className="py-8 text-center text-sm font-mono-num" style={{ color: 'var(--muted)' }}>
          Loading question bank...
        </div>
      ) : (
        <div className="mt-3">
          {subjectStats.map((subj) => {
            const isOpen = expandedSubject === subj.id;
            return (
              <div key={subj.id}>
                <button
                  type="button"
                  className="porikkha-subj"
                  style={{ ['--subj-color' as string]: subj.colorVar }}
                  onClick={() => setExpandedSubject(isOpen ? null : subj.id)}
                  aria-expanded={isOpen}
                >
                  <b className="font-serif-display text-lg flex-1 font-semibold">
                    {lang === 'bn' ? subj.bn : subj.id}
                  </b>
                  <span className="font-mono-num text-xs" style={{ color: 'var(--muted)' }}>
                    {subj.chapters.length} {t.chapters} · {subj.totalCount} {t.qs}
                  </span>
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--muted)' }} />
                  ) : (
                    <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--muted)' }} />
                  )}
                </button>

                {isOpen && (
                  <div
                    className="pl-4 pb-3"
                    style={{
                      borderBottom: '1px solid var(--line)',
                      background: 'var(--surface)',
                    }}
                  >
                    {subj.chapters.length === 0 ? (
                      <div className="py-4 pr-3 text-sm" style={{ color: 'var(--muted)' }}>
                        No {sourceFilter === 'both' ? '' : `${sourceFilter} `}questions uploaded for{' '}
                        {subj.id} yet.
                        {isAdmin && (
                          <button
                            type="button"
                            className="underline ml-2"
                            style={{ color: 'var(--accent)' }}
                            onClick={onOpenAdmin}
                          >
                            Upload in Admin
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="w-full flex items-center justify-between py-2.5 pr-3 text-sm font-semibold text-left min-h-[44px]"
                          style={{ borderBottom: '1px solid var(--line)' }}
                          onClick={() => onSelectChapter(subj.id, 'All Chapters', subj.totalCount)}
                        >
                          <span>All Chapters ({subj.id})</span>
                          <span className="font-mono-num text-xs" style={{ color: 'var(--accent)' }}>
                            {subj.totalCount} {t.qs} →
                          </span>
                        </button>
                        {subj.chapters.map((ch) => (
                          <button
                            key={ch.name}
                            type="button"
                            className="w-full flex items-center justify-between py-2.5 pr-3 text-sm text-left min-h-[44px]"
                            style={{ borderBottom: '1px solid var(--line)' }}
                            onClick={() => onSelectChapter(subj.id, ch.name, ch.count)}
                          >
                            <span className="pr-2">{ch.name}</span>
                            <span className="font-mono-num text-xs shrink-0" style={{ color: 'var(--muted)' }}>
                              {ch.count} {t.qs}
                            </span>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loadingQuestions && questions.length === 0 && (
        <div
          className="mt-4 p-4 text-sm"
          style={{
            border: '1px dashed var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <p className="font-semibold mb-1">Question bank is empty</p>
          <p style={{ color: 'var(--muted)' }}>
            Admin can upload HTML MCQ files or load the starter HSC dataset from the{' '}
            <span className="font-mono-num">/admin</span> route.
          </p>
        </div>
      )}

      <hr className="porikkha-rule" />
      <div className="porikkha-eyebrow">{t.thisMonth}</div>
      <div className="porikkha-cal" aria-label="28-day study activity calendar">
        {calendarDays.map((cell) => (
          <i
            key={cell.key}
            title={cell.key}
            className={`${cell.active ? 'd' : ''} ${cell.isToday ? 't' : ''}`}
          />
        ))}
      </div>
    </div>
  );
};
