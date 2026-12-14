import { summarize } from './calc';
import type { Cents } from './money';
import { PAYERS, type Month, type Payer, type Payment, type PayKind } from './types';

/** Quanto a pessoa tem a pagar no mês (0 se nada, ou se ainda há gasto sem pagador). */
export function due(m: Month, kind: PayKind, person: Payer): Cents {
  if (kind === 'inv') return m.invest[person];
  const s = summarize(m);
  return !s.unassigned && s.debtor === person ? s.owed : 0;
}

/** Pagamento que quita o valor atual. Se o valor mudar, o registro antigo deixa de valer e volta a pendente. */
export function settledBy(m: Month, kind: PayKind, person: Payer): Payment | undefined {
  const d = due(m, kind, person);
  if (!d) return undefined;
  return m.payments.filter((p) => p.kind === kind && p.person === person && !p.removedAt && p.amount === d).pop();
}

export interface Pending { month: string; kind: PayKind; person: Payer; amount: Cents }

/** Dívidas e investimentos em aberto até o mês `now`, do mais antigo ao mais novo. */
export function pendingList(months: Month[], now: string, savedMonth: string): Pending[] {
  const out: Pending[] = [];
  for (const m of [...months].sort((a, b) => a.id.localeCompare(b.id))) {
    if (m.id > now) continue;
    for (const kind of ['conta', 'inv'] as const) {
      if (kind === 'inv' && savedMonth && m.id <= savedMonth) continue; // já está no dinheiro guardado
      for (const person of PAYERS) {
        const amount = due(m, kind, person);
        if (amount && !settledBy(m, kind, person)) out.push({ month: m.id, kind, person, amount });
      }
    }
  }
  return out;
}

/** Bolo de investimentos até `upTo`: dinheiro guardado + o previsto de cada mês depois de `savedMonth`. */
export function investPot(months: Month[], saved: Cents, savedMonth: string, upTo: string) {
  const by: Record<Payer, { planned: Cents; paid: Cents }> = { raphael: { planned: 0, paid: 0 }, wenya: { planned: 0, paid: 0 } };
  for (const m of months) {
    if (m.id > upTo || (savedMonth && m.id <= savedMonth)) continue;
    for (const p of PAYERS) {
      by[p].planned += m.invest[p];
      if (settledBy(m, 'inv', p)) by[p].paid += m.invest[p];
    }
  }
  const planned = by.raphael.planned + by.wenya.planned, paid = by.raphael.paid + by.wenya.paid;
  return { total: saved + planned, paid: saved + paid, pending: planned - paid, by };
}

/** Preenche os investimentos vazios com os do mês anterior (pagamentos não são copiados). Devolve quantos. */
export function copyInvest(from: Month, to: Month): number {
  let n = 0;
  for (const p of PAYERS) {
    if (to.invest[p] || !from.invest[p]) continue;
    to.invest[p] = from.invest[p];
    n++;
  }
  return n;
}
