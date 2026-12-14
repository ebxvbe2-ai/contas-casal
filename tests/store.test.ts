import { beforeEach, expect, test, vi } from 'vitest';
import { FirestoreStore } from '../src/firestoreStore';

const writes: any[] = [];
let listeners: Array<(snap: any) => void> = [];
vi.mock('../src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}), doc: () => ({}), deleteField: () => 'DEL',
  onSnapshot: (_r: any, _o: any, fn: any) => { listeners.push(fn); return () => {}; },
  setDoc: (_r: any, patch: any) => { writes.push(patch); return Promise.resolve(); },
}));

// Dados inventados: o repositório é público.
const saved = { proportion: 0.6, categories: { energia: { amount: 1000, payer: 'wenya', note: '' } }, extras: { a: { id: 'a', amount: 500, payer: 'raphael', note: '', createdAt: 1 } } };
function load(store: FirestoreStore) {
  listeners[0]({ metadata: { fromCache: false }, exists: () => true, data: () => ({ grossRaphael: 100, grossWenya: 100 }) });
  listeners[1]({ metadata: { fromCache: false }, docChanges: () => [{ type: 'added', doc: { id: '2026-01', data: () => saved } }] });
  return store;
}
beforeEach(() => { writes.length = 0; listeners = []; });
const open = () => new FirestoreStore('x'.repeat(32));

test.each([
  ['gasto novo', (m: any) => m.extras.push({ id: 'b', amount: 100, payer: 'wenya', note: '', createdAt: 2 }), (p: any) => p.extras.b.amount, 100],
  ['valor de conta fixa', (m: any) => (m.categories.energia.amount = 2000), (p: any) => p.categories.energia.amount, 2000],
  ['remover gasto', (m: any) => (m.extras = []), (p: any) => p.extras.a, 'DEL'],
  ['proporção', (m: any) => (m.proportion = 0.5), (p: any) => p.proportion, 0.5],
])('grava edição em mês já carregado: %s', (_n, edit, read, expected) => {
  const s = load(open()), m = s.getMonth('2026-01');
  edit(m); s.saveMonth(m);
  expect(writes).toHaveLength(1);
  expect(read(writes[0])).toBe(expected);
});

test('mês novo grava só o que foi preenchido', () => {
  const s = load(open()), m = s.getMonth('2026-02');
  m.categories.gas.amount = 100; s.saveMonth(m);
  expect(Object.keys(writes[0].categories)).toEqual(['gas']);
});

test('não grava nada antes de os dados chegarem', () => {
  const s = open(), m = s.getMonth('2026-01');
  m.extras.push({ id: 'b', amount: 100, payer: 'wenya', note: '', createdAt: 2 });
  s.saveMonth(m); s.saveSettings(s.getSettings());
  expect(writes).toHaveLength(0);
});

test('investimento e pagamento são gravados e o estorno não apaga o registro', () => {
  const s = load(open()), m = s.getMonth('2026-01');
  m.invest.wenya = 300;
  m.payments.push({ id: 'p', kind: 'inv', person: 'wenya', amount: 300, paidAt: 5 });
  s.saveMonth(m);
  expect(writes[0].invest).toEqual({ wenya: 300 });
  expect(writes[0].payments.p.amount).toBe(300);
  const again = s.getMonth('2026-01');
  again.payments = [{ ...again.payments[0], removedAt: 9 }];
  s.saveMonth(again);
  expect(writes[1]).toEqual({ payments: { p: { id: 'p', kind: 'inv', person: 'wenya', amount: 300, paidAt: 5, removedAt: 9 } } });
});

test('limpar o mês apaga o pagamento do banco', () => {
  const s = load(open()), m = s.getMonth('2026-01');
  m.payments.push({ id: 'p', kind: 'inv', person: 'wenya', amount: 300, paidAt: 5 });
  s.saveMonth(m);
  const again = s.getMonth('2026-01');
  again.payments = [];
  s.saveMonth(again);
  expect(writes[1]).toEqual({ payments: { p: 'DEL' } });
});

test('mês novo copia a proporção do mês anterior, não a do Plano', () => {
  const s = load(open()); // Plano daria 0,5; janeiro está gravado com 0,6
  expect(s.getMonth('2026-02').proportion).toBe(0.6);
  expect(s.getMonth('2027-03').proportion).toBe(0.6);
  expect(s.getMonth('2025-12').proportion).toBeCloseTo(0.4828, 4); // sem mês anterior: Plano
});

test('lê do banco investimento e pagamentos; documento antigo abre zerado', () => {
  const s = load(open());
  expect(s.getMonth('2026-01').invest).toEqual({ raphael: 0, wenya: 0 });
  listeners[1]({ metadata: { fromCache: false }, docChanges: () => [{ type: 'added', doc: { id: '2026-03', data: () => ({ proportion: 0.5, invest: { raphael: 7 }, payments: { p: { id: 'p', kind: 'inv', person: 'raphael', amount: 7, paidAt: 1 } } }) } }] });
  const m = s.getMonth('2026-03');
  expect(m.invest).toEqual({ raphael: 7, wenya: 0 });
  expect(m.payments).toHaveLength(1);
});
