import { summarize } from './core/calc';
import { due, settledBy } from './core/ledger';
import { CATEGORIES, PAYERS, PAYER_NAME, type Month } from './core/types';

const r = (c: number) => c / 100;

export async function exportXlsx(months: Month[]) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const ms = [...months].sort((a, b) => a.id.localeCompare(b.id));
  const H = (...c: string[]) => c.map((value) => ({ value, fontWeight: 'bold' as const }));
  const resumo: any[][] = [H('Mês', 'Total', 'Proporção Raphael', 'Parte Raphael', 'Parte Wenya', 'Raphael pagou', 'Wenya pagou', 'Quem deve', 'Valor do acerto', 'Situação')];
  const contas: any[][] = [H('Mês', 'Categoria', 'Valor', 'Quem pagou', 'Comentário')];
  const extras: any[][] = [H('Mês', 'Valor', 'Quem pagou', 'Comentário')];
  const invest: any[][] = [H('Mês', 'Pessoa', 'Valor previsto', 'Situação')];
  const pays: any[][] = [H('Mês', 'Origem', 'Pessoa', 'Valor', 'Pago em', 'Situação')];
  const day = (t: number) => new Date(t).toLocaleDateString('pt-BR');
  for (const m of ms) {
    const s = summarize(m);
    resumo.push([m.id, r(s.total), m.proportion, r(s.shareRaphael), r(s.shareWenya), r(s.paidRaphael), r(s.paidWenya), s.debtor ? PAYER_NAME[s.debtor] : 'Quites', r(s.owed), !s.debtor || s.unassigned ? '' : settledBy(m, 'conta', s.debtor) ? 'Pago' : 'Pendente']);
    for (const c of CATEGORIES) {
      const e = m.categories[c.key];
      if (e.amount) contas.push([m.id, c.label, r(e.amount), e.payer ? PAYER_NAME[e.payer] : '', e.note]);
    }
    for (const x of m.extras) extras.push([m.id, r(x.amount), x.payer ? PAYER_NAME[x.payer] : '', x.note]);
    for (const p of PAYERS) if (due(m, 'inv', p)) invest.push([m.id, PAYER_NAME[p], r(m.invest[p]), settledBy(m, 'inv', p) ? 'Pago' : 'Pendente']);
    for (const p of m.payments) pays.push([m.id, p.kind === 'conta' ? 'Conta do mês' : 'Investimento', PAYER_NAME[p.person], r(p.amount), day(p.paidAt),
      p.removedAt ? 'Estornado em ' + day(p.removedAt) : settledBy(m, p.kind, p.person)?.id === p.id ? 'Válido' : 'Valor mudou depois']);
  }
  await writeExcelFile([
    { sheet: 'Resumo', data: resumo },
    { sheet: 'Contas fixas', data: contas },
    { sheet: 'Gastos não planejados', data: extras },
    { sheet: 'Investimentos', data: invest },
    { sheet: 'Pagamentos', data: pays },
  ]).toFile('contas-casal.xlsx');
}
