import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, Flag, Sparkles, X } from 'lucide-react';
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
  aiExplainRemaining: number;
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
  onExplainWithAi: (question: Question) => Promise<string>;
  onQuit: () => void;
  lang: Lang;
}

export const PracticeView: React.FC<PracticeViewProps> = ({
  questions,
  settings,
  bookmarksMap,
  aiExplainRemaining,
  initialIndex = 0,
  initialAnswers,
  initialTimes,
  initialSecondsLeft,
  onProgressSave,
  onFinish,
  onReportQuestion,
  onToggleBookmark,
  onExplainWithAi,
  onQuit,
  lang,
}) => {
  const t = copy[lang];
  const isMock = !!settings.isMockExam;
  const [cur, setCur] = useState(initialIndex);
  const [answers, setAnswers] = useState<number[]>(
    initialAnswers && initialAnswers.length === questions.length
      ? initialAnswers
      : Array(questions.length).fill(-1)
  );
  const [timesSpent, setTimesSpent] = useState<number[]>(
    initialTimes && initialTimes.length === questions.length
      ? initialTimes
      : Array(questions.length).fill(0)
  );
  const [selected, setSelected] = useState<number>(
    initialAnswers?.[initialIndex] !== undefined ? initialAnswers[initialIndex] : -1
  );
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(
    initialSecondsLeft !== undefined ? initialSecondsLeft : settings.timerMinutes * 60
  );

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

  // AI Explain state
  const [explaining, setExplaining] = useState(false);
  const [explainErr, setExplainErr] = useState('');
  const [localAiExp, setLocalAiExp] = useState<Record<string, string>>({});

  const qStartRef = useRef<number>(Date.now());
  const sessionStartRef = useRef<number>(Date.now());
  const finishedRef = useRef(false);

  const q = questions[cur];

  useEffect(() => {
    qStartRef.current = Date.now();
    setExplainErr('');
  }, [cur]);

  useEffect(() => {
    if (!settings.timerMinutes || settings.timerMinutes <= 0) return;
    const iv = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(iv);
          if (!finishedRef.current) {
            finishedRef.current = true;
            const totalElapsed = Math.round((Date.now() - sessionStartRef.current) / 1000);
            onFinish(answers, timesSpent, totalElapsed);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(iv);
  }, [settings.timerMinutes, answers, timesSpent, onFinish]);

  useEffect(() => {
    if (onProgressSave) {
      onProgressSave({ index: cur, answers, times: timesSpent, secondsLeft });
    }
  }, [cur, answers, timesSpent, secondsLeft, onProgressSave]);

  if (!q) return null;

  const currentBookmark = bookmarksMap.get(q.id);
  const officialExp = q.explanation?.trim() || '';
  const aiExp = localAiExp[q.id] || q.aiExplanation?.trim() || '';

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleSubmit = () => {
    // In Mock Exam mode, no immediate reveal or explanation: record answer & advance!
    if (isMock) {
      if (selected < 0) return;
      const elapsedQ = Math.max(1, Math.round((Date.now() - qStartRef.current) / 1000));
      const nextAnswers = [...answers];
      nextAnswers[cur] = selected;
      const nextTimes = [...timesSpent];
      nextTimes[cur] = elapsedQ;
      setAnswers(nextAnswers);
      setTimesSpent(nextTimes);

      if (cur + 1 >= questions.length) {
        if (!finishedRef.current) {
          finishedRef.current = true;
          const totalElapsed = Math.round((Date.now() - sessionStartRef.current) / 1000);
          onFinish(nextAnswers, nextTimes, totalElapsed);
        }
      } else {
        setCur(cur + 1);
        setSelected(nextAnswers[cur + 1] ?? -1);
      }
      return;
    }

    if (submitted) {
      if (cur + 1 >= questions.length) {
        if (!finishedRef.current) {
          finishedRef.current = true;
          const totalElapsed = Math.round((Date.now() - sessionStartRef.current) / 1000);
          onFinish(answers, timesSpent, totalElapsed);
        }
      } else {
        setCur(cur + 1);
        setSelected(-1);
        setSubmitted(false);
        setReportMsg('');
      }
      return;
    }

    if (selected < 0) return;
    const elapsedQ = Math.max(1, Math.round((Date.now() - qStartRef.current) / 1000));
    const nextAnswers = [...answers];
    nextAnswers[cur] = selected;
    const nextTimes = [...timesSpent];
    nextTimes[cur] = elapsedQ;

    setAnswers(nextAnswers);
    setTimesSpent(nextTimes);
    setSubmitted(true);
  };

  const handleSkip = () => {
    const elapsedQ = Math.max(1, Math.round((Date.now() - qStartRef.current) / 1000));
    const nextAnswers = [...answers];
    nextAnswers[cur] = -1;
    const nextTimes = [...timesSpent];
    nextTimes[cur] = elapsedQ;
    setAnswers(nextAnswers);
    setTimesSpent(nextTimes);

    if (cur + 1 >= questions.length) {
      if (!finishedRef.current) {
        finishedRef.current = true;
        const totalElapsed = Math.round((Date.now() - sessionStartRef.current) / 1000);
        onFinish(nextAnswers, nextTimes, totalElapsed);
      }
    } else {
      setCur(cur + 1);
      setSelected(nextAnswers[cur + 1] ?? -1);
      setSubmitted(false);
      setReportMsg('');
    }
  };

  const handleAiExplain = async () => {
    setExplaining(true);
    setExplainErr('');
    try {
      const text = await onExplainWithAi(q);
      setLocalAiExp((prev) => ({ ...prev, [q.id]: text }));
    } catch (err) {
      setExplainErr(err instanceof Error ? err.message : 'Unable to generate explanation.');
    } finally {
      setExplaining(false);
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

  const progressPct = ((cur + (submitted ? 1 : 0)) / questions.length) * 100;

  return (
    <div className="screen-in">
      <div
        className="flex justify-between items-center font-mono-num text-sm pb-3"
        style={{ borderBottom: '1px solid var(--ink)' }}
      >
        <div className="flex items-center gap-3">
          <span>
            {isMock ? 'MOCK ' : ''}Q {cur + 1}/{questions.length}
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

      <div className="porikkha-bar" style={{ margin: '0 0 18px' }}>
        <i style={{ width: `${progressPct}%` }} />
      </div>

      <div className="porikkha-eyebrow mb-2">
        {q.subject} · {q.chapter} · {q.source === 'board' ? 'Board' : 'Admission'}
        {q.year ? ` ${q.year}` : ''}
      </div>

      <div className="text-lg sm:text-xl leading-relaxed font-medium mb-5">
        <MathText text={q.question} />
      </div>

      <div>
        {q.options.map((opt, i) => {
          let cls = 'porikkha-opt';
          if ((!submitted || isMock) && selected === i) cls += ' pick';
          if (submitted && !isMock) {
            if (i === q.correctIndex) cls += ' right';
            else if (i === selected) cls += ' wrong';
          }
          return (
            <button
              key={i}
              type="button"
              className={cls}
              disabled={submitted && !isMock}
              onClick={() => setSelected(i)}
            >
              <span className="bub">{'ABCD'[i]}</span>
              <span className="flex-1 text-left">
                <MathText text={opt} />
              </span>
            </button>
          );
        })}
      </div>

      {/* Explanation after answering (hidden in Mock Exam mode until the end) */}
      {submitted && !isMock && (
        <div className="mt-5 pt-3 screen-in" style={{ borderTop: '1px solid var(--ink)' }}>
          {officialExp ? (
            <>
              <div className="porikkha-eyebrow mb-1">{t.explanation}</div>
              <div className="text-sm leading-relaxed">
                <MathText text={officialExp} />
              </div>
            </>
          ) : aiExp ? (
            <>
              <div className="flex items-center gap-2 mb-1">
                <span className="porikkha-eyebrow">{t.explanation}</span>
                <span className="porikkha-tag" style={{ color: 'var(--accent)' }}>
                  AI-generated
                </span>
              </div>
              <div className="text-sm leading-relaxed">
                <MathText text={aiExp} />
              </div>
            </>
          ) : (
            <div>
              {explainErr && (
                <p className="text-xs mb-2" style={{ color: 'var(--bad)' }}>
                  {explainErr}
                </p>
              )}
              <button
                type="button"
                className="porikkha-btn ghost sm"
                disabled={explaining || aiExplainRemaining <= 0}
                onClick={handleAiExplain}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {explaining
                    ? 'Generating explanation...'
                    : aiExplainRemaining <= 0
                    ? 'AI explain limit reached today'
                    : `Explain this (${aiExplainRemaining} left today)`}
                </span>
              </button>
            </div>
          )}
        </div>
      )}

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

      <div className="flex gap-2.5 mt-4">
        {(!submitted || isMock) && (
          <button type="button" className="porikkha-btn ghost flex-1" onClick={handleSkip}>
            {t.skip}
          </button>
        )}
        <button
          type="button"
          className="porikkha-btn flex-1"
          disabled={(!submitted || isMock) && selected < 0}
          onClick={handleSubmit}
        >
          {isMock
            ? cur + 1 >= questions.length
              ? t.finish
              : t.next
            : !submitted
            ? t.submit
            : cur + 1 >= questions.length
            ? t.finish
            : t.next}
        </button>
      </div>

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
