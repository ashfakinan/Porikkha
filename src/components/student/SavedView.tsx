import React, { useMemo, useState } from 'react';
import { ArrowLeft, BookmarkCheck, Trash2 } from 'lucide-react';
import type { BookmarkRecord, Question, Subject } from '../../types/models';
import { MathText } from '../../utils/math';

interface SavedViewProps {
  bookmarks: BookmarkRecord[];
  questions: Question[];
  loading: boolean;
  onUpdateNote: (question: Question, note: string) => Promise<void>;
  onDeleteBookmark: (questionId: string) => Promise<void>;
  onPracticeSaved: (questions: Question[]) => void;
  onBack: () => void;
}

export const SavedView: React.FC<SavedViewProps> = ({
  bookmarks,
  questions,
  loading,
  onUpdateNote,
  onDeleteBookmark,
  onPracticeSaved,
  onBack,
}) => {
  const [subjFilter, setSubjFilter] = useState<'All' | Subject>('All');
  const [chapFilter, setChapFilter] = useState('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const qMap = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const items = useMemo(() => {
    return bookmarks
      .map((b) => ({ bookmark: b, question: qMap.get(b.questionId) }))
      .filter((x): x is { bookmark: BookmarkRecord; question: Question } => !!x.question);
  }, [bookmarks, qMap]);

  const chapters = useMemo(() => {
    const s = new Set<string>();
    items.forEach(({ question }) => {
      if (subjFilter === 'All' || question.subject === subjFilter) s.add(question.chapter);
    });
    return ['All', ...Array.from(s).sort()];
  }, [items, subjFilter]);

  const filtered = useMemo(() => {
    return items.filter(({ question }) => {
      if (subjFilter !== 'All' && question.subject !== subjFilter) return false;
      if (chapFilter !== 'All' && question.chapter !== chapFilter) return false;
      return true;
    });
  }, [items, subjFilter, chapFilter]);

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

      <div className="porikkha-eyebrow">Saved &amp; Notes</div>
      <h1 className="porikkha-h1 mt-1">Bookmarked MCQs</h1>

      <div className="grid grid-cols-2 gap-2.5 my-4">
        <div>
          <label className="block porikkha-eyebrow mb-1">Subject</label>
          <select
            value={subjFilter}
            onChange={(e) => {
              setSubjFilter(e.target.value as 'All' | Subject);
              setChapFilter('All');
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
            value={chapFilter}
            onChange={(e) => setChapFilter(e.target.value)}
            className="porikkha-input"
          >
            {chapters.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All chapters' : c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length > 0 && (
        <button
          type="button"
          className="porikkha-btn mb-5"
          onClick={() => onPracticeSaved(filtered.map((f) => f.question))}
        >
          Practice {filtered.length} saved question{filtered.length === 1 ? '' : 's'}
        </button>
      )}

      {loading ? (
        <div className="py-8 text-center text-sm font-mono-num" style={{ color: 'var(--muted)' }}>
          Loading saved questions...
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
          <BookmarkCheck className="w-6 h-6 mx-auto mb-2" style={{ color: 'var(--muted)' }} />
          <p className="font-semibold mb-1">No bookmarked questions</p>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            Tap the Bookmark icon on any question during practice or review to save it with a
            private note.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filtered.map(({ bookmark, question }) => {
            const isEditing = editingId === bookmark.id;
            return (
              <div
                key={bookmark.id}
                className="p-4"
                style={{
                  border: '1px solid var(--ink)',
                  background: 'var(--surface)',
                  borderRadius: '2px',
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="porikkha-eyebrow">
                    {question.subject} · {question.chapter}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteBookmark(question.id)}
                    aria-label="Remove bookmark"
                    className="p-1.5"
                    style={{ color: 'var(--muted)' }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="font-medium mb-2">
                  <MathText text={question.question} />
                </div>

                <div className="text-xs font-mono-num mb-3" style={{ color: 'var(--ok)' }}>
                  Ans: {'ABCD'[question.correctIndex]}.{' '}
                  <MathText text={question.options[question.correctIndex]} />
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={draftNote}
                      onChange={(e) => setDraftNote(e.target.value)}
                      placeholder="Write a personal memory hook or formula note..."
                      className="porikkha-input text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="porikkha-btn sm"
                        disabled={savingNote}
                        onClick={async () => {
                          setSavingNote(true);
                          try {
                            await onUpdateNote(question, draftNote);
                            setEditingId(null);
                          } finally {
                            setSavingNote(false);
                          }
                        }}
                      >
                        {savingNote ? 'Saving...' : 'Save note'}
                      </button>
                      <button
                        type="button"
                        className="porikkha-btn ghost sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="pt-2 flex items-start justify-between gap-2 text-sm"
                    style={{ borderTop: '1px solid var(--line)' }}
                  >
                    <p style={{ color: bookmark.note ? 'var(--ink)' : 'var(--muted)' }}>
                      {bookmark.note || 'No personal note yet.'}
                    </p>
                    <button
                      type="button"
                      className="porikkha-chip shrink-0"
                      onClick={() => {
                        setEditingId(bookmark.id);
                        setDraftNote(bookmark.note || '');
                      }}
                    >
                      {bookmark.note ? 'Edit note' : 'Add note'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
