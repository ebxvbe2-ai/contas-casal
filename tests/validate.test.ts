import { expect, test } from 'vitest';
import { parseMoney } from '../src/core/money';
import { cleanMonth, cleanSettings } from '../src/core/validate';
import { CODE_FORMAT, cleanCode } from '../src/household';

// Qualquer pessoa pode ter gravado no banco: nada daqui pode travar o app ou virar código na tela.
const evil = '"><img src=x onerror=alert(1)>';

test('mês com nome estranho é ignorado', () => {
  for (const id of ['abc', '2026-00', '2026-13', evil]) expect(cleanMonth(id, {})).toBeNull();
});

test('registro estragado não derruba o resto', () => {
  const m = cleanMonth('2026-05', {
    proportion: 'x',
    categories: { gas: { amount: '500', payer: evil, note: 5 }, energia: null },
    extras: { a: null, b: { id: evil, amount: 1 }, c: { id: 'c', amount: 1e12, payer: 'wenya', note: 'x'.repeat(900) } },
    invest: { raphael: -1 },
    payments: { p: { id: 'p', kind: evil, person: 'wenya' }, q: { id: 'q', kind: 'inv', person: 'wenya', amount: 1.5, paidAt: 1 } },
  })!;
  expect(m.proportion).toBe(0.5);
  expect(m.categories.gas).toEqual({ amount: 0, payer: null, note: '' });
  expect(m.extras.map((x) => [x.id, x.amount, x.note.length])).toEqual([['c', 0, 500]]);
  expect(m.invest).toEqual({ raphael: 0, wenya: 0 });
  expect(m.payments.map((p) => [p.id, p.amount])).toEqual([['q', 0]]);
  expect(cleanMonth('2026-05', null)!.extras).toEqual([]);
});

test('ajustes estragados voltam ao padrão', () => {
  const s = cleanSettings({ grossRaphael: 'muito', split: null, netFactorRaphael: 7, savedMonth: evil, reserveMonths: -1 });
  expect(s).toMatchObject({ grossRaphael: 0, netFactorRaphael: 0.7, savedMonth: '', reserveMonths: 6 });
  expect(s.split.house).toBe(0.405);
});

test('código colado com espaços e travessões é aceito; pedaço de código, não', () => {
  expect(cleanCode('  ABCDE–fghjk-mnpqr stuvw-xyz23 \n')).toBe('abcde-fghjk-mnpqrstuvw-xyz23');
  expect(CODE_FORMAT.test('abcde-fghjk-mnpqr-stuvw-xyz23')).toBe(true);
  for (const bad of ['', 'abcde-fghjk', 'a'.repeat(30) + '/x']) expect(CODE_FORMAT.test(bad)).toBe(false);
});

test('valor absurdo é recusado na digitação', () => {
  expect(parseMoney('999999999999999')).toBeNull();
  expect(parseMoney('100.000.000,00')).toBe(10_000_000_000);
});
