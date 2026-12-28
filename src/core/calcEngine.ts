export type AngleMode = 'deg' | 'rad' | 'grad';

export type EvalStatus = 'ok' | 'empty' | 'incomplete' | 'error';

export interface EvalResult {
  status: EvalStatus;
  value: number;
  formatted: string;
  error: string;
}

export interface AutoClosePreview {
  eval: EvalResult;
  autoClosed: number;
}

export interface HistoryItem {
  id: string;
  expression: string;
  result: number;
  formatted: string;
  timestamp: number;
}

export interface BracketMatch {
  found: boolean;
  matched: boolean;
  openPos: number;
  closePos: number;
}

type TokenType =
  | 'number'
  | 'ident'
  | 'plus'
  | 'minus'
  | 'star'
  | 'slash'
  | 'caret'
  | 'bang'
  | 'percent'
  | 'lparen'
  | 'rparen'
  | 'semicolon'
  | 'end';

interface Token {
  type: TokenType;
  number: number;
  text: string;
}

class ParseError extends Error {
  incomplete: boolean;
  constructor(message: string, incomplete = false) {
    super(message);
    this.incomplete = incomplete;
  }
}

const KNOWN_FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'tg',
  'asin', 'acos', 'atan', 'ctg',
  'sinh', 'cosh', 'tanh',
  'sqrt', 'cbrt', 'ln', 'log', 'log2', 'exp',
  'abs', 'floor', 'ceil', 'round',
  'pow', 'mod',
]);

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isAlpha(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isAlnum(ch: string): boolean {
  return isAlpha(ch) || isDigit(ch);
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (isDigit(ch) || ch === '.' || ch === ',') {
      let numStr = '';
      let hasDot = false;
      let hasDigit = false;

      while (i < input.length) {
        const c = input[i];
        if (isDigit(c)) {
          hasDigit = true;
          numStr += c;
          i++;
        } else if ((c === '.' || c === ',') && !hasDot) {
          hasDot = true;
          numStr += '.';
          i++;
        } else {
          break;
        }
      }

      if (!hasDigit) {
        throw new ParseError('Ожидалась цифра', true);
      }

      // Scientific notation: 1e5, 2.5E-3 (keeps "2e" as 2 * e)
      if (i < input.length && (input[i] === 'e' || input[i] === 'E')) {
        let j = i + 1;
        if (j < input.length && (input[j] === '+' || input[j] === '-')) {
          j++;
        }
        if (j < input.length && isDigit(input[j])) {
          numStr += 'e';
          i++;
          if (input[i] === '+' || input[i] === '-') {
            numStr += input[i++];
          }
          while (i < input.length && isDigit(input[i])) {
            numStr += input[i++];
          }
        }
      }

      const val = Number(numStr);
      if (!Number.isFinite(val)) {
        throw new ParseError('Некорректное число');
      }
      tokens.push({ type: 'number', number: val, text: '' });
      continue;
    }

    if (isAlpha(ch)) {
      const start = i;
      while (i < input.length && isAlnum(input[i])) {
        i++;
      }
      tokens.push({
        type: 'ident',
        number: 0,
        text: input.slice(start, i).toLowerCase(),
      });
      continue;
    }

    switch (ch) {
      case '+': tokens.push({ type: 'plus', number: 0, text: '+' }); break;
      case '-': tokens.push({ type: 'minus', number: 0, text: '-' }); break;
      case '*': tokens.push({ type: 'star', number: 0, text: '*' }); break;
      case '/': tokens.push({ type: 'slash', number: 0, text: '/' }); break;
      case '^': tokens.push({ type: 'caret', number: 0, text: '^' }); break;
      case '!': tokens.push({ type: 'bang', number: 0, text: '!' }); break;
      case '%': tokens.push({ type: 'percent', number: 0, text: '%' }); break;
      case '(': tokens.push({ type: 'lparen', number: 0, text: '(' }); break;
      case ')': tokens.push({ type: 'rparen', number: 0, text: ')' }); break;
      case ';': tokens.push({ type: 'semicolon', number: 0, text: ';' }); break;
      default:
        throw new ParseError(`Недопустимый символ: '${ch}'`);
    }
    i++;
  }

  tokens.push({ type: 'end', number: 0, text: '' });
  return tokens;
}

function toRadians(x: number, mode: AngleMode): number {
  if (mode === 'deg') return x * (Math.PI / 180);
  if (mode === 'grad') return x * (Math.PI / 200);
  return x;
}

function fromRadians(r: number, mode: AngleMode): number {
  if (mode === 'deg') return r * (180 / Math.PI);
  if (mode === 'grad') return r * (200 / Math.PI);
  return r;
}

function snapZero(v: number): number {
  return Math.abs(v) < 1e-15 ? 0 : v;
}

function calcFactorial(x: number): number {
  if (x < 0 || Math.abs(x - Math.round(x)) > 1e-12) {
    throw new ParseError('Факториал определён только для целых ≥ 0');
  }
  const n = Math.round(x);
  if (n > 170) {
    throw new ParseError('Переполнение факториала (макс. 170!)');
  }
  let res = 1;
  for (let k = 2; k <= n; k++) res *= k;
  return res;
}

function clampUnitForInverseTrig(x: number): number {
  if (x > 1 && x < 1 + 1e-15) return 1;
  if (x < -1 && x > -1 - 1e-15) return -1;
  return x;
}

interface TermValue {
  value: number;
  isPercent: boolean;
}

class Parser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly ans: number,
    private readonly mode: AngleMode,
  ) {}

  parse(): number {
    const result = this.parseAddSub();
    if (this.peek().type !== 'end') {
      throw new ParseError('Лишние символы в конце выражения');
    }
    if (!Number.isFinite(result)) {
      throw new ParseError('Результат не является конечным числом');
    }
    return result === 0 ? 0 : result;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private prev(): Token {
    return this.tokens[this.pos - 1];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  private canStartImplicitMul(): boolean {
    if (this.pos === 0) return false;
    const next = this.peek().type;
    const last = this.prev().type;

    if (next === 'number') {
      return last === 'rparen' || last === 'bang' || last === 'percent';
    }
    return next === 'ident' || next === 'lparen';
  }

  private callFunction(name: string, args: number[]): number {
    const requireArgs = (count: number) => {
      if (args.length !== count) {
        throw new ParseError(`Неверное число аргументов для ${name}`);
      }
    };

    if (name === 'log') {
      if (args.length === 1) {
        if (args[0] <= 0) throw new ParseError('Аргумент log должен быть > 0');
        return Math.log10(args[0]);
      }
      if (args.length === 2) {
        if (args[0] <= 0 || args[1] <= 0 || args[1] === 1) {
          throw new ParseError('Недопустимые аргументы log(x; основание)');
        }
        return Math.log(args[0]) / Math.log(args[1]);
      }
      throw new ParseError('log принимает 1 или 2 аргумента');
    }

    if (name === 'pow') {
      requireArgs(2);
      return Math.pow(args[0], args[1]);
    }
    if (name === 'mod') {
      requireArgs(2);
      if (args[1] === 0) throw new ParseError('Деление на ноль');
      return args[0] % args[1];
    }

    requireArgs(1);
    const x = args[0];

    if (name === 'sin') return snapZero(Math.sin(toRadians(x, this.mode)));
    if (name === 'cos') return snapZero(Math.cos(toRadians(x, this.mode)));
    if (name === 'tan' || name === 'tg') {
      const r = toRadians(x, this.mode);
      const c = Math.cos(r);
      if (Math.abs(c) < 1e-15) throw new ParseError('Тангенс не определён');
      return snapZero(Math.sin(r) / c);
    }
    if (name === 'ctg') {
      const r = toRadians(x, this.mode);
      const s = Math.sin(r);
      if (Math.abs(s) < 1e-15) throw new ParseError('Котангенс не определён');
      return snapZero(Math.cos(r) / s);
    }
    if (name === 'asin') {
      const v = clampUnitForInverseTrig(x);
      if (v < -1 || v > 1) throw new ParseError('Аргумент asin вне [-1; 1]');
      return fromRadians(Math.asin(v), this.mode);
    }
    if (name === 'acos') {
      const v = clampUnitForInverseTrig(x);
      if (v < -1 || v > 1) throw new ParseError('Аргумент acos вне [-1; 1]');
      return fromRadians(Math.acos(v), this.mode);
    }
    if (name === 'atan') return fromRadians(Math.atan(x), this.mode);

    if (name === 'sinh') return Math.sinh(x);
    if (name === 'cosh') return Math.cosh(x);
    if (name === 'tanh') return Math.tanh(x);

    if (name === 'sqrt') {
      if (x < 0) throw new ParseError('Корень из отрицательного числа');
      return Math.sqrt(x);
    }
    if (name === 'cbrt') return Math.cbrt(x);
    if (name === 'ln') {
      if (x <= 0) throw new ParseError('Аргумент ln должен быть > 0');
      return Math.log(x);
    }
    if (name === 'log2') {
      if (x <= 0) throw new ParseError('Аргумент log2 должен быть > 0');
      return Math.log2(x);
    }
    if (name === 'exp') return Math.exp(x);
    if (name === 'abs') return Math.abs(x);
    if (name === 'floor') return Math.floor(x);
    if (name === 'ceil') return Math.ceil(x);
    if (name === 'round') return Math.round(x);

    throw new ParseError(`Неизвестная функция: ${name}`);
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv().value;

    while (this.peek().type === 'plus' || this.peek().type === 'minus') {
      const op = this.consume().type;
      const right = this.parseMulDiv();
      const delta = right.isPercent ? left * right.value : right.value;
      left = op === 'plus' ? left + delta : left - delta;
    }
    return left;
  }

  private parseMulDiv(): TermValue {
    const acc = this.parseUnary();

    while (true) {
      if (this.peek().type === 'star') {
        this.consume();
        acc.value *= this.parseUnary().value;
        acc.isPercent = false;
      } else if (this.peek().type === 'slash') {
        this.consume();
        const rhs = this.parseUnary().value;
        if (rhs === 0) throw new ParseError('Деление на ноль');
        acc.value /= rhs;
        acc.isPercent = false;
      } else if (this.canStartImplicitMul()) {
        acc.value *= this.parseUnary().value;
        acc.isPercent = false;
      } else {
        break;
      }
    }
    return acc;
  }

  private parseUnary(): TermValue {
    if (this.peek().type === 'plus') {
      this.consume();
      return this.parseUnary();
    }
    if (this.peek().type === 'minus') {
      this.consume();
      const v = this.parseUnary();
      v.value = -v.value;
      return v;
    }
    return this.parsePower();
  }

  private parsePower(): TermValue {
    const base = this.parsePostfix();
    if (this.peek().type === 'caret') {
      this.consume();
      const exp = this.parseUnary().value;
      base.value = Math.pow(base.value, exp);
      base.isPercent = false;
    }
    return base;
  }

  private parsePostfix(): TermValue {
    const val = this.parsePrimary();
    while (this.peek().type === 'bang' || this.peek().type === 'percent') {
      const op = this.consume().type;
      if (op === 'bang') {
        val.value = calcFactorial(val.value);
        val.isPercent = false;
      } else {
        val.value /= 100;
        val.isPercent = true;
      }
    }
    return val;
  }

  private parsePrimary(): TermValue {
    const tok = this.peek();

    if (tok.type === 'end') {
      throw new ParseError('Ожидалось число или выражение', true);
    }

    if (tok.type === 'number') {
      this.consume();
      return { value: tok.number, isPercent: false };
    }

    if (tok.type === 'ident') {
      const name = this.consume().text;

      if (name === 'ans') return { value: this.ans, isPercent: false };
      if (name === 'pi') return { value: Math.PI, isPercent: false };
      if (name === 'e') return { value: Math.E, isPercent: false };

      if (KNOWN_FUNCTIONS.has(name)) {
        if (this.peek().type !== 'lparen') {
          throw new ParseError(`Ожидалась '(' после ${name}`, this.peek().type === 'end');
        }
        this.consume();

        const args: number[] = [];
        if (this.peek().type === 'end') {
          throw new ParseError(`Ожидался аргумент функции ${name}`, true);
        }
        if (this.peek().type !== 'rparen') {
          args.push(this.parseAddSub());
          while (this.peek().type === 'semicolon') {
            this.consume();
            args.push(this.parseAddSub());
          }
        }
        if (this.peek().type !== 'rparen') {
          throw new ParseError("Ожидалась закрывающая ')'", this.peek().type === 'end');
        }
        this.consume();
        return { value: this.callFunction(name, args), isPercent: false };
      }

      throw new ParseError(`Неизвестное имя: ${name}`);
    }

    if (tok.type === 'lparen') {
      this.consume();
      const val = this.parseAddSub();
      if (this.peek().type !== 'rparen') {
        throw new ParseError("Ожидалась закрывающая ')'", this.peek().type === 'end');
      }
      this.consume();
      return { value: val, isPercent: false };
    }

    throw new ParseError('Неожиданный символ в выражении');
  }
}

export function formatRawNumber(value: number): string {
  if (value === 0 || Object.is(value, -0)) return '0';
  // Match C++ std::format("{:.12g}", value) to cleanly suppress 0.1 + 0.2 noise
  const precise = Number(value.toPrecision(12));
  if (Math.abs(precise) >= 1e12 || (Math.abs(precise) > 0 && Math.abs(precise) < 1e-4)) {
    return precise.toExponential().replace(/\.?0+e/, 'e');
  }
  return String(precise);
}

export function formatWithGroups(raw: string): string {
  if (!raw) return '';
  let s = raw;
  let sign = '';
  if (s.startsWith('-')) {
    sign = '-';
    s = s.slice(1);
  }

  let expPart = '';
  const expIdx = s.search(/[eE]/);
  if (expIdx !== -1) {
    expPart = s.slice(expIdx);
    s = s.slice(0, expIdx);
  }

  let fracPart = '';
  const dotIdx = s.indexOf('.');
  if (dotIdx !== -1) {
    fracPart = s.slice(dotIdx);
    s = s.slice(0, dotIdx);
  }

  let grouped = '';
  for (let i = 0; i < s.length; i++) {
    grouped += s[i];
    const rem = s.length - i - 1;
    if (rem > 0 && rem % 3 === 0) {
      grouped += '\u2009'; // Thin space for crisp readable grouping
    }
  }

  return sign + grouped + fracPart + expPart;
}

export function isContinuationOperator(ch: string): boolean {
  return ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^';
}

export function evaluateExpression(expr: string, ans: number, mode: AngleMode): EvalResult {
  if (!expr.trim()) {
    return { status: 'empty', value: 0, formatted: '', error: '' };
  }

  try {
    const tokens = tokenize(expr);
    const parser = new Parser(tokens, ans, mode);
    const value = parser.parse();
    return {
      status: 'ok',
      value,
      formatted: formatRawNumber(value),
      error: '',
    };
  } catch (err) {
    if (err instanceof ParseError) {
      return {
        status: err.incomplete ? 'incomplete' : 'error',
        value: 0,
        formatted: '',
        error: err.message,
      };
    }
    return {
      status: 'error',
      value: 0,
      formatted: '',
      error: 'Ошибка вычисления',
    };
  }
}

export function previewWithAutoClose(expr: string, ans: number, mode: AngleMode): AutoClosePreview {
  let balance = 0;
  for (const c of expr) {
    if (c === '(') balance++;
    else if (c === ')' && balance > 0) balance--;
  }

  if (balance > 0) {
    const closed = expr + ')'.repeat(balance);
    const res = evaluateExpression(closed, ans, mode);
    if (res.status === 'ok') {
      return { eval: res, autoClosed: balance };
    }
  }
  return { eval: evaluateExpression(expr, ans, mode), autoClosed: 0 };
}

export function autoCloseExpression(expr: string): string {
  let balance = 0;
  for (const c of expr) {
    if (c === '(') balance++;
    else if (c === ')' && balance > 0) balance--;
  }
  return balance > 0 ? expr + ')'.repeat(balance) : expr;
}

export function findMatchingBracket(text: string, caret: number): BracketMatch {
  const n = text.length;
  const isBracket = (c: string) => c === '(' || c === ')';

  let idx = -1;
  if (caret > 0 && caret - 1 < n && isBracket(text[caret - 1])) {
    idx = caret - 1;
  } else if (caret >= 0 && caret < n && isBracket(text[caret])) {
    idx = caret;
  }

  if (idx < 0) {
    return { found: false, matched: false, openPos: -1, closePos: -1 };
  }

  if (text[idx] === '(') {
    let depth = 0;
    for (let i = idx; i < n; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') {
        depth--;
        if (depth === 0) {
          return { found: true, matched: true, openPos: idx, closePos: i };
        }
      }
    }
    return { found: true, matched: false, openPos: idx, closePos: -1 };
  }

  let depth = 0;
  for (let i = idx; i >= 0; i--) {
    if (text[i] === ')') depth++;
    else if (text[i] === '(') {
      depth--;
      if (depth === 0) {
        return { found: true, matched: true, openPos: i, closePos: idx };
      }
    }
  }
  return { found: true, matched: false, openPos: idx, closePos: -1 };
}
