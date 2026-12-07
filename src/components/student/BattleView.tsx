import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Share2, Swords, Trophy, Users } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  SUBJECTS,
  type BattleHistoryRecord,
  type BattleRoom,
  type BattleSettings,
  type Question,
  type SourceFilter,
  type Subject,
} from '../../types/models';
import {
  advanceBattleQuestion,
  claimBattleHost,
  computeBattleRankings,
  createBattleRoom,
  joinBattleRoom,
  leaveBattleRoom,
  revealBattleQuestion,
  saveBattleHistoryOnce,
  shuffleAndPickQuestionIds,
  startBattleRoom,
  subscribeBattleRoom,
  submitBattleAnswer,
} from '../../services/battleService';
import { MathText } from '../../utils/math';

interface BattleViewProps {
  user: User | null;
  questions: Question[];
  battleHistory: BattleHistoryRecord[];
  initialRoomCode?: string | null;
  onClearInitialRoomCode?: () => void;
  onSaveWrongMistake: (question: Question) => Promise<void>;
  onRefreshBattleHistory: () => Promise<void>;
  onBattleFinishedXp?: (xpDelta: number, subject: Subject) => Promise<void>;
  onSignIn: () => void;
}

type BattleSubView = 'hub' | 'create' | 'join' | 'history' | 'room';

export const BattleView: React.FC<BattleViewProps> = ({
  user,
  questions,
  battleHistory,
  initialRoomCode,
  onClearInitialRoomCode,
  onSaveWrongMistake,
  onRefreshBattleHistory,
  onBattleFinishedXp,
  onSignIn,
}) => {
  const [view, setView] = useState<BattleSubView>('hub');
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [room, setRoom] = useState<BattleRoom | null>(null);
  const [joinInput, setJoinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Create room form state
  const [subject, setSubject] = useState<Subject>('Physics');
  const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
  const [source, setSource] = useState<SourceFilter>('both');
  const [count, setCount] = useState<number>(5);
  const [timePerQuestion, setTimePerQuestion] = useState<10 | 20 | 30>(20);
  const [negativeMarking, setNegativeMarking] = useState<boolean>(true);
  const [maxPlayers, setMaxPlayers] = useState<2 | 3 | 4>(2);

  // Live question timer
  const [secondsLeft, setSecondsLeft] = useState<number>(20);
  const savedHistoryForRoomRef = useRef<string | null>(null);
  const awardedXpForRoomRef = useRef<string | null>(null);
  const savedWrongKeysRef = useRef<Set<string>>(new Set());

  const questionMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const availableChapters = useMemo(() => {
    const set = new Set<string>();
    questions.forEach((q) => {
      if (q.subject === subject && (source === 'both' || q.source === source)) {
        set.add(q.chapter);
      }
    });
    return Array.from(set).sort();
  }, [questions, subject, source]);

  const matchingCount = useMemo(() => {
    return questions.filter((q) => {
      if (q.subject !== subject) return false;
      if (source !== 'both' && q.source !== source) return false;
      if (selectedChapters.length > 0 && !selectedChapters.includes(q.chapter)) return false;
      return true;
    }).length;
  }, [questions, subject, source, selectedChapters]);

  // Handle deep-linked room code ?room=XXXXXX
  useEffect(() => {
    if (!initialRoomCode || !user) return;
    const joinDeep = async () => {
      try {
        setBusy(true);
        setErrorMsg('');
        await joinBattleRoom(initialRoomCode, user);
        setActiveCode(initialRoomCode.toUpperCase());
        setView('room');
        onClearInitialRoomCode?.();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to join room');
      } finally {
        setBusy(false);
      }
    };
    joinDeep();
  }, [initialRoomCode, user, onClearInitialRoomCode]);

  // Realtime subscription to active battle room
  useEffect(() => {
    if (!activeCode || !user) return;
    const unsub = subscribeBattleRoom(activeCode, (nextRoom) => {
      setRoom(nextRoom);
      if (!nextRoom) {
        setErrorMsg('Room closed by host.');
        setActiveCode(null);
        setView('hub');
      }
    });
    return () => unsub();
  }, [activeCode, user]);

  // Host disconnect auto-failover
  useEffect(() => {
    if (!room || !user || room.status === 'finished') return;
    const hostStillPresent = !!room.players[room.hostUid];
    if (!hostStillPresent && room.playerUids.includes(user.uid)) {
      if (room.playerUids[0] === user.uid) {
        claimBattleHost(room, user.uid).catch(() => {});
      }
    }
  }, [room, user]);

  // Live question timer & synchronized reveal/auto-advance
  useEffect(() => {
    if (!room || room.status !== 'live' || !user) return;

    const limitSec = room.settings.timePerQuestion;
    const isHost = room.hostUid === user.uid;

    if (room.phase === 'answering') {
      const startedAt = room.questionStartedAt || Date.now();
      const updateTick = () => {
        const elapsed = (Date.now() - startedAt) / 1000;
        const rem = Math.max(0, Math.ceil(limitSec - elapsed));
        setSecondsLeft(rem);

        if (isHost && rem <= 0) {
          revealBattleQuestion(room.code).catch(() => {});
        }
      };
      updateTick();
      const iv = window.setInterval(updateTick, 300);

      // If everyone currently in room has answered this index, host reveals immediately
      const idxKey = String(room.currentIndex);
      const playersList = Object.values(room.players || {});
      const allAnswered =
        playersList.length > 0 && playersList.every((p) => !!p.answers?.[idxKey]);

      if (isHost && allAnswered) {
        revealBattleQuestion(room.code).catch(() => {});
      }

      return () => window.clearInterval(iv);
    }

    if (room.phase === 'reveal') {
      setSecondsLeft(0);
      if (isHost) {
        const timeout = window.setTimeout(() => {
          advanceBattleQuestion(room).catch(() => {});
        }, 4000);
        return () => window.clearTimeout(timeout);
      }
    }
  }, [room, user]);

  // Save wrong answers during reveal to user's Mistakes collection
  useEffect(() => {
    if (!room || !user || room.phase !== 'reveal') return;
    const qId = room.questionIds[room.currentIndex];
    const q = questionMap.get(qId);
    const myAns = room.players[user.uid]?.answers?.[String(room.currentIndex)];
    if (!q || !myAns) return;

    const dedupeKey = `${room.code}_${room.currentIndex}`;
    if (
      myAns.selectedIndex !== -1 &&
      !myAns.isCorrect &&
      !savedWrongKeysRef.current.has(dedupeKey)
    ) {
      savedWrongKeysRef.current.add(dedupeKey);
      onSaveWrongMistake(q).catch(() => {});
    }
  }, [room, user, questionMap, onSaveWrongMistake]);

  // Persist finished battle history once (host writes) + award XP once per player
  useEffect(() => {
    if (!room || !user || room.status !== 'finished') return;

    if (onBattleFinishedXp && awardedXpForRoomRef.current !== room.code) {
      const ranks = computeBattleRankings(room);
      const me = ranks.find((r) => r.uid === user.uid);
      if (me) {
        awardedXpForRoomRef.current = room.code;
        const pAnswers = Object.values(room.players[user.uid]?.answers || {});
        const corrCount = pAnswers.filter((a) => a.isCorrect).length;
        const xpDelta = corrCount * 10 + 15 + (me.isWinner ? 40 : 0);
        onBattleFinishedXp(xpDelta, room.settings.subject).catch(() => {});
      }
    }

    if (room.hostUid === user.uid && savedHistoryForRoomRef.current !== room.code) {
      savedHistoryForRoomRef.current = room.code;
      saveBattleHistoryOnce(room)
        .then(() => onRefreshBattleHistory())
        .catch(() => {});
    } else if (room.hostUid !== user.uid) {
      // Refresh opponent's view of history slightly after finish
      const t = window.setTimeout(() => {
        onRefreshBattleHistory().catch(() => {});
      }, 1500);
      return () => window.clearTimeout(t);
    }
  }, [room, user, onRefreshBattleHistory, onBattleFinishedXp]);

  // Opponent win/loss summary for Challenge History
  const opponentSummary = useMemo(() => {
    if (!user) return [];
    const map = new Map<string, { uid: string; name: string; wins: number; losses: number; draws: number }>();

    battleHistory.forEach((h) => {
      const me = h.rankings.find((r) => r.uid === user.uid);
      if (!me) return;
      h.rankings.forEach((opp) => {
        if (opp.uid === user.uid) return;
        const entry = map.get(opp.uid) || {
          uid: opp.uid,
          name: opp.name,
          wins: 0,
          losses: 0,
          draws: 0,
        };
        if (me.score > opp.score) entry.wins += 1;
        else if (me.score < opp.score) entry.losses += 1;
        else entry.draws += 1;
        map.set(opp.uid, entry);
      });
    });

    return Array.from(map.values());
  }, [battleHistory, user]);

  if (!user) {
    return (
      <div className="screen-in">
        <div className="porikkha-eyebrow">MCQ Battle</div>
        <h1 className="porikkha-h1 mt-1">Challenge friends live</h1>
        <div className="porikkha-cont">
          <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
            Sign in with Google to create or join live 2–4 player MCQ battle rooms.
          </p>
          <button type="button" className="porikkha-btn" onClick={onSignIn}>
            Continue with Google
          </button>
        </div>
      </div>
    );
  }

  const handleCreate = async (overrideSettings?: BattleSettings) => {
    const settings: BattleSettings = overrideSettings || {
      subject,
      chapters: selectedChapters,
      source,
      count: Math.min(count, Math.max(1, matchingCount)),
      timePerQuestion,
      negativeMarking,
      maxPlayers,
    };

    const qIds = shuffleAndPickQuestionIds(questions, settings);
    if (qIds.length === 0) {
      setErrorMsg('No questions available for this selection. Upload questions in /admin first.');
      return;
    }

    try {
      setBusy(true);
      setErrorMsg('');
      const code = await createBattleRoom(user, settings, qIds);
      setActiveCode(code);
      setView('room');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create room');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickChallenge = async () => {
    const firstWithQs =
      SUBJECTS.find((s) => questions.some((q) => q.subject === s.id))?.id || 'Physics';
    const available = questions.filter((q) => q.subject === firstWithQs).length;
    if (available === 0) {
      setErrorMsg('No questions uploaded yet. Ask Admin to upload MCQs.');
      return;
    }
    await handleCreate({
      subject: firstWithQs,
      chapters: [],
      source: 'both',
      count: Math.min(10, available),
      timePerQuestion: 20,
      negativeMarking: true,
      maxPlayers: 2,
    });
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusy(true);
      setErrorMsg('');
      const joined = await joinBattleRoom(joinInput, user);
      setActiveCode(joined.code);
      setJoinInput('');
      setView('room');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to join room');
    } finally {
      setBusy(false);
    }
  };

  const shareRoomLink = async (code: string) => {
    const url = `${window.location.origin}/?room=${code}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Porikkha Battle Room ${code}`,
          text: `Join my Porikkha MCQ battle! Room code: ${code}`,
          url,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleLeave = async () => {
    if (!room) {
      setView('hub');
      return;
    }
    try {
      await leaveBattleRoom(room, user.uid);
    } finally {
      setRoom(null);
      setActiveCode(null);
      setView('hub');
    }
  };

  const handleRematch = async () => {
    if (!room) return;
    const savedSettings = room.settings;
    setRoom(null);
    setActiveCode(null);
    await handleCreate(savedSettings);
  };

  // RENDER ROOM VIEW (LOBBY / LIVE / FINISHED)
  if (view === 'room' && room) {
    const isHost = room.hostUid === user.uid;
    const playerEntries = Object.entries(room.players || {});

    if (room.status === 'lobby') {
      return (
        <div className="screen-in">
          <div className="porikkha-eyebrow">Battle room</div>
          <h1 className="porikkha-h1 mt-1">Waiting for players</h1>

          <div className="porikkha-code">{room.code}</div>

          <div className="flex gap-2 my-3">
            <button
              type="button"
              className="porikkha-btn ghost sm flex-1"
              onClick={() => shareRoomLink(room.code)}
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedLink ? 'Link copied' : 'Copy invite link'}</span>
            </button>
            <button
              type="button"
              className="porikkha-btn ghost sm"
              onClick={() => shareRoomLink(room.code)}
              aria-label="Share room link"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
            {room.settings.count} MCQs · {room.settings.subject} · {room.settings.timePerQuestion}s
            each · negative marking {room.settings.negativeMarking ? 'on' : 'off'}
          </p>

          <ul className="porikkha-roll">
            {Array.from({ length: room.settings.maxPlayers }).map((_, slotIdx) => {
              const entry = playerEntries[slotIdx];
              const slotNum = String(slotIdx + 1).padStart(2, '0');
              if (!entry) {
                return (
                  <li key={slotNum}>
                    <span className="font-mono-num w-6" style={{ color: 'var(--muted)' }}>
                      {slotNum}
                    </span>
                    <span style={{ color: 'var(--muted)' }}>Waiting…</span>
                  </li>
                );
              }
              const [pUid, pData] = entry;
              return (
                <li key={pUid}>
                  <span className="font-mono-num w-6" style={{ color: 'var(--muted)' }}>
                    {slotNum}
                  </span>
                  <span className={pUid === room.hostUid ? 'font-semibold' : ''}>{pData.name}</span>
                  <span
                    className="ml-auto porikkha-tag"
                    style={{
                      color: pUid === room.hostUid ? 'var(--accent)' : 'var(--ok)',
                    }}
                  >
                    {pUid === room.hostUid ? 'Host' : 'Ready'}
                  </span>
                </li>
              );
            })}
          </ul>

          {errorMsg && (
            <p className="text-sm mt-3" style={{ color: 'var(--bad)' }}>
              {errorMsg}
            </p>
          )}

          <div className="space-y-2.5 mt-5">
            {isHost ? (
              <button
                type="button"
                className="porikkha-btn"
                onClick={() => startBattleRoom(room.code)}
              >
                Start battle ({playerEntries.length}/{room.settings.maxPlayers})
              </button>
            ) : (
              <div
                className="p-3 text-center text-sm font-mono-num"
                style={{
                  border: '1px solid var(--line)',
                  background: 'var(--surface)',
                }}
              >
                Waiting for host to start…
              </div>
            )}
            <button type="button" className="porikkha-btn ghost" onClick={handleLeave}>
              Leave room
            </button>
          </div>
        </div>
      );
    }

    if (room.status === 'live') {
      const qId = room.questionIds[room.currentIndex];
      const q = questionMap.get(qId);
      const idxKey = String(room.currentIndex);
      const myAns = room.players[user.uid]?.answers?.[idxKey];
      const isReveal = room.phase === 'reveal';
      const sortedBoard = computeBattleRankings(room);

      if (!q) {
        return (
          <div className="py-8 text-center font-mono-num text-sm">
            Loading synchronized question...
          </div>
        );
      }

      return (
        <div className="screen-in">
          <div
            className="flex justify-between items-center font-mono-num text-sm pb-3"
            style={{ borderBottom: '1px solid var(--ink)' }}
          >
            <span>
              Battle {room.code} · Q {room.currentIndex + 1}/{room.questionIds.length}
            </span>
            <span
              className="text-lg font-medium"
              style={{
                color: !isReveal && secondsLeft <= 5 ? 'var(--accent)' : 'var(--ink)',
              }}
            >
              {isReveal ? 'Reveal (4s)' : `${String(secondsLeft).padStart(2, '0')}s`}
            </span>
          </div>

          <div className="porikkha-eyebrow mt-4 mb-2">
            {q.subject} · {q.chapter}
          </div>

          <div className="text-lg sm:text-xl leading-relaxed font-medium mb-5">
            <MathText text={q.question} />
          </div>

          <div>
            {q.options.map((opt, i) => {
              let cls = 'porikkha-opt';
              const picked = myAns?.selectedIndex;
              if (!isReveal && picked === i) cls += ' pick';
              if (isReveal) {
                if (i === q.correctIndex) cls += ' right';
                else if (i === picked) cls += ' wrong';
              }
              return (
                <button
                  key={i}
                  type="button"
                  className={cls}
                  disabled={isReveal || !!myAns}
                  onClick={() => {
                    const elapsed = Date.now() - (room.questionStartedAt || Date.now());
                    submitBattleAnswer({
                      room,
                      uid: user.uid,
                      questionIndex: room.currentIndex,
                      selectedIndex: i,
                      correctIndex: q.correctIndex,
                      timeSpentMs: elapsed,
                    });
                  }}
                >
                  <span className="bub">{'ABCD'[i]}</span>
                  <span className="flex-1 text-left">
                    <MathText text={opt} />
                  </span>
                </button>
              );
            })}
          </div>

          {!isReveal && myAns && (
            <div className="mt-4 text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
              Answer locked. Waiting for other players or timer…
            </div>
          )}

          {isReveal && (
            <div className="mt-5 pt-3 screen-in" style={{ borderTop: '1px solid var(--ink)' }}>
              {((q.explanation && q.explanation.trim().length > 0) ||
                (q.aiExplanation && q.aiExplanation.trim().length > 0)) && (
                <div className="mb-4">
                  <div className="porikkha-eyebrow mb-1">
                    {q.explanation && q.explanation.trim().length > 0
                      ? 'Explanation'
                      : 'Explanation · AI-generated'}
                  </div>
                  <div className="text-sm">
                    <MathText
                      text={
                        q.explanation && q.explanation.trim().length > 0
                          ? q.explanation
                          : q.aiExplanation || ''
                      }
                    />
                  </div>
                </div>
              )}

              <div className="porikkha-eyebrow mb-2">Live scoreboard</div>
              <ul className="porikkha-roll">
                {sortedBoard.map((entry, rIdx) => {
                  const pAns = room.players[entry.uid]?.answers?.[idxKey];
                  return (
                    <li key={entry.uid}>
                      <span className="font-mono-num w-6" style={{ color: 'var(--muted)' }}>
                        {String(rIdx + 1).padStart(2, '0')}
                      </span>
                      <span className="font-medium flex-1 truncate">{entry.name}</span>
                      <span
                        className="text-xs font-mono-num"
                        style={{
                          color: !pAns
                            ? 'var(--muted)'
                            : pAns.isCorrect
                            ? 'var(--ok)'
                            : 'var(--bad)',
                        }}
                      >
                        {!pAns
                          ? 'No ans'
                          : pAns.isCorrect
                          ? `+${pAns.pointsEarned.toFixed(2)}`
                          : pAns.pointsEarned < 0
                          ? pAns.pointsEarned.toFixed(2)
                          : '0.00'}
                      </span>
                      <span className="font-mono-num font-semibold w-14 text-right">
                        {entry.score.toFixed(2)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <button type="button" className="porikkha-btn ghost mt-6" onClick={handleLeave}>
            Leave battle
          </button>
        </div>
      );
    }

    // FINISHED RANKINGS
    const finalRanks = computeBattleRankings(room);
    return (
      <div className="screen-in">
        <div className="porikkha-eyebrow">Battle complete · {room.code}</div>
        <h1 className="porikkha-h1 mt-1">Final rankings</h1>

        <ul className="porikkha-roll mt-4">
          {finalRanks.map((r, idx) => (
            <li key={r.uid}>
              <span className="font-mono-num w-7" style={{ color: 'var(--muted)' }}>
                {String(idx + 1).padStart(2, '0')}
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-semibold flex items-center gap-2">
                  <span className="truncate">{r.name}</span>
                  {r.isWinner && (
                    <span className="porikkha-tag" style={{ color: 'var(--accent)' }}>
                      Winner
                    </span>
                  )}
                </div>
                <div className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                  {r.accuracy}% accuracy · avg {(r.avgResponseMs / 1000).toFixed(1)}s
                </div>
              </div>
              <span className="font-mono-num text-lg font-semibold">
                {r.score.toFixed(2)}
              </span>
            </li>
          ))}
        </ul>

        <div className="space-y-2.5 mt-6">
          <button type="button" className="porikkha-btn" onClick={handleRematch} disabled={busy}>
            Rematch (same settings)
          </button>
          <button
            type="button"
            className="porikkha-btn ghost"
            onClick={() => {
              setRoom(null);
              setActiveCode(null);
              setView('hub');
            }}
          >
            Back to Battle hub
          </button>
        </div>
      </div>
    );
  }

  // CREATE ROOM SCREEN
  if (view === 'create') {
    return (
      <div className="screen-in">
        <div className="porikkha-eyebrow">Create Room</div>
        <h1 className="porikkha-h1 mt-1">Battle settings</h1>

        <div className="mt-4 space-y-4">
          <div>
            <label className="block porikkha-eyebrow mb-1">Subject</label>
            <select
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value as Subject);
                setSelectedChapters([]);
              }}
              className="porikkha-input"
            >
              {SUBJECTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block porikkha-eyebrow mb-1">Source</label>
            <div className="porikkha-seg">
              {(['board', 'admission', 'both'] as SourceFilter[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  className={source === s ? 'on' : ''}
                  onClick={() => {
                    setSource(s);
                    setSelectedChapters([]);
                  }}
                >
                  {s === 'board' ? 'Board' : s === 'admission' ? 'Admission' : 'Both'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block porikkha-eyebrow mb-1">
              Chapters ({selectedChapters.length === 0 ? 'All chapters' : `${selectedChapters.length} selected`})
            </label>
            {availableChapters.length === 0 ? (
              <p className="text-xs" style={{ color: 'var(--muted)' }}>
                No chapters available for this subject/source.
              </p>
            ) : (
              <div
                className="max-h-36 overflow-y-auto p-2 space-y-1.5"
                style={{
                  border: '1px solid var(--ink)',
                  background: 'var(--surface)',
                  borderRadius: '2px',
                }}
              >
                {availableChapters.map((ch) => {
                  const checked = selectedChapters.includes(ch);
                  return (
                    <label key={ch} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedChapters((prev) =>
                            checked ? prev.filter((c) => c !== ch) : [...prev, ch]
                          )
                        }
                      />
                      <span>{ch}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="porikkha-field-row">
            <div>
              <span>Number of MCQs</span>
              <div className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                Max {matchingCount} available
              </div>
            </div>
            <div className="porikkha-step">
              <button
                type="button"
                onClick={() => setCount(Math.max(1, count - 1))}
                aria-label="Decrease battle MCQ count"
              >
                −
              </button>
              <span className="w-8 text-center">{Math.min(count, Math.max(1, matchingCount))}</span>
              <button
                type="button"
                onClick={() => setCount(Math.min(Math.max(1, matchingCount), count + 1))}
                aria-label="Increase battle MCQ count"
              >
                +
              </button>
            </div>
          </div>

          <div className="porikkha-field-row">
            <span>Time per question</span>
            <div className="flex gap-1.5">
              {([10, 20, 30] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setTimePerQuestion(sec)}
                  className={`porikkha-chip ${timePerQuestion === sec ? 'on' : ''}`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div className="porikkha-field-row">
            <span>Max players</span>
            <div className="flex gap-1.5">
              {([2, 3, 4] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMaxPlayers(n)}
                  className={`porikkha-chip ${maxPlayers === n ? 'on' : ''}`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="porikkha-field-row">
            <span>
              Negative marking <span className="font-mono-num text-xs">−0.25</span>
            </span>
            <button
              type="button"
              className={`porikkha-tog ${negativeMarking ? 'on' : ''}`}
              onClick={() => setNegativeMarking(!negativeMarking)}
              aria-label="Toggle negative marking"
            />
          </div>
        </div>

        {errorMsg && (
          <p className="text-sm mt-3" style={{ color: 'var(--bad)' }}>
            {errorMsg}
          </p>
        )}

        <div className="space-y-2.5 mt-5">
          <button
            type="button"
            className="porikkha-btn"
            disabled={busy || matchingCount === 0}
            onClick={() => handleCreate()}
          >
            {busy ? 'Creating room...' : 'Create battle room'}
          </button>
          <button
            type="button"
            className="porikkha-btn ghost"
            onClick={() => setView('hub')}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // JOIN ROOM SCREEN
  if (view === 'join') {
    return (
      <div className="screen-in">
        <div className="porikkha-eyebrow">Join Room</div>
        <h1 className="porikkha-h1 mt-1">Enter room code</h1>
        <form onSubmit={handleJoin} className="mt-4 space-y-4">
          <input
            type="text"
            maxLength={6}
            value={joinInput}
            onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
            placeholder="K7M2QX"
            className="porikkha-input font-mono-num text-center text-2xl tracking-[0.25em] uppercase"
          />
          {errorMsg && (
            <p className="text-sm" style={{ color: 'var(--bad)' }}>
              {errorMsg}
            </p>
          )}
          <button type="submit" className="porikkha-btn" disabled={busy || joinInput.trim().length < 6}>
            {busy ? 'Joining...' : 'Join room'}
          </button>
          <button type="button" className="porikkha-btn ghost" onClick={() => setView('hub')}>
            Back
          </button>
        </form>
      </div>
    );
  }

  // CHALLENGE HISTORY SCREEN
  if (view === 'history') {
    return (
      <div className="screen-in">
        <div className="porikkha-eyebrow">Challenge History</div>
        <h1 className="porikkha-h1 mt-1">Head-to-head record</h1>

        {opponentSummary.length > 0 && (
          <div className="mt-4 mb-6">
            <div className="porikkha-eyebrow mb-2">Opponents</div>
            <ul className="porikkha-roll">
              {opponentSummary.map((opp) => (
                <li key={opp.uid}>
                  <span className="font-semibold flex-1">{opp.name}</span>
                  <span className="font-mono-num text-xs" style={{ color: 'var(--ok)' }}>
                    {opp.wins}W
                  </span>
                  <span className="font-mono-num text-xs" style={{ color: 'var(--bad)' }}>
                    {opp.losses}L
                  </span>
                  {opp.draws > 0 && (
                    <span className="font-mono-num text-xs" style={{ color: 'var(--muted)' }}>
                      {opp.draws}D
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="porikkha-eyebrow mb-2">Recent Battles</div>
        {battleHistory.length === 0 ? (
          <div
            className="p-6 text-center"
            style={{
              border: '1px dashed var(--line)',
              background: 'var(--surface)',
              borderRadius: '2px',
            }}
          >
            <p className="font-semibold mb-1">No battles yet</p>
            <p className="text-sm" style={{ color: 'var(--muted)' }}>
              Finish a multiplayer battle to see your win/loss record here.
            </p>
          </div>
        ) : (
          <div className="divide-y" style={{ borderTop: '1px solid var(--ink)', borderColor: 'var(--line)' }}>
            {battleHistory.map((h) => {
              const me = h.rankings.find((r) => r.uid === user.uid);
              return (
                <div key={h.id} className="py-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {h.subject} · Room {h.roomCode}
                    </div>
                    <div className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                      {h.rankings.map((r) => `${r.name} (${r.score})`).join(' vs ')}
                    </div>
                  </div>
                  <span
                    className="porikkha-tag"
                    style={{ color: me?.isWinner ? 'var(--ok)' : 'var(--muted)' }}
                  >
                    {me?.isWinner ? 'Won' : 'Played'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <button type="button" className="porikkha-btn ghost mt-6" onClick={() => setView('hub')}>
          Back to Battle hub
        </button>
      </div>
    );
  }

  // BATTLE HUB
  return (
    <div className="screen-in">
      <div className="porikkha-eyebrow">MCQ Battle</div>
      <h1 className="porikkha-h1 mt-1">Compete in real time</h1>
      <p className="text-sm mt-1 mb-5" style={{ color: 'var(--muted)' }}>
        Same questions, live timer, up to +50% speed bonus, and automatic mistake tracking.
      </p>

      {errorMsg && (
        <div
          className="p-3 mb-4 text-sm"
          style={{ border: '1px solid var(--bad)', color: 'var(--bad)' }}
        >
          {errorMsg}
        </div>
      )}

      <div className="space-y-3">
        <button
          type="button"
          className="porikkha-btn"
          disabled={busy}
          onClick={handleQuickChallenge}
        >
          <Swords className="w-4 h-4" />
          <span>{busy ? 'Starting...' : 'Quick Challenge a Friend (1v1)'}</span>
        </button>

        <button
          type="button"
          className="porikkha-btn ghost"
          onClick={() => {
            setErrorMsg('');
            setView('create');
          }}
        >
          <Users className="w-4 h-4" />
          <span>Create Custom Room (2–4 Players)</span>
        </button>

        <button
          type="button"
          className="porikkha-btn ghost"
          onClick={() => {
            setErrorMsg('');
            setView('join');
          }}
        >
          <span>Join Room with Code</span>
        </button>

        <button
          type="button"
          className="porikkha-btn ghost"
          onClick={() => setView('history')}
        >
          <Trophy className="w-4 h-4" />
          <span>Challenge History ({battleHistory.length})</span>
        </button>
      </div>
    </div>
  );
};
