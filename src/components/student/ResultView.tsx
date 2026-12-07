import React, { useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck, Flag, Sparkles } from 'lucide-react';
import {
  SUBJECTS,
  type BookmarkRecord,
  type PracticeSettings,
  type Question,
  type ReportReason,
} from '../../types/models';
import { MathText } from '../../utils/math';
import { copy, type Lang } from '../../utils/i18n';

interface ResultViewProps {
  questions: Question[];
  answers: number[];
  settings: PracticeSettings;
  score: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  timeTakenSec: number;
  xpEarned?: number;
  bookmarksMap: Map<string, BookmarkRecord>;
  aiExplainRemaining: number;
  onExplainWithAi: (question: Question) => Promise<string>;
  onToggleBookmark: (question: Question, note: string) => Promise<void>;
  onReportQuestion: (question: Question, reason: ReportReason, note: string) => Promise<void>;
  onGoHome: () => void;
  onGoMistakes: () => void;
  onGoWeakZone: () => void;
  lang: Lang;
}

export const ResultView: React.FC<ResultViewProps> = ({
  questions,
  answers,
  settings,
  score,
  correctCount,
  wrongCount,
  skippedCount,
  timeTakenSec,
  xpEarned,
  bookmarksMap,
  aiExplainRemaining,
  onExplainWithAi,
  onToggleBookmark,
  onReportQuestion,
  onGoHome,
  onGoMistakes,
  onGoWeakZone,
  lang,
}) => {
  const t = copy[lang];
  const mins = Math.floor(timeTakenSec / 60);
  const secs = timeTakenSec % 60;
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [localAiExp, setLocalAiExp] = useState<Record<string, string>>({});
  const [reportedIds, setReportedIds] = useState<Set<string>>(new Set());

  const subjectBreakdown = useMemo(() => {
    return SUBJECTS.map((subj) => {
      let total = 0;
      let corr = 0;
      let wrg = 0;
      questions.forEach((q, idx) => {
        if (q.subject !== subj.id) return;
        total++;
        const a = answers[idx] ?? -1;
        if (a === q.correctIndex) corr++;
        else if (a !== -1) wrg++;
      });
      const subjScore = Number(
        (corr - (settings.negativeMarking ? wrg * 0.25 : 0)).toFixed(2)
      );
      return {
        ...subj,
        total,
        corr,
        wrg,
        subjScore,
        acc: total > 0 ? Math.round((corr / total) * 100) : 0,
      };
    }).filter((s) => s.total > 0);
  }, [questions, answers, settings.negativeMarking]);

  return (
    <div className="screen-in">
      <div className="porikkha-eyebrow">
        {settings.isMockExam
          ? settings.mockExamTitle || 'Mock Exam Complete'
          : settings.isDailyChallenge
          ? 'Daily Challenge Complete'
          : t.sessionComplete}
      </div>

      <div className="flex items-baseline gap-3">
        <div
          className="font-mono-num my-2"
          style={{ fontSize: '52px', lineHeight: 1, letterSpacing: '-0.04em' }}
        >
          {score.toFixed(2)}
        </div>
        {xpEarned !== undefined && xpEarned > 0 && (
          <span className="porikkha-tag" style={{ color: 'var(--accent)' }}>
            +{xpEarned} XP
          </span>
        )}
      </div>

      <p className="text-sm" style={{ color: 'var(--muted)' }}>
        You got {correctCount} of {questions.length} right
        {settings.negativeMarking ? ', with −0.25 per wrong answer' : ''} · Time taken{' '}
        <span className="font-mono-num">
          {mins}m {secs}s
        </span>
        .
      </p>

      <div className="porikkha-stats3">
        <div>
          <b style={{ color: 'var(--ok)' }}>{correctCount}</b>
          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            {t.correct}
          </span>
        </div>
        <div>
          <b style={{ color: 'var(--bad)' }}>{wrongCount}</b>
          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            {t.wrong}
          </span>
        </div>
        <div>
          <b>{skippedCount}</b>
          <span className="text-xs" style={{ color: 'var(--muted)' }}>
            {t.skipped}
          </span>
        </div>
      </div>

      {/* Subject-wise analysis for Mock Exam / Mixed sets */}
      {subjectBreakdown.length > 1 && (
        <div
          className="p-4 mb-5"
          style={{
            border: '1px solid var(--ink)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <div className="porikkha-eyebrow mb-2">Subject-wise Analysis</div>
          <div className="space-y-2">
            {subjectBreakdown.map((sb) => (
              <div key={sb.id} className="flex items-center justify-between text-sm">
                <span className="font-semibold">{sb.id}</span>
                <span className="font-mono-num text-xs" style={{ color: 'var(--muted)' }}>
                  {sb.corr}/{sb.total} ({sb.acc}%) · Score {sb.subjScore}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {wrongCount > 0 && (
        <p className="text-sm mb-4" style={{ color: 'var(--muted)' }}>
          Wrong answers were added to Smart Mistake Review (1, 3, 7, 14 day spacing until answered
          correctly twice in a row).
        </p>
      )}

      <div className="flex flex-wrap gap-2.5 mb-6">
        <button type="button" className="porikkha-btn flex-1" onClick={onGoWeakZone}>
          See weak zone
        </button>
        {wrongCount > 0 && (
          <button type="button" className="porikkha-btn ghost flex-1" onClick={onGoMistakes}>
            Mistakes
          </button>
        )}
        <button type="button" className="porikkha-btn ghost flex-1" onClick={onGoHome}>
          {t.backHome}
        </button>
      </div>

      <hr className="porikkha-rule" />
      <div className="porikkha-eyebrow mb-3">{t.reviewAnswers}</div>

      <div className="space-y-4">
        {questions.map((q, idx) => {
          const picked = answers[idx] ?? -1;
          const isSkipped = picked === -1;
          const isRight = picked === q.correctIndex;
          const officialExp = q.explanation?.trim() || '';
          const aiExp = localAiExp[q.id] || q.aiExplanation?.trim() || '';
          const savedBm = bookmarksMap.get(q.id);

          return (
            <div
              key={q.id}
              className="p-4"
              style={{
                border: '1px solid var(--line)',
                background: 'var(--surface)',
                borderRadius: '2px',
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="porikkha-eyebrow">
                  Q {idx + 1} · {q.subject} · {q.chapter}
                </span>
                <span
                  className="porikkha-tag"
                  style={{
                    color: isSkipped
                      ? 'var(--muted)'
                      : isRight
                      ? 'var(--ok)'
                      : 'var(--bad)',
                  }}
                >
                  {isSkipped ? 'Skipped' : isRight ? 'Correct' : 'Wrong'}
                </span>
              </div>

              <div className="font-medium mb-3">
                <MathText text={q.question} />
              </div>

              <div className="space-y-1.5 text-sm">
                {q.options.map((opt, optIdx) => {
                  const isCorrectOpt = optIdx === q.correctIndex;
                  const isUserWrong = optIdx === picked && !isRight;
                  return (
                    <div
                      key={optIdx}
                      className="flex items-start gap-2 px-2 py-1"
                      style={{
                        borderLeft: isCorrectOpt
                          ? '3px solid var(--ok)'
                          : isUserWrong
                          ? '3px solid var(--bad)'
                          : '3px solid transparent',
                        color: isCorrectOpt
                          ? 'var(--ok)'
                          : isUserWrong
                          ? 'var(--bad)'
                          : 'var(--muted)',
                        fontWeight: isCorrectOpt ? 600 : 400,
                      }}
                    >
                      <span className="font-mono-num">{'ABCD'[optIdx]}.</span>
                      <span>
                        <MathText text={opt} />
                      </span>
                    </div>
                  );
                })}
              </div>

              {officialExp ? (
                <div
                  className="mt-3 pt-2 text-xs leading-relaxed"
                  style={{ borderTop: '1px solid var(--line)', color: 'var(--muted)' }}
                >
                  <strong style={{ color: 'var(--ink)' }}>Explanation: </strong>
                  <MathText text={officialExp} />
                </div>
              ) : aiExp ? (
                <div
                  className="mt-3 pt-2 text-xs leading-relaxed"
                  style={{ borderTop: '1px solid var(--line)', color: 'var(--muted)' }}
                >
                  <span className="porikkha-tag mr-2" style={{ color: 'var(--accent)' }}>
                    AI-generated
                  </span>
                  <MathText text={aiExp} />
                </div>
              ) : (
                <div className="mt-3 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
                  <button
                    type="button"
                    className="porikkha-chip"
                    disabled={explainingId === q.id || aiExplainRemaining <= 0}
                    onClick={async () => {
                      setExplainingId(q.id);
                      try {
                        const txt = await onExplainWithAi(q);
                        setLocalAiExp((prev) => ({ ...prev, [q.id]: txt }));
                      } finally {
                        setExplainingId(null);
                      }
                    }}
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>
                      {explainingId === q.id ? 'Explaining...' : 'Explain this'}
                    </span>
                  </button>
                </div>
              )}

              <div className="flex items-center gap-3 mt-3 text-xs font-mono-num">
                <button
                  type="button"
                  onClick={() => onToggleBookmark(q, savedBm?.note || '')}
                  className="inline-flex items-center gap-1"
                  style={{ color: savedBm ? 'var(--accent)' : 'var(--muted)' }}
                >
                  {savedBm ? (
                    <BookmarkCheck className="w-3.5 h-3.5" />
                  ) : (
                    <Bookmark className="w-3.5 h-3.5" />
                  )}
                  <span>{savedBm ? 'Saved' : 'Save'}</span>
                </button>
                <button
                  type="button"
                  disabled={reportedIds.has(q.id)}
                  onClick={async () => {
                    await onReportQuestion(q, 'Wrong answer key', 'Reported from review');
                    setReportedIds((prev) => new Set(prev).add(q.id));
                  }}
                  className="inline-flex items-center gap-1"
                  style={{ color: 'var(--muted)' }}
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>{reportedIds.has(q.id) ? 'Reported' : 'Report'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
