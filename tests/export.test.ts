import { expect, test, vi } from 'vitest';
import { newMonth } from '../src/core/calc';
import { exportXlsx } from '../src/exportXlsx';

let sheets: any[] = [];
vi.mock('write-excel-file/browser', () => ({ default: (s: any) => { sheets = s; return { toFile: () => Promise.resolve() }; } }));

test('Excel leva investimentos, pagamentos e a situação do acerto', async () => {
  const m = newMonth('2026-05', 0.5); // dados inventados
  m.categories.gas = { amount: 1000, payer: 'raphael', note: '' };
  m.invest.wenya = 300;
  m.payments.push({ id: 'a', kind: 'conta', person: 'wenya', amount: 500, paidAt: 0 }, { id: 'b', kind: 'inv', person: 'wenya', amount: 300, paidAt: 0, removedAt: 1 });
  await exportXlsx([m]);
  const by = Object.fromEntries(sheets.map((s) => [s.sheet, s.data]));
  expect(by.Resumo[1].at(-1)).toBe('Pago');
  expect(by.Investimentos[1]).toEqual(['2026-05', 'Wenya', 3, 'Pendente']);
  expect(by.Pagamentos).toHaveLength(3);
  expect(by.Pagamentos[2].at(-1)).toMatch(/^Estornado/);
});
