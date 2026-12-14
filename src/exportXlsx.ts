import type { Month, Settings } from './core/types';

/** Botão "Exportar para Excel": baixa um arquivo no mesmo desenho da planilha do casal. */
export async function exportXlsx(months: Month[], settings: Settings) {
  const { buildXlsx } = await import('./xlsx/build'); // só carrega quando o botão é usado
  const url = URL.createObjectURL(new Blob([buildXlsx(months, settings) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'contas-casal.xlsx' });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 100);
}
