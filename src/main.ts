import './style.css';
import { householdCode } from './household';
import { hideSplash } from './splash';

// o app só é carregado (e só fala com o banco) depois que o aparelho tem o código
if (householdCode()) {
  // Espera a moeda aparecer antes de carregar o app: carregar o Firebase junto faz o iPhone engasgar.
  setTimeout(() => void import('./app'), 700);
  // Pede ao iPhone para não apagar os dados do app (é um pedido: o aparelho decide).
  void navigator.storage?.persist?.();
} else void import('./lock').then((m) => { m.showLock(); hideSplash(); });
