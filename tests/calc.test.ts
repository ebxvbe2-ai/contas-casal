import { describe, expect, it } from 'vitest';
import { parseMoney, formatMoney } from '../src/core/money';
import { clearMonth, hasContent, newMonth, summarize, proportionFromSettings, budgetSplit } from '../src/core/calc';
import type { Payer, Settings } from '../src/core/types';

// Dados inventados: o repositório é público.
const P = 0.6;
const mk = (id: string, p: number, rows: [number, Payer][]) => {
  const m = newMonth(id, p);
  m.extras = rows.map(([a, payer], i) => ({ id: String(i), amount: Math.round(a * 100), payer, note: '', createdAt: i }));
  return m;
};

describe('parseMoney', () => {
  it('formatos', () => {
    expect(parseMoney('1.234,56')).toBe(123456);
    expect(parseMoney('100,10+200,20+300')).toBe(60030);
    expect(parseMoney('12.5')).toBe(1250);
    expect(parseMoney('abc')).toBeNull();
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('1,234')).toBeNull();
    expect(parseMoney('1.500')).toBe(150000);
    expect(parseMoney('20+')).toBe(2000);
  });
  it('formata em reais', () => expect(formatMoney(123456).replace(/\s/g, ' ')).toBe('R$ 1.234,56'));
});

describe('acerto com centavos (±1 centavo)', () => {
  it('várias linhas: Wenya deve 22,72', () => {
    const s = summarize(mk('2026-05', 0.55, [[123.45, 'raphael'], [67.89, 'wenya'], [10.01, 'raphael']]));
    expect(s.debtor).toBe('wenya');
    expect(Math.abs(s.owed - 2272)).toBeLessThanOrEqual(1);
  });
  it('dízima: Raphael deve 66,67', () => {
    const s = summarize(mk('2026-06', 2 / 3, [[100, 'wenya']]));
    expect(s.debtor).toBe('raphael');
    expect(Math.abs(s.owed - 6667)).toBeLessThanOrEqual(1);
  });
});

describe('acerto — casos de borda', () => {
  it('quites quando zerado', () => expect(summarize(newMonth('2026-12', P)).debtor).toBeNull());
  it('Raphael paga mais que sua parte -> Wenya deve', () => {
    const s = summarize(mk('x', 0.6, [[1000, 'raphael']]));
    expect(s.debtor).toBe('wenya'); expect(s.owed).toBe(40000);
  });
  it('Wenya paga tudo -> Raphael deve sua parte', () => {
    const s = summarize(mk('x', 0.6, [[1000, 'wenya']]));
    expect(s.debtor).toBe('raphael'); expect(s.owed).toBe(60000);
  });
  it('sem pagador aparece em unassigned', () => {
    const s = summarize(mk('x', 0.6, [[10, null as unknown as Payer]]));
    expect(s.unassigned).toBe(1000);
  });
});

describe('planejamento', () => {
  const s: Settings = {
    grossRaphael: 1000000, grossWenya: 500000, netFactorRaphael: 0.7, netFactorWenya: 0.75,
    reserve: 3000000, reserveMonths: 6, savedAmount: 0, savedMonth: '', split: { investments: 0.25, house: 0.405, comfort: 0.345 },
  };
  it('proporção = 65,12%', () => expect(proportionFromSettings(s)).toBeCloseTo(700000 / 1075000, 10));
  it('orçamento e reserva', () => {
    const b = budgetSplit(s, proportionFromSettings(s));
    expect(b.net).toBe(1075000);
    expect(b.lines[0]).toMatchObject({ total: 268750, raphael: 175000 });
    expect(b.reserve.raphael).toBe(1953488);
  });
  it('sem salários não vira NaN', () => expect(proportionFromSettings({ ...s, grossRaphael: 0, grossWenya: 0 })).toBe(0.5));
});

import { copyFixed } from '../src/core/calc';
describe('copiar contas fixas', () => {
  it('só preenche o que está vazio e não copia comentário', () => {
    const a = newMonth('2026-11', 0.6), b = newMonth('2026-12', 0.6);
    a.categories.gas = { amount: 100, payer: 'wenya', note: 'x' }; a.categories.energia.amount = 200;
    b.categories.energia.amount = 999;
    expect(copyFixed(a, b)).toBe(1);
    expect(b.categories.gas).toEqual({ amount: 100, payer: 'wenya', note: '' });
    expect(b.categories.energia.amount).toBe(999);
  });
});

import { last12, monthPoints, pctChange, topChanges } from '../src/core/insights';
describe('insights', () => {
  const a = newMonth('2026-10', 0.6); a.categories.energia.amount = 10000; a.categories.gas.amount = 20000; a.extras = [{ id: 'x', amount: 5000, payer: 'raphael', note: '', createdAt: 1 }];
  const b = newMonth('2026-11', 0.6); b.categories.energia.amount = 15000; b.categories.gas.amount = 18000;
  const empty = newMonth('2026-12', 0.6);
  it('ignora meses vazios e ordena', () => {
    const p = monthPoints([b, empty, a]);
    expect(p.map((x) => x.id)).toEqual(['2026-10', '2026-11']);
    expect(p[0]).toMatchObject({ total: 35000, fixed: 30000, extras: 5000 });
  });
  it('maiores altas primeiro', () => {
    const t = topChanges(monthPoints([a, b]));
    expect(t.map((x) => x.key)).toEqual(['energia', 'gas']);
    expect(t[0].pct).toBeCloseTo(0.5); expect(t[1].diff).toBe(-2000);
  });
  it('12 meses atravessando o ano', () => {
    const w = last12('2027-01');
    expect([w.length, w[0], w[11]]).toEqual([12, '2026-02', '2027-01']);
  });
  it('pctChange', () => { expect(pctChange(0, 5)).toBeNull(); expect(pctChange(100, 150)).toBe(0.5); });
});

it('limpar o mês zera tudo, mantém a proporção e guarda o histórico como estornado', () => {
  const m = newMonth('2026-12', 0.6);
  m.categories.aluguel = { amount: 1000, payer: 'raphael', note: 'x' };
  m.extras = [{ id: 'a', amount: 5, payer: 'wenya', note: '', createdAt: 1 }];
  m.invest.wenya = 200;
  m.payments = [{ id: 'p', kind: 'inv', person: 'wenya', amount: 200, paidAt: 1 }];
  expect(hasContent(m)).toBe(true);
  clearMonth(m);
  expect(hasContent(m)).toBe(false);
  expect(m.proportion).toBe(0.6);
  expect(m.payments).toEqual([]);
});
