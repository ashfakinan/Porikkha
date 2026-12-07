import { hashQuestionText } from './hash';

// ============================================================================
// CONFIG-BASED HTML MCQ PARSER SELECTORS
// Edit these default CSS selectors & attribute names to match your HTML files.
// ============================================================================
export interface McqParserConfig {
  blockSelector: string;
  questionSelector: string;
  optionSelector: string;
  correctAttr: string;
  explanationSelector: string;
}

export const DEFAULT_PARSER_CONFIG: McqParserConfig = {
  blockSelector: '.mcq',
  questionSelector: '.q',
  optionSelector: '.opt',
  correctAttr: 'data-correct',
  explanationSelector: '.exp',
};

export interface ParsedMcqItem {
  question: string;
  options: string[];
  correctIndex: number; // 0..3, or -1 if invalid
  explanation: string;
  questionHash: string;
  issues: string[];
  isDuplicate?: boolean;
}

function parseCorrectIndex(rawAttr: string): number {
  const raw = rawAttr.trim().toUpperCase();
  const abcd = 'ABCD'.indexOf(raw);
  if (abcd >= 0) return abcd;

  // Support Bangla letters ক খ গ ঘ
  const banglaIdx = 'কখগঘ'.indexOf(raw);
  if (banglaIdx >= 0) return banglaIdx;

  if (/^[1-4]$/.test(raw)) return Number(raw) - 1;
  if (/^[0-3]$/.test(raw)) return Number(raw);
  return -1;
}

export function parseMcqHtml(
  htmlText: string,
  config: McqParserConfig = DEFAULT_PARSER_CONFIG,
  existingHashes?: Set<string>
): ParsedMcqItem[] {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const blocks = doc.querySelectorAll(config.blockSelector);
  const out: ParsedMcqItem[] = [];
  const seenInBatch = new Set<string>();

  blocks.forEach((block) => {
    const qEl = block.querySelector(config.questionSelector);
    const qText = qEl?.textContent?.trim() || '';
    const opts = Array.from(block.querySelectorAll(config.optionSelector)).map((o) =>
      (o.textContent || '').trim()
    );
    const expEl = block.querySelector(config.explanationSelector);
    const expText = expEl?.textContent?.trim() || '';

    const rawCorrect = block.getAttribute(config.correctAttr) || '';
    const correctIndex = parseCorrectIndex(rawCorrect);

    const issues: string[] = [];
    if (!qText) issues.push('No question');
    if (opts.length !== 4) issues.push(`Options: ${opts.length}`);
    if (correctIndex < 0 || correctIndex > 3) issues.push('No answer');

    const questionHash = hashQuestionText(qText);
    const isDuplicate =
      !!qText && (seenInBatch.has(questionHash) || !!existingHashes?.has(questionHash));
    if (qText) seenInBatch.add(questionHash);
    if (isDuplicate) issues.push('Duplicate');

    out.push({
      question: qText,
      options: opts,
      correctIndex,
      explanation: expText,
      questionHash,
      issues,
      isDuplicate,
    });
  });

  return out;
}

export const SAMPLE_MCQ_HTML = `
<div class="mcq" data-correct="B">
  <p class="q">A $2\\text{ kg}$ body is acted on by a net force of $10\\text{ N}$. Its acceleration is:</p>
  <ul>
    <li class="opt">$0.2\\text{ m/s}^2$</li>
    <li class="opt">$5\\text{ m/s}^2$</li>
    <li class="opt">$12\\text{ m/s}^2$</li>
    <li class="opt">$20\\text{ m/s}^2$</li>
  </ul>
  <p class="exp">From Newton's second law, $a = \\frac{F}{m} = \\frac{10}{2} = 5\\text{ m/s}^2$.</p>
</div>
<div class="mcq" data-correct="1">
  <p class="q">ভরবেগের এসআই (SI) একক কোনটি?</p>
  <ul>
    <li class="opt">$\\text{kg}\\cdot\\text{m/s}$</li>
    <li class="opt">$\\text{N}\\cdot\\text{m}$</li>
    <li class="opt">$\\text{kg}\\cdot\\text{m/s}^2$</li>
    <li class="opt">$\\text{J}\\cdot\\text{s}$</li>
  </ul>
  <p class="exp">ভরবেগ $p = mv$, তাই এর একক $\\text{kg}\\cdot\\text{m/s}$।</p>
</div>
<div class="mcq" data-correct="C">
  <p class="q">Which quantity stays constant for a projectile in the absence of air resistance?</p>
  <ul>
    <li class="opt">Vertical velocity</li>
    <li class="opt">Speed</li>
    <li class="opt">Horizontal velocity</li>
    <li class="opt">Kinetic energy</li>
  </ul>
</div>
`;
