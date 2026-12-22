// Coefficients are in ascending powers of x and share a positive denominator.
type Polynomial = { coefficients: bigint[]; denominator: bigint };
const bound = 10n ** 128n;

function checked(coefficients: bigint[], denominator = 1n): Polynomial {
  while (coefficients.length > 1 && coefficients.at(-1) === 0n) coefficients.pop();
  if (coefficients.length > 5 || denominator >= bound || coefficients.some(n => n <= -bound || n >= bound))
    throw new RangeError('Polynomial too large');
  return { coefficients, denominator };
}

function multiply(a: Polynomial, b: Polynomial) {
  const product = Array<bigint>(a.coefficients.length + b.coefficients.length - 1).fill(0n);
  a.coefficients.forEach((x, i) => b.coefficients.forEach((y, j) => { product[i + j] += x * y; }));
  return checked(product, a.denominator * b.denominator);
}

function add(a: Polynomial, b: Polynomial, sign: bigint) {
  const length = Math.max(a.coefficients.length, b.coefficients.length);
  const sum = Array.from({ length }, (_, i) =>
    (a.coefficients[i] ?? 0n) * b.denominator + sign * (b.coefficients[i] ?? 0n) * a.denominator);
  return checked(sum, a.denominator * b.denominator);
}

export function polynomial(input: string): Polynomial | undefined {
  if (!input || input.length > 120 || /[\r\n]/.test(input)) return;
  const tokens = input.replaceAll('−', '-').replaceAll('×', '*').match(/\d+(?:\.\d+)?|\.\d+|\S/g);
  if (!tokens) return;
  let pos = 0;
  const peek = () => tokens[pos] ?? '';
  const take = (token: string) => {
    if (peek() !== token) return false;
    pos++;
    return true;
  };

  function literal() {
    const token = peek();
    if (!/^(?:\d{1,10}(?:\.\d{1,6})?|\.\d{1,6})$/.test(token)) throw new SyntaxError();
    pos++;
    const [whole, fraction = ''] = token.split('.');
    return checked([BigInt(whole + fraction)], 10n ** BigInt(fraction.length));
  }

  function factor(depth: number): Polynomial {
    const negative = take('-');
    if (!negative) take('+');
    let base: Polynomial;
    if (take('(')) {
      if (depth >= 12) throw new RangeError();
      base = expression(depth + 1);
      if (!take(')')) throw new SyntaxError();
    } else base = take('x') ? checked([0n, 1n]) : literal();
    let value = base;
    if (take('^')) {
      if (!/^[1-4]$/.test(peek())) throw new SyntaxError();
      const power = Number(peek());
      pos++;
      for (let i = 1; i < power; i++) value = multiply(value, base);
    }
    return negative ? checked(value.coefficients.map(n => -n), value.denominator) : value;
  }

  function term(depth: number) {
    let value = factor(depth);
    while (true) {
      if (take('/')) {
        const divisor = literal();
        // Require explicit multiplication after a divisor: 1/2*x, never 1/2x.
        if (!divisor.coefficients[0] || peek() === 'x' || peek() === '(') throw new SyntaxError();
        value = multiply(value, checked([divisor.denominator], divisor.coefficients[0]));
      } else if (take('*') || peek() === '(' || (peek() === 'x' && tokens![pos - 1] !== 'x')) {
        value = multiply(value, factor(depth));
      } else return value;
    }
  }

  function expression(depth: number): Polynomial {
    let value = term(depth);
    while (peek() === '+' || peek() === '-') {
      const sign = peek() === '-' ? -1n : 1n;
      pos++;
      value = add(value, term(depth), sign);
    }
    return value;
  }

  try {
    const result = expression(0);
    if (pos === tokens.length) return result;
  } catch (error) {
    if (!(error instanceof SyntaxError || error instanceof RangeError)) throw error;
  }
}

export function equivalent(left: string, right: string) {
  const a = polynomial(left);
  const b = polynomial(right);
  return !!a && !!b && a.coefficients.length === b.coefficients.length &&
    a.coefficients.every((n, i) => n * b.denominator === b.coefficients[i] * a.denominator);
}
