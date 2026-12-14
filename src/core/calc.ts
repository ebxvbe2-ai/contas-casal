import type { Cents } from './money';
import { CATEGORIES, type Month, type Payer, type Settings } from './types';

export const emptyCategories = (): Month['categories'] =>
  Object.fromEntries(CATEGORIES.map((c) => [c.key, { amount: 0, payer: null, note: '' }])) as Month['categories'];

export function newMonth(id: string, proportion: number): Month {
  return { id, proportion, categories: emptyCategories(), extras: [], invest: { raphael: 0, wenya: 0 }, payments: [] };
}

/** Mês novo copia a proporção do mês gravado mais próximo antes dele. */
export const inheritedProportion = (months: Month[], id: string, fallback: number): number =>
  months.filter((m) => m.id < id).sort((a, b) => b.id.localeCompare(a.id))[0]?.proportion ?? fallback;

/** Preenche as contas fixas vazias com valor e pagador do mês anterior (sem comentários). Devolve quantas. */
export function copyFixed(from: Month, to: Month): number {
  let n = 0;
  for (const { key } of CATEGORIES) {
    const a = from.categories[key], b = to.categories[key];
    if (b.amount || !a.amount) continue;
    to.categories[key] = { amount: a.amount, payer: b.payer ?? a.payer, note: b.note };
    n++;
  }
  return n;
}

/** Há algo lançado no mês (gasto, comentário, investimento ou pagamento válido)? */
export function hasContent(m: Month): boolean {
  return [...Object.values(m.categories), ...m.extras].some((i) => i.amount || i.note || i.payer) || m.extras.length > 0
    || m.invest.raphael > 0 || m.invest.wenya > 0 || m.payments.length > 0;
}

/** Zera o mês como se tivesse sido um erro: pagamentos também saem do histórico. A proporção fica. */
export function clearMonth(m: Month): void {
  m.categories = emptyCategories();
  m.extras = [];
  m.invest = { raphael: 0, wenya: 0 };
  m.payments = [];
}

/** Parte do Raphael no líquido mensal (K3 da planilha). */
export function proportionFromSettings(s: Settings): number {
  const r = s.grossRaphael * s.netFactorRaphael;
  const w = s.grossWenya * s.netFactorWenya;
  return r + w > 0 ? r / (r + w) : 0.5;
}

export interface MonthSummary {
  total: Cents;
  shareRaphael: Cents; shareWenya: Cents;
  paidRaphael: Cents; paidWenya: Cents;
  /** Valores com valor > 0 e sem pagador: não entram em "pago" e invalidam o acerto. */
  unassigned: Cents;
  /** >0: Wenya deve ao Raphael; <0: Raphael deve à Wenya; 0: quites. */
  balance: Cents;
  debtor: Payer | null;
  owed: Cents;
}

export function summarize(m: Month): MonthSummary {
  const items = [...Object.values(m.categories), ...m.extras];
  let total = 0, paidR = 0, paidW = 0, unassigned = 0;
  for (const i of items) {
    total += i.amount;
    if (i.payer === 'raphael') paidR += i.amount;
    else if (i.payer === 'wenya') paidW += i.amount;
    else unassigned += i.amount;
  }
  const shareR = Math.round(total * m.proportion);
  const shareW = total - shareR;
  const balance = paidR - shareR;
  return {
    total, shareRaphael: shareR, shareWenya: shareW, paidRaphael: paidR, paidWenya: paidW, unassigned,
    balance, debtor: balance > 0 ? 'wenya' : balance < 0 ? 'raphael' : null, owed: Math.abs(balance),
  };
}

export function budgetSplit(s: Settings, proportion: number) {
  const net = Math.round(s.grossRaphael * s.netFactorRaphael) + Math.round(s.grossWenya * s.netFactorWenya);
  const lines = (['investments', 'house', 'comfort'] as const).map((k) => {
    const total = Math.round(net * s.split[k]);
    const r = Math.round(total * proportion);
    return { key: k, total, raphael: r, wenya: total - r };
  });
  const reserveR = Math.round(s.reserve * proportion);
  return { net, lines, reserve: { total: s.reserve, raphael: reserveR, wenya: s.reserve - reserveR } };
}

export const monthLabel = (id: string): string => {
  const [y, m] = id.split('-').map(Number);
  const n = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'][m - 1];
  return `${n} de ${y}`;
};
export const shiftMonth = (id: string, delta: number): string => {
  const [y, m] = id.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
export const currentMonthId = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
