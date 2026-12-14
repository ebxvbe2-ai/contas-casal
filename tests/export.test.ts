import { strFromU8, unzipSync } from 'fflate';
import { expect, test } from 'vitest';
import { newMonth, summarize } from '../src/core/calc';
import type { Month, Payer, Settings } from '../src/core/types';
import { buildXlsx } from '../src/xlsx/build';
import { colName, colNumber } from '../src/xlsx/formula';
import { AUX, PLAN } from '../src/xlsx/model';

// tudo inventado: o repositório é público
const settings: Settings = {
  grossRaphael: 100000, grossWenya: 50000, netFactorRaphael: 0.7, netFactorWenya: 0.75, reserve: 900000, reserveMonths: 4,
  savedAmount: 12300, savedMonth: '2026-06', split: { investments: 0.2, house: 0.5, comfort: 0.3 },
};
const extra = (amount: number, payer: Payer | null, note: string) => ({ id: note, amount, payer, note, createdAt: 0 });
function month(id: string, fill: (m: Month) => void) {
  const m = newMonth(id, 0.6);
  fill(m);
  return m;
}
const months = [
  month('2026-05', (m) => {
    m.categories.energia = { amount: 1111, payer: 'raphael', note: '' };
    m.extras = [extra(100, 'wenya', 'sofá'), extra(200, 'raphael', 'mesa'), extra(300, 'wenya', 'Condominio PREV - teste'), extra(5, 'wenya', 'cama')];
  }),
  month('2026-06', (m) => {
    m.categories.cartao = { amount: 7000, payer: 'wenya', note: 'fatura <a & b>\u0001' };
    m.categories.personalite = { amount: 800, payer: 'raphael', note: '' };
  }),
  month('2026-08', (m) => {
    m.categories.cartao = { amount: 1000, payer: 'raphael', note: '' };
    m.categories.personalite = { amount: 2000, payer: 'wenya', note: '' };
    // três donos de gasto extra e só duas vagas: precisa nascer uma linha a mais
    m.extras = [extra(10, 'raphael', 'a'), extra(20, 'raphael', 'b'), extra(30, 'wenya', 'c'), extra(40, null, 'd')];
    m.invest = { raphael: 500, wenya: 300 };
    m.payments = [
      { id: 'p1', kind: 'inv', person: 'raphael', amount: 500, paidAt: 0 },
      { id: 'p2', kind: 'inv', person: 'wenya', amount: 300, paidAt: 0 },
      { id: 'p3', kind: 'conta', person: 'wenya', amount: 9, paidAt: 0, removedAt: 1 },
    ];
  }),
  month('2027-05', (m) => { m.categories.gas = { amount: 4200, payer: 'wenya', note: '' }; }),
];

const files = unzipSync(buildXlsx(months, settings));
const text = (path: string) => strFromU8(files[path]);
const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const strings = [...text('xl/sharedStrings.xml').matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => unesc(m[1]));
function sheet(n: number) {
  const cells = new Map<string, { f?: string; v?: string | number }>();
  for (const [, ref, t, f, v] of text(`xl/worksheets/sheet${n}.xml`).matchAll(/<c r="([A-Z]+\d+)" s="\d+"(?: t="(\w+)")?(?:\/>|>(?:<f>(.*?)<\/f>)?<v>(.*?)<\/v><\/c>)/g)) {
    cells.set(ref, { f: f && unesc(f), v: v === undefined ? undefined : t === 's' ? strings[+v] : t ? unesc(v) : +v });
  }
  return cells;
}
const mensal = sheet(2);
const v = (ref: string) => mensal.get(ref)?.v;

/** Acha o bloco do mês (nome no título) e devolve as colunas e a linha de um rótulo dele. */
function block(name: string, year = 2026) {
  const ref = [...mensal].filter(([, c]) => c.v === name).map(([r]) => r)[year - 2026];
  const label = ref.match(/[A-Z]+/)![0], top = +ref.slice(label.length);
  const col = (k: number) => colName(colNumber(label) + k);
  const row = (wanted: string) => {
    for (let r = top; r < top + 25; r++) if (v(label + r) === wanted) return r;
    throw new Error(wanted + ' não achado em ' + name);
  };
  return { row, label, value: col(1), payer: col(2), r: col(3), w: col(4) };
}

test('abas na ordem da planilha, mais a de pagamentos', () => {
  expect([...text('xl/workbook.xml').matchAll(/<sheet name="([^"]+)" sheetId="\d+"( state="hidden")?/g)].map((m) => [m[1], !!m[2]]))
    .toEqual([['Planejamento', false], ['Acompanhamento Mensal', false], ['Acompanhamento Mensal (2)', true], ['Pagamentos', false]]);
});

test('o modelo só tem estrutura: nenhum número além do ano da aba antiga', () => {
  const numbers = [...PLAN.cells, ...AUX.cells].filter((c) => typeof c[2] === 'number');
  expect(numbers.map((c) => [c[0], c[2]])).toEqual([['D5', 2026]]);
});

test('total e acerto de cada mês batem com o site', () => {
  const names: [string, number][] = [['MAIO', 2026], ['JUNHO', 2026], ['AGOSTO', 2026], ['MAIO', 2027]];
  months.forEach((m, i) => {
    const s = summarize(m), b = block(...names[i]);
    const total = b.row('Valor Total Pago');
    expect(mensal.get(b.value + total)!.f).toMatch(/^SUM\(/);
    expect(v(b.value + total)).toBeCloseTo(s.total / 100, 6);
    if (s.unassigned) return;
    expect(v(b.label + (total + 3))).toBe(s.debtor === 'raphael' ? 'Raphael tem que pagar' : 'Wenya tem que pagar');
    expect(v(b.value + (total + 3)) as number).toBeCloseTo(s.owed / 100, 1);
  });
});

test('extras viram soma por pessoa, na linha certa', () => {
  const may = block('MAIO');
  expect(mensal.get(may.value + may.row('Não Prevista 1'))!.f).toBe('1+0.05');
  expect(v(may.value + may.row('Não Prevista 2'))).toBe(2);
  expect(v(may.value + may.row('Condominio PREV'))).toBe(3);
  const june = block('JUNHO');
  expect(v(june.value + june.row('Cartão da Casa 1 (Wenya)'))).toBe(70);
  expect(v(june.value + june.row('Cartão da Casa 2 (Rapha)'))).toBe(8);
  const aug = block('AGOSTO');
  expect(mensal.get(aug.value + aug.row('Não Prevista 2'))!.f).toBe('0.1+0.2');
  expect(v(aug.value + aug.row('Não Prevista'))).toBe(0.4);
  expect(v(aug.payer + aug.row('Não Prevista'))).toBeUndefined();
});

test('investimento pago, comentários, lista de Responsável e resumo dos dois anos', () => {
  const aug = block('AGOSTO'), owes = aug.row('Valor Total Pago') + 3;
  expect([v(aug.payer + owes), v(aug.r + owes), v(aug.w + owes)]).toEqual(['Pago', 5, 3]);
  expect(text('xl/comments2.xml')).toContain('fatura &lt;a &amp; b&gt;</t>'); // o caractere inválido saiu
  expect(text('xl/worksheets/sheet2.xml')).toContain('<formula1>$E$6:$F$6</formula1>');
  const panel = (label: string) => [...mensal].filter(([ref, c]) => /^V\d/.test(ref) && c.v === label).map(([ref]) => +ref.slice(1));
  const [first, second] = panel('Gás');
  const may27 = block('MAIO', 2027);
  expect(mensal.get('AA' + second)!.f).toBe(may27.value + may27.row('Gás'));
  expect(v('AA' + second)).toBe(42);
  expect(mensal.get('W' + first)!.f).toBe('C9');
});

test('planejamento calcula com os ajustes do app; pagamentos vão para a aba final', () => {
  const plan = sheet(1);
  expect(plan.get('C3')!.v).toBe(1000);
  expect(plan.get('K3')!.v).toBeCloseTo(700 / 1075, 6);
  expect(plan.get('D5')?.v).toBeUndefined();
  const pays = [...sheet(4).values()].map((c) => c.v);
  expect(pays).toContain('Investimento');
  expect(pays.some((x) => String(x).startsWith('Estornado'))).toBe(true);
  expect(pays).toContain(123);
});
