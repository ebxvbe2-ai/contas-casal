// Peneira de tudo que vem do banco: qualquer pessoa pode ter gravado lá.
// O que não tiver o formato esperado vira zero/vazio ou é ignorado, sem travar o app.
import { DEFAULT_SETTINGS } from '../store';
import { newMonth } from './calc';
import { MAX_CENTS } from './money';
import { CATEGORIES, type Month, type Payer, type Settings } from './types';

const MONTH_ID = /^20\d\d-(0[1-9]|1[0-2])$/;
const SAFE_ID = /^[\w-]{1,64}$/;

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' ? (v as Record<string, any>) : {});
const num = (v: unknown, max: number, fallback: number) => (typeof v === 'number' && v >= 0 && v <= max ? v : fallback);
const cents = (v: unknown) => (Number.isInteger(v) ? num(v, MAX_CENTS, 0) : 0);
const time = (v: unknown) => num(v, 1e15, 0);
const payer = (v: unknown): Payer | null => (v === 'raphael' || v === 'wenya' ? v : null);
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 500) : '');
const records = (v: unknown) => Object.values(obj(v)).map(obj).filter((x) => typeof x.id === 'string' && SAFE_ID.test(x.id));

export function cleanMonth(id: string, raw: unknown): Month | null {
  if (!MONTH_ID.test(id)) return null;
  const d = obj(raw), m = newMonth(id, num(d.proportion, 1, 0.5));
  for (const { key } of CATEGORIES) {
    const c = obj(obj(d.categories)[key]);
    m.categories[key] = { amount: cents(c.amount), payer: payer(c.payer), note: text(c.note) };
  }
  m.extras = records(d.extras)
    .map((x) => ({ id: x.id as string, amount: cents(x.amount), payer: payer(x.payer), note: text(x.note), createdAt: time(x.createdAt) }))
    .sort((a, b) => a.createdAt - b.createdAt);
  m.invest = { raphael: cents(obj(d.invest).raphael), wenya: cents(obj(d.invest).wenya) };
  m.payments = records(d.payments)
    .filter((p) => (p.kind === 'conta' || p.kind === 'inv') && payer(p.person))
    .map((p) => ({ id: p.id as string, kind: p.kind, person: p.person as Payer, amount: cents(p.amount), paidAt: time(p.paidAt), ...(p.removedAt ? { removedAt: time(p.removedAt) } : {}) }))
    .sort((a, b) => a.paidAt - b.paidAt);
  return m;
}

export function cleanSettings(raw: unknown): Settings {
  const d = obj(raw), s = obj(d.split), D = DEFAULT_SETTINGS;
  return {
    grossRaphael: cents(d.grossRaphael), grossWenya: cents(d.grossWenya),
    netFactorRaphael: num(d.netFactorRaphael, 1, D.netFactorRaphael), netFactorWenya: num(d.netFactorWenya, 1, D.netFactorWenya),
    reserve: cents(d.reserve), reserveMonths: num(d.reserveMonths, 120, D.reserveMonths),
    savedAmount: cents(d.savedAmount), savedMonth: typeof d.savedMonth === 'string' && MONTH_ID.test(d.savedMonth) ? d.savedMonth : '',
    split: { investments: num(s.investments, 1, D.split.investments), house: num(s.house, 1, D.split.house), comfort: num(s.comfort, 1, D.split.comfort) },
  };
}
