import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { PracticeSettings, SourceFilter, Subject } from '../../types/models';
import { copy, type Lang } from '../../utils/i18n';

interface SetupViewProps {
  subject: Subject | 'Mistakes';
  chapter: string;
  source: SourceFilter;
  maxAvailable: number;
  isMistakeRetry?: boolean;
  onBack: () => void;
  onStart: (settings: PracticeSettings) => void;
  lang: Lang;
}

export const SetupView: React.FC<SetupViewProps> = ({
  subject,
  chapter,
  source,
  maxAvailable,
  isMistakeRetry = false,
  onBack,
  onStart,
  lang,
}) => {
  const t = copy[lang];
  const safeMax = Math.max(1, maxAvailable);
  const [count, setCount] = useState<number>(Math.min(10, safeMax));
  const [timerOn, setTimerOn] = useState<boolean>(true);
  const [timerMinutes, setTimerMinutes] = useState<number>(Math.max(1, Math.min(30, Math.ceil(Math.min(10, safeMax) * 0.75))));
  const [negativeMarking, setNegativeMarking] = useState<boolean>(true);

  const handleCountChange = (val: number) => {
    const clamped = Math.max(1, Math.min(safeMax, val));
    setCount(clamped);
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

      <div className="porikkha-eyebrow">
        {subject} · {chapter} · {source.toUpperCase()}
      </div>
      <h1 className="porikkha-h1 mt-1">{t.setupTitle}</h1>

      <div className="mt-4">
        <div className="porikkha-field-row">
          <div>
            <span>{t.numMcqs}</span>
            <div className="text-xs font-mono-num" style={{ color: 'var(--muted)' }}>
              Max {maxAvailable} available
            </div>
          </div>
          <div className="porikkha-step">
            <button
              type="button"
              onClick={() => handleCountChange(count - 1)}
              aria-label="Decrease MCQ count"
            >
              −
            </button>
            <input
              type="number"
              min={1}
              max={safeMax}
              value={count}
              onChange={(e) => handleCountChange(Number(e.target.value) || 1)}
              className="w-14 text-center py-1 font-mono-num"
              style={{
                background: 'var(--surface)',
                border: '1px solid var(--ink)',
                borderRadius: '2px',
              }}
              aria-label="Number of MCQs"
            />
            <button
              type="button"
              onClick={() => handleCountChange(count + 1)}
              aria-label="Increase MCQ count"
            >
              +
            </button>
          </div>
        </div>

        <div className="porikkha-field-row">
          <div>
            <span>
              {t.timer} {timerOn ? `(${timerMinutes} min)` : `(${t.timerOff})`}
            </span>
            {timerOn && (
              <div className="flex items-center gap-2 mt-1.5">
                {[5, 10, 15, 25].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTimerMinutes(m)}
                    className={`porikkha-chip ${timerMinutes === m ? 'on' : ''}`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            className={`porikkha-tog ${timerOn ? 'on' : ''}`}
            onClick={() => setTimerOn(!timerOn)}
            aria-label="Toggle timer"
            aria-pressed={timerOn}
          />
        </div>

        <div className="porikkha-field-row">
          <span>
            {t.negMarking}{' '}
            <span className="font-mono-num text-xs" style={{ color: 'var(--muted)' }}>
              −0.25
            </span>
          </span>
          <button
            type="button"
            className={`porikkha-tog ${negativeMarking ? 'on' : ''}`}
            onClick={() => setNegativeMarking(!negativeMarking)}
            aria-label="Toggle negative marking"
            aria-pressed={negativeMarking}
          />
        </div>
      </div>

      <p className="text-sm my-5" style={{ color: 'var(--muted)' }}>
        {t.mistakesNote}
      </p>

      <button
        type="button"
        className="porikkha-btn"
        disabled={maxAvailable === 0}
        onClick={() =>
          onStart({
            subject,
            chapter,
            source,
            count,
            timerMinutes: timerOn ? timerMinutes : 0,
            negativeMarking,
            isMistakeRetry,
          })
        }
      >
        {maxAvailable === 0 ? 'No questions available' : t.startPractice}
      </button>
    </div>
  );
};
