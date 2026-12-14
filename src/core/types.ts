import type { Cents } from './money';

export type Payer = 'raphael' | 'wenya';
export const PAYERS: Payer[] = ['raphael', 'wenya'];
export const PAYER_NAME: Record<Payer, string> = { raphael: 'Raphael', wenya: 'Wenya' };

export const CATEGORIES = [
  { key: 'energia', label: 'Energia' },
  { key: 'internet', label: 'Internet' },
  { key: 'gas', label: 'Gás' },
  { key: 'condominio', label: 'Condomínio' },
  { key: 'aluguel', label: 'Aluguel' },
  { key: 'iptu', label: 'IPTU' },
  { key: 'limpeza', label: 'Limpeza da Casa' },
  { key: 'cartao', label: 'Cartão Uniclass' }, // chave antiga mantida: os valores já gravados são do Uniclass
  { key: 'personalite', label: 'Cartão Personalité' },
] as const;
export type CategoryKey = (typeof CATEGORIES)[number]['key'];

export interface CategoryEntry { amount: Cents; payer: Payer | null; note: string }
export interface Extra { id: string; amount: Cents; payer: Payer | null; note: string; createdAt: number }

export type PayKind = 'conta' | 'inv';
/** Quitação registrada. O estorno só marca removedAt; só "Limpar mês" apaga. */
export interface Payment { id: string; kind: PayKind; person: Payer; amount: Cents; paidAt: number; removedAt?: number }

export interface Month {
  id: string; // "2026-05"
  /** Parte do Raphael (0..1), gravada quando o mês é aberto. */
  proportion: number;
  categories: Record<CategoryKey, CategoryEntry>;
  extras: Extra[];
  /** Investimento previsto de cada um (separado das despesas). */
  invest: Record<Payer, Cents>;
  payments: Payment[];
}

export interface Settings {
  grossRaphael: Cents; grossWenya: Cents;
  netFactorRaphael: number; netFactorWenya: number; // 0.70 e 0.75
  /** Reserva de emergência total (centavos). */
  reserve: Cents; reserveMonths: number;
  /** Dinheiro já guardado até savedMonth ("2026-12", ou "" se não informado). */
  savedAmount: Cents; savedMonth: string;
  split: { investments: number; house: number; comfort: number }; // frações, somam 1
}
