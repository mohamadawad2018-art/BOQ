export type AngleUnit = 'DEG' | 'RAD';

export interface EvalResult {
  ok: boolean;
  value?: number;
  formatted?: string;
  error?: string;
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'postfix'; op: '%' | '!' };

const FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sqrt',
  'cbrt',
  'log',
  'ln',
  'abs',
  'exp',
  'tenpow',
]);

function factorial(n: number): number {
  if (!Number.isFinite(n) || n < 0 || Math.floor(n) !== n) {
    throw new Error('المضروب للأعداد الصحيحة الموجبة فقط');
  }
  if (n > 170) {
    throw new Error('الرقم كبير جداً');
  }
  let res = 1;
  for (let i = 2; i <= n; i += 1) {
    res *= i;
  }
  return res;
}

function normalizeDisplayNumber(raw: number): number {
  if (!Number.isFinite(raw)) return raw;
  if (Math.abs(raw) < 1e-12) return 0;
  // Clean tiny floating-point rounding tails like sin(30°) = 0.49999999999999994
  const rounded = Number(raw.toPrecision(12));
  return Math.abs(rounded) < 1e-12 ? 0 : rounded;
}

export function formatCalculatorNumber(num: number): string {
  if (!Number.isFinite(num)) {
    return 'خطأ رياضي';
  }
  const clean = normalizeDisplayNumber(num);
  if (clean === 0) return '0';
  const abs = Math.abs(clean);
  if (abs >= 1e12 || (abs > 0 && abs < 1e-9)) {
    return clean.toExponential(6).replace(/\.?0+e/, 'e');
  }
  // Up to 10 significant decimal places without trailing zeros
  const str = Number(clean.toPrecision(11)).toString();
  return str;
}

function tokenize(rawInput: string, ansValue: number): Token[] {
  let expr = rawInput
    .trim()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√/g, 'sqrt')
    .replace(/∛/g, 'cbrt')
    .replace(/π/g, 'pi')
    .replace(/,/g, '.');

  // Auto-balance trailing unclosed parentheses so mobile users don't get tripped up
  let openCount = 0;
  for (const ch of expr) {
    if (ch === '(') openCount += 1;
    else if (ch === ')' && openCount > 0) openCount -= 1;
  }
  if (openCount > 0) {
    expr += ')'.repeat(openCount);
  }

  const rawTokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Numbers (including scientific notation like 1.5e-4)
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length && (/[0-9]/.test(expr[i]) || (expr[i] === '.' && dotCount === 0))) {
        if (expr[i] === '.') dotCount += 1;
        numStr += expr[i];
        i += 1;
      }
      if (numStr === '.') {
        throw new Error('صيغة رقم غير مكتملة');
      }
      if (
        i < expr.length &&
        (expr[i] === 'e' || expr[i] === 'E') &&
        ((i + 1 < expr.length && /[0-9]/.test(expr[i + 1])) ||
          (i + 2 < expr.length && (expr[i + 1] === '+' || expr[i + 1] === '-') && /[0-9]/.test(expr[i + 2])))
      ) {
        numStr += expr[i];
        i += 1;
        if (expr[i] === '+' || expr[i] === '-') {
          numStr += expr[i];
          i += 1;
        }
        while (i < expr.length && /[0-9]/.test(expr[i])) {
          numStr += expr[i];
          i += 1;
        }
      }
      const parsed = Number(numStr);
      if (Number.isNaN(parsed)) {
        throw new Error('رقم غير صالح');
      }
      rawTokens.push({ type: 'number', value: parsed });
      continue;
    }

    // Identifiers (functions or constants pi, e, Ans)
    if (/[a-zA-Z]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z]/.test(expr[i])) {
        ident += expr[i];
        i += 1;
      }
      const lower = ident.toLowerCase();
      if (lower === 'pi') {
        rawTokens.push({ type: 'number', value: Math.PI });
      } else if (lower === 'e') {
        rawTokens.push({ type: 'number', value: Math.E });
      } else if (lower === 'ans') {
        rawTokens.push({ type: 'number', value: ansValue });
      } else if (FUNCTIONS.has(lower)) {
        rawTokens.push({ type: 'ident', name: lower });
      } else {
        throw new Error(`دالة غير معروفة: ${ident}`);
      }
      continue;
    }

    if (ch === '(') {
      rawTokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      rawTokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    if (ch === '%' || ch === '!') {
      rawTokens.push({ type: 'postfix', op: ch });
      i += 1;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      rawTokens.push({ type: 'op', op: ch });
      i += 1;
      continue;
    }

    throw new Error(`رمز غير مدعوم: ${ch}`);
  }

  // Insert implicit multiplication tokens where natural:
  // 2pi -> 2 * pi, 3(4) -> 3 * (4), (2)(3) -> (2)*(3), 2sin(30) -> 2 * sin(30), 50%2 -> 50% * 2
  const tokens: Token[] = [];
  for (let idx = 0; idx < rawTokens.length; idx += 1) {
    const curr = rawTokens[idx];
    if (idx > 0) {
      const prev = rawTokens[idx - 1];
      const prevProducesValue =
        prev.type === 'number' || prev.type === 'rparen' || prev.type === 'postfix';
      const currStartsValue =
        curr.type === 'number' || curr.type === 'lparen' || curr.type === 'ident';
      if (prevProducesValue && currStartsValue) {
        tokens.push({ type: 'op', op: '*' });
      }
    }
    tokens.push(curr);
  }

  return tokens;
}

export function evaluateScientificExpression(
  expression: string,
  angleUnit: AngleUnit = 'DEG',
  ansValue = 0
): EvalResult {
  if (!expression || !expression.trim()) {
    return { ok: false, error: '' };
  }

  try {
    const tokens = tokenize(expression, ansValue);
    if (tokens.length === 0) {
      return { ok: false, error: '' };
    }

    let pos = 0;
    const peek = (): Token | undefined => tokens[pos];
    const consume = (): Token => {
      const tok = tokens[pos];
      pos += 1;
      return tok;
    };

    const toRadians = (val: number): number =>
      angleUnit === 'DEG' ? (val * Math.PI) / 180 : val;
    const fromRadians = (rad: number): number =>
      angleUnit === 'DEG' ? (rad * 180) / Math.PI : rad;

    const applyFunction = (name: string, arg: number): number => {
      switch (name) {
        case 'sin':
          return Math.sin(toRadians(arg));
        case 'cos':
          return Math.cos(toRadians(arg));
        case 'tan': {
          const rad = toRadians(arg);
          if (Math.abs(Math.cos(rad)) < 1e-12) {
            throw new Error('القيمة غير معرّفة (tan 90°)');
          }
          return Math.tan(rad);
        }
        case 'asin':
          if (arg < -1 || arg > 1) throw new Error('النطاق المسموح [-1, 1]');
          return fromRadians(Math.asin(arg));
        case 'acos':
          if (arg < -1 || arg > 1) throw new Error('النطاق المسموح [-1, 1]');
          return fromRadians(Math.acos(arg));
        case 'atan':
          return fromRadians(Math.atan(arg));
        case 'sqrt':
          if (arg < 0) throw new Error('لا يوجد جذر تربيعي لعدد سالب');
          return Math.sqrt(arg);
        case 'cbrt':
          return Math.cbrt(arg);
        case 'log':
          if (arg <= 0) throw new Error('اللوغاريتم للأعداد الموجبة فقط');
          return Math.log10(arg);
        case 'ln':
          if (arg <= 0) throw new Error('اللوغاريتم للأعداد الموجبة فقط');
          return Math.log(arg);
        case 'abs':
          return Math.abs(arg);
        case 'exp':
          return Math.exp(arg);
        case 'tenpow':
          return Math.pow(10, arg);
        default:
          throw new Error(`دالة غير معروفة: ${name}`);
      }
    };

    // Grammar:
    // expr -> term (('+' | '-') term)*
    // term -> unary (('*' | '/') unary)*
    // unary -> ('+' | '-') unary | power
    // power -> postfix ('^' unary)?
    // postfix -> primary ('!' | '%')*

    const parseExpr = (): number => {
      let left = parseTerm();
      while (peek()?.type === 'op' && (peek() as { type: 'op'; op: string }).op.match(/^[+-]$/)) {
        const op = (consume() as { type: 'op'; op: string }).op;
        // Check if RHS is a simple percentage e.g. `100 + 15%` -> `100 + (100 * 0.15)`
        const rightStartPos = pos;
        const rightTerm = parseTerm();
        const wasSinglePercent =
          pos - rightStartPos >= 2 &&
          tokens[pos - 1]?.type === 'postfix' &&
          (tokens[pos - 1] as { type: 'postfix'; op: string }).op === '%' &&
          tokens.slice(rightStartPos, pos - 1).every((t) => t.type === 'number');

        if (wasSinglePercent) {
          left = op === '+' ? left + left * rightTerm : left - left * rightTerm;
        } else {
          left = op === '+' ? left + rightTerm : left - rightTerm;
        }
      }
      return left;
    };

    const parseTerm = (): number => {
      let left = parseUnary();
      while (peek()?.type === 'op' && (peek() as { type: 'op'; op: string }).op.match(/^[*/]$/)) {
        const op = (consume() as { type: 'op'; op: string }).op;
        const right = parseUnary();
        if (op === '*') {
          left *= right;
        } else {
          if (right === 0) {
            throw new Error('لا يمكن القسمة على صفر');
          }
          left /= right;
        }
      }
      return left;
    };

    const parseUnary = (): number => {
      const tok = peek();
      if (tok?.type === 'op' && (tok.op === '+' || tok.op === '-')) {
        consume();
        const val = parseUnary();
        return tok.op === '-' ? -val : val;
      }
      return parsePower();
    };

    const parsePower = (): number => {
      const base = parsePostfix();
      if (peek()?.type === 'op' && (peek() as { type: 'op'; op: string }).op === '^') {
        consume();
        const exponent = parseUnary();
        const res = Math.pow(base, exponent);
        if (!Number.isFinite(res)) {
          throw new Error('ناتج خارج النطاق العددي');
        }
        return res;
      }
      return base;
    };

    const parsePostfix = (): number => {
      let val = parsePrimary();
      while (peek()?.type === 'postfix') {
        const tok = consume() as { type: 'postfix'; op: '%' | '!' };
        if (tok.op === '%') {
          val /= 100;
        } else {
          val = factorial(val);
        }
      }
      return val;
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (!tok) {
        throw new Error('تعبير غير مكتمل');
      }
      if (tok.type === 'number') {
        consume();
        return tok.value;
      }
      if (tok.type === 'lparen') {
        consume();
        const inner = parseExpr();
        if (peek()?.type === 'rparen') {
          consume();
        }
        return inner;
      }
      if (tok.type === 'ident') {
        consume();
        let arg: number;
        if (peek()?.type === 'lparen') {
          consume();
          arg = parseExpr();
          if (peek()?.type === 'rparen') {
            consume();
          }
        } else {
          arg = parseUnary();
        }
        return applyFunction(tok.name, arg);
      }
      throw new Error('صيغة غير صالحة');
    };

    const result = parseExpr();
    if (pos < tokens.length) {
      throw new Error('صيغة غير صالحة');
    }
    if (!Number.isFinite(result)) {
      throw new Error('نتيجة غير معرّفة');
    }

    const normalized = normalizeDisplayNumber(result);
    return {
      ok: true,
      value: normalized,
      formatted: formatCalculatorNumber(normalized),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'خطأ في الصيغة',
    };
  }
}
