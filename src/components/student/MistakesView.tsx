import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { MistakeRecord, Question, Subject } from '../../types/models';
import { MathText } from '../../utils/math';

interface MistakesViewProps {
  mistakes: MistakeRecord[];
  questions: Question[];
  loading: boolean;
  onRetryMistakes: (
    filteredQuestions: Question[],
    subjectLabel: Subject | 'Mistakes',
    chapterLabel: string
  ) => void;
  onRemoveMistake: (questionId: string) => Promise<void>;
}

const STAGE_LABELS = ['1d', '3d', '7d', '14d'];

export const MistakesView: React.FC<MistakesViewProps> = ({
  mistakes,
  questions,
  loading,
  onRetryMistakes,
  onRemoveMistake,
}) => {
  const [dueTab, setDueTab] = useState<'due' | 'all'>('due');
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [chapterFilter, setChapterFilter] = useState<string>('All');

  const questionMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const now = Date.now();

  const enriched = useMemo(() => {
    return mistakes
      .map((m) => ({
        mistake: m,
        question: questionMap.get(m.questionId),
        isDue: !m.nextReviewAt || m.nextReviewAt <= now,
      }))
      .filter(
        (item): item is { mistake: MistakeRecord; question: Question; isDue: boolean } =>
          !!item.question
      );
  }, [mistakes, questionMap, now]);

  const dueCount = useMemo(() => enriched.filter((e) => e.isDue).length, [enriched]);

  const availableChapters = useMemo(() => {
    const set = new Set<string>();
    enriched.forEach((item) => {
      if (subjectFilter === 'All' || item.question.subject === subjectFilter) {
        set.add(item.question.chapter);
      }
    });
    return ['All', ...Array.from(set).sort()];
  }, [enriched, subjectFilter]);

  const filtered = useMemo(() => {
    return enriched.filter(({ question, isDue }) => {
      if (dueTab === 'due' && !isDue) return false;
      if (subjectFilter !== 'All' && question.subject !== subjectFilter) return false;
      if (chapterFilter !== 'All' && question.chapter !== chapterFilter) return false;
      return true;
    });
  }, [enriched, dueTab, subjectFilter, chapterFilter]);

  return (
    <div className="screen-in">
      <div className="porikkha-eyebrow">Smart Mistake Review</div>
      <h1 className="porikkha-h1 mt-1">Spaced repetition</h1>
      <p className="text-sm mt-1 mb-4" style={{ color: 'var(--muted)' }}>
        Mistakes reappear after 1, 3, 7, and 14 days until answered right 2 times in a row.
      </p>

      <div className="porikkha-seg mb-4">
        <button
          type="button"
          className={dueTab === 'due' ? 'on' : ''}
          onClick={() => setDueTab('due')}
        >
          Due today ({dueCount})
        </button>
        <button
          type="button"
          className={dueTab === 'all' ? 'on' : ''}
          onClick={() => setDueTab('all')}
        >
          All mistakes ({enriched.length})
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2.5 mb-4">
        <div>
          <label className="block porikkha-eyebrow mb-1">Subject</label>
          <select
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value as 'All' | Subject);
              setChapterFilter('All');
            }}
            className="porikkha-input"
          >
            <option value="All">All subjects</option>
            <option value="Physics">Physics</option>
            <option value="Chemistry">Chemistry</option>
            <option value="Math">Math</option>
            <option value="Biology">Biology</option>
          </select>
        </div>
        <div>
          <label className="block porikkha-eyebrow mb-1">Chapter</label>
          <select
            value={chapterFilter}
            onChange={(e) => setChapterFilter(e.target.value)}
            className="porikkha-input"
          >
            {availableChapters.map((ch) => (
              <option key={ch} value={ch}>
                {ch === 'All' ? 'All chapters' : ch}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length > 0 && (
        <button
          type="button"
          className="porikkha-btn mb-5"
          onClick={() =>
            onRetryMistakes(
              filtered.map((f) => f.question),
              subjectFilter === 'All' ? 'Mistakes' : subjectFilter,
              chapterFilter === 'All' ? (dueTab === 'due' ? 'Due Today' : 'All Mistakes') : chapterFilter
            )
          }
        >
          Retry {filtered.length} {dueTab === 'due' ? 'due ' : ''}mistake
          {filtered.length === 1 ? '' : 's'}
        </button>
      )}

      {loading ? (
        <div className="py-8 text-center text-sm font-mono-num" style={{ color: 'var(--muted)' }}>
          Loading mistakes...
        </div>
      ) : filtered.length === 0 ? (
        <div
          className="p-6 text-center"
          style={{
            border: '1px dashed var(--line)',
            background: 'var(--surface)',
            borderRadius: '2px',
          }}
        >
          <p className="font-semibold mb-1">
            {dueTab === 'due' ? 'All caught up for today' : 'No mistakes found'}
          </p>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            {enriched.length === 0
              ? 'Wrong answers from practice or battles will appear here.'
              : dueTab === 'due'
              ? 'Switch to All mistakes to review upcoming spaced-repetition items.'
              : 'Try clearing your subject or chapter filter.'}
          </p>
        </div>
      ) : (
        <div className="divide-y" style={{ borderTop: '1px solid var(--ink)', borderColor: 'var(--line)' }}>
          {filtered.map(({ mistake, question, isDue }) => {
            const stageLabel = STAGE_LABELS[Math.min(3, mistake.stage || 0)];
            const consec = mistake.consecutiveCorrect || 0;
            return (
              <div key={mistake.id} className="py-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="porikkha-eyebrow">
                    {question.subject} · {question.chapter}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="porikkha-tag" style={{ color: isDue ? 'var(--accent)' : 'var(--muted)' }}>
                      {isDue ? 'Due' : `Next ${stageLabel}`}
                    </span>
                    <span className="porikkha-tag" style={{ color: 'var(--bad)' }}>
                      {consec}/2 streak
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveMistake(question.id)}
                      aria-label="Mark mistake mastered"
                      className="p-1.5"
                      style={{ color: 'var(--muted)' }}
                      title="Mark mastered (remove)"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="font-medium text-base mb-2">
                  <MathText text={question.question} />
                </div>
                <div className="text-xs font-mono-num" style={{ color: 'var(--ok)' }}>
                  Correct: {'ABCD'[question.correctIndex]}.{' '}
                  <MathText text={question.options[question.correctIndex]} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
