import './style.css';
import { householdCode } from './household';

// o app só é carregado (e só fala com o banco) depois que o aparelho tem o código
if (householdCode()) void import('./app');
else void import('./lock').then((m) => m.showLock());
