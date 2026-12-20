// Tela de abertura: sai quando o app terminou de carregar, mas só depois de MIN ms desde que a página abriu
// (se o carregamento já demorou mais que isso, sai na hora). MAX é a saída de emergência.
const MIN = 1400, MAX = 6000;
let done = false;

export function hideSplash() {
  const el = document.getElementById('splash');
  if (done || !el) return;
  done = true;
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 600); }, Math.max(0, MIN - performance.now()));
}

setTimeout(hideSplash, MAX);
