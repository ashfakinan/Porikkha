import React, { useMemo, useState } from 'react';
import { ArrowLeft, Timer } from 'lucide-react';
import type { Question, Subject } from '../../types/models';
import { MOCK_EXAM_PRESETS, type MockExamPreset } from '../../utils/analytics';

interface MockExamViewProps {
  questions: Question[];
  onStartMockExam: (preset: MockExamPreset, pickedQuestions: Question[]) => void;
  onBack: () => void;
}

export const MockExamView: React.FC<MockExamViewProps> = ({
  questions,
  onStartMockExam,
  onBack,
}) => {
  const [selectedPreset, setSelectedPreset] = useState<MockExamPreset | null>(null);

  const presetsWithCounts = useMemo(() => {
    return MOCK_EXAM_PRESETS.map((preset) => {
      const pool = questions.filter((q) => preset.subjects.includes(q.subject));
      return {
        preset,
        available: pool.length,
        pool,
      };
    });
  }, [questions]);

  const launchPreset = (preset: MockExamPreset, pool: Question[]) => {
    // Mix proportionally across included subjects
    const bySubj = new Map<Subject, Question[]>();
    preset.subjects.forEach((s) => bySubj.set(s, []));
    pool.forEach((q) => {
      bySubj.get(q.subject)?.push(q);
    });
    bySubj.forEach((arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
    });

    const targetCount = Math.min(preset.totalCount, pool.length);
    const picked: Question[] = [];
    let round = 0;
    while (picked.length < targetCount) {
      let added = false;
      for (const s of preset.subjects) {
        const list = bySubj.get(s) || [];
        if (round < list.length && picked.length < targetCount) {
          picked.push(list[round]);
          added = true;
        }
      }
      if (!added) break;
      round++;
    }
    onStartMockExam(preset, picked);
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

      <div className="porikkha-eyebrow">Mock Exam Mode</div>
      <h1 className="porikkha-h1 mt-1">Timed model tests</h1>
      <p className="text-sm mt-1 mb-5" style={{ color: 'var(--muted)' }}>
        Fixed timer, −0.25 negative marking, no explanations during the test, full subject-by-subject
        analysis after submission.
      </p>

      <div className="space-y-3.5">
        {presetsWithCounts.map(({ preset, available, pool }) => {
          const actualCount = Math.min(preset.totalCount, available);
          const scaledMins =
            available > 0
              ? Math.max(1, Math.round((actualCount / preset.totalCount) * preset.minutes))
              : preset.minutes;
          const isSelected = selectedPreset?.id === preset.id;

          return (
            <div
              key={preset.id}
              className="p-4"
              style={{
                border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--ink)'}`,
                background: 'var(--surface)',
                borderRadius: '2px',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="porikkha-h2">{preset.title}</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                    {preset.subtitle}
                  </p>
                </div>
                <span className="porikkha-tag" style={{ color: 'var(--accent)' }}>
                  −0.25
                </span>
              </div>

              <div className="flex items-center gap-3 mt-3 text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
                <span>{actualCount} MCQs (max {preset.totalCount})</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Timer className="w-3.5 h-3.5" />
                  {scaledMins} min
                </span>
              </div>

              <button
                type="button"
                className="porikkha-btn mt-3.5"
                disabled={available === 0}
                onClick={() => {
                  setSelectedPreset(preset);
                  launchPreset({ ...preset, totalCount: actualCount, minutes: scaledMins }, pool);
                }}
              >
                {available === 0 ? 'No matching questions yet' : 'Start mock exam'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
