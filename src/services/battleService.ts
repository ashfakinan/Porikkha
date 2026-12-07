import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../config/firebase';
import type {
  BattleAnswer,
  BattleHistoryRecord,
  BattlePlayer,
  BattleRankingEntry,
  BattleRoom,
  BattleSettings,
  Question,
} from '../types/models';
import { generateRoomCode } from '../utils/hash';

// ============================================================================
// 24-HOUR ROOM AUTO-DELETION NOTE:
// Every room document stores `expiresAt` = createdAt + 24 hours.
// Enable native Firestore TTL on `rooms.expiresAt` in Firebase Console
// (Firestore -> TTL Policies -> Collection: rooms, Field: expiresAt) or run:
//   gcloud firestore fields ttls update expiresAt \
//     --collection-group=rooms --enable-ttl \
//     --database=ai-studio-ef623009-1d5e-46a1-b0c8-55a4288f6c12
// ============================================================================

export function shuffleAndPickQuestionIds(
  questions: Question[],
  settings: BattleSettings
): string[] {
  const pool = questions.filter((q) => {
    if (q.subject !== settings.subject) return false;
    if (settings.source !== 'both' && q.source !== settings.source) return false;
    if (
      settings.chapters.length > 0 &&
      !settings.chapters.includes(q.chapter)
    ) {
      return false;
    }
    return true;
  });

  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, settings.count).map((q) => q.id);
}

export async function createBattleRoom(
  user: User,
  settings: BattleSettings,
  questionIds: string[]
): Promise<string> {
  if (questionIds.length === 0) {
    throw new Error('No questions match your selected subject, chapters, and source.');
  }

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await getDoc(doc(db, 'rooms', code));
    if (!existing.exists()) break;
    code = generateRoomCode();
  }

  const path = `rooms/${code}`;
  const player: BattlePlayer = {
    name: (user.displayName || 'Player').slice(0, 120),
    photo: (user.photoURL || '').slice(0, 500),
    score: 0,
    ready: true,
    joinedAt: Date.now(),
    connected: true,
    answers: {},
  };

  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);

  try {
    await setDoc(doc(db, 'rooms', code), {
      code,
      hostUid: user.uid,
      settings: {
        ...settings,
        count: questionIds.length,
      },
      status: 'lobby',
      questionIds,
      currentIndex: 0,
      phase: 'answering',
      playerUids: [user.uid],
      players: {
        [user.uid]: player,
      },
      createdAt: serverTimestamp(),
      expiresAt,
    });
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function joinBattleRoom(codeRaw: string, user: User): Promise<BattleRoom> {
  const code = codeRaw.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) {
    throw new Error('Enter a valid 6-character room code.');
  }

  const path = `rooms/${code}`;
  try {
    const ref = doc(db, 'rooms', code);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error(`Room ${code} was not found.`);
    }
    const room = snap.data() as BattleRoom;
    if (room.players && room.players[user.uid]) {
      return room;
    }
    if (room.status !== 'lobby') {
      throw new Error('This battle has already started or finished.');
    }
    const currentCount = Object.keys(room.players || {}).length;
    if (currentCount >= room.settings.maxPlayers) {
      throw new Error('This room is already full.');
    }

    const player: BattlePlayer = {
      name: (user.displayName || 'Player').slice(0, 120),
      photo: (user.photoURL || '').slice(0, 500),
      score: 0,
      ready: true,
      joinedAt: Date.now(),
      connected: true,
      answers: {},
    };

    const nextUids = room.playerUids.includes(user.uid)
      ? room.playerUids
      : [...room.playerUids, user.uid];

    await updateDoc(ref, {
      [`players.${user.uid}`]: player,
      playerUids: nextUids,
    });

    return {
      ...room,
      playerUids: nextUids,
      players: {
        ...room.players,
        [user.uid]: player,
      },
    };
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeBattleRoom(
  code: string,
  onData: (room: BattleRoom | null) => void
): Unsubscribe {
  const path = `rooms/${code}`;
  return onSnapshot(
    doc(db, 'rooms', code),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as BattleRoom);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function startBattleRoom(code: string): Promise<void> {
  const path = `rooms/${code}`;
  try {
    await updateDoc(doc(db, 'rooms', code), {
      status: 'live',
      currentIndex: 0,
      phase: 'answering',
      questionStartedAt: Date.now(),
      phaseChangedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitBattleAnswer(params: {
  room: BattleRoom;
  uid: string;
  questionIndex: number;
  selectedIndex: number;
  correctIndex: number;
  timeSpentMs: number;
}): Promise<{ isCorrect: boolean; pointsEarned: number }> {
  const { room, uid, questionIndex, selectedIndex, correctIndex, timeSpentMs } = params;
  const player = room.players[uid];
  if (!player) return { isCorrect: false, pointsEarned: 0 };

  const key = String(questionIndex);
  if (player.answers && player.answers[key]) {
    return {
      isCorrect: player.answers[key].isCorrect,
      pointsEarned: player.answers[key].pointsEarned,
    };
  }

  const isCorrect = selectedIndex === correctIndex;
  const timeLimitMs = room.settings.timePerQuestion * 1000;
  let pointsEarned = 0;

  if (selectedIndex === -1) {
    pointsEarned = 0;
  } else if (isCorrect) {
    const ratio = Math.max(0, Math.min(1, (timeLimitMs - timeSpentMs) / timeLimitMs));
    const speedBonus = 0.5 * ratio; // Max +50% of base (1.0)
    pointsEarned = Number((1 + speedBonus).toFixed(2));
  } else if (room.settings.negativeMarking) {
    pointsEarned = -0.25;
  }

  const answerObj: BattleAnswer = {
    selectedIndex,
    isCorrect,
    timeSpentMs: Math.max(0, Math.round(timeSpentMs)),
    pointsEarned,
  };

  const nextScore = Number(((player.score || 0) + pointsEarned).toFixed(2));
  const path = `rooms/${room.code}`;
  try {
    await updateDoc(doc(db, 'rooms', room.code), {
      [`players.${uid}.answers.${key}`]: answerObj,
      [`players.${uid}.score`]: nextScore,
    });
    return { isCorrect, pointsEarned };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revealBattleQuestion(code: string): Promise<void> {
  const path = `rooms/${code}`;
  try {
    await updateDoc(doc(db, 'rooms', code), {
      phase: 'reveal',
      phaseChangedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function advanceBattleQuestion(room: BattleRoom): Promise<void> {
  const path = `rooms/${room.code}`;
  const nextIndex = room.currentIndex + 1;
  try {
    if (nextIndex >= room.questionIds.length) {
      await updateDoc(doc(db, 'rooms', room.code), {
        status: 'finished',
        phase: 'reveal',
        phaseChangedAt: Date.now(),
      });
    } else {
      await updateDoc(doc(db, 'rooms', room.code), {
        currentIndex: nextIndex,
        phase: 'answering',
        questionStartedAt: Date.now(),
        phaseChangedAt: Date.now(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveBattleRoom(room: BattleRoom, uid: string): Promise<void> {
  const path = `rooms/${room.code}`;
  const remainingPlayers = { ...room.players };
  delete remainingPlayers[uid];
  const remainingUids = room.playerUids.filter((id) => id !== uid);

  try {
    if (remainingUids.length === 0) {
      await deleteDoc(doc(db, 'rooms', room.code));
      return;
    }

    const nextHost =
      room.hostUid === uid ? remainingUids[0] : room.hostUid;

    await updateDoc(doc(db, 'rooms', room.code), {
      players: remainingPlayers,
      playerUids: remainingUids,
      hostUid: nextHost,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function claimBattleHost(room: BattleRoom, uid: string): Promise<void> {
  const path = `rooms/${room.code}`;
  try {
    await updateDoc(doc(db, 'rooms', room.code), {
      hostUid: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function computeBattleRankings(room: BattleRoom): BattleRankingEntry[] {
  const entries = Object.entries(room.players || {}).map(([uid, p]) => {
    const ansList = Object.values(p.answers || {});
    const correctCount = ansList.filter((a) => a.isCorrect).length;
    const answeredCount = ansList.filter((a) => a.selectedIndex !== -1).length;
    const totalMs = ansList.reduce((acc, a) => acc + (a.timeSpentMs || 0), 0);
    const avgResponseMs = answeredCount > 0 ? Math.round(totalMs / answeredCount) : 0;
    const accuracy =
      room.questionIds.length > 0
        ? Math.round((correctCount / room.questionIds.length) * 100)
        : 0;

    return {
      uid,
      name: p.name,
      photo: p.photo || '',
      score: Number((p.score || 0).toFixed(2)),
      correctCount,
      accuracy,
      avgResponseMs,
      isWinner: false,
    };
  });

  entries.sort((a, b) => b.score - a.score || a.avgResponseMs - b.avgResponseMs);
  if (entries.length > 0) {
    const topScore = entries[0].score;
    entries.forEach((e) => {
      if (e.score === topScore && topScore > 0) e.isWinner = true;
    });
  }
  return entries;
}

export async function saveBattleHistoryOnce(room: BattleRoom): Promise<void> {
  const path = 'battleHistory';
  const rankings = computeBattleRankings(room);
  try {
    await addDoc(collection(db, 'battleHistory'), {
      roomCode: room.code,
      subject: room.settings.subject,
      source: room.settings.source,
      totalQuestions: room.questionIds.length,
      playerUids: room.playerUids,
      rankings,
      createdAt: serverTimestamp(),
    } satisfies Omit<BattleHistoryRecord, 'id'>);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
