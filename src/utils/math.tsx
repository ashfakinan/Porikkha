import React from 'react';
import katex from 'katex';

interface MathTextProps {
  text: string;
  className?: string;
}

const MATH_REGEX = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;

export const MathText: React.FC<MathTextProps> = ({ text, className }) => {
  if (!text) return null;

  const parts = text.split(MATH_REGEX);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (!part) return null;

        let expr: string | null = null;
        let displayMode = false;

        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          expr = part.slice(2, -2);
          displayMode = true;
        } else if (part.startsWith('\\[') && part.endsWith('\\]') && part.length > 4) {
          expr = part.slice(2, -2);
          displayMode = true;
        } else if (part.startsWith('\\(') && part.endsWith('\\)') && part.length > 4) {
          expr = part.slice(2, -2);
          displayMode = false;
        } else if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          expr = part.slice(1, -1);
          displayMode = false;
        }

        if (expr !== null) {
          try {
            const html = katex.renderToString(expr.trim(), {
              displayMode,
              throwOnError: false,
              strict: false,
              trust: false,
            });
            return (
              <span
                key={idx}
                className={displayMode ? 'block my-2 overflow-x-auto' : 'inline-block align-middle'}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            );
          } catch {
            return <span key={idx}>{part}</span>;
          }
        }

        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};
