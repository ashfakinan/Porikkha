import React, { useMemo, useState } from 'react';
import type { AttemptRecord, SessionRecord } from '../../types/models';

interface HistoryViewProps {
  sessions: SessionRecord[];
  attempts: AttemptRecord[];
  loading: boolean;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ sessions, attempts, loading }) => {
  const [tab, setTab] = useState<'sessions' | 'weak'>('sessions');

  // Compute weak chapters sorted worst accuracy first
  const weakZones = useMemo(() => {
    const map = new Map<string, { subject: string; chapter: string; total: number; correct: number }>();
    attempts.forEach((a) => {
      const ch = a.chapter || 'General';
      const subj = a.subject || 'Subject';
      const key = `${subj}::${ch}`;
      const entry = map.get(key) || { subject: subj, chapter: ch, total: 0, correct: 0 };
      entry.total += 1;
      if (a.isCorrect) entry.correct += 1;
      map.set(key, entry);
    });
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        accuracy: Math.round((item.correct / Math.max(1, item.total)) * 100),
      }))
      .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total);
  }, [attempts]);

  const formatDate = (ts: unknown): string => {
    try {
      if (!ts) return 'Recent';
      if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
        return (ts as { toDate: () => Date }).toDate().toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
      return new Date(String(ts)).toLocaleDateString();
    } catch {
      return 'Recent';
    }
  };

  return (
    <div className="screen-in">
      <div className="porikkha-eyebrow">Progress</div>
      <h1 className="porikkha-h1 mt-1">History &amp; Weak Zone</h1>

      <div className="porikkha-seg my-4">
        <button
          type="button"
          className={tab === 'sessions' ? 'on' : ''}
          onClick={() => setTab('sessions')}
        >
          Past Sessions ({sessions.length})
        </button>
        <button
          type="button"
          className={tab === 'weak' ? 'on' : ''}
          onClick={() => setTab('weak')}
        >
          Weak Zone
        </button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-sm font-mono-num" style={{ color: 'var(--muted)' }}>
          Loading history...
        </div>
      ) : tab === 'sessions' ? (
        sessions.length === 0 ? (
          <div
            className="p-6 text-center"
            style={{
              border: '1px dashed var(--line)',
              background: 'var(--surface)',
              borderRadius: '2px',
            }}
          >
            <p className="font-semibold mb-1">No practice sessions yet</p>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Complete a practice set from Home to track your scores over time.
            </p>
          </div>
        ) : (
          <div className="divide-y" style={{ borderTop: '1px solid var(--ink)', borderColor: 'var(--line)' }}>
            {sessions.map((s) => (
              <div key={s.id} className="py-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-base">
                    {s.settings?.subject || 'Practice'} · {s.settings?.chapter || 'Mixed'}
                  </div>
                  <div className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                    {formatDate(s.finishedAt)} · {s.correctCount}✓ {s.wrongCount}✕ {s.skippedCount}–
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono-num text-xl font-semibold">
                    {Number(s.score).toFixed(2)}
                  </div>
                  <div className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                    / {s.total}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : weakZones.length === 0 ? (
        <div
          className="p-6 text-center"
          style={{
            border: '1px dashed var(--line)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <p className="font-semibold mb-1">Not enough attempts yet</p>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Answer questions in Practice to reveal your weakest chapters.
          </p>
        </div>
      ) : (
        <div>
          <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
            Chapters ordered by accuracy, worst first.
          </p>
          {weakZones.map((w) => {
            const color =
              w.accuracy < 50 ? 'var(--bad)' : w.accuracy < 75 ? 'var(--chem)' : 'var(--ok)';
            const label = w.accuracy < 50 ? 'Weak' : w.accuracy < 75 ? 'Average' : 'Strong';
            return (
              <div
                key={`${w.subject}-${w.chapter}`}
                className="py-3.5"
                style={{ borderBottom: '1px solid var(--line)' }}
              >
                <div className="flex justify-between items-baseline gap-2">
                  <span className="font-semibold">
                    {w.subject} · {w.chapter}
                  </span>
                  <span className="font-mono-num text-sm">
                    {w.accuracy}% ({w.correct}/{w.total})
                  </span>
                </div>
                <div className="h-1.5 mt-2" style={{ background: 'var(--line)' }}>
                  <i
                    className="block h-full"
                    style={{ width: `${w.accuracy}%`, background: color }}
                  />
                </div>
                <div className="porikkha-tag mt-1.5 inline-block" style={{ color }}>
                  {label}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
