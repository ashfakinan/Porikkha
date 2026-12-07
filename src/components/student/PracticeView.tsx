import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, Flag, Grid, X } from 'lucide-react';
import type {
  BookmarkRecord,
  PracticeSettings,
  Question,
  ReportReason,
} from '../../types/models';
import { MathText } from '../../utils/math';
import { copy, type Lang } from '../../utils/i18n';

interface PracticeViewProps {
  questions: Question[];
  settings: PracticeSettings;
  bookmarksMap: Map<string, BookmarkRecord>;
  initialIndex?: number;
  initialAnswers?: number[];
  initialTimes?: number[];
  initialSecondsLeft?: number;
  onProgressSave?: (state: {
    index: number;
    answers: number[];
    times: number[];
    secondsLeft: number;
  }) => void;
  onFinish: (answers: number[], timesSpent: number[], totalElapsedSec: number) => void;
  onReportQuestion: (question: Question, reason: ReportReason, note: string) => Promise<void>;
  onToggleBookmark: (question: Question, note: string) => Promise<void>;
  onQuit: () => void;
  lang: Lang;
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  questions,
  settings,
  bookmarksMap,
  initialIndex = 0,
  initialAnswers,
  initialTimes,
  initialSecondsLeft,
  onProgressSave,
  onFinish,
  onReportQuestion,
  onToggleBookmark,
  onQuit,
  lang,
}) => {
  const t = copy[lang];
  const isMock = !!settings.isMockExam;
  const [cur, setCur] = useState(initialIndex);
  const [answers, setAnswers] = useState<number[]>(() =>
    initialAnswers && initialAnswers.length === questions.length
      ? initialAnswers
      : Array(questions.length).fill(-1)
  );
  const [timesSpent, setTimesSpent] = useState<number[]>(() =>
    initialTimes && initialTimes.length === questions.length
      ? initialTimes
      : Array(questions.length).fill(0)
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(
    initialSecondsLeft !== undefined ? initialSecondsLeft : settings.timerMinutes * 60
  );
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  // Report modal
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('Wrong answer key');
  const [reportNote, setReportNote] = useState('');
  const [reportSending, setReportSending] = useState(false);
  const [reportMsg, setReportMsg] = useState('');

  // Bookmark note modal
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);

  const qStartRef = useRef<number>(Date.now());
  const sessionStartRef = useRef<number>(Date.now());
  const finishedRef = useRef(false);
  const answersRef = useRef(answers);
  const timesRef = useRef(timesSpent);
  const curRef = useRef(cur);
  const onFinishRef = useRef(onFinish);

  answersRef.current = answers;
  timesRef.current = timesSpent;
  curRef.current = cur;
  onFinishRef.current = onFinish;

  const q = questions[cur];

  useEffect(() => {
    qStartRef.current = Date.now();
    setReportMsg('');
  }, [cur]);

  useEffect(() => {
    if (!settings.timerMinutes || settings.timerMinutes <= 0) return;
    const iv = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(iv);
          if (!finishedRef.current) {
            finishedRef.current = true;
            const elapsedQ = Math.max(0, Math.round((Date.now() - qStartRef.current) / 1000));
            const nextTimes = [...timesRef.current];
            nextTimes[curRef.current] = (nextTimes[curRef.current] || 0) + elapsedQ;
            const totalElapsed = Math.round((Date.now() - sessionStartRef.current) / 1000);
            onFinishRef.current(answersRef.current, nextTimes, totalElapsed);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(iv);
  }, [settings.timerMinutes]);

  useEffect(() => {
    if (onProgressSave) {
      onProgressSave({ index: cur, answers, times: timesSpent, secondsLeft });
    }
  }, [cur, answers, timesSpent, secondsLeft, onProgressSave]);

  if (!q) return null;

  const selected = answers[cur] ?? -1;
  const answeredCount = answers.filter((a) => a >= 0).length;
  const unansweredCount = questions.length - answeredCount;
  const currentBookmark = bookmarksMap.get(q.id);

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const recordCurrentQuestionTime = () => {
    const elapsedQ = Math.max(1, Math.round((Date.now() - qStartRef.current) / 1000));
    const nextTimes = [...timesSpent];
    nextTimes[cur] = (nextTimes[cur] || 0) + elapsedQ;
    setTimesSpent(nextTimes);
    return nextTimes;
  };

  const finalizeExam = (finalAnswers: number[], finalTimes: number[]) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const totalElapsed = Math.round((Date.now() - sessionStartRef.current) / 1000);
    onFinish(finalAnswers, finalTimes, totalElapsed);
  };

  const handleSelectOption = (optIndex: number) => {
    setAnswers((prev) => {
      const next = [...prev];
      next[cur] = next[cur] === optIndex ? -1 : optIndex;
      return next;
    });
  };

  const handlePrev = () => {
    if (cur <= 0) return;
    recordCurrentQuestionTime();
    setCur(cur - 1);
  };

  const handleNext = () => {
    const nextTimes = recordCurrentQuestionTime();
    if (cur + 1 >= questions.length) {
      if (unansweredCount === 0) {
        finalizeExam(answers, nextTimes);
      } else {
        setConfirmSubmitOpen(true);
      }
      return;
    }
    setCur(cur + 1);
  };

  const handleSkip = () => {
    const nextAnswers = [...answers];
    nextAnswers[cur] = -1;
    setAnswers(nextAnswers);
    const nextTimes = recordCurrentQuestionTime();

    if (cur + 1 >= questions.length) {
      setConfirmSubmitOpen(true);
    } else {
      setCur(cur + 1);
    }
  };

  const handleJumpTo = (idx: number) => {
    if (idx === cur) return;
    recordCurrentQuestionTime();
    setCur(idx);
    setConfirmSubmitOpen(false);
  };

  const handleRequestSubmit = () => {
    const nextTimes = recordCurrentQuestionTime();
    if (unansweredCount === 0) {
      finalizeExam(answers, nextTimes);
    } else {
      setConfirmSubmitOpen(true);
    }
  };

  const handleReviewSkipped = () => {
    const firstSkipped = answers.findIndex((a) => a < 0);
    setConfirmSubmitOpen(false);
    if (firstSkipped >= 0) {
      recordCurrentQuestionTime();
      setCur(firstSkipped);
    }
  };

  const submitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setReportSending(true);
    try {
      await onReportQuestion(q, reportReason, reportNote);
      setReportMsg('Report submitted. Thank you.');
      setReportNote('');
      setReportOpen(false);
    } finally {
      setReportSending(false);
    }
  };

  const progressPct = ((cur + 1) / questions.length) * 100;

  return (
    <div className="screen-in">
      <div
        className="flex justify-between items-center font-mono-num text-sm pb-3 gap-2"
        style={{ borderBottom: '1px solid var(--ink)' }}
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <span>
            {isMock ? 'MOCK ' : ''}Q {cur + 1}/{questions.length}
          </span>
          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            {answeredCount}/{questions.length} {t.answered}
          </span>
          <button
            type="button"
            onClick={onQuit}
            className="text-xs underline"
            style={{ color: 'var(--muted)' }}
          >
            Quit
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNavigatorOpen(!navigatorOpen)}
            className={`porikkha-chip ${navigatorOpen ? 'on' : ''}`}
            aria-label="Toggle question navigator"
            aria-expanded={navigatorOpen}
          >
            <Grid className="w-3.5 h-3.5" />
            <span>{questions.length}</span>
          </button>
          <span
            className="text-lg font-medium"
            style={{
              color:
                settings.timerMinutes > 0 && secondsLeft <= 30 ? 'var(--accent)' : 'var(--ink)',
            }}
          >
            {settings.timerMinutes > 0 ? formatTimer(secondsLeft) : '--:--'}
          </span>
        </div>
      </div>

      <div className="porikkha-bar" style={{ margin: '0 0 16px' }}>
        <i style={{ width: `${progressPct}%` }} />
      </div>

      {navigatorOpen && (
        <div
          className="p-3 mb-4 screen-in"
          style={{
            border: '1px solid var(--line)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="porikkha-eyebrow">
              Jump to question · {answeredCount}/{questions.length} {t.answered}
            </span>
            <button
              type="button"
              className="porikkha-chip on"
              onClick={handleRequestSubmit}
            >
              {t.submitExam}
            </button>
          </div>
          <div className="grid grid-cols-8 sm:grid-cols-10 gap-1.5">
            {questions.map((item, idx) => {
              const isAnswered = answers[idx] >= 0;
              const isCurrent = idx === cur;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleJumpTo(idx)}
                  className="font-mono-num text-xs h-8 flex items-center justify-center"
                  style={{
                    borderRadius: '2px',
                    border: isCurrent ? '2px solid var(--accent)' : '1px solid var(--line)',
                    background: isAnswered ? 'var(--ink)' : 'var(--bg)',
                    color: isAnswered ? 'var(--bg)' : 'var(--ink)',
                    fontWeight: isCurrent ? 700 : 500,
                  }}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="porikkha-eyebrow mb-2">
        {q.subject} · {q.chapter} · {q.source === 'board' ? 'Board' : 'Admission'}
        {q.year ? ` ${q.year}` : ''}
      </div>

      <div className="text-lg sm:text-xl leading-relaxed font-medium mb-5">
        <MathText text={q.question} />
      </div>

      <div>
        {q.options.map((opt, i) => {
          const isPicked = selected === i;
          return (
            <button
              key={i}
              type="button"
              className={`porikkha-opt${isPicked ? ' pick' : ''}`}
              onClick={() => handleSelectOption(i)}
            >
              <span className="bub">{'ABCD'[i]}</span>
              <span className="flex-1 text-left">
                <MathText text={opt} />
              </span>
            </button>
          );
        })}
      </div>

      {/* Bookmark + Report action bar on every question */}
      <div className="flex items-center justify-between gap-2 mt-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setNoteText(currentBookmark?.note || '');
              setNoteOpen(true);
            }}
            className="inline-flex items-center gap-1.5 text-xs font-mono-num min-h-[36px]"
            style={{ color: currentBookmark ? 'var(--accent)' : 'var(--muted)' }}
          >
            {currentBookmark ? (
              <BookmarkCheck className="w-3.5 h-3.5" />
            ) : (
              <Bookmark className="w-3.5 h-3.5" />
            )}
            <span>{currentBookmark ? 'Saved' : 'Save & note'}</span>
          </button>

          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-mono-num min-h-[36px]"
            style={{ color: 'var(--muted)' }}
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Report</span>
          </button>
        </div>
        {reportMsg && (
          <span className="text-xs font-mono-num" style={{ color: 'var(--ok)' }}>
            {reportMsg}
          </span>
        )}
      </div>

      <div className="flex gap-2 mt-4">
        {cur > 0 && (
          <button type="button" className="porikkha-btn ghost flex-1" onClick={handlePrev}>
            {t.prev}
          </button>
        )}
        <button type="button" className="porikkha-btn ghost flex-1" onClick={handleSkip}>
          {t.skip}
        </button>
        <button
          type="button"
          className="porikkha-btn flex-1"
          disabled={cur + 1 < questions.length && selected < 0}
          onClick={handleNext}
        >
          {cur + 1 >= questions.length ? t.submitExam : t.next}
        </button>
      </div>

      {answeredCount > 0 && cur + 1 < questions.length && (
        <div className="mt-3 text-center">
          <button
            type="button"
            onClick={handleRequestSubmit}
            className="text-xs font-mono-num underline py-1"
            style={{ color: 'var(--muted)' }}
          >
            {t.submitExam} ({answeredCount}/{questions.length})
          </button>
        </div>
      )}

      {/* SUBMIT EXAM CONFIRM MODAL (when unanswered questions remain) */}
      {confirmSubmitOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(20, 19, 15, 0.65)' }}
        >
          <div
            className="w-full max-w-md p-5"
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--ink)',
              borderRadius: '2px',
            }}
          >
            <div className="flex items-center justify-between mb-2">
              <h3 className="porikkha-h2">{t.submitExamTitle}</h3>
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="p-2"
                aria-label="Close submit confirmation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
              {answeredCount} of {questions.length} {t.answered}. {unansweredCount}{' '}
              {unansweredCount === 1 ? 'question is' : 'questions are'} skipped. Submit now to see
              your score, correct/wrong count, and explanations.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="porikkha-btn ghost flex-1"
                onClick={handleReviewSkipped}
              >
                {t.reviewSkipped}
              </button>
              <button
                type="button"
                className="porikkha-btn flex-1"
                onClick={() => {
                  setConfirmSubmitOpen(false);
                  finalizeExam(answers, timesSpent);
                }}
              >
                {t.submitExam}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOOKMARK NOTE MODAL */}
      {noteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(20, 19, 15, 0.65)' }}
        >
          <div
            className="w-full max-w-md p-5"
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--ink)',
              borderRadius: '2px',
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="porikkha-h2">Save question &amp; note</h3>
              <button
                type="button"
                onClick={() => setNoteOpen(false)}
                className="p-2"
                aria-label="Close bookmark modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block porikkha-eyebrow mb-1">Personal note (private)</label>
            <textarea
              rows={3}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Formula shortcut or key reminder..."
              className="porikkha-input mb-4"
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="porikkha-btn ghost flex-1"
                onClick={() => setNoteOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="porikkha-btn flex-1"
                disabled={noteSaving}
                onClick={async () => {
                  setNoteSaving(true);
                  try {
                    await onToggleBookmark(q, noteText);
                    setNoteOpen(false);
                  } finally {
                    setNoteSaving(false);
                  }
                }}
              >
                {noteSaving ? 'Saving...' : 'Save bookmark'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* REPORT MODAL */}
      {reportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(20, 19, 15, 0.65)' }}
        >
          <form
            onSubmit={submitReport}
            className="w-full max-w-md p-5"
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--ink)',
              borderRadius: '2px',
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <h3 className="porikkha-h2">Report question</h3>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="p-2"
                aria-label="Close report modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block porikkha-eyebrow mb-1">Reason</label>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value as ReportReason)}
              className="porikkha-input mb-3"
            >
              <option value="Wrong answer key">Wrong answer key</option>
              <option value="Typo">Typo</option>
              <option value="Bad explanation">Bad explanation</option>
            </select>
            <label className="block porikkha-eyebrow mb-1">Note (optional)</label>
            <textarea
              rows={3}
              value={reportNote}
              onChange={(e) => setReportNote(e.target.value)}
              placeholder="Explain what needs fixing..."
              className="porikkha-input mb-4"
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="porikkha-btn ghost flex-1"
                onClick={() => setReportOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="porikkha-btn flex-1" disabled={reportSending}>
                {reportSending ? 'Sending...' : 'Send report'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
