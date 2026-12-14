// Tela do código secreto: aparece uma vez em cada celular.
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from './firebase';
import { CODE_FORMAT, cleanCode, saveCode } from './household';

export function showLock() {
  const app = document.getElementById('app')!;
  app.innerHTML = `<main><h1>Finanças RW$</h1>
    <form class="card"><p><label for="code"><b>Código secreto do casal</b></label></p>
    <p class="mute">Cole o código. Só precisa fazer isso uma vez neste aparelho.</p>
    <input id="code" type="text" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false">
    <p role="alert" style="color:var(--bad);min-height:1.4em"></p>
    <button class="btn">Entrar</button></form></main>`;
  const form = app.querySelector('form')!, input = form.querySelector('input')!, note = form.querySelector('[role=alert]')!, button = form.querySelector('button')!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = cleanCode(input.value);
    if (!CODE_FORMAT.test(code)) return void (note.textContent = 'Código incompleto. Cole o código inteiro.');
    button.disabled = true;
    note.textContent = 'Conferindo…';
    try {
      // Só aceita se esse endereço já tiver dados: código digitado errado não abre um espaço vazio.
      if ((await getDocFromServer(doc(db, 'households', code, 'meta', 'settings'))).exists()) {
        saveCode(code);
        return location.reload();
      }
      note.textContent = 'Código não confere.';
    } catch (err) {
      note.textContent = (err as { code?: string }).code === 'permission-denied' ? 'Código não confere.' : 'Sem internet. Tente de novo.';
    }
    button.disabled = false;
  });
}
