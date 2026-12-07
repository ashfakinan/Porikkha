import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, Sparkles, Wrench } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  SUBJECTS,
  type AttemptRecord,
  type MistakeRecord,
  type Question,
  type StudyAdviceCache,
  type Subject,
  type UserProfile,
} from '../../types/models';
import { computeChapterWeakStats, type ChapterWeakStat } from '../../utils/analytics';
import { saveStudyAdviceUsage, todayDateKey } from '../../services/firestoreService';
import type { Lang } from '../../utils/i18n';

interface WeakZoneViewProps {
  user: User | null;
  profile: UserProfile | null;
  questions: Question[];
  attempts: AttemptRecord[];
  mistakes: MistakeRecord[];
  lang: Lang;
  onFixChapter: (subject: Subject, chapter: string, fixQuestions: Question[]) => void;
  onProfileUpdated: (p: UserProfile) => void;
  onSignIn: () => void;
}

const SimpleLineChart: React.FC<{ points: number[]; color: string }> = ({ points, color }) => {
  if (points.length < 2) return null;
  const w = 220;
  const h = 44;
  const pad = 4;
  const stepX = (w - pad * 2) / (points.length - 1);
  const coords = points
    .map((val, i) => {
      const x = pad + i * stepX;
      const y = h - pad - (Math.max(0, Math.min(100, val)) / 100) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full max-w-[260px] h-11 mt-2"
      aria-label="Chapter accuracy trend over time"
    >
      <line x1={pad} y1={h / 2} x2={w - pad} y2={h / 2} stroke="var(--line)" strokeDasharray="2 2" />
      <polyline fill="none" stroke={color} strokeWidth="2" points={coords} />
      {points.map((val, i) => {
        const x = pad + i * stepX;
        const y = h - pad - (Math.max(0, Math.min(100, val)) / 100) * (h - pad * 2);
        return <circle key={i} cx={x} cy={y} r="2.5" fill={color} />;
      })}
    </svg>
  );
};

export const WeakZoneView: React.FC<WeakZoneViewProps> = ({
  user,
  profile,
  questions,
  attempts,
  mistakes,
  lang,
  onFixChapter,
  onProfileUpdated,
  onSignIn,
}) => {
  const [subjTab, setSubjTab] = useState<'All' | Subject>('All');
  const [expandedChart, setExpandedChart] = useState<string | null>(null);
  const [adviceLoading, setAdviceLoading] = useState(false);
  const [adviceError, setAdviceError] = useState('');

  const questionMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const stats = useMemo(
    () => computeChapterWeakStats(attempts, questionMap),
    [attempts, questionMap]
  );

  const eligibleStats = useMemo(() => stats.filter((s) => s.eligible), [stats]);
  const filteredStats = useMemo(() => {
    if (subjTab === 'All') return stats;
    return stats.filter((s) => s.subject === subjTab);
  }, [stats, subjTab]);

  // 24h cache + 3 calls/day rate limit
  const today = todayDateKey();
  const usedToday = profile?.aiAdviceDate === today ? profile.aiAdviceCount || 0 : 0;
  const remainingCalls = Math.max(0, 3 - usedToday);
  const cachedAdvice =
    profile?.aiAdviceCache &&
    Date.now() - profile.aiAdviceCache.generatedAt < 24 * 60 * 60 * 1000 &&
    profile.aiAdviceCache.lang === lang
      ? profile.aiAdviceCache
      : null;

  const handleFixChapter = (st: ChapterWeakStat) => {
    const chapterQs = questions.filter(
      (q) => q.subject === st.subject && q.chapter === st.chapter
    );
    const attemptedIds = new Set(attempts.map((a) => a.questionId));
    const mistakeIds = new Set(mistakes.map((m) => m.questionId));

    // Unseen + previously wrong questions first
    const priorityPool = chapterQs.filter(
      (q) => mistakeIds.has(q.id) || !attemptedIds.has(q.id)
    );
    const pool = priorityPool.length > 0 ? priorityPool : chapterQs;
    onFixChapter(st.subject, st.chapter, pool);
  };

  const handleGetAdvice = async () => {
    if (!user || !profile) return;
    if (remainingCalls <= 0) {
      setAdviceError('Daily limit of 3 AI study advice requests reached. Try again tomorrow.');
      return;
    }
    const payloadStats = (eligibleStats.length > 0 ? eligibleStats : stats).slice(0, 15);
    if (payloadStats.length === 0) {
      setAdviceError('Answer some MCQs first so there is data to analyze.');
      return;
    }

    setAdviceLoading(true);
    setAdviceError('');
    try {
      const resp = await fetch('/api/ai/study-advice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: user.uid,
          lang,
          stats: payloadStats.map((s) => ({
            subject: s.subject,
            chapter: s.chapter,
            attempts: s.attempts,
            accuracy: s.accuracy,
            avgTimeSec: s.avgTimeSec,
            trend: s.trend,
            status: s.status,
            slowButCorrect: s.slowButCorrect,
          })),
        }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json?.error || 'Could not generate advice');
      }

      const newCache: StudyAdviceCache = {
        generatedAt: Date.now(),
        lang,
        data: json,
      };
      const updated = await saveStudyAdviceUsage(profile, newCache);
      onProfileUpdated(updated);
    } catch (err) {
      setAdviceError(err instanceof Error ? err.message : 'Failed to fetch AI advice');
    } finally {
      setAdviceLoading(false);
    }
  };

  if (!user) {
    return (
      <div className="screen-in">
        <div className="porikkha-eyebrow">Weak Zone</div>
        <h1 className="porikkha-h1 mt-1">Fix these first.</h1>
        <div className="porikkha-cont">
          <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
            Sign in with Google to analyze your chapter accuracy, response speed, and weak zones.
          </p>
          <button type="button" className="porikkha-btn" onClick={onSignIn}>
            Continue with Google
          </button>
        </div>
      </div>
    );
  }

  const getColor = (status: ChapterWeakStat['status']) => {
    if (status === 'weak') return 'var(--bad)';
    if (status === 'average') return 'var(--chem)';
    if (status === 'strong') return 'var(--ok)';
    return 'var(--muted)';
  };

  return (
    <div className="screen-in">
      <div className="porikkha-eyebrow">Weak Zone</div>
      <h1 className="porikkha-h1 mt-1">Fix these first.</h1>
      <p className="text-sm mt-1 mb-4" style={{ color: 'var(--muted)' }}>
        Chapters qualify after 15+ attempts. Red (&lt;50%), Yellow (50–75%), Green (&gt;75%).
      </p>

      {/* SUBJECT HEATMAP OVERVIEW */}
      <div
        className="p-3.5 mb-5"
        style={{
          border: '1px solid var(--ink)',
          background: 'var(--surface)',
          borderRadius: '2px',
        }}
      >
        <div className="porikkha-eyebrow mb-2">Subject Heatmap Overview</div>
        <div className="grid grid-cols-2 gap-2.5">
          {SUBJECTS.map((subj) => {
            const chStats = stats.filter((s) => s.subject === subj.id);
            const totalAtt = chStats.reduce((a, b) => a + b.attempts, 0);
            const totalCorr = chStats.reduce((a, b) => a + b.correct, 0);
            const subjAcc = totalAtt > 0 ? Math.round((totalCorr / totalAtt) * 100) : null;
            return (
              <div
                key={subj.id}
                className="p-2.5"
                style={{ border: '1px solid var(--line)', background: 'var(--bg)' }}
              >
                <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
                  <span>{subj.id}</span>
                  <span className="font-mono-num">
                    {subjAcc !== null ? `${subjAcc}%` : '—'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {chStats.length === 0 ? (
                    <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                      No attempts
                    </span>
                  ) : (
                    chStats.map((c) => (
                      <span
                        key={c.chapter}
                        title={`${c.chapter}: ${c.accuracy}% (${c.attempts} att)`}
                        className="w-3.5 h-3.5 inline-block"
                        style={{
                          background: getColor(c.status),
                          opacity: c.eligible ? 1 : 0.4,
                          borderRadius: '1px',
                        }}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SUBJECT FILTER TABS */}
      <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3">
        {(['All', 'Physics', 'Chemistry', 'Math', 'Biology'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={`porikkha-chip ${subjTab === t ? 'on' : ''}`}
            onClick={() => setSubjTab(t)}
          >
            {t}
          </button>
        ))}
      </div>

      {/* CHAPTER LIST */}
      {filteredStats.length === 0 ? (
        <div
          className="p-6 text-center"
          style={{
            border: '1px dashed var(--line)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <p className="font-semibold mb-1">No chapter data yet</p>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Solve MCQs in Practice or Mock Exam to unlock Weak Zone diagnostics.
          </p>
        </div>
      ) : (
        <div>
          {filteredStats.map((st) => {
            const color = getColor(st.status);
            const key = `${st.subject}::${st.chapter}`;
            const showChart = expandedChart === key;
            const statusLabel =
              st.status === 'weak'
                ? 'Weak'
                : st.status === 'average'
                ? 'Average'
                : st.status === 'strong'
                ? 'Strong'
                : `${st.attempts}/15 att`;

            return (
              <div
                key={key}
                className="py-3.5"
                style={{ borderBottom: '1px solid var(--line)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">
                      {st.chapter}{' '}
                      <span className="text-xs font-normal" style={{ color: 'var(--muted)' }}>
                        · {st.subject}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className="porikkha-tag" style={{ color }}>
                        {statusLabel}
                      </span>
                      {st.slowButCorrect && (
                        <span className="porikkha-tag" style={{ color: 'var(--chem)' }}>
                          Slow but correct ({st.avgTimeSec}s/q)
                        </span>
                      )}
                      <span className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                        {st.attempts} att · {st.avgTimeSec}s/q
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0 flex items-center gap-1 font-mono-num">
                    <span className="text-base font-semibold">{st.accuracy}%</span>
                    {st.trend === 'up' && (
                      <ArrowUp className="w-3.5 h-3.5" style={{ color: 'var(--ok)' }} />
                    )}
                    {st.trend === 'down' && (
                      <ArrowDown className="w-3.5 h-3.5" style={{ color: 'var(--bad)' }} />
                    )}
                    {st.trend === 'flat' && (
                      <ArrowRight className="w-3.5 h-3.5" style={{ color: 'var(--muted)' }} />
                    )}
                  </div>
                </div>

                <div className="h-1.5 mt-2" style={{ background: 'var(--line)' }}>
                  <i
                    className="block h-full"
                    style={{ width: `${st.accuracy}%`, background: color }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 mt-2.5">
                  <button
                    type="button"
                    className="text-xs font-mono-num underline"
                    style={{ color: 'var(--muted)' }}
                    onClick={() => setExpandedChart(showChart ? null : key)}
                  >
                    {showChart ? 'Hide trend' : 'Improvement chart'}
                  </button>
                  <button
                    type="button"
                    className="porikkha-btn ghost sm"
                    onClick={() => handleFixChapter(st)}
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Fix this</span>
                  </button>
                </div>

                {showChart && (
                  <div className="mt-2 pt-2" style={{ borderTop: '1px dashed var(--line)' }}>
                    <div className="text-[11px] font-mono-num" style={{ color: 'var(--muted)' }}>
                      Accuracy progression ({st.historyPoints.join('% → ')}%)
                    </div>
                    <SimpleLineChart points={st.historyPoints} color={color} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <hr className="porikkha-rule" />

      {/* AI STUDY ADVICE */}
      <div className="porikkha-eyebrow mb-2">Study advice</div>
      {cachedAdvice ? (
        <div
          className="p-4 mb-3 space-y-3"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div>
            <div className="porikkha-eyebrow mb-1">Top 3 Priorities</div>
            <ul className="list-disc pl-5 text-sm space-y-1">
              {cachedAdvice.data.priorities.map((p, idx) => (
                <li key={idx}>{p}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="porikkha-eyebrow mb-1">7-Day Plan</div>
            <div className="space-y-1 text-sm">
              {cachedAdvice.data.plan7Days.map((d, idx) => (
                <div key={idx} className="flex gap-2">
                  <span className="font-mono-num font-semibold shrink-0">{d.day}:</span>
                  <span style={{ color: 'var(--muted)' }}>{d.focus}</span>
                </div>
              ))}
            </div>
          </div>
          <p className="text-sm italic pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            {cachedAdvice.data.motivation}
          </p>
        </div>
      ) : (
        <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
          Generate a personalized 7-day study plan from your computed chapter accuracy and speed.
          Cached 24h.
        </p>
      )}

      {adviceError && (
        <p className="text-sm mb-3" style={{ color: 'var(--bad)' }}>
          {adviceError}
        </p>
      )}

      <button
        type="button"
        className="porikkha-btn ghost"
        disabled={adviceLoading || remainingCalls === 0 || stats.length === 0}
        onClick={handleGetAdvice}
      >
        <Sparkles className="w-4 h-4" />
        <span>
          {adviceLoading
            ? 'Analyzing stats...'
            : `Get study advice (${remainingCalls} left today)`}
        </span>
      </button>
    </div>
  );
};
