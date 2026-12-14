import { initializeApp } from 'firebase/app';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';

// Configuração web do Firebase (pública por desenho; a proteção está nas regras do Firestore).
const app = initializeApp({
  apiKey: 'AIzaSyARGB9vR0reJesXFhMMKR2eIFjRRK50Ufw',
  authDomain: 'contas-casal2.firebaseapp.com',
  projectId: 'contas-casal2',
  storageBucket: 'contas-casal2.firebasestorage.app',
  messagingSenderId: '162721106298',
  appId: '1:162721106298:web:59c28e0dd5b07be15feec3',
});
// Cache no aparelho: um lançamento feito sem sinal continua na fila mesmo se o app for fechado.
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
