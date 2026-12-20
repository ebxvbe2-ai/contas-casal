import { collection, deleteField, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { emptyCategories, inheritedProportion, newMonth, proportionFromSettings } from './core/calc';
import { cleanMonth, cleanSettings } from './core/validate';
import type { Month, Settings } from './core/types';
import { DEFAULT_SETTINGS, type Store } from './store';

/** Documentos: households/{hid}/meta/settings e households/{hid}/months/{YYYY-MM}.
 *  Extras ficam num mapa (por id) para dois celulares editarem lançamentos diferentes sem se sobrescrever. */
/** Estado da bolinha: ok = tudo no servidor; pending = conectando ou enviando; offline; error. */
export type SyncState = 'ok' | 'pending' | 'offline' | 'error';
const SYNC_KEY = 'financas:sync'; // quando este aparelho viu o servidor com tudo enviado (ms)
const OFFLINE_AFTER = 10_000; // sem resposta do servidor por tanto tempo = offline

export class FirestoreStore implements Store {
  private fns: Array<() => void> = [];
  private settings: Settings = DEFAULT_SETTINGS;
  private months: Record<string, Month> = {};
  ready: Promise<void>;
  error: string | null = null;
  /** Vira true com as duas respostas do servidor, ou do cache se este aparelho já sincronizou antes (abrir sem internet). Antes disso nada é gravado. */
  loaded = false;
  private cache = { s: true, m: true }; // true = só o aparelho respondeu
  private pend = { s: false, m: false }; // true = há lançamento ainda não confirmado pelo servidor
  private cacheSince: number | null = Date.now();

  constructor(private hid: string) {
    let n = 0;
    let resolve!: () => void;
    this.ready = new Promise((r) => (resolve = r));
    const done = () => { if (++n === 2) { this.loaded = true; resolve(); } };
    const meta = { includeMetadataChanges: true }; // avisa quando o servidor confirma um cache vazio
    const fail = (e: Error) => { resolve(); this.fail(e); };
    const base = ['households', hid] as const;
    // Cache só vale se este aparelho já recebeu os dados do servidor alguma vez.
    const synced = this.lastSync() !== null;
    let firstS = true, firstM = true;
    onSnapshot(doc(db, ...base, 'meta', 'settings'), meta, (s) => {
      if (s.exists()) this.settings = cleanSettings(s.data());
      this.mark('s', s.metadata.fromCache, s.metadata.hasPendingWrites);
      if (firstS && (!s.metadata.fromCache || (synced && s.exists()))) { firstS = false; done(); }
      this.notify();
    }, fail);
    onSnapshot(collection(db, ...base, 'months'), meta, (snap) => {
      for (const ch of snap.docChanges()) {
        const m = ch.type === 'removed' ? null : cleanMonth(ch.doc.id, ch.doc.data());
        if (m) this.months[ch.doc.id] = m;
        else delete this.months[ch.doc.id];
      }
      this.mark('m', snap.metadata.fromCache, snap.metadata.hasPendingWrites);
      if (firstM && (!snap.metadata.fromCache || (synced && !snap.empty))) { firstM = false; done(); }
      this.notify();
    }, fail);
  }

  private mark(k: 's' | 'm', fromCache: boolean, pending: boolean) {
    this.cache[k] = fromCache; this.pend[k] = pending;
    if (this.cache.s || this.cache.m) this.cacheSince ??= Date.now(); else this.cacheSince = null;
    if (this.syncState() === 'ok') try { localStorage.setItem(SYNC_KEY, String(Date.now())); } catch { /* sem armazenamento: só perde o horário */ }
  }
  /** Horário (ms) da última vez que o servidor confirmou tudo, ou null se este aparelho nunca sincronizou. */
  lastSync(): number | null {
    try { return Number(localStorage.getItem(SYNC_KEY)) || null; } catch { return null; }
  }
  hasPending() { return this.pend.s || this.pend.m; }
  syncState(): SyncState {
    if (this.error) return 'error';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    if (this.cacheSince !== null) return Date.now() - this.cacheSince > OFFLINE_AFTER ? 'offline' : 'pending';
    return this.hasPending() ? 'pending' : 'ok';
  }

  private notify() { this.fns.forEach((f) => f()); }
  subscribe(fn: () => void) { this.fns.push(fn); }
  getSettings() { return this.settings; }
  saveSettings(s: Settings) {
    if (!this.loaded) return;
    this.settings = s; this.notify();
    setDoc(doc(db, 'households', this.hid, 'meta', 'settings'), s).catch((e) => this.fail(e));
  }
  getMonth(id: string) {
    const m = this.months[id];
    // Cópia: saveMonth compara com o original para saber o que mudou.
    if (m) return structuredClone(m);
    const p = proportionFromSettings(this.settings);
    return newMonth(id, inheritedProportion(Object.values(this.months), id, p));
  }
  saveMonth(m: Month) {
    if (!this.loaded) return;
    const prev = this.months[m.id];
    this.months[m.id] = m; this.notify();
    // Só os campos alterados são gravados (merge), para não apagar o que o outro celular acabou de lançar.
    const patch: Record<string, unknown> = {};
    if (!prev || prev.proportion !== m.proportion) patch.proportion = m.proportion;
    const cats: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(m.categories)) {
      const key = k as keyof Month['categories'];
      const o = prev?.categories[key] ?? emptyCategories()[key]; // mês novo: grava só o preenchido
      if (o.amount !== v.amount || o.payer !== v.payer || o.note !== v.note) cats[k] = v;
    }
    if (Object.keys(cats).length) patch.categories = cats;
    const ex: Record<string, unknown> = {};
    const prevEx = new Map((prev?.extras ?? []).map((x) => [x.id, x]));
    for (const x of m.extras) {
      const o = prevEx.get(x.id);
      if (!o || o.amount !== x.amount || o.payer !== x.payer || o.note !== x.note) ex[x.id] = x;
      prevEx.delete(x.id);
    }
    for (const id of prevEx.keys()) ex[id] = deleteField();
    if (Object.keys(ex).length) patch.extras = ex;
    const inv = Object.fromEntries(Object.entries(m.invest).filter(([k, v]) => (prev?.invest[k as keyof Month['invest']] ?? 0) !== v));
    if (Object.keys(inv).length) patch.invest = inv;
    const prevPay = new Map((prev?.payments ?? []).map((p) => [p.id, p]));
    const pay: Record<string, unknown> = {};
    for (const p of m.payments) {
      const o = prevPay.get(p.id);
      if (!o || o.removedAt !== p.removedAt) pay[p.id] = p;
      prevPay.delete(p.id);
    }
    for (const id of prevPay.keys()) pay[id] = deleteField(); // "Limpar mês"
    if (Object.keys(pay).length) patch.payments = pay;
    if (!Object.keys(patch).length) return;
    setDoc(doc(db, 'households', this.hid, 'months', m.id), patch, { merge: true }).catch((e) => this.fail(e));
  }
  private fail(e: Error) { console.error(e); this.error = 'Não consegui acessar o banco.'; this.notify(); }
  listMonths() { return Object.values(this.months).sort((a, b) => b.id.localeCompare(a.id)); }
}
