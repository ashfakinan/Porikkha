import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Trophy } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { LeaderboardEntry, Subject, UserProfile } from '../../types/models';
import { fetchLeaderboard, updateLeaderboardOptIn } from '../../services/firestoreService';
import { getIsoWeekKey } from '../../utils/analytics';

interface LeaderboardViewProps {
  user: User | null;
  profile: UserProfile | null;
  onProfileUpdated: (p: UserProfile) => void;
  onSignIn: () => void;
  onBack: () => void;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({
  user,
  profile,
  onProfileUpdated,
  onSignIn,
  onBack,
}) => {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<'weekly' | 'all'>('weekly');
  const [subjFilter, setSubjFilter] = useState<'Global' | Subject>('Global');
  const [togglingOpt, setTogglingOpt] = useState(false);

  const currentWeek = getIsoWeekKey();

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetchLeaderboard(80)
      .then((list) => setEntries(list))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user]);

  const ranked = useMemo(() => {
    const withScore = entries.map((e) => {
      let score = 0;
      if (subjFilter !== 'Global') {
        score = e.subjectXp?.[subjFilter] || 0;
      } else if (period === 'weekly') {
        score = e.weeklyKey === currentWeek ? e.weeklyXp || 0 : 0;
      } else {
        score = e.xp || 0;
      }
      return { entry: e, score };
    });
    return withScore
      .filter((x) => x.score > 0 || x.entry.uid === user?.uid)
      .sort((a, b) => b.score - a.score)
      .slice(0, 50);
  }, [entries, period, subjFilter, currentWeek, user]);

  const handleToggleOptIn = async () => {
    if (!profile) return;
    setTogglingOpt(true);
    try {
      const next = await updateLeaderboardOptIn(profile, !profile.leaderboardOptIn);
      onProfileUpdated(next);
      const list = await fetchLeaderboard(80);
      setEntries(list);
    } finally {
      setTogglingOpt(false);
    }
  };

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

      <div className="porikkha-eyebrow">Leaderboard</div>
      <h1 className="porikkha-h1 mt-1">Top learners</h1>

      {!user ? (
        <div className="porikkha-cont mt-4">
          <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
            Sign in with Google to view weekly and all-time rankings.
          </p>
          <button type="button" className="porikkha-btn" onClick={onSignIn}>
            Continue with Google
          </button>
        </div>
      ) : (
        <>
          {profile && (
            <div className="porikkha-field-row mt-3">
              <div>
                <span className="text-sm font-medium">Appear on leaderboard</span>
                <div className="text-xs" style={{ color: 'var(--muted)' }}>
                  {profile.leaderboardOptIn
                    ? 'Visible to signed-in students'
                    : 'Hidden (private mode)'}
                </div>
              </div>
              <button
                type="button"
                disabled={togglingOpt}
                className={`porikkha-tog ${profile.leaderboardOptIn ? 'on' : ''}`}
                onClick={handleToggleOptIn}
                aria-label="Toggle leaderboard visibility"
              />
            </div>
          )}

          <div className="porikkha-seg my-4">
            <button
              type="button"
              className={period === 'weekly' ? 'on' : ''}
              onClick={() => setPeriod('weekly')}
            >
              This Week
            </button>
            <button
              type="button"
              className={period === 'all' ? 'on' : ''}
              onClick={() => setPeriod('all')}
            >
              All-Time
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3">
            {(['Global', 'Physics', 'Chemistry', 'Math', 'Biology'] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={`porikkha-chip ${subjFilter === s ? 'on' : ''}`}
                onClick={() => setSubjFilter(s)}
              >
                {s}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="py-8 text-center text-sm font-mono-num" style={{ color: 'var(--muted)' }}>
              Loading rankings...
            </div>
          ) : ranked.length === 0 ? (
            <div
              className="p-6 text-center"
              style={{
                border: '1px dashed var(--line)',
                background: 'var(--surface)',
                borderRadius: '2px',
              }}
            >
              <Trophy className="w-6 h-6 mx-auto mb-2" style={{ color: 'var(--muted)' }} />
              <p className="font-semibold mb-1">No rankings yet</p>
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                Complete practice sessions or battles to earn XP and climb the board.
              </p>
            </div>
          ) : (
            <ul className="porikkha-roll">
              {ranked.map(({ entry, score }, idx) => {
                const isMe = entry.uid === user.uid;
                return (
                  <li key={entry.uid}>
                    <span className="font-mono-num w-7" style={{ color: 'var(--muted)' }}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold flex items-center gap-2">
                        <span className="truncate">
                          {entry.name} {isMe ? '(You)' : ''}
                        </span>
                        <span className="porikkha-tag" style={{ color: 'var(--muted)' }}>
                          Lv {entry.level}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono-num font-semibold">{score} XP</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
};
