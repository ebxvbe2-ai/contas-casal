import { shiftMonth, summarize } from './calc';
import type { Cents } from './money';
import { CATEGORIES, type CategoryKey, type Month } from './types';

export interface MonthPoint {
  id: string; total: Cents; fixed: Cents; extras: Cents;
  cats: Record<CategoryKey, Cents>;
}

/** Meses com algum gasto, em ordem cronológica. */
export function monthPoints(months: Month[]): MonthPoint[] {
  return [...months]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((m) => {
      const cats = Object.fromEntries(CATEGORIES.map((c) => [c.key, m.categories[c.key].amount])) as Record<CategoryKey, Cents>;
      const fixed = Object.values(cats).reduce((a, b) => a + b, 0);
      const extras = m.extras.reduce((a, x) => a + x.amount, 0);
      return { id: m.id, total: summarize(m).total, fixed, extras, cats };
    })
    .filter((p) => p.total > 0);
}

/** Os 12 meses que terminam em `end`, do mais antigo ao mais novo. */
export const last12 = (end: string): string[] => Array.from({ length: 12 }, (_, i) => shiftMonth(end, i - 11));

export const pctChange = (prev: Cents, cur: Cents): number | null => (prev > 0 ? (cur - prev) / prev : null);

export interface Change { key: CategoryKey; label: string; prev: Cents; cur: Cents; diff: Cents; pct: number }

/** Variação de cada conta fixa entre os dois últimos meses (só contas com valor nos dois). Maiores altas primeiro. */
export function topChanges(points: MonthPoint[]): Change[] {
  if (points.length < 2) return [];
  const [a, b] = points.slice(-2);
  return CATEGORIES.flatMap((c) => {
    const prev = a.cats[c.key], cur = b.cats[c.key];
    if (prev <= 0 || cur <= 0 || prev === cur) return [];
    return [{ key: c.key, label: c.label, prev, cur, diff: cur - prev, pct: (cur - prev) / prev }];
  }).sort((x, y) => y.pct - x.pct);
}
