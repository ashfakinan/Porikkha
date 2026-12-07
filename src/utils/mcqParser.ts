import { hashQuestionText } from './hash';

// ============================================================================
// CONFIG-BASED HTML MCQ PARSER SELECTORS
// Edit these default CSS selectors & attribute names to match your HTML files.
// Also supports interactive HTML MCQ sheets with embedded JS quiz arrays
// (e.g. `const quizData = [...]` inside <script> tags) via safe data-only parsing.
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

function parseCorrectIndex(rawAttr: unknown, preferZeroBased = false): number {
  if (typeof rawAttr === 'number' && Number.isFinite(rawAttr)) {
    if (preferZeroBased && rawAttr >= 0 && rawAttr <= 3) return rawAttr;
    if (rawAttr >= 0 && rawAttr <= 3) return rawAttr;
    if (rawAttr >= 1 && rawAttr <= 4) return rawAttr - 1;
    return -1;
  }

  const raw = String(rawAttr ?? '').trim().toUpperCase();
  if (!raw) return -1;

  const abcd = 'ABCD'.indexOf(raw);
  if (abcd >= 0) return abcd;

  // Support Bangla letters ক খ গ ঘ
  const banglaIdx = 'কখগঘ'.indexOf(raw);
  if (banglaIdx >= 0) return banglaIdx;

  if (preferZeroBased && /^[0-3]$/.test(raw)) return Number(raw);
  if (/^[1-4]$/.test(raw)) return Number(raw) - 1;
  if (/^[0-3]$/.test(raw)) return Number(raw);
  return -1;
}

// ============================================================================
// SAFE DATA-ONLY JS ARRAY/OBJECT PARSER (NO eval / NO new Function)
// Parses JS literal arrays like `const quizData = [ { id: 1, ... }, ... ];`
// handling comments, single/double-quoted strings, LaTeX escapes, and trailing commas.
// ============================================================================
class JsLiteralParser {
  private i = 0;
  constructor(private readonly src: string) {}

  private skipWhitespaceAndComments() {
    while (this.i < this.src.length) {
      const ch = this.src[this.i];
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        this.i++;
        continue;
      }
      if (ch === '/' && this.src[this.i + 1] === '/') {
        this.i += 2;
        while (this.i < this.src.length && this.src[this.i] !== '\n') this.i++;
        continue;
      }
      if (ch === '/' && this.src[this.i + 1] === '*') {
        this.i += 2;
        while (
          this.i < this.src.length &&
          !(this.src[this.i] === '*' && this.src[this.i + 1] === '/')
        ) {
          this.i++;
        }
        this.i += 2;
        continue;
      }
      break;
    }
  }

  private parseString(quote: string): string {
    this.i++; // consume opening quote
    let out = '';
    while (this.i < this.src.length) {
      const ch = this.src[this.i];
      if (ch === quote) {
        this.i++;
        return out;
      }
      if (ch === '\\') {
        this.i++;
        const next = this.src[this.i++];
        if (next === undefined) break;
        switch (next) {
          case 'n':
            out += '\n';
            break;
          case 'r':
            out += '\r';
            break;
          case 't':
            out += '\t';
            break;
          case '\\':
            out += '\\';
            break;
          case '"':
            out += '"';
            break;
          case "'":
            out += "'";
            break;
          case '`':
            out += '`';
            break;
          case 'u': {
            const hex = this.src.slice(this.i, this.i + 4);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              out += String.fromCharCode(parseInt(hex, 16));
              this.i += 4;
            } else {
              out += 'u';
            }
            break;
          }
          default:
            out += next;
            break;
        }
      } else {
        out += ch;
        this.i++;
      }
    }
    return out;
  }

  private parseIdentifier(): string {
    const start = this.i;
    while (this.i < this.src.length && /[a-zA-Z0-9_$]/.test(this.src[this.i])) {
      this.i++;
    }
    return this.src.slice(start, this.i);
  }

  private parseNumber(): number {
    const start = this.i;
    if (this.src[this.i] === '-') this.i++;
    while (this.i < this.src.length && /[0-9.eE+\-]/.test(this.src[this.i])) {
      this.i++;
    }
    const raw = this.src.slice(start, this.i);
    const num = Number(raw);
    return Number.isFinite(num) ? num : NaN;
  }

  parseValue(): unknown {
    this.skipWhitespaceAndComments();
    const ch = this.src[this.i];
    if (ch === undefined) throw new Error('Unexpected end of input');

    if (ch === '"' || ch === "'" || ch === '`') {
      return this.parseString(ch);
    }
    if (ch === '[') {
      return this.parseArray();
    }
    if (ch === '{') {
      return this.parseObject();
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      return this.parseNumber();
    }
    const ident = this.parseIdentifier();
    if (ident === 'true') return true;
    if (ident === 'false') return false;
    if (ident === 'null' || ident === 'undefined') return null;
    throw new Error(`Unexpected token: ${ident || ch}`);
  }

  parseArray(): unknown[] {
    this.skipWhitespaceAndComments();
    if (this.src[this.i] !== '[') throw new Error('Expected [');
    this.i++;
    const arr: unknown[] = [];
    while (this.i < this.src.length) {
      this.skipWhitespaceAndComments();
      if (this.src[this.i] === ']') {
        this.i++;
        return arr;
      }
      arr.push(this.parseValue());
      this.skipWhitespaceAndComments();
      if (this.src[this.i] === ',') {
        this.i++;
      } else if (this.src[this.i] === ']') {
        this.i++;
        return arr;
      } else {
        throw new Error(`Expected , or ] at index ${this.i}`);
      }
    }
    return arr;
  }

  private parseObject(): Record<string, unknown> {
    this.skipWhitespaceAndComments();
    if (this.src[this.i] !== '{') throw new Error('Expected {');
    this.i++;
    const obj: Record<string, unknown> = {};
    while (this.i < this.src.length) {
      this.skipWhitespaceAndComments();
      if (this.src[this.i] === '}') {
        this.i++;
        return obj;
      }
      const ch = this.src[this.i];
      let key = '';
      if (ch === '"' || ch === "'") {
        key = this.parseString(ch);
      } else {
        key = this.parseIdentifier();
      }
      if (!key) throw new Error(`Expected object key at index ${this.i}`);
      this.skipWhitespaceAndComments();
      if (this.src[this.i] !== ':') throw new Error(`Expected : after key ${key}`);
      this.i++;
      obj[key] = this.parseValue();
      this.skipWhitespaceAndComments();
      if (this.src[this.i] === ',') {
        this.i++;
      } else if (this.src[this.i] === '}') {
        this.i++;
        return obj;
      } else {
        throw new Error(`Expected , or } at index ${this.i}`);
      }
    }
    return obj;
  }
}

function extractBalancedArraySlice(scriptText: string, startBracketIdx: number): string | null {
  let depth = 0;
  let quote: string | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = startBracketIdx; i < scriptText.length; i++) {
    const ch = scriptText[i];
    const next = scriptText[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return scriptText.slice(startBracketIdx, i + 1);
      }
    }
  }
  return null;
}

function parseFromEmbeddedScripts(doc: Document): Array<Record<string, unknown>> {
  const scripts = Array.from(doc.querySelectorAll('script'));
  const collected: Array<Record<string, unknown>> = [];

  for (const sc of scripts) {
    const text = sc.textContent || '';
    if (!text.trim()) continue;

    // 1. JSON script tag
    if (sc.getAttribute('type')?.includes('json')) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          parsed.forEach((item) => {
            if (item && typeof item === 'object') collected.push(item as Record<string, unknown>);
          });
        }
      } catch {
        // Skip invalid JSON
      }
      continue;
    }

    // 2. Named JS array assignments like `const quizData = [...]`, `let questions = [...]`
    const assignRegex =
      /(?:const|let|var)\s+[a-zA-Z0-9_$]+\s*=\s*\[/g;
    let match: RegExpExecArray | null;
    while ((match = assignRegex.exec(text)) !== null) {
      const bracketIdx = match.index + match[0].length - 1;
      const slice = extractBalancedArraySlice(text, bracketIdx);
      if (!slice) continue;
      try {
        const parser = new JsLiteralParser(slice);
        const arr = parser.parseArray();
        const looksLikeMcqs = arr.some(
          (item) =>
            item &&
            typeof item === 'object' &&
            !Array.isArray(item) &&
            ('question' in item || 'q' in item) &&
            ('options' in item || 'choices' in item || 'opts' in item)
        );
        if (looksLikeMcqs) {
          arr.forEach((item) => {
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              collected.push(item as Record<string, unknown>);
            }
          });
        }
      } catch {
        // Ignore non-literal or unrelated arrays
      }
    }
  }

  return collected;
}

function buildParsedItem(
  qText: string,
  opts: string[],
  correctIndex: number,
  expText: string,
  seenInBatch: Set<string>,
  existingHashes?: Set<string>
): ParsedMcqItem {
  const issues: string[] = [];
  if (!qText) issues.push('No question');
  if (opts.length !== 4) issues.push(`Options: ${opts.length}`);
  else if (opts.some((o) => o.length === 0)) issues.push('Empty option');
  if (correctIndex < 0 || correctIndex > 3) issues.push('No answer');

  const questionHash = hashQuestionText(qText);
  const isDuplicate =
    !!qText && (seenInBatch.has(questionHash) || !!existingHashes?.has(questionHash));
  if (qText) seenInBatch.add(questionHash);
  if (isDuplicate) issues.push('Duplicate');

  return {
    question: qText,
    options: opts,
    correctIndex,
    explanation: expText,
    questionHash,
    issues,
    isDuplicate,
  };
}

export function parseMcqHtml(
  htmlText: string,
  config: McqParserConfig = DEFAULT_PARSER_CONFIG,
  existingHashes?: Set<string>
): ParsedMcqItem[] {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const out: ParsedMcqItem[] = [];
  const seenInBatch = new Set<string>();

  // 1. Primary: configured DOM selector blocks
  let blocks: NodeListOf<Element> | [] = [];
  try {
    blocks = doc.querySelectorAll(config.blockSelector);
  } catch {
    blocks = [];
  }

  blocks.forEach((block) => {
    const qEl = block.querySelector(config.questionSelector);
    const qText = qEl?.textContent?.trim() || '';
    const opts = Array.from(block.querySelectorAll(config.optionSelector)).map((o) =>
      (o.textContent || '').trim()
    );
    const expEl = block.querySelector(config.explanationSelector);
    const expText = expEl?.textContent?.trim() || '';

    const rawCorrect = block.getAttribute(config.correctAttr) || '';
    const correctIndex = parseCorrectIndex(rawCorrect, false);

    out.push(buildParsedItem(qText, opts, correctIndex, expText, seenInBatch, existingHashes));
  });

  if (out.length > 0) {
    return out;
  }

  // 2. Fallback: embedded JS MCQ arrays in <script> (e.g. `const quizData = [...]`)
  const scriptItems = parseFromEmbeddedScripts(doc);
  scriptItems.forEach((raw) => {
    const qText = String(raw.question ?? raw.q ?? raw.title ?? raw.text ?? '').trim();
    const rawOpts = raw.options ?? raw.choices ?? raw.opts ?? [];
    const opts = Array.isArray(rawOpts) ? rawOpts.map((o) => String(o ?? '').trim()) : [];
    const rawAns = raw.correctIndex ?? raw.answer ?? raw.correct ?? raw.ans ?? raw.right;
    const correctIndex = parseCorrectIndex(rawAns, true);
    const expText = String(raw.explanation ?? raw.exp ?? raw.note ?? raw.solution ?? '').trim();

    out.push(buildParsedItem(qText, opts, correctIndex, expText, seenInBatch, existingHashes));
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
