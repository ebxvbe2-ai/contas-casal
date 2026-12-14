// Calcula as poucas fórmulas que o modelo usa (+ - * /, <=, SUM, SUMIF, IF), para o arquivo já sair
// com os resultados: a prévia do iPhone não recalcula. Sem eval (a trava do site proíbe).
export type Result = number | string; // erro do Excel = texto começando com '#'

const TOKEN = /\s*(\$?[A-Z]+\$?\d+(?::\$?[A-Z]+\$?\d+)?|\d+(?:\.\d+)?|"[^"]*"|[A-Z]+(?=\()|<=|[-+*/(),])/y;
const REF = /^\$?([A-Z]+)\$?(\d+)$/;

export const colNumber = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
export const colName = (n: number): string => (n > 26 ? colName(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

interface Range { refs: string[][] }
type Val = Result | boolean | Range;

/** `get` devolve o conteúdo da célula; `isFormula` diz se é fórmula (começa com '='). */
export function calculator(get: (ref: string) => Result | undefined, isFormula: (v: unknown) => v is string) {
  const memo = new Map<string, Result>();

  function value(ref: string): Result {
    const raw = get(ref);
    if (!isFormula(raw)) return raw ?? '';
    let r = memo.get(ref);
    if (r === undefined) {
      try { r = run(raw.slice(1)); } catch (e) { if (typeof e !== 'string') throw e; r = e; }
      memo.set(ref, r);
    }
    return r;
  }

  const checked = (v: Result) => { if (typeof v === 'string' && v[0] === '#') throw v; return v; };

  function range(text: string): Range {
    const [a, b = a] = text.split(':').map((p) => REF.exec(p)!);
    const refs: string[][] = [];
    for (let row = +a[2]; row <= +b[2]; row++) {
      const line: string[] = [];
      for (let c = colNumber(a[1]); c <= colNumber(b[1]); c++) line.push(colName(c) + row);
      refs.push(line);
    }
    return { refs };
  }

  function run(src: string): Result {
    const tokens: string[] = [];
    for (let at = 0; at < src.length; at = TOKEN.lastIndex) {
      TOKEN.lastIndex = at;
      const m = TOKEN.exec(src);
      if (!m) throw '#NAME?';
      tokens.push(m[1]);
    }
    let i = 0;
    const num = (v: Val): number => {
      const x = checked(typeof v === 'object' ? value(v.refs[0][0]) : (v as Result));
      if (x === '') return 0;
      if (typeof x !== 'number') throw '#VALUE!';
      return x;
    };
    const expr = (): Val => {
      const a = sum();
      if (tokens[i] !== '<=') return a;
      i++;
      return num(a) <= num(sum());
    };
    const sum = (): Val => {
      let a = term();
      while (tokens[i] === '+' || tokens[i] === '-') a = tokens[i++] === '+' ? num(a) + num(term()) : num(a) - num(term());
      return a;
    };
    const term = (): Val => {
      let a = factor();
      while (tokens[i] === '*' || tokens[i] === '/') {
        if (tokens[i++] === '*') a = num(a) * num(factor());
        else {
          const top = num(a), bottom = num(factor());
          if (!bottom) throw '#DIV/0!';
          a = top / bottom;
        }
      }
      return a;
    };
    const factor = (): Val => {
      const t = tokens[i++];
      if (t === '-') return -num(factor());
      if (t === '(') { const v = expr(); i++; return v; }
      if (t[0] === '"') return t.slice(1, -1);
      if (/^\d/.test(t)) return Number(t);
      if (tokens[i] !== '(') return range(t);
      i++;
      const args: Val[] = [];
      while (tokens[i] !== ')') { args.push(expr()); if (tokens[i] === ',') i++; }
      i++;
      return call(t, args);
    };
    const call = (name: string, args: Val[]): Val => {
      if (name === 'IF') return args[0] ? args[1] : args[2];
      if (name === 'SUM') {
        let total = 0;
        for (const a of args) {
          if (typeof a !== 'object') total += num(a);
          else for (const ref of a.refs.flat()) { const v = checked(value(ref)); if (typeof v === 'number') total += v; }
        }
        return total;
      }
      if (name === 'SUMIF') {
        const [where, wanted, what] = args as [Range, string, Range];
        const [, col, row] = REF.exec(what.refs[0][0])!;
        let total = 0;
        // como o Excel: o intervalo somado ganha o mesmo tamanho do intervalo do critério
        where.refs.forEach((line, k) => {
          if (value(line[0]) !== wanted) return;
          const v = checked(value(col + (+row + k)));
          if (typeof v === 'number') total += v;
        });
        return total;
      }
      throw '#NAME?';
    };
    const out = expr();
    if (typeof out !== 'object') return out as Result;
    const v = checked(value(out.refs[0][0]));
    return v === '' ? 0 : v;
  }

  return value;
}
