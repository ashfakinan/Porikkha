import React, { useState } from 'react';
import {
  BarChart2,
  Bookmark,
  Check,
  Clock,
  Copy,
  Flame,
  LogIn,
  LogOut,
  ShieldCheck,
  Snowflake,
  Trophy,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { UserProfile } from '../../types/models';
import { PWAInstallButton } from '../PWAControls';
import { copy, type Lang } from '../../utils/i18n';
import { getLevelInfo } from '../../utils/analytics';
import { updateLeaderboardOptIn } from '../../services/firestoreService';

interface ProfileViewProps {
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  dark: boolean;
  onToggleTheme: () => void;
  lang: Lang;
  onToggleLang: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenAdmin: () => void;
  onOpenProgress: () => void;
  onOpenSaved: () => void;
  onOpenLeaderboard: () => void;
  onOpenHistory: () => void;
  onProfileUpdated: (p: UserProfile) => void;
  totalSessions: number;
  totalMistakes: number;
  totalBookmarks: number;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  profile,
  isAdmin,
  dark,
  onToggleTheme,
  lang,
  onToggleLang,
  onSignIn,
  onSignOut,
  onOpenAdmin,
  onOpenProgress,
  onOpenSaved,
  onOpenLeaderboard,
  onOpenHistory,
  onProfileUpdated,
  totalSessions,
  totalMistakes,
  totalBookmarks,
}) => {
  const t = copy[lang];
  const [copiedUid, setCopiedUid] = useState(false);
  const [togglingOptIn, setTogglingOptIn] = useState(false);

  const levelInfo = getLevelInfo(profile?.xp ?? 0);
  const optedIn = profile?.leaderboardOptIn !== false;

  const copyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Clipboard fallback not needed
    }
  };

  const handleToggleLeaderboardPrivacy = async () => {
    if (!user || !profile) return;
    setTogglingOptIn(true);
    try {
      const next = !optedIn;
      const updated = await updateLeaderboardOptIn(profile, next);
      onProfileUpdated(updated);
    } finally {
      setTogglingOptIn(false);
    }
  };

  return (
    <div className="screen-in">
      <div className="porikkha-eyebrow">Profile &amp; Settings</div>
      <h1 className="porikkha-h1 mt-1">Your account</h1>

      {!user ? (
        <div className="porikkha-cont">
          <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
            {t.signInPrompt}
          </p>
          <button type="button" className="porikkha-btn" onClick={onSignIn}>
            <LogIn className="w-4 h-4" />
            <span>{t.signInGoogle}</span>
          </button>
        </div>
      ) : (
        <div className="porikkha-cont">
          <div className="flex items-center gap-3.5">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User avatar'}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover"
                style={{ border: '1px solid var(--ink)' }}
              />
            ) : (
              <div
                className="w-12 h-12 rounded-full grid place-items-center font-serif-display font-bold text-lg"
                style={{ border: '1px solid var(--ink)', background: 'var(--bg)' }}
              >
                {(user.displayName || 'S')[0]}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-base truncate">{user.displayName || 'Student'}</div>
              <div className="text-xs font-mono-num truncate" style={{ color: 'var(--muted)' }}>
                {user.email}
              </div>
            </div>
          </div>

          {/* Level + XP + Coins */}
          <div
            className="mt-4 p-3"
            style={{
              border: '1px solid var(--line)',
              background: 'var(--bg)',
            }}
          >
            <div className="flex items-center justify-between text-xs font-mono-num mb-1.5">
              <span>
                <b style={{ color: 'var(--accent)' }}>Lv.{levelInfo.level}</b> · {levelInfo.title}
              </span>
              <span>
                {profile?.xp ?? 0} XP · {profile?.rewardCoins ?? 0} coins
              </span>
            </div>
            <div className="porikkha-bar" style={{ margin: 0 }}>
              <i style={{ width: `${levelInfo.progressPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono-num mt-1.5" style={{ color: 'var(--muted)' }}>
              <span className="inline-flex items-center gap-1">
                <Flame className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                {profile?.streakCount ?? 0}d streak
              </span>
              <span className="inline-flex items-center gap-1">
                <Snowflake className="w-3 h-3" style={{ color: 'var(--math)' }} />
                {profile?.streakFreezesLeft ?? 1} weekly freeze left
              </span>
            </div>
          </div>

          <div
            className="mt-4 pt-3 flex items-center justify-between gap-2 text-xs font-mono-num"
            style={{ borderTop: '1px solid var(--line)' }}
          >
            <span className="truncate" style={{ color: 'var(--muted)' }}>
              UID: {user.uid}
            </span>
            <button
              type="button"
              onClick={copyUid}
              className="porikkha-chip shrink-0"
              aria-label="Copy Firebase UID"
            >
              {copiedUid ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedUid ? 'Copied' : 'Copy UID'}</span>
            </button>
          </div>

          <div className="porikkha-stats3" style={{ margin: '16px 0 0' }}>
            <div>
              <b>{totalSessions}</b>
              <span className="text-xs" style={{ color: 'var(--muted)' }}>
                Sessions
              </span>
            </div>
            <div>
              <b>{totalMistakes}</b>
              <span className="text-xs" style={{ color: 'var(--muted)' }}>
                Mistakes
              </span>
            </div>
            <div>
              <b>{totalBookmarks}</b>
              <span className="text-xs" style={{ color: 'var(--muted)' }}>
                Saved
              </span>
            </div>
          </div>
        </div>
      )}

      {isAdmin && (
        <button type="button" className="porikkha-btn mb-4" onClick={onOpenAdmin}>
          <ShieldCheck className="w-4 h-4" />
          <span>Open Admin Panel (/admin)</span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-2 my-3">
        <button type="button" className="porikkha-btn ghost sm" onClick={onOpenProgress}>
          <BarChart2 className="w-3.5 h-3.5" />
          <span>{t.progress}</span>
        </button>
        <button type="button" className="porikkha-btn ghost sm" onClick={onOpenSaved}>
          <Bookmark className="w-3.5 h-3.5" />
          <span>{t.saved}</span>
        </button>
        <button type="button" className="porikkha-btn ghost sm" onClick={onOpenLeaderboard}>
          <Trophy className="w-3.5 h-3.5" />
          <span>{t.leaderboard}</span>
        </button>
        <button type="button" className="porikkha-btn ghost sm" onClick={onOpenHistory}>
          <Clock className="w-3.5 h-3.5" />
          <span>{t.history}</span>
        </button>
      </div>

      <div className="mt-2">
        <div className="porikkha-field-row">
          <span>Language / ভাষা</span>
          <button type="button" className="porikkha-chip on" onClick={onToggleLang}>
            {lang === 'en' ? 'English (EN)' : 'বাংলা (BN)'}
          </button>
        </div>

        <div className="porikkha-field-row">
          <span>Appearance</span>
          <button type="button" className="porikkha-chip on" onClick={onToggleTheme}>
            {dark ? 'Dark paper' : 'Warm paper'}
          </button>
        </div>

        {user && (
          <div className="porikkha-field-row">
            <div>
              <div>Show me on Leaderboards</div>
              <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
                Opt out anytime for privacy
              </div>
            </div>
            <button
              type="button"
              disabled={togglingOptIn}
              className={`porikkha-chip ${optedIn ? 'on' : ''}`}
              onClick={handleToggleLeaderboardPrivacy}
            >
              {optedIn ? 'Public' : 'Hidden'}
            </button>
          </div>
        )}
      </div>

      <div className="mt-5 space-y-2.5">
        <PWAInstallButton />
        {user && (
          <button type="button" className="porikkha-btn ghost" onClick={onSignOut}>
            <LogOut className="w-4 h-4" />
            <span>{t.signOut}</span>
          </button>
        )}
      </div>
    </div>
  );
};
