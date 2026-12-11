import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart2,
  FileText,
  Flag,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../config/firebase';
import { isAdminUser } from '../../config/admin';
import {
  SUBJECTS,
  type Question,
  type QuestionReport,
  type QuestionSource,
  type Subject,
} from '../../types/models';
import {
  DEFAULT_PARSER_CONFIG,
  parseMcqHtml,
  SAMPLE_MCQ_HTML,
  type McqParserConfig,
  type ParsedMcqItem,
} from '../../utils/mcqParser';
import { hashQuestionText } from '../../utils/hash';
import { MathText } from '../../utils/math';

interface AdminPanelProps {
  user: User;
  questions: Question[];
  reports: QuestionReport[];
  dark: boolean;
  onToggleTheme: () => void;
  onExitAdmin: () => void;
  onReloadData: () => Promise<void>;
}

type AdminTab = 'dash' | 'upload' | 'bank' | 'reports';

interface RollbackQuestionSnapshot {
  id: string;
  subject: Subject;
  chapter: string;
  source: QuestionSource;
  examName: string;
  year: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  aiExplanation?: string;
  questionHash: string;
}

type RollbackEntry =
  | {
      id: string;
      type: 'delete';
      label: string;
      createdAtMs: number;
      questions: RollbackQuestionSnapshot[];
    }
  | {
      id: string;
      type: 'upload';
      label: string;
      createdAtMs: number;
      questionIds: string[];
    };

const ROLLBACK_STORAGE_KEY = 'porikkha_admin_rollback_v1';
const MAX_ROLLBACK_ENTRIES = 6;

function loadRollbackStack(): RollbackEntry[] {
  try {
    const raw = localStorage.getItem(ROLLBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ROLLBACK_ENTRIES) : [];
  } catch {
    return [];
  }
}

function persistRollbackStack(entries: RollbackEntry[]): void {
  let candidate = entries.slice(0, MAX_ROLLBACK_ENTRIES);
  while (candidate.length >= 0) {
    try {
      localStorage.setItem(ROLLBACK_STORAGE_KEY, JSON.stringify(candidate));
      return;
    } catch {
      if (candidate.length === 0) return;
      candidate = candidate.slice(0, candidate.length - 1);
    }
  }
}

function toSnapshot(q: Question): RollbackQuestionSnapshot {
  return {
    id: q.id,
    subject: q.subject,
    chapter: q.chapter || 'General',
    source: q.source === 'admission' ? 'admission' : 'board',
    examName: q.examName || '',
    year: q.year || '',
    question: q.question,
    options: [
      q.options[0] || '-',
      q.options[1] || '-',
      q.options[2] || '-',
      q.options[3] || '-',
    ],
    correctIndex: Math.min(3, Math.max(0, Number(q.correctIndex) || 0)),
    explanation: q.explanation || '',
    ...(q.aiExplanation ? { aiExplanation: q.aiExplanation } : {}),
    questionHash:
      q.questionHash && q.questionHash.length >= 8
        ? q.questionHash
        : hashQuestionText(q.question),
  };
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  user,
  questions,
  reports,
  dark,
  onToggleTheme,
  onExitAdmin,
  onReloadData,
}) => {
  const [tab, setTab] = useState<AdminTab>('dash');
  const [toastMsg, setToastMsg] = useState('');

  // Upload state
  const [subject, setSubject] = useState<Subject>('Physics');
  const [chapter, setChapter] = useState('Newtonian Mechanics');
  const [source, setSource] = useState<QuestionSource>('board');
  const [examName, setExamName] = useState('Dhaka Board');
  const [year, setYear] = useState('2023');
  const [parserCfg, setParserCfg] = useState<McqParserConfig>(DEFAULT_PARSER_CONFIG);
  const [rawHtmlFiles, setRawHtmlFiles] = useState<string[]>([]);
  const [parsed, setParsed] = useState<ParsedMcqItem[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);
  const [uploadError, setUploadError] = useState('');

  // Bank filter & bulk state
  const [searchQ, setSearchQ] = useState('');
  const [bankSubject, setBankSubject] = useState<'All' | Subject>('All');
  const [bankChapter, setBankChapter] = useState<string>('All');
  const [bankSource, setBankSource] = useState<'All' | QuestionSource>('All');
  const [bankExp, setBankExp] = useState<'Any' | 'Has explanation' | 'Missing'>('Any');
  const [bankLimit, setBankLimit] = useState(100);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmSingleDeleteId, setConfirmSingleDeleteId] = useState<string | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bankError, setBankError] = useState('');

  // Rollback state
  const [rollbackStack, setRollbackStack] = useState<RollbackEntry[]>(() => loadRollbackStack());
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [activeBannerId, setActiveBannerId] = useState<string | null>(null);

  // Edit modal state
  const [editingQ, setEditingQ] = useState<Question | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(''), 2600);
  };

  const pushRollbackEntry = (entry: RollbackEntry) => {
    setRollbackStack((prev) => {
      const next = [entry, ...prev].slice(0, MAX_ROLLBACK_ENTRIES);
      persistRollbackStack(next);
      return next;
    });
    setActiveBannerId(entry.id);
  };

  const removeRollbackEntry = (entryId: string, extraEntry?: RollbackEntry) => {
    setRollbackStack((prev) => {
      const filtered = prev.filter((e) => e.id !== entryId);
      const next = (extraEntry ? [extraEntry, ...filtered] : filtered).slice(
        0,
        MAX_ROLLBACK_ENTRIES
      );
      persistRollbackStack(next);
      return next;
    });
    if (extraEntry) {
      setActiveBannerId(extraEntry.id);
    } else if (activeBannerId === entryId) {
      setActiveBannerId(null);
    }
  };

  const existingHashes = useMemo(
    () => new Set(questions.map((q) => q.questionHash)),
    [questions]
  );

  // Overview stats
  const subjectCounts = useMemo(() => {
    const counts = SUBJECTS.map((s) => ({
      ...s,
      count: questions.filter((q) => q.subject === s.id).length,
    }));
    const maxCount = Math.max(1, ...counts.map((c) => c.count));
    return counts.map((c) => ({
      ...c,
      pct: Math.round((c.count / maxCount) * 100),
    }));
  }, [questions]);

  const thinChapters = useMemo(() => {
    const map = new Map<string, { subject: Subject; chapter: string; count: number }>();
    questions.forEach((q) => {
      const key = `${q.subject}::${q.chapter}`;
      const entry = map.get(key) || { subject: q.subject, chapter: q.chapter, count: 0 };
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.values())
      .filter((c) => c.count < 30)
      .sort((a, b) => a.count - b.count)
      .slice(0, 6);
  }, [questions]);

  const missingExpCount = useMemo(
    () => questions.filter((q) => !q.explanation || q.explanation.trim().length === 0).length,
    [questions]
  );

  const openReports = useMemo(
    () => reports.filter((r) => r.status === 'open'),
    [reports]
  );

  const questionMap = useMemo(
    () => new Map(questions.map((q) => [q.id, q])),
    [questions]
  );

  const runParse = (htmlStrings: string[], cfg: McqParserConfig) => {
    setUploadError('');
    const combinedHashes = new Set(existingHashes);
    const results: ParsedMcqItem[] = [];
    htmlStrings.forEach((html) => {
      const items = parseMcqHtml(html, cfg, combinedHashes);
      items.forEach((it) => {
        if (it.questionHash) combinedHashes.add(it.questionHash);
        results.push(it);
      });
    });
    setParsed(results);
    if (results.length === 0) {
      setUploadError(
        'No MCQs detected in the selected HTML file. Verify selectors or ensure the file contains quizData/DOM blocks.'
      );
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    if (files.length === 0) return;
    try {
      const texts = await Promise.all(files.map((f) => f.text()));
      input.value = '';
      setRawHtmlFiles(texts);
      runParse(texts, parserCfg);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to read selected HTML file.');
    }
  };

  const handleSampleFile = () => {
    const texts = [SAMPLE_MCQ_HTML];
    setRawHtmlFiles(texts);
    runParse(texts, parserCfg);
  };

  const readyItems = parsed.filter((p) => p.issues.length === 0);

  const handleSaveBatch = async () => {
    if (readyItems.length === 0) return;
    setSavingBatch(true);
    setUploadError('');
    const committedIds: string[] = [];
    const safeChapter = (chapter.trim() || 'General').slice(0, 120);
    const safeExam = examName.trim().slice(0, 120);
    const safeYear = year.trim().slice(0, 20);
    try {
      // Firestore batches support up to 500 writes per batch
      for (let i = 0; i < readyItems.length; i += 400) {
        const chunk = readyItems.slice(i, i + 400);
        const batch = writeBatch(db);
        const chunkIds: string[] = [];
        chunk.forEach((item) => {
          const ref = doc(collection(db, 'questions'));
          chunkIds.push(ref.id);
          batch.set(ref, {
            subject,
            chapter: safeChapter,
            source,
            examName: safeExam,
            year: safeYear,
            question: item.question.slice(0, 4000),
            options: item.options.slice(0, 4).map((o) => o.slice(0, 1000)),
            correctIndex: item.correctIndex,
            explanation: item.explanation.slice(0, 4000),
            questionHash: item.questionHash,
            createdAt: serverTimestamp(),
          });
        });
        await batch.commit();
        committedIds.push(...chunkIds);
      }
      pushRollbackEntry({
        id: `rb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'upload',
        label: `Uploaded ${committedIds.length} Qs · ${subject} · ${safeChapter}`,
        createdAtMs: Date.now(),
        questionIds: committedIds,
      });
      showToast(`${committedIds.length} questions saved to ${subject} · ${safeChapter}`);
      setParsed([]);
      setRawHtmlFiles([]);
      await onReloadData();
    } catch (error) {
      if (committedIds.length > 0) {
        pushRollbackEntry({
          id: `rb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'upload',
          label: `Partial upload (${committedIds.length} Qs) · ${subject} · ${safeChapter}`,
          createdAtMs: Date.now(),
          questionIds: committedIds,
        });
      }
      try {
        handleFirestoreError(error, OperationType.WRITE, 'questions');
      } catch (wrapped) {
        setUploadError(
          wrapped instanceof Error
            ? wrapped.message
            : 'Failed to save batch to Firestore. Check admin permissions.'
        );
      }
    } finally {
      setSavingBatch(false);
    }
  };

  const chapterOptions = useMemo(() => {
    const set = new Set<string>();
    questions.forEach((q) => {
      if (bankSubject === 'All' || q.subject === bankSubject) {
        set.add(q.chapter || 'General');
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [questions, bankSubject]);

  useEffect(() => {
    if (bankChapter !== 'All' && !chapterOptions.includes(bankChapter)) {
      setBankChapter('All');
    }
  }, [bankChapter, chapterOptions]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (questionMap.has(id)) next.add(id);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [questionMap]);

  const filteredBank = useMemo(() => {
    const qLower = searchQ.toLowerCase();
    return questions.filter((item) => {
      if (
        qLower &&
        !item.question.toLowerCase().includes(qLower) &&
        !item.chapter.toLowerCase().includes(qLower)
      ) {
        return false;
      }
      if (bankSubject !== 'All' && item.subject !== bankSubject) return false;
      if (bankChapter !== 'All' && (item.chapter || 'General') !== bankChapter) return false;
      if (bankSource !== 'All' && item.source !== bankSource) return false;
      const hasExp = !!item.explanation && item.explanation.trim().length > 0;
      if (bankExp === 'Has explanation' && !hasExp) return false;
      if (bankExp === 'Missing' && hasExp) return false;
      return true;
    });
  }, [questions, searchQ, bankSubject, bankChapter, bankSource, bankExp]);

  const displayedBank = useMemo(
    () => filteredBank.slice(0, bankLimit),
    [filteredBank, bankLimit]
  );

  const allDisplayedSelected =
    displayedBank.length > 0 && displayedBank.every((q) => selectedIds.has(q.id));

  const toggleSelectRow = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectDisplayed = () => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allDisplayedSelected) {
        displayedBank.forEach((q) => next.delete(q.id));
      } else {
        displayedBank.forEach((q) => next.add(q.id));
      }
      return next;
    });
  };

  const selectAllMatching = () => {
    setConfirmBulkDelete(false);
    setSelectedIds(new Set(filteredBank.map((q) => q.id)));
  };

  const deleteQuestionsByIds = async (ids: string[], reasonLabel?: string) => {
    if (ids.length === 0) return;
    setBulkDeleting(true);
    setBankError('');
    const targetSnapshots = ids
      .map((id) => questionMap.get(id))
      .filter((q): q is Question => !!q)
      .map(toSnapshot);
    const snapshotMap = new Map(targetSnapshots.map((s) => [s.id, s]));
    const deletedSnapshots: RollbackQuestionSnapshot[] = [];

    try {
      for (let i = 0; i < ids.length; i += 400) {
        const chunk = ids.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((id) => {
          batch.delete(doc(db, 'questions', id));
        });
        await batch.commit();
        chunk.forEach((id) => {
          const snap = snapshotMap.get(id);
          if (snap) deletedSnapshots.push(snap);
        });
      }

      if (deletedSnapshots.length > 0) {
        pushRollbackEntry({
          id: `rb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'delete',
          label:
            reasonLabel ||
            `Deleted ${deletedSnapshots.length} question${deletedSnapshots.length === 1 ? '' : 's'}`,
          createdAtMs: Date.now(),
          questions: deletedSnapshots,
        });
      }

      setSelectedIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      setConfirmBulkDelete(false);
      setConfirmSingleDeleteId(null);
      showToast(
        `${ids.length} question${ids.length === 1 ? '' : 's'} deleted (rollback available)`
      );
      await onReloadData();
    } catch (error) {
      if (deletedSnapshots.length > 0) {
        pushRollbackEntry({
          id: `rb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'delete',
          label: `Partial delete (${deletedSnapshots.length} Qs)`,
          createdAtMs: Date.now(),
          questions: deletedSnapshots,
        });
      }
      try {
        handleFirestoreError(error, OperationType.DELETE, 'questions');
      } catch (wrapped) {
        setBankError(
          wrapped instanceof Error
            ? wrapped.message
            : 'Failed to delete selected questions.'
        );
      }
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    await deleteQuestionsByIds(ids, `Bulk deleted ${ids.length} Qs`);
  };

  const handleDeleteQuestion = async (id: string) => {
    await deleteQuestionsByIds([id], 'Deleted 1 question');
  };

  const handleRollback = async (entry: RollbackEntry) => {
    setRollingBackId(entry.id);
    setBankError('');
    setUploadError('');
    try {
      if (entry.type === 'upload') {
        const existingSnapshots = entry.questionIds
          .map((id) => questionMap.get(id))
          .filter((q): q is Question => !!q)
          .map(toSnapshot);

        for (let i = 0; i < entry.questionIds.length; i += 400) {
          const chunk = entry.questionIds.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach((id) => {
            batch.delete(doc(db, 'questions', id));
          });
          await batch.commit();
        }

        const undoRollbackEntry: RollbackEntry | undefined =
          existingSnapshots.length > 0
            ? {
                id: `rb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                type: 'delete',
                label: `Rolled back upload (${existingSnapshots.length} Qs)`,
                createdAtMs: Date.now(),
                questions: existingSnapshots,
              }
            : undefined;

        removeRollbackEntry(entry.id, undoRollbackEntry);
        showToast(`Rolled back upload (${entry.questionIds.length} questions removed)`);
        await onReloadData();
      } else {
        for (let i = 0; i < entry.questions.length; i += 400) {
          const chunk = entry.questions.slice(i, i + 400);
          const batch = writeBatch(db);
          chunk.forEach((snap) => {
            const validId = /^[a-zA-Z0-9_\-]+$/.test(snap.id) && snap.id.length <= 128;
            const ref = validId
              ? doc(db, 'questions', snap.id)
              : doc(collection(db, 'questions'));
            const payload: Record<string, unknown> = {
              subject: snap.subject,
              chapter: (snap.chapter || 'General').slice(0, 120),
              source: snap.source === 'admission' ? 'admission' : 'board',
              examName: (snap.examName || '').slice(0, 120),
              year: (snap.year || '').slice(0, 20),
              question: (snap.question || '-').slice(0, 4000),
              options: snap.options.slice(0, 4).map((o) => (o || '-').slice(0, 1000)),
              correctIndex: Math.min(3, Math.max(0, Number(snap.correctIndex) || 0)),
              explanation: (snap.explanation || '').slice(0, 4000),
              questionHash:
                snap.questionHash && snap.questionHash.length >= 8
                  ? snap.questionHash.slice(0, 128)
                  : hashQuestionText(snap.question),
              createdAt: serverTimestamp(),
            };
            if (snap.aiExplanation && snap.aiExplanation.trim().length > 0) {
              payload.aiExplanation = snap.aiExplanation.slice(0, 4000);
            }
            batch.set(ref, payload);
          });
          await batch.commit();
        }
        removeRollbackEntry(entry.id);
        showToast(
          `Restored ${entry.questions.length} question${entry.questions.length === 1 ? '' : 's'}`
        );
        await onReloadData();
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, 'questions');
      } catch (wrapped) {
        const msg =
          wrapped instanceof Error ? wrapped.message : 'Rollback failed. Please try again.';
        setBankError(msg);
        setUploadError(msg);
      }
    } finally {
      setRollingBackId(null);
    }
  };

  const activeBannerEntry = useMemo(
    () => rollbackStack.find((e) => e.id === activeBannerId) || null,
    [rollbackStack, activeBannerId]
  );

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQ) return;
    setEditSaving(true);
    try {
      await updateDoc(doc(db, 'questions', editingQ.id), {
        subject: editingQ.subject,
        chapter: editingQ.chapter.trim() || 'General',
        source: editingQ.source,
        examName: editingQ.examName.trim(),
        year: editingQ.year.trim(),
        question: editingQ.question.trim(),
        options: editingQ.options.map((o) => o.trim()),
        correctIndex: editingQ.correctIndex,
        explanation: (editingQ.explanation || '').trim(),
        questionHash: hashQuestionText(editingQ.question),
      });
      setEditingQ(null);
      showToast('Question updated');
      await onReloadData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `questions/${editingQ.id}`);
    } finally {
      setEditSaving(false);
    }
  };

  const handleReportStatus = async (reportId: string, status: 'resolved' | 'dismissed') => {
    try {
      await updateDoc(doc(db, 'reports', reportId), { status });
      showToast(`Report ${status}`);
      await onReloadData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
    }
  };

  if (!isAdminUser(user)) {
    return null;
  }

  return (
    <div className="admin-shell">
      <aside className="admin-aside">
        <div className="px-5">
          <div className="porikkha-logo">
            Porikkha<span>.</span>
          </div>
          <div
            className="font-mono-num text-[11px] uppercase tracking-widest pb-4"
            style={{ color: 'var(--muted)', borderBottom: '1px solid var(--line)' }}
          >
            Admin
          </div>
        </div>

        <nav className="admin-menu mt-3">
          <button
            type="button"
            className={tab === 'dash' ? 'on' : ''}
            onClick={() => setTab('dash')}
          >
            <BarChart2 className="w-4 h-4 shrink-0" />
            <span>Overview</span>
          </button>
          <button
            type="button"
            className={tab === 'upload' ? 'on' : ''}
            onClick={() => setTab('upload')}
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>Upload MCQs</span>
          </button>
          <button
            type="button"
            className={tab === 'bank' ? 'on' : ''}
            onClick={() => setTab('bank')}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Question bank</span>
          </button>
          <button
            type="button"
            className={tab === 'reports' ? 'on' : ''}
            onClick={() => setTab('reports')}
          >
            <Flag className="w-4 h-4 shrink-0" />
            <span>Reports</span>
            {openReports.length > 0 && (
              <span
                className="ml-auto font-mono-num text-[11px] px-1.5"
                style={{
                  background: 'var(--accent)',
                  color: 'var(--accent-ink)',
                  borderRadius: '2px',
                }}
              >
                {openReports.length}
              </span>
            )}
          </button>
        </nav>

        <div
          className="mt-auto px-5 pt-4 text-xs hidden md:block"
          style={{ borderTop: '1px solid var(--line)', color: 'var(--muted)' }}
        >
          <div>Signed in as</div>
          <div className="font-mono-num truncate mb-2">{user.email}</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="porikkha-chip" onClick={onToggleTheme}>
              {dark ? 'Light' : 'Dark'}
            </button>
            <button type="button" className="porikkha-chip on" onClick={onExitAdmin}>
              <ArrowLeft className="w-3 h-3" />
              <span>App</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="p-4 sm:p-8 min-w-0 pb-16">
        <div className="flex md:hidden justify-between items-center mb-4">
          <button type="button" className="porikkha-chip on" onClick={onExitAdmin}>
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Student App</span>
          </button>
          <button type="button" className="porikkha-chip" onClick={onToggleTheme}>
            {dark ? 'Light' : 'Dark'}
          </button>
        </div>

        {activeBannerEntry && (tab === 'upload' || tab === 'bank') && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 mb-4"
            style={{
              border: '1px solid var(--ink)',
              background: 'var(--surface)',
              borderRadius: '2px',
            }}
          >
            <div className="text-sm">
              <span className="font-mono-num text-xs uppercase mr-2" style={{ color: 'var(--accent)' }}>
                {activeBannerEntry.type === 'delete' ? 'Deleted' : 'Saved'}
              </span>
              <span>{activeBannerEntry.label}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="porikkha-btn sm"
                disabled={rollingBackId !== null || bulkDeleting}
                onClick={() => handleRollback(activeBannerEntry)}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {rollingBackId === activeBannerEntry.id
                    ? 'Rolling back...'
                    : activeBannerEntry.type === 'delete'
                    ? `Rollback (Restore ${activeBannerEntry.questions.length})`
                    : `Rollback upload (${activeBannerEntry.questionIds.length})`}
                </span>
              </button>
              <button
                type="button"
                className="porikkha-chip"
                onClick={() => setActiveBannerId(null)}
                aria-label="Dismiss rollback banner"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* OVERVIEW */}
        {tab === 'dash' && (
          <div className="screen-in">
            <div className="mb-6">
              <div className="porikkha-eyebrow">Overview</div>
              <h1 className="porikkha-h1 mt-1">Content and quality</h1>
            </div>

            <div className="admin-stats">
              <div>
                <b>{questions.length}</b>
                <span className="text-xs" style={{ color: 'var(--muted)' }}>
                  Questions
                </span>
              </div>
              <div>
                <b>{questions.filter((q) => q.source === 'board').length}</b>
                <span className="text-xs" style={{ color: 'var(--muted)' }}>
                  Board Qs
                </span>
              </div>
              <div>
                <b>{questions.filter((q) => q.source === 'admission').length}</b>
                <span className="text-xs" style={{ color: 'var(--muted)' }}>
                  Admission Qs
                </span>
              </div>
              <div>
                <b style={{ color: openReports.length > 0 ? 'var(--bad)' : 'var(--ink)' }}>
                  {openReports.length}
                </b>
                <span className="text-xs" style={{ color: 'var(--muted)' }}>
                  Open reports
                </span>
              </div>
            </div>

            <hr className="porikkha-rule" />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              <div>
                <h2 className="porikkha-h2 mb-2">Questions by subject</h2>
                <div>
                  {subjectCounts.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center gap-3 py-2.5"
                      style={{ borderBottom: '1px solid var(--line)' }}
                    >
                      <span className="w-24 font-semibold shrink-0">{s.id}</span>
                      <span className="flex-1 h-2" style={{ background: 'var(--line)' }}>
                        <i
                          className="block h-full"
                          style={{ width: `${s.pct}%`, background: s.colorVar }}
                        />
                      </span>
                      <span
                        className="font-mono-num text-xs w-12 text-right"
                        style={{ color: 'var(--muted)' }}
                      >
                        {s.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h2 className="porikkha-h2 mb-2">Thin chapters (under 30 questions)</h2>
                {thinChapters.length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--muted)' }}>
                    {questions.length === 0
                      ? 'Upload MCQs to inspect chapter coverage.'
                      : 'All uploaded chapters have 30+ questions.'}
                  </p>
                ) : (
                  <div>
                    {thinChapters.map((c) => (
                      <div
                        key={`${c.subject}-${c.chapter}`}
                        className="flex items-center justify-between py-2.5"
                        style={{ borderBottom: '1px solid var(--line)' }}
                      >
                        <span>
                          {c.subject} · {c.chapter}
                        </span>
                        <span className="font-mono-num text-sm" style={{ color: 'var(--bad)' }}>
                          {c.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <hr className="porikkha-rule" />
            <h2 className="porikkha-h2">Missing explanations</h2>
            <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
              {missingExpCount} of {questions.length} questions have no explanation yet.
            </p>
          </div>
        )}

        {/* UPLOAD MCQS */}
        {tab === 'upload' && (
          <div className="screen-in">
            <div className="mb-6">
              <div className="porikkha-eyebrow">Upload MCQs</div>
              <h1 className="porikkha-h1 mt-1">Import from HTML files</h1>
              <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
                Pick one or many .html files, set batch metadata, review the preview, then save.
                Duplicates are automatically skipped.
              </p>
            </div>

            <div
              className="p-6 text-center mb-4"
              style={{
                border: '1.5px dashed var(--ink)',
                background: 'var(--surface)',
                borderRadius: '2px',
              }}
            >
              <p className="mb-3 text-sm">Select one or more .html files</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <label className="porikkha-btn sm cursor-pointer">
                  <span>Choose files</span>
                  <input
                    type="file"
                    accept=".html,.htm"
                    multiple
                    className="hidden"
                    onChange={handleFilesSelected}
                  />
                </label>
                <button type="button" className="porikkha-btn ghost sm" onClick={handleSampleFile}>
                  Use sample file
                </button>
              </div>
              {uploadError && (
                <p className="text-xs mt-3 text-left" style={{ color: 'var(--bad)' }}>
                  {uploadError}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
              <div>
                <label className="block porikkha-eyebrow mb-1">Subject</label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value as Subject)}
                  className="porikkha-input"
                >
                  <option value="Physics">Physics</option>
                  <option value="Chemistry">Chemistry</option>
                  <option value="Math">Math</option>
                  <option value="Biology">Biology</option>
                </select>
              </div>
              <div>
                <label className="block porikkha-eyebrow mb-1">Chapter</label>
                <input
                  type="text"
                  value={chapter}
                  onChange={(e) => setChapter(e.target.value)}
                  className="porikkha-input"
                />
              </div>
              <div>
                <label className="block porikkha-eyebrow mb-1">Source</label>
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value as QuestionSource)}
                  className="porikkha-input"
                >
                  <option value="board">Board</option>
                  <option value="admission">Admission</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
              <div>
                <label className="block porikkha-eyebrow mb-1">Exam name</label>
                <input
                  type="text"
                  value={examName}
                  onChange={(e) => setExamName(e.target.value)}
                  className="porikkha-input"
                />
              </div>
              <div>
                <label className="block porikkha-eyebrow mb-1">Year</label>
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="porikkha-input"
                />
              </div>
            </div>

            <details className="mb-4" open>
              <summary className="font-mono-num text-xs cursor-pointer py-2" style={{ color: 'var(--accent)' }}>
                AI HTML Generator Prompt &amp; Instructions (Click to toggle)
              </summary>
              <div
                className="p-4 mt-2 space-y-3"
                style={{
                  border: '1px solid var(--ink)',
                  background: 'var(--surface)',
                  borderRadius: '2px',
                }}
              >
                <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
                  Copy this prompt and give it to any AI (Gemini, ChatGPT) to instantly generate fully compatible Porikkha HTML MCQ sheets for Physics, Chemistry, Math, or Biology.
                </p>
                <div
                  className="p-3 font-mono text-[11px] overflow-x-auto max-h-40 whitespace-pre"
                  style={{
                    background: 'var(--bg)',
                    border: '1px solid var(--line)',
                    borderRadius: '2px',
                  }}
                >{`You are an expert HSC and Admission MCQ content generator for Bangladesh curriculum (Physics, Chemistry, Math, Biology). Generate a complete, valid .html file containing multiple-choice questions for [SUBJECT] - [CHAPTER] following this exact HTML structure:

<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><title>MCQ Sheet</title></head>
<body>
  <div class="mcq-item" data-correct="1">
    <div class="question">Question text with $latex$ math if needed</div>
    <div class="option">Option A</div>
    <div class="option">Option B</div>
    <div class="option">Option C</div>
    <div class="option">Option D</div>
    <div class="explanation">Step-by-step explanation.</div>
  </div>
</body>
</html>`}</div>
                <button
                  type="button"
                  className="porikkha-btn sm"
                  onClick={() => {
                    const promptText = `You are an expert HSC and Admission MCQ content generator for Bangladesh curriculum (Physics, Chemistry, Math, Biology). Generate a complete, valid .html file containing multiple-choice questions for [SUBJECT] - [CHAPTER] following this exact HTML structure:

<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><title>MCQ Sheet</title></head>
<body>
  <div class="mcq-item" data-correct="1">
    <div class="question">Question text with $latex$ math if needed</div>
    <div class="option">Option A</div>
    <div class="option">Option B</div>
    <div class="option">Option C</div>
    <div class="option">Option D</div>
    <div class="explanation">Step-by-step explanation.</div>
  </div>
</body>
</html>

Rules:
1. Generate 20+ high-yield board and admission MCQs.
2. Use $math$ for math equations.
3. data-correct is 1-4 (1=A, 2=B, 3=C, 4=D).`;
                    navigator.clipboard.writeText(promptText);
                    showToast('AI Prompt copied to clipboard!');
                  }}
                >
                  Copy AI HTML Generator Prompt
                </button>
              </div>
            </details>

            <details className="mb-4">
              <summary className="font-mono-num text-xs cursor-pointer py-2">
                Parser selectors (match your HTML structure)
              </summary>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
                <div>
                  <label className="block porikkha-eyebrow mb-1">Question block</label>
                  <input
                    type="text"
                    value={parserCfg.blockSelector}
                    onChange={(e) => {
                      const next = { ...parserCfg, blockSelector: e.target.value };
                      setParserCfg(next);
                      if (rawHtmlFiles.length) runParse(rawHtmlFiles, next);
                    }}
                    className="porikkha-input"
                  />
                </div>
                <div>
                  <label className="block porikkha-eyebrow mb-1">Question text</label>
                  <input
                    type="text"
                    value={parserCfg.questionSelector}
                    onChange={(e) => {
                      const next = { ...parserCfg, questionSelector: e.target.value };
                      setParserCfg(next);
                      if (rawHtmlFiles.length) runParse(rawHtmlFiles, next);
                    }}
                    className="porikkha-input"
                  />
                </div>
                <div>
                  <label className="block porikkha-eyebrow mb-1">Options</label>
                  <input
                    type="text"
                    value={parserCfg.optionSelector}
                    onChange={(e) => {
                      const next = { ...parserCfg, optionSelector: e.target.value };
                      setParserCfg(next);
                      if (rawHtmlFiles.length) runParse(rawHtmlFiles, next);
                    }}
                    className="porikkha-input"
                  />
                </div>
                <div>
                  <label className="block porikkha-eyebrow mb-1">
                    Correct answer attr (1-4 or A-D)
                  </label>
                  <input
                    type="text"
                    value={parserCfg.correctAttr}
                    onChange={(e) => {
                      const next = { ...parserCfg, correctAttr: e.target.value };
                      setParserCfg(next);
                      if (rawHtmlFiles.length) runParse(rawHtmlFiles, next);
                    }}
                    className="porikkha-input"
                  />
                </div>
                <div>
                  <label className="block porikkha-eyebrow mb-1">Explanation</label>
                  <input
                    type="text"
                    value={parserCfg.explanationSelector}
                    onChange={(e) => {
                      const next = { ...parserCfg, explanationSelector: e.target.value };
                      setParserCfg(next);
                      if (rawHtmlFiles.length) runParse(rawHtmlFiles, next);
                    }}
                    className="porikkha-input"
                  />
                </div>
              </div>
            </details>

            <div className="flex flex-wrap items-center gap-3 mb-3 font-mono-num text-xs">
              <span>{parsed.length} questions parsed</span>
              {parsed.length > 0 && (
                <span style={{ color: 'var(--muted)' }}>
                  {readyItems.length} ready, {parsed.length - readyItems.length} skipped (issues/duplicates)
                </span>
              )}
            </div>

            <div className="admin-tablewrap">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Question</th>
                    <th>Options</th>
                    <th>Ans</th>
                    <th>Explanation</th>
                    <th>Check</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ color: 'var(--muted)' }}>
                        Nothing parsed yet.
                      </td>
                    </tr>
                  ) : (
                    parsed.map((item, idx) => (
                      <tr key={idx}>
                        <td className="font-mono-num">{idx + 1}</td>
                        <td className="min-w-[220px]">
                          <MathText text={item.question} />
                        </td>
                        <td className="text-xs" style={{ color: 'var(--muted)' }}>
                          {item.options.map((o, j) => (
                            <div key={j}>
                              {'ABCD'[j]}. <MathText text={o} />
                            </div>
                          ))}
                        </td>
                        <td className="font-mono-num">
                          {item.correctIndex >= 0 ? 'ABCD'[item.correctIndex] : '–'}
                        </td>
                        <td className="text-xs" style={{ color: 'var(--muted)' }}>
                          {item.explanation ? <MathText text={item.explanation} /> : '–'}
                        </td>
                        <td>
                          {item.issues.length > 0 ? (
                            <span className="porikkha-tag" style={{ color: 'var(--bad)' }}>
                              {item.issues.join(', ')}
                            </span>
                          ) : (
                            <span className="porikkha-tag" style={{ color: 'var(--ok)' }}>
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap gap-2.5 mt-4">
              <button
                type="button"
                className="porikkha-btn sm"
                disabled={readyItems.length === 0 || savingBatch}
                onClick={handleSaveBatch}
              >
                {savingBatch ? 'Saving...' : `Save ${readyItems.length} to database`}
              </button>
              <button
                type="button"
                className="porikkha-btn ghost sm"
                onClick={() => {
                  setParsed([]);
                  setRawHtmlFiles([]);
                }}
              >
                Clear
              </button>
            </div>

            {rollbackStack.length > 0 && (
              <details className="mt-6">
                <summary className="font-mono-num text-xs cursor-pointer py-2">
                  Rollback history ({rollbackStack.length})
                </summary>
                <div
                  className="mt-2"
                  style={{
                    border: '1px solid var(--line)',
                    background: 'var(--surface)',
                    borderRadius: '2px',
                  }}
                >
                  {rollbackStack.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                      style={{ borderBottom: '1px solid var(--line)' }}
                    >
                      <div>
                        <span
                          className="porikkha-tag mr-2"
                          style={{
                            color: entry.type === 'delete' ? 'var(--bad)' : 'var(--ok)',
                          }}
                        >
                          {entry.type === 'delete' ? 'Deleted' : 'Uploaded'}
                        </span>
                        <span>{entry.label}</span>
                        <span
                          className="font-mono-num text-xs ml-2"
                          style={{ color: 'var(--muted)' }}
                        >
                          {new Date(entry.createdAtMs).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="porikkha-btn ghost sm"
                        disabled={rollingBackId !== null || bulkDeleting}
                        onClick={() => handleRollback(entry)}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {rollingBackId === entry.id
                            ? 'Rolling back...'
                            : entry.type === 'delete'
                            ? 'Restore'
                            : 'Rollback upload'}
                        </span>
                      </button>
                    </div>
                  ))}
                  <div className="p-2.5 flex justify-end">
                    <button
                      type="button"
                      className="porikkha-chip"
                      onClick={() => {
                        setRollbackStack([]);
                        persistRollbackStack([]);
                        setActiveBannerId(null);
                      }}
                    >
                      Clear rollback history
                    </button>
                  </div>
                </div>
              </details>
            )}
          </div>
        )}

        {/* QUESTION BANK */}
        {tab === 'bank' && (
          <div className="screen-in">
            <div className="mb-6">
              <div className="porikkha-eyebrow">Question bank</div>
              <h1 className="porikkha-h1 mt-1">All questions</h1>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-4">
              <div className="md:col-span-2">
                <label className="block porikkha-eyebrow mb-1">Search</label>
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search question or chapter"
                  className="porikkha-input"
                />
              </div>
              <div>
                <label className="block porikkha-eyebrow mb-1">Subject</label>
                <select
                  value={bankSubject}
                  onChange={(e) => setBankSubject(e.target.value as 'All' | Subject)}
                  className="porikkha-input"
                >
                  <option value="All">All</option>
                  <option value="Physics">Physics</option>
                  <option value="Chemistry">Chemistry</option>
                  <option value="Math">Math</option>
                  <option value="Biology">Biology</option>
                </select>
              </div>
              <div>
                <label className="block porikkha-eyebrow mb-1">Chapter</label>
                <select
                  value={bankChapter}
                  onChange={(e) => setBankChapter(e.target.value)}
                  className="porikkha-input"
                >
                  <option value="All">All chapters</option>
                  {chapterOptions.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block porikkha-eyebrow mb-1">Source</label>
                <select
                  value={bankSource}
                  onChange={(e) => setBankSource(e.target.value as 'All' | QuestionSource)}
                  className="porikkha-input"
                >
                  <option value="All">All</option>
                  <option value="board">Board</option>
                  <option value="admission">Admission</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
              <div className="w-full sm:w-48">
                <label className="block porikkha-eyebrow mb-1">Explanation</label>
                <select
                  value={bankExp}
                  onChange={(e) =>
                    setBankExp(e.target.value as 'Any' | 'Has explanation' | 'Missing')
                  }
                  className="porikkha-input"
                >
                  <option value="Any">Any</option>
                  <option value="Has explanation">Has explanation</option>
                  <option value="Missing">Missing</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {filteredBank.length > 0 && (
                  <button
                    type="button"
                    className="porikkha-chip on"
                    onClick={selectAllMatching}
                  >
                    Select all {filteredBank.length} matching
                  </button>
                )}
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    className="porikkha-chip"
                    onClick={() => {
                      setSelectedIds(new Set());
                      setConfirmBulkDelete(false);
                    }}
                  >
                    Clear selection ({selectedIds.size})
                  </button>
                )}
              </div>
            </div>

            {selectedIds.size > 0 && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 mb-4"
                style={{
                  border: '1px solid var(--bad)',
                  background: 'var(--surface)',
                  borderRadius: '2px',
                }}
              >
                <div className="font-mono-num text-xs">
                  <strong>{selectedIds.size}</strong> question
                  {selectedIds.size === 1 ? '' : 's'} selected
                  {confirmBulkDelete ? ' — confirm permanent delete (rollback stays available)?' : ''}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {confirmBulkDelete ? (
                    <>
                      <button
                        type="button"
                        className="porikkha-btn sm"
                        style={{ background: 'var(--bad)' }}
                        disabled={bulkDeleting}
                        onClick={handleBulkDelete}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {bulkDeleting
                            ? 'Deleting...'
                            : `Confirm delete (${selectedIds.size})`}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="porikkha-btn ghost sm"
                        disabled={bulkDeleting}
                        onClick={() => setConfirmBulkDelete(false)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="porikkha-btn sm"
                      style={{ background: 'var(--bad)' }}
                      onClick={() => setConfirmBulkDelete(true)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Bulk delete ({selectedIds.size})</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {bankError && (
              <p className="text-xs mb-3" style={{ color: 'var(--bad)' }}>
                {bankError}
              </p>
            )}

            <div className="admin-tablewrap">
              <table>
                <thead>
                  <tr>
                    <th className="w-10">
                      <input
                        type="checkbox"
                        checked={allDisplayedSelected}
                        onChange={toggleSelectDisplayed}
                        aria-label="Select all visible questions"
                        className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
                      />
                    </th>
                    <th>Question</th>
                    <th>Subject</th>
                    <th>Chapter</th>
                    <th>Source</th>
                    <th>Expl.</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBank.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ color: 'var(--muted)' }}>
                        No questions match.
                      </td>
                    </tr>
                  ) : (
                    displayedBank.map((q) => {
                      const hasExp = !!q.explanation && q.explanation.trim().length > 0;
                      const isChecked = selectedIds.has(q.id);
                      const isConfirming = confirmSingleDeleteId === q.id;
                      return (
                        <tr key={q.id}>
                          <td>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelectRow(q.id)}
                              aria-label="Select question"
                              className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
                            />
                          </td>
                          <td className="min-w-[240px]">
                            <MathText text={q.question} />
                          </td>
                          <td>{q.subject}</td>
                          <td style={{ color: 'var(--muted)' }}>{q.chapter}</td>
                          <td className="capitalize">{q.source}</td>
                          <td>
                            <span
                              className="porikkha-tag"
                              style={{ color: hasExp ? 'var(--ok)' : 'var(--bad)' }}
                            >
                              {hasExp ? 'Yes' : 'No'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap">
                            <button
                              type="button"
                              className="porikkha-btn ghost sm mr-1"
                              onClick={() => setEditingQ(q)}
                            >
                              Edit
                            </button>
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  className="porikkha-btn sm mr-1"
                                  style={{ background: 'var(--bad)' }}
                                  disabled={bulkDeleting}
                                  onClick={() => handleDeleteQuestion(q.id)}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="porikkha-btn ghost sm"
                                  disabled={bulkDeleting}
                                  onClick={() => setConfirmSingleDeleteId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="porikkha-btn ghost sm"
                                onClick={() => setConfirmSingleDeleteId(q.id)}
                              >
                                Delete
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
              <p className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                Showing {displayedBank.length} of {filteredBank.length} matching (
                {questions.length} total)
              </p>
              {filteredBank.length > displayedBank.length && (
                <button
                  type="button"
                  className="porikkha-chip on"
                  onClick={() => setBankLimit((prev) => prev + 100)}
                >
                  Show 100 more
                </button>
              )}
            </div>

            {rollbackStack.length > 0 && (
              <details className="mt-5" open>
                <summary className="font-mono-num text-xs cursor-pointer py-2">
                  Rollback history ({rollbackStack.length})
                </summary>
                <div
                  className="mt-2"
                  style={{
                    border: '1px solid var(--line)',
                    background: 'var(--surface)',
                    borderRadius: '2px',
                  }}
                >
                  {rollbackStack.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                      style={{ borderBottom: '1px solid var(--line)' }}
                    >
                      <div>
                        <span
                          className="porikkha-tag mr-2"
                          style={{
                            color: entry.type === 'delete' ? 'var(--bad)' : 'var(--ok)',
                          }}
                        >
                          {entry.type === 'delete' ? 'Deleted' : 'Uploaded'}
                        </span>
                        <span>{entry.label}</span>
                        <span
                          className="font-mono-num text-xs ml-2"
                          style={{ color: 'var(--muted)' }}
                        >
                          {new Date(entry.createdAtMs).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="porikkha-btn ghost sm"
                        disabled={rollingBackId !== null || bulkDeleting}
                        onClick={() => handleRollback(entry)}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {rollingBackId === entry.id
                            ? 'Rolling back...'
                            : entry.type === 'delete'
                            ? 'Restore'
                            : 'Rollback upload'}
                        </span>
                      </button>
                    </div>
                  ))}
                  <div className="p-2.5 flex justify-end">
                    <button
                      type="button"
                      className="porikkha-chip"
                      onClick={() => {
                        setRollbackStack([]);
                        persistRollbackStack([]);
                        setActiveBannerId(null);
                      }}
                    >
                      Clear rollback history
                    </button>
                  </div>
                </div>
              </details>
            )}
          </div>
        )}

        {/* REPORTS */}
        {tab === 'reports' && (
          <div className="screen-in">
            <div className="mb-6">
              <div className="porikkha-eyebrow">Reports</div>
              <h1 className="porikkha-h1 mt-1">Reported questions</h1>
              <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>
                Students flag wrong answers, typos, and missing explanations. Fix or dismiss each one.
              </p>
            </div>

            {openReports.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                No open reports.
              </p>
            ) : (
              openReports.map((rep) => {
                const q = questionMap.get(rep.questionId);
                return (
                  <div
                    key={rep.id}
                    className="p-4 mb-3.5"
                    style={{
                      border: '1px solid var(--ink)',
                      background: 'var(--surface)',
                      borderRadius: '2px',
                    }}
                  >
                    <div className="flex justify-between items-center gap-2 flex-wrap mb-2">
                      <span className="porikkha-tag" style={{ color: 'var(--bad)' }}>
                        {rep.reason}
                      </span>
                      <span className="font-mono-num text-xs" style={{ color: 'var(--muted)' }}>
                        {rep.subject || q?.subject} · {rep.chapter || q?.chapter}
                      </span>
                    </div>

                    {q ? (
                      <>
                        <div className="font-medium mb-2">
                          <MathText text={q.question} />
                        </div>
                        <div className="text-sm mb-2.5 flex flex-wrap gap-3" style={{ color: 'var(--muted)' }}>
                          {q.options.map((opt, idx) => (
                            <span
                              key={idx}
                              style={
                                idx === q.correctIndex
                                  ? { color: 'var(--ok)', fontWeight: 600 }
                                  : undefined
                              }
                            >
                              {'ABCD'[idx]}. <MathText text={opt} />
                              {idx === q.correctIndex ? ' ✓' : ''}
                            </span>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="text-xs font-mono-num mb-2" style={{ color: 'var(--muted)' }}>
                        Question ID: {rep.questionId}
                      </div>
                    )}

                    {rep.note && (
                      <p className="text-sm mb-3" style={{ color: 'var(--muted)' }}>
                        Student note: {rep.note}
                      </p>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {q && (
                        <button
                          type="button"
                          className="porikkha-btn sm"
                          onClick={() => setEditingQ(q)}
                        >
                          Fix question
                        </button>
                      )}
                      <button
                        type="button"
                        className="porikkha-btn ghost sm"
                        onClick={() => handleReportStatus(rep.id, 'resolved')}
                      >
                        Mark resolved
                      </button>
                      <button
                        type="button"
                        className="porikkha-btn ghost sm"
                        onClick={() => handleReportStatus(rep.id, 'dismissed')}
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* EDIT QUESTION MODAL */}
      {editingQ && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
          style={{ background: 'rgba(20, 19, 15, 0.65)' }}
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg p-5 my-8"
            style={{
              background: 'var(--bg)',
              border: '1px solid var(--ink)',
              borderRadius: '2px',
            }}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="porikkha-h2">Edit question</h2>
              <button
                type="button"
                onClick={() => setEditingQ(null)}
                aria-label="Close edit dialog"
                className="p-2"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block porikkha-eyebrow mb-1">Subject</label>
                  <select
                    value={editingQ.subject}
                    onChange={(e) =>
                      setEditingQ({ ...editingQ, subject: e.target.value as Subject })
                    }
                    className="porikkha-input"
                  >
                    <option value="Physics">Physics</option>
                    <option value="Chemistry">Chemistry</option>
                    <option value="Math">Math</option>
                    <option value="Biology">Biology</option>
                  </select>
                </div>
                <div>
                  <label className="block porikkha-eyebrow mb-1">Chapter</label>
                  <input
                    type="text"
                    value={editingQ.chapter}
                    onChange={(e) => setEditingQ({ ...editingQ, chapter: e.target.value })}
                    className="porikkha-input"
                  />
                </div>
              </div>

              <div>
                <label className="block porikkha-eyebrow mb-1">Question</label>
                <textarea
                  rows={3}
                  value={editingQ.question}
                  onChange={(e) => setEditingQ({ ...editingQ, question: e.target.value })}
                  className="porikkha-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {editingQ.options.map((opt, idx) => (
                  <div key={idx}>
                    <label className="block porikkha-eyebrow mb-1">Option {'ABCD'[idx]}</label>
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const nextOpts = [...editingQ.options] as [
                          string,
                          string,
                          string,
                          string
                        ];
                        nextOpts[idx] = e.target.value;
                        setEditingQ({ ...editingQ, options: nextOpts });
                      }}
                      className="porikkha-input"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label className="block porikkha-eyebrow mb-1">Correct Answer</label>
                <select
                  value={editingQ.correctIndex}
                  onChange={(e) =>
                    setEditingQ({ ...editingQ, correctIndex: Number(e.target.value) })
                  }
                  className="porikkha-input"
                >
                  <option value={0}>A</option>
                  <option value={1}>B</option>
                  <option value={2}>C</option>
                  <option value={3}>D</option>
                </select>
              </div>

              <div>
                <label className="block porikkha-eyebrow mb-1">Explanation</label>
                <textarea
                  rows={2}
                  value={editingQ.explanation || ''}
                  onChange={(e) => setEditingQ({ ...editingQ, explanation: e.target.value })}
                  className="porikkha-input"
                />
              </div>
            </div>

            <div className="flex gap-2 mt-4">
              <button
                type="button"
                className="porikkha-btn ghost flex-1"
                onClick={() => setEditingQ(null)}
              >
                Cancel
              </button>
              <button type="submit" className="porikkha-btn flex-1" disabled={editSaving}>
                {editSaving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {toastMsg && (
        <div
          className="fixed bottom-5 left-1/2 -translate-x-1/2 px-4 py-2.5 text-sm z-50"
          style={{
            background: 'var(--ink)',
            color: 'var(--bg)',
            borderRadius: '2px',
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};
