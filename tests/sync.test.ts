import { beforeEach, expect, test, vi } from 'vitest';
import { FirestoreStore } from '../src/firestoreStore';

let listeners: Array<(snap: any) => void> = [];
let disk: Record<string, string> = {};
vi.mock('../src/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}), doc: () => ({}), deleteField: () => 'DEL',
  onSnapshot: (_r: any, _o: any, fn: any) => { listeners.push(fn); return () => {}; },
  setDoc: () => Promise.resolve(),
}));

// Dados inventados: o repositório é público.
const meta = (fromCache: boolean, hasPendingWrites = false) => ({ fromCache, hasPendingWrites });
const settings = (m: any) => ({ metadata: m, exists: () => true, data: () => ({ grossRaphael: 100, grossWenya: 100 }) });
const months = (m: any, empty = false) => ({ metadata: m, empty, docChanges: () => [] });
const open = () => new FirestoreStore('x'.repeat(32));

beforeEach(() => {
  listeners = []; disk = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => { disk[k] = v; } });
  vi.stubGlobal('navigator', { onLine: true });
});

test('aparelho que nunca sincronizou espera o servidor, mesmo com cache', () => {
  const s = open();
  listeners[0](settings(meta(true))); listeners[1](months(meta(true)));
  expect(s.loaded).toBe(false);
});

test('aparelho que já sincronizou abre pelo cache, sem internet', () => {
  disk['financas:sync'] = String(Date.now());
  const s = open();
  listeners[0](settings(meta(true))); listeners[1](months(meta(true)));
  expect(s.loaded).toBe(true);
});

test('cache vazio não abre, mesmo em aparelho que já sincronizou', () => {
  disk['financas:sync'] = String(Date.now());
  const s = open();
  listeners[0](settings(meta(true))); listeners[1](months(meta(true), true));
  expect(s.loaded).toBe(false);
});

test('bolinha: ok com servidor e nada pendente; grava o horário', () => {
  const s = open();
  listeners[0](settings(meta(false))); listeners[1](months(meta(false)));
  expect(s.syncState()).toBe('ok');
  expect(s.lastSync()).not.toBeNull();
});

test('bolinha: pendente enquanto o servidor não confirma o lançamento', () => {
  const s = open();
  listeners[0](settings(meta(false))); listeners[1](months(meta(false, true)));
  expect(s.syncState()).toBe('pending');
  expect(s.hasPending()).toBe(true);
  listeners[1](months(meta(false, false)));
  expect(s.syncState()).toBe('ok');
});

test('bolinha: offline quando o aparelho avisa que não tem rede', () => {
  const s = open();
  listeners[0](settings(meta(false))); listeners[1](months(meta(false)));
  vi.stubGlobal('navigator', { onLine: false });
  expect(s.syncState()).toBe('offline');
});

test('bolinha: offline depois de 10 s só com cache; conectando antes disso', () => {
  vi.useFakeTimers();
  const s = open();
  listeners[0](settings(meta(true))); listeners[1](months(meta(true)));
  expect(s.syncState()).toBe('pending');
  vi.advanceTimersByTime(11_000);
  expect(s.syncState()).toBe('offline');
  vi.useRealTimers();
});
