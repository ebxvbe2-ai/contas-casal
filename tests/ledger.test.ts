import { expect, test } from 'vitest';
import { newMonth, summarize } from '../src/core/calc';
import { copyInvest, investPot, pendingList, settledBy } from '../src/core/ledger';

// Dados inventados: o repositório é público.
const month = (id: string, value = 80000) => {
  const m = newMonth(id, 0.5);
  m.categories.aluguel = { amount: value, payer: 'raphael', note: '' };
  return m;
};
const pay = (kind: 'conta' | 'inv', person: 'raphael' | 'wenya', amount: number, removedAt?: number) =>
  ({ id: String(Math.random()), kind, person, amount, paidAt: 1, removedAt });

test('o cartão do Início olha só o mês mostrado: dívida de outro mês não aparece', () => {
  const sep = month('2026-09'), dec = month('2026-12');
  expect(pendingList([sep], '2026-09', '')).toHaveLength(1);
  expect(pendingList([dec], '2026-12', '')).toHaveLength(1);
  dec.categories.aluguel.amount = 0;
  expect(pendingList([dec], '2026-12', '')).toEqual([]); // dezembro quitado/zerado não depende de setembro
});

test('pago quita; valor novo volta a pendente com o total; estorno também', () => {
  const m = month('2026-05');
  m.payments.push(pay('conta', 'wenya', 40000));
  expect(settledBy(m, 'conta', 'wenya')).toBeTruthy();
  expect(pendingList([m], '2026-05', '')).toEqual([]);
  m.categories.aluguel.amount = 90000;
  expect(pendingList([m], '2026-05', '')).toEqual([{ month: '2026-05', kind: 'conta', person: 'wenya', amount: 45000 }]);
  m.categories.aluguel.amount = 80000;
  m.payments[0].removedAt = 2;
  expect(pendingList([m], '2026-05', '')).toHaveLength(1);
});

test('cada mês é independente, futuro fica fora e sem pagador não vira dívida', () => {
  const a = month('2026-05'), b = month('2026-06'), c = month('2027-01');
  b.categories.aluguel.payer = 'wenya';
  expect(pendingList([c, b, a], '2026-12', '').map((p) => [p.month, p.person])).toEqual([['2026-05', 'wenya'], ['2026-06', 'raphael']]);
  a.categories.gas = { amount: 100, payer: null, note: '' };
  expect(summarize(a).unassigned).toBe(100);
  expect(pendingList([a], '2026-12', '')).toEqual([]);
});

test('investimento: bolo soma a partir do mês seguinte ao guardado e não mexe nas contas', () => {
  const dec = month('2026-12'), jan = month('2027-01');
  dec.invest.raphael = 70000; jan.invest = { raphael: 30000, wenya: 20000 };
  jan.payments.push(pay('inv', 'raphael', 30000));
  const pot = investPot([dec, jan], 100000, '2026-12', '2027-01');
  expect([pot.total, pot.paid, pot.pending]).toEqual([150000, 130000, 20000]);
  expect(pot.by.raphael).toEqual({ planned: 30000, paid: 30000 });
  expect(pendingList([dec, jan], '2027-01', '2026-12').filter((p) => p.kind === 'inv').map((p) => p.month)).toEqual(['2027-01']);
  expect(summarize(jan).total).toBe(80000);
});

test('copiar investimento: só campos vazios, repetir não duplica', () => {
  const a = newMonth('2026-05', 0.5), b = newMonth('2026-06', 0.5);
  a.invest = { raphael: 500, wenya: 300 }; a.payments.push(pay('inv', 'raphael', 500));
  b.invest.wenya = 999;
  expect(copyInvest(a, b)).toBe(1);
  expect(copyInvest(a, b)).toBe(0);
  expect(b.invest).toEqual({ raphael: 500, wenya: 999 });
  expect(b.payments).toEqual([]);
});
