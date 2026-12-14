import { inheritedProportion, newMonth, proportionFromSettings } from './core/calc';
import type { Month, Settings } from './core/types';

/** Interface de dados: LocalStore agora, FirestoreStore na fase 3. */
export interface Store {
  getSettings(): Settings;
  saveSettings(s: Settings): void;
  getMonth(id: string): Month; // abre o mês (cria com a proporção atual se não existir)
  saveMonth(m: Month): void;
  listMonths(): Month[];
  subscribe(fn: () => void): void;
}

export const DEFAULT_SETTINGS: Settings = {
  grossRaphael: 0, grossWenya: 0, netFactorRaphael: 0.7, netFactorWenya: 0.75,
  reserve: 0, reserveMonths: 6, savedAmount: 0, savedMonth: '', split: { investments: 0.25, house: 0.405, comfort: 0.345 },
};

export class LocalStore implements Store {
  private fns: Array<() => void> = [];
  private k = 'contas-casal:v1';
  private data: { settings: Settings; months: Record<string, Month> };
  constructor() {
    const raw = localStorage.getItem(this.k);
    this.data = raw ? JSON.parse(raw) : { settings: DEFAULT_SETTINGS, months: {} };
  }
  private persist() { localStorage.setItem(this.k, JSON.stringify(this.data)); this.fns.forEach((f) => f()); }
  getSettings() { return this.data.settings; }
  saveSettings(s: Settings) { this.data.settings = s; this.persist(); }
  getMonth(id: string) {
    const m = this.data.months[id];
    if (m) return m;
    const p = proportionFromSettings(this.data.settings);
    return newMonth(id, inheritedProportion(Object.values(this.data.months), id, p)); // só é gravado quando houver edição
  }
  saveMonth(m: Month) { this.data.months[m.id] = m; this.persist(); }
  listMonths() { return Object.values(this.data.months).sort((a, b) => b.id.localeCompare(a.id)); }
  subscribe(fn: () => void) { this.fns.push(fn); }
}
