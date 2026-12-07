import React, { useMemo } from 'react';
import { ArrowLeft, Flame, Snowflake } from 'lucide-react';
import {
  SUBJECTS,
  type AttemptRecord,
  type Question,
  type SessionRecord,
  type UserProfile,
} from '../../types/models';
import { getLevelInfo } from '../../utils/analytics';
import { todayDateKey } from '../../services/firestoreService';

interface ProgressViewProps {
  profile: UserProfile | null;
  attempts: AttemptRecord[];
  sessions: SessionRecord[];
  questions: Question[];
  onBack: () => void;
}

export const ProgressView: React.FC<ProgressViewProps> = ({
  profile,
  attempts,
  sessions,
  questions,
  onBack,
}) => {
  const qMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const totalSolved = attempts.filter((a) => a.selectedIndex !== -1).length;
  const totalCorrect = attempts.filter((a) => a.isCorrect).length;
  const overallAcc = totalSolved > 0 ? Math.round((totalCorrect / totalSolved) * 100) : 0;

  const totalSeconds = useMemo(() => {
    const sessSec = sessions.reduce((acc, s) => acc + (s.timeTakenSec || 0), 0);
    if (sessSec > 0) return sessSec;
    return attempts.reduce((acc, a) => acc + (a.timeSpent || 0), 0);
  }, [sessions, attempts]);

  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);

  const subjectAcc = useMemo(() => {
    return SUBJECTS.map((subj) => {
      const list = attempts.filter((a) => {
        const s = a.subject || qMap.get(a.questionId)?.subject;
        return s === subj.id && a.selectedIndex !== -1;
      });
      const corr = list.filter((a) => a.isCorrect).length;
      const pct = list.length > 0 ? Math.round((corr / list.length) * 100) : 0;
      return { ...subj, total: list.length, correct: corr, pct };
    });
  }, [attempts, qMap]);

  const calendarDays = useMemo(() => {
    const activeSet = new Set(profile?.activeDates || []);
    const todayStr = todayDateKey();
    const cells: { key: string; active: boolean; isToday: boolean }[] = [];
    for (let i = 27; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      cells.push({ key, active: activeSet.has(key), isToday: key === todayStr });
    }
    return cells;
  }, [profile]);

  const levelInfo = getLevelInfo(profile?.xp || 0);

  return (
    <div className="screen-in">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-mono-num mb-4 min-h-[36px]"
        style={{ color: 'var(--muted)' }}
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back</span>
      </button>

      <div className="porikkha-eyebrow">Progress</div>
      <h1 className="porikkha-h1 mt-1">Study summary</h1>

      <div className="porikkha-stats3">
        <div>
          <b>{totalSolved}</b>
          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            Solved
          </span>
        </div>
        <div>
          <b>{overallAcc}%</b>
          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            Accuracy
          </span>
        </div>
        <div>
          <b>
            {hours}h {mins}m
          </b>
          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            Time spent
          </span>
        </div>
      </div>

      {profile && (
        <div className="porikkha-cont">
          <div className="flex items-center justify-between">
            <div>
              <div className="porikkha-eyebrow">Level {levelInfo.level} · {levelInfo.title}</div>
              <div className="font-mono-num text-xl font-semibold mt-0.5">{profile.xp} XP</div>
            </div>
            <div className="text-right text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
              <div className="inline-flex items-center gap-1">
                <Flame className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                <span>{profile.streakCount}d streak</span>
              </div>
              <div className="inline-flex items-center gap-1 ml-3">
                <Snowflake className="w-3.5 h-3.5" />
                <span>{profile.streakFreezesLeft} freeze</span>
              </div>
            </div>
          </div>
          <div className="porikkha-bar">
            <i style={{ width: `${levelInfo.progressPct}%` }} />
          </div>
          <div className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
            {profile.rewardCoins} reward coins · Next level at {levelInfo.nextLevelXp} XP
          </div>
        </div>
      )}

      <div className="porikkha-eyebrow mt-6 mb-2">Accuracy per subject</div>
      <div>
        {subjectAcc.map((s) => (
          <div
            key={s.id}
            className="py-3"
            style={{ borderBottom: '1px solid var(--line)' }}
          >
            <div className="flex justify-between items-baseline text-sm">
              <span className="font-semibold">{s.id}</span>
              <span className="font-mono-num">
                {s.total > 0 ? `${s.pct}% (${s.correct}/${s.total})` : 'No attempts'}
              </span>
            </div>
            <div className="h-1.5 mt-2" style={{ background: 'var(--line)' }}>
              <i className="block h-full" style={{ width: `${s.pct}%`, background: s.colorVar }} />
            </div>
          </div>
        ))}
      </div>

      <hr className="porikkha-rule" />
      <div className="porikkha-eyebrow">28-day streak calendar</div>
      <div className="porikkha-cal">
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
