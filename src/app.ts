import { forgetCode, householdCode } from './household';
import { FirestoreStore } from './firestoreStore';
import { hideSplash } from './splash';
import { exportXlsx } from './exportXlsx';
import { lineChart, multiLineChart, stackedColumns, tableView } from './charts';
import { clearMonth, hasContent, inheritedProportion, budgetSplit, copyFixed, currentMonthId, monthLabel, proportionFromSettings, shiftMonth, summarize } from './core/calc';
import { last12, monthPoints, pctChange, topChanges } from './core/insights';
import { copyInvest, due, investPot, pendingList, settledBy } from './core/ledger';
import { formatMoney, parseMoney, toInput } from './core/money';
import { CATEGORIES, PAYERS, PAYER_NAME, type CategoryKey, type Month, type Payer, type Payment, type PayKind } from './core/types';

const hid = householdCode();
const store = new FirestoreStore(hid);
let slow = false;
store.ready.then(() => { render(); hideSplash(); });
setTimeout(() => { if (!store.loaded) { slow = true; render(); } }, 8000);

type Tab = 'home' | 'mes' | 'plan' | 'hist' | 'exp';
let tab: Tab = 'home';
let monthId = currentMonthId();
let catKey: CategoryKey | 'all' = 'all';
const hidden = new Set<CategoryKey>(); // contas desligadas no gráfico "Todas"
let animNext = true;
let homeId: string | null = null; // null = mês atual, ou o último com gastos
let slide: 'prev' | 'next' | null = null;
let shownHome = currentMonthId(); // mês que o Início está mostrando
const app = document.getElementById('app')!;
const sheetRoot = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'sheet-root' }));
const tipEl = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tip' }));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ───────────── Bolinha de sincronização ───────────── */
const syncEl = document.body.appendChild(Object.assign(document.createElement('button'), { id: 'sync', type: 'button' }));
function clock(t: number | null): string {
  if (!t) return 'nunca';
  const d = new Date(t), hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hm}`;
}
function paintSync() {
  const st = store.syncState(), p = store.hasPending(), last = clock(store.lastSync());
  const [label, msg] = {
    ok: ['Salvo', `Tudo salvo no servidor. Última conferência: ${last}.`],
    pending: p ? ['Enviando', 'Enviando seus lançamentos. Deixe o app aberto até ficar verde.'] : ['Conectando', 'Conectando ao servidor…'],
    offline: p
      ? ['Offline · guardado', 'Sem internet. Seus lançamentos estão guardados no celular e vão ser enviados quando a internet voltar. Deixe o app aberto.']
      : ['Offline', `Sem internet. Você vê os dados da última conferência (${last}). Pode lançar: fica guardado no celular.`],
    error: ['Erro', 'Houve um erro com o banco. Confira a internet e tente de novo.'],
  }[st];
  syncEl.className = st; syncEl.innerHTML = `<i></i>${label}`; syncEl.dataset.msg = msg; syncEl.setAttribute('aria-label', msg);
}
syncEl.addEventListener('click', () => toast(syncEl.dataset.msg ?? '', 7000));
store.subscribe(paintSync);
addEventListener('online', paintSync); addEventListener('offline', paintSync);
document.addEventListener('visibilitychange', paintSync);
setInterval(paintSync, 4000); // o "offline" por demora aparece sem evento
paintSync();

// Cartão desenhado: o emoji 💳 não aceita outra cor.
// ícones das contas: mesma linha fina do menu; os degradês (g-ouro, g-lilas, g-laranja) ficam no index.html
const cat = (d: string, g = 'ouro') => `<svg class="ci" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="url(#g-${g})" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CARD = 'M4.5 5h15a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM2.5 9.5h19M6 15h4';
const EMOJI: Record<CategoryKey, string> = {
  energia: cat('M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3zM9.5 18.5h5M10.5 21h3'),
  internet: cat('M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.500 5.5 12 3z'),
  gas: cat('M12 3c1 3.5 6 6 6 11a6 6 0 0 1-12 0c0-2.2 1-4 2.5-5.5c.3 1.5 1 2.5 2 3C10 8.5 10.5 5.500 12 3zM12 20c-1.6 0-2.8-1.1-2.8-2.7c0-1.5 1.5-2.5 2.8-3.8c1.3 1.3 2.8 2.3 2.8 3.8c0 1.6-1.2 2.7-2.8 2.7z'),
  condominio: cat('M5 21V3.5h9V21M14 9h5v12M3 21h18M8 7.5h.01M11 7.5h.01M8 11.5h.01M11 11.5h.01M8 15.5h.01M11 15.5h.01M16.5 13h.01M16.5 17h.01'),
  aluguel: cat('M3 11.3 12 4l9 7.3M5.6 9.8V20h12.8V9.8M12 11.7a1.8 1.8 0 1 0 0 3.6a1.8 1.8 0 0 0 0-3.6zM12 15.3V17.5'),
  iptu: cat('M6 3h8l4 4v14H6zM14 3v4h4M9 11h6M9 14.5h6M9 18h3'),
  limpeza: cat('M20.5 3.5 13 11M10.500 9.5l4 4M10.5 9.500c-2 2-4.500 3-7.500 3c1.500 4 4.500 7 8.500 8.500c0-3 1-5.500 3-7.500M6.500 16l2.500-2M9.500 18.5l2-2.500'),
  cartao: cat(CARD, 'lilas'),
  personalite: cat(CARD, 'laranja'),
};
const SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const shortLabel = (id: string) => SHORT[Number(id.slice(5)) - 1];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (n: number) => (n * 100).toFixed(2).replace('.', ',') + '%';
const pct0 = (n: number) => Math.round(Math.abs(n) * 100) + '%';

/** ▲/▼ + texto: a cor nunca é o único sinal. Subir gasto = ruim (vermelho). */
function delta(prev: number | undefined, cur: number, suffix = 'vs mês anterior'): string {
  const p = prev === undefined ? null : pctChange(prev, cur);
  if (p === null) return `<span class="delta flat">—</span>`;
  if (Math.abs(p) < 0.005) return `<span class="delta flat">= igual <span class="mute">${suffix}</span></span>`;
  return p > 0
    ? `<span class="delta up">▲ ${pct0(p)} <span class="mute">${suffix}</span></span>`
    : `<span class="delta down">▼ ${pct0(p)} <span class="mute">${suffix}</span></span>`;
}

function who(payer: Payer | null) {
  return `<div class="who">${(['raphael', 'wenya'] as Payer[])
    .map((p) => `<button data-payer="${p}" class="${payer === p ? 'on ' + p : ''}">${PAYER_NAME[p]}</button>`).join('')}</div>`;
}

/** Campo de valor com botão "+": o teclado numérico do iPhone não tem essa tecla. */
const amountBox = (attrs: string) => `<div class="amtbox"><button type="button" class="plus" data-plus aria-label="Somar outro valor">+</button><input class="amt" type="text" inputmode="decimal" ${attrs}></div>`;

/** Barras do maior para o menor gasto do mês. */
function whereBars(m: Month, total: number, animate: boolean): string {
  const items: Array<[string, string, number]> = CATEGORIES.map((c) => [EMOJI[c.key], c.label, m.categories[c.key].amount]);
  items.push(['🛒', 'Não planejados', m.extras.reduce((a, x) => a + x.amount, 0)]);
  const shown = items.filter((i) => i[2] > 0).sort((a, b) => b[2] - a[2]);
  if (!shown.length) return '';
  const max = shown[0][2];
  return `<div class="card"><h3>Para onde foi o dinheiro</h3>${shown.map(([icon, label, v], i) => `<div class="bar-row">
    <div class="bar-head"><span>${icon} ${label}</span><span><b>${formatMoney(v)}</b> <span class="mute">${Math.round((v / total) * 100)}%</span></span></div>
    <div class="track"><i class="${animate ? 'growx' : ''}" style="width:${(v / max) * 100}%;--d:${i * 40}ms"></i></div></div>`).join('')}</div>`;
}

/* ───────────── Pagamentos ───────────── */
const day = (t: number) => new Date(t).toLocaleDateString('pt-BR');
const ORIGIN: Record<PayKind, string> = { conta: 'Conta do mês', inv: 'Investimento' };
const other = (p: Payer) => PAYER_NAME[p === 'raphael' ? 'wenya' : 'raphael'];
const payBtn = (kind: PayKind, person: Payer, month: string, label = 'Marcar como pago') => `<button class="pay" data-pay="${kind}|${person}|${month}">${label}</button>`;
const unpayBtn = (kind: PayKind, person: Payer, month: string) => `<button class="x" data-unpay="${kind}|${person}|${month}">Estornar</button>`;

/** Quem deve quanto, em todos os meses até o atual. */
function pendingCard(): string {
  const now = currentMonthId();
  const all = store.listMonths();
  const list = pendingList(all, now, store.getSettings().savedMonth);
  const open = all.filter((m) => m.id <= now && summarize(m).unassigned > 0).sort((a, b) => a.id.localeCompare(b.id));
  const when = (id: string) => `${cap(monthLabel(id))}${id === now ? ' · em andamento' : ''}`;
  const people = PAYERS.map((p) => {
    const mine = list.filter((i) => i.person === p);
    if (!mine.length) return '';
    return `<div class="pend-head"><b>${PAYER_NAME[p]} deve</b><b>${formatMoney(mine.reduce((a, i) => a + i.amount, 0))}</b></div>` +
      mine.map((i) => `<div class="pend"><span class="tx"><b>${ORIGIN[i.kind]}</b><span class="mute">${when(i.month)}</span></span><b>${formatMoney(i.amount)}</b>${payBtn(i.kind, p, i.month, 'Marcar pago')}</div>`).join('');
  }).join('');
  const missing = open.map((m) => `<div class="pend"><span class="tx"><b>Falta informar quem pagou</b><span class="mute">${when(m.id)}</span></span><button class="pay" data-go="${m.id}">Ver</button></div>`).join('');
  return `<div class="card"><h3>Pendências em aberto</h3>${people + missing || '<p class="mute">Tudo em dia ✓</p>'}</div>`;
}

function payRow(month: string, p: Payment, m: Month): string {
  const state = p.removedAt ? `estornado em ${day(p.removedAt)}` : settledBy(m, p.kind, p.person)?.id === p.id ? 'válido' : 'o valor mudou depois';
  return `<div class="pend"><span class="tx"><b>${PAYER_NAME[p.person]} · ${ORIGIN[p.kind]}</b><span class="mute">${cap(monthLabel(month))} · pago em ${day(p.paidAt)} · ${state}</span></span><b>${formatMoney(p.amount)}</b></div>`;
}

/** Investimentos do mês: separado das despesas compartilhadas. */
function investSection(m: Month): string {
  const st = store.getSettings();
  const included = !!st.savedMonth && m.id <= st.savedMonth;
  const rows = PAYERS.map((p) => {
    const paid = settledBy(m, 'inv', p);
    const status = included ? '<span class="mute">Já está no dinheiro guardado</span>'
      : paid ? `<span class="ok">✓ Pago em ${day(paid.paidAt)}</span>${unpayBtn('inv', p, m.id)}`
      : m.invest[p] ? `<span class="late">Pendente</span>${payBtn('inv', p, m.id)}` : '<span class="mute">Sem valor</span>';
    return `<div class="row" data-inv="${p}"><label>${PAYER_NAME[p]}</label><input class="amt" type="text" inputmode="decimal" placeholder="0,00" aria-label="Investimento de ${PAYER_NAME[p]}" data-invest="${p}" value="${toInput(m.invest[p])}"><div class="status">${status}</div></div>`;
  }).join('');
  const pot = investPot(store.listMonths(), st.savedAmount, st.savedMonth, m.id);
  const total = included ? '' : `<div class="card"><h3>Bolo de investimentos até ${monthLabel(m.id)}</h3>
    <div class="sum"><span>Acumulado (com o previsto)</span><b>${formatMoney(pot.total)}</b><span>Já pago e guardado</span><b>${formatMoney(pot.paid)}</b><span>Falta pagar</span><b>${formatMoney(pot.pending)}</b></div>
    <p class="mute">${st.savedMonth ? `Inclui ${formatMoney(st.savedAmount)} guardados até ${monthLabel(st.savedMonth)}.` : 'Informe na aba Plano o dinheiro que já está guardado.'}</p>
    <div class="sum">${PAYERS.map((p) => `<span>${PAYER_NAME[p]} colocou</span><b>${formatMoney(pot.by[p].paid)}</b>`).join('')}</div></div>`;
  return `<h2>Investimentos</h2><button class="btn sec copy" data-copyinv>Copiar investimento do mês anterior</button><div class="card">${rows}</div>${total}`;
}

/** Total depositado e, por pessoa, se já depositou no mês mostrado no Início. */
function investCard(m: Month): string {
  const st = store.getSettings();
  const total = investPot(store.listMonths(), st.savedAmount, st.savedMonth, '9999-12').paid;
  const saved = !!st.savedMonth && m.id <= st.savedMonth;
  const rows = PAYERS.map((p) => {
    const done = settledBy(m, 'inv', p) || (saved && m.invest[p]); // meses antigos já estão no dinheiro guardado
    return `<span>${PAYER_NAME[p]}</span>${done ? `<b class="ok">✓ Depositou ${formatMoney(m.invest[p])}</b>` : '<b class="mute">Ainda não depositou</b>'}`;
  }).join('');
  return `<div class="card"><h3>Investimentos</h3><p class="mute sub">Total depositado</p><div class="total">${formatMoney(total)}</div>
    <p class="mute sub">Em ${monthLabel(m.id)}</p><div class="sum">${rows}</div></div>`;
}

/* ───────────── Início ───────────── */
function viewHome(animate: boolean): string {
  const pts = monthPoints(store.listMonths());
  const cur = currentMonthId();
  const hm = pts.find((p) => p.id === homeId)?.id ?? pts.find((p) => p.id === cur)?.id ?? pts[pts.length - 1]?.id ?? cur;
  shownHome = hm;
  const m = store.getMonth(hm), s = summarize(m);
  const idx = pts.findIndex((p) => p.id === hm);
  const prev = idx > 0 ? pts[idx - 1] : undefined, now = idx >= 0 ? pts[idx] : undefined;

  let hero: string;
  if (!now) {
    hero = `<div class="hero"><div class="lbl">Bem-vindos 👋</div><div class="big" style="font-size:26px">Nenhum gasto lançado ainda</div><div class="sub">Toque no + para lançar o primeiro.</div></div>`;
  } else {
    const paid = s.paidRaphael + s.paidWenya || 1;
    const bar = `<div class="seg"><i class="r" style="width:${(s.paidRaphael / paid) * 100}%"></i><i class="w" style="width:${(s.paidWenya / paid) * 100}%"></i></div>
      <div class="who2"><span>Raphael pagou ${formatMoney(s.paidRaphael)}</span><span>Wenya pagou ${formatMoney(s.paidWenya)}</span></div>`;
    if (s.unassigned > 0) hero = `<div class="hero warn"><div class="lbl">⚠️ ${monthLabel(hm)}</div><div class="big" style="font-size:26px">Falta informar quem pagou</div><div class="sub">${formatMoney(s.unassigned)} sem pagador — o acerto só fica certo depois disso.</div>${bar}</div>`;
    else if (!s.debtor) hero = `<div class="hero"><div class="lbl">Acerto de ${monthLabel(hm)}</div><div class="big">Quites ✓</div><div class="sub">Ninguém deve nada este mês.</div>${bar}</div>`;
    else if (settledBy(m, 'conta', s.debtor)) hero = `<div class="hero"><div class="lbl">Acerto de ${monthLabel(hm)}</div><div class="big">Pago ✓</div><div class="sub">${PAYER_NAME[s.debtor]} pagou ${formatMoney(s.owed)} a ${other(s.debtor)}.</div>${bar}</div>`;
    else hero = `<div class="hero"><div class="lbl">Acerto de ${monthLabel(hm)}</div><div class="big" data-count="${s.owed}">${formatMoney(s.owed)}</div><div class="sub">${PAYER_NAME[s.debtor]} deve a ${s.debtor === 'wenya' ? 'Raphael' : 'Wenya'} · total do mês ${formatMoney(s.total)}</div>${bar}</div>`;
  }

  const upTo = pts.slice(0, idx + 1); // tudo até o mês escolhido
  const vs = prev ? `vs ${monthLabel(prev.id).split(' ')[0]}` : '';
  const last6 = upTo.slice(-6), avg = last6.length ? Math.round(last6.reduce((a, p) => a + p.total, 0) / last6.length) : 0;
  const tiles = now ? `<div class="tiles">
      <div class="tile"><div class="t">Total do mês</div><div class="v">${formatMoney(now.total)}</div>${delta(prev?.total, now.total, vs)}</div>
      <div class="tile"><div class="t">Não planejados</div><div class="v">${formatMoney(now.extras)}</div>${delta(prev?.extras, now.extras, vs)}</div></div>
      <p class="mute" style="margin:-4px 2px 12px">Média dos últimos ${last6.length} meses: <b>${formatMoney(avg)}</b></p>` : '';

  const win = upTo.slice(-12);
  // no mês mais recente, o gráfico vai até o mês de hoje, mesmo que ele ainda esteja vazio
  const end = hm === pts[pts.length - 1]?.id && cur > hm ? cur : hm;
  const months = last12(end).map((id) => {
    const p = pts.find((x) => x.id === id), card = p ? p.cats.cartao + p.cats.personalite : 0;
    return { id, fixed: (p?.fixed ?? 0) - card, card, extras: p?.extras ?? 0, total: p?.total ?? 0 };
  });
  const parts = [{ name: 'Contas fixas', color: '--s1' }, { name: 'Cartão', color: '--c1' }, { name: 'Não planejados', color: '--c8' }];
  const c1 = win.length ? `<div class="card chart"><h3>Quanto gastamos por mês</h3><p class="mute sub">Contas fixas, cartão e gastos não planejados</p>
      ${stackedColumns(months.map((p) => ({ short: shortLabel(p.id), long: cap(monthLabel(p.id)), values: [p.fixed, p.card, p.extras] })), parts, animate)}
      <div class="legend">${parts.map((s) => `<span><i style="background:var(${s.color})"></i>${s.name}</span>`).join('')}</div>
      ${tableView('Gasto mensal em R$', ['Mês', 'Fixas', 'Cartão', 'Não planej.', 'Total'], months.map((p) => [`${shortLabel(p.id)}/${p.id.slice(2, 4)}`, ...[p.fixed, p.card, p.extras, p.total].map((v) => formatMoney(v).replace(/R\$\s*/, ''))]))}</div>` : '';

  const withData = CATEGORIES.filter((c) => pts.some((p) => p.cats[c.key] > 0));
  if (catKey !== 'all' && !withData.some((c) => c.key === catKey)) catKey = 'all';
  let c2 = '';
  const chips = `<div class="card chart"><h3>Evolução de cada conta</h3>
      <div class="chips" style="margin-top:8px"><button class="chip ${catKey === 'all' ? 'on' : ''}" data-chip="all">📊 Todas</button>${withData.map((c) => `<button class="chip ${c.key === catKey ? 'on' : ''}" data-chip="${c.key}">${EMOJI[c.key]} ${c.label}</button>`).join('')}</div>`;
  if (catKey === 'all' && withData.length) {
    // A cor é da conta (posição na lista fixa), não de quantas contas têm valor.
    const color = (key: CategoryKey) => `--c${CATEGORIES.findIndex((c) => c.key === key) + 1}`;
    const on = withData.filter((c) => !hidden.has(c.key));
    c2 = `${chips}
      <p class="mute sub">Toque num mês para ver os valores. Toque num nome abaixo para mostrar ou esconder a conta.</p>
      ${on.length ? multiLineChart(win.map((p) => ({ short: shortLabel(p.id), long: cap(monthLabel(p.id)) })), on.map((c) => ({ name: c.label, color: color(c.key), values: win.map((p) => p.cats[c.key]) })), animate) : '<p class="mute">Nenhuma conta selecionada.</p>'}
      <div class="legend filter">${withData.map((c) => `<button class="named" data-line="${c.key}" aria-pressed="${!hidden.has(c.key)}" style="--c:var(${color(c.key)})"><i></i>${c.label}</button>`).join('')}
        <button data-line="${on.length ? 'none' : 'all'}">${on.length ? 'Desmarcar todas' : 'Marcar todas'}</button>${on.length && on.length < withData.length ? '<button data-line="all">Marcar todas</button>' : ''}</div>
      ${on.length ? tableView('Contas selecionadas', ['Mês', ...on.map((c) => c.label)], win.map((p) => [monthLabel(p.id), ...on.map((c) => formatMoney(p.cats[c.key]))])) : ''}</div>`;
  } else if (catKey !== 'all') {
    const cat = CATEGORIES.find((c) => c.key === catKey)!;
    const key = catKey;
    const series = win.filter((p) => p.cats[key] > 0);
    const first = series[0], lastP = series[series.length - 1];
    const chg = first && lastP && first !== lastP ? pctChange(first.cats[key], lastP.cats[key]) : null;
    const txt = chg === null ? '' : `De ${formatMoney(first.cats[key])} (${shortLabel(first.id)}) para ${formatMoney(lastP.cats[key])} (${shortLabel(lastP.id)}): <b class="${chg > 0 ? 'delta up' : 'delta down'}">${chg > 0 ? '▲' : '▼'} ${pct0(chg)}</b>`;
    c2 = `${chips}
      <p class="mute sub">${txt || `${cat.label} por mês`}</p>
      ${lineChart(series.map((p) => ({ short: shortLabel(p.id), long: cap(monthLabel(p.id)), v: p.cats[key] })), '--s1', animate, cat.label)}
      ${tableView(cat.label, ['Mês', 'Valor'], series.map((p) => [monthLabel(p.id), formatMoney(p.cats[key])]))}</div>`;
  }

  const ch = topChanges(upTo);
  const shown = [...ch.filter((c) => c.pct > 0).slice(0, 3), ...ch.filter((c) => c.pct < 0).slice(-1)];
  const c3 = shown.length ? `<div class="card"><h3 style="margin:0 0 4px;font-size:16px">O que mudou desde ${prev ? monthLabel(prev.id).split(' ')[0] : 'o mês anterior'}</h3>
      ${shown.map((c) => `<div class="chg"><span class="ic">${EMOJI[c.key]}</span><span class="tx"><b>${c.label}</b><span class="mute">${formatMoney(c.prev)} → ${formatMoney(c.cur)}</span></span>
        <span class="delta ${c.pct > 0 ? 'up' : 'down'}">${c.pct > 0 ? '▲' : '▼'} ${pct0(c.pct)}</span></div>`).join('')}</div>` : '';

  const arrow = (dir: 'prev' | 'next', to: string | undefined, icon: string, label: string) => `<button data-home="${to ?? ''}" data-dir="${dir}" aria-label="${label}" ${to ? '' : 'disabled'}>${icon}</button>`;
  const hello = `<div class="hello"><b>Finanças RW$</b></div><div class="nav">${arrow('prev', prev?.id, '‹', 'Mês anterior')}<strong>${cap(monthLabel(hm))}</strong>${arrow('next', idx >= 0 ? pts[idx + 1]?.id : undefined, '›', 'Próximo mês')}</div>`;
  return hello + hero + pendingCard() + tiles + (now ? whereBars(m, s.total, animate) : '') + c3 + investCard(m) + c1 + c2 + `<p class="mute" style="text-align:center">${store.listMonths().length} meses carregados · versão ${__BUILD__}</p>`;
}

/* ───────────── Mês ───────────── */
function settleBox(m: Month) {
  const s = summarize(m);
  if (!s.total) return `<div class="settle empty">Nenhum gasto lançado ainda<small>Toque no + para lançar o primeiro.</small></div>`;
  if (s.unassigned > 0) return `<div class="settle warn">Falta informar quem pagou<small>${formatMoney(s.unassigned)} sem pagador. O acerto só fica correto depois disso.</small></div>`;
  if (!s.debtor) return `<div class="settle">Quites ✓<small>Total do mês: ${formatMoney(s.total)}</small></div>`;
  const to = other(s.debtor);
  const paid = settledBy(m, 'conta', s.debtor);
  if (paid) return `<div class="settle">Quitado ✓<small>${PAYER_NAME[s.debtor]} pagou ${formatMoney(s.owed)} a ${to} em ${day(paid.paidAt)}.</small>${unpayBtn('conta', s.debtor, m.id)}</div>`;
  return `<div class="settle">${PAYER_NAME[s.debtor]} deve ${formatMoney(s.owed)} a ${to}<small>Total ${formatMoney(s.total)} · Raphael ${pct(m.proportion)} / Wenya ${pct(1 - m.proportion)}</small>${payBtn('conta', s.debtor, m.id)}</div>`;
}

function viewMes(): string {
  const m = store.getMonth(monthId), s = summarize(m);
  const cats = CATEGORIES.map((c) => {
    const e = m.categories[c.key];
    return `<div class="row" data-cat="${c.key}"><label><span class="em">${EMOJI[c.key]}</span>${c.label}</label>
      ${amountBox(`placeholder="0,00" data-f="amount" value="${toInput(e.amount)}"`)}
      ${who(e.payer)}<div class="note"><input type="text" placeholder="Comentário (opcional)" data-f="note" value="${esc(e.note)}"></div></div>`;
  }).join('');
  const extras = m.extras.map((x) => `<div class="row" data-ex="${x.id}">
      <div class="note" style="grid-column:1"><input type="text" placeholder="O que foi? (ex.: farmácia)" data-f="note" value="${esc(x.note)}"></div>
      ${amountBox(`placeholder="0,00" data-f="amount" value="${toInput(x.amount)}"`)}
      ${who(x.payer)}<div style="grid-column:1/-1;text-align:right"><button class="x" data-del>Remover</button></div></div>`).join('');
  const ex = (p: Payer) => m.extras.filter((x) => x.payer === p).reduce((a, x) => a + x.amount, 0);
  const before = store.getMonth(shiftMonth(monthId, -1));
  const n = monthId >= currentMonthId() ? copyFixed(before, structuredClone(m)) : 0;
  const copy = n ? `<button class="btn sec copy" data-copy>Copiar contas fixas de ${monthLabel(before.id).split(' ')[0]} (${n})</button>` : '';
  return `<div class="nav"><button data-prev aria-label="Mês anterior">‹</button><strong>${cap(monthLabel(monthId))}</strong><button data-next aria-label="Próximo mês">›</button></div>
    ${settleBox(m)}
    <h2>Contas fixas</h2>${copy}<div class="card">${cats}</div>
    <h2>Gastos não planejados</h2>
    <div class="card">${extras || '<div class="mute">Nenhum lançamento neste mês.</div>'}
      <button class="btn sec add" data-add>+ Adicionar gasto</button>
      <p class="mute">Raphael lançou ${formatMoney(ex('raphael'))} · Wenya lançou ${formatMoney(ex('wenya'))}</p></div>
    <h2>Resumo</h2>
    <div class="card sum"><span>Parte do Raphael</span><b>${formatMoney(s.shareRaphael)}</b><span>Parte da Wenya</span><b>${formatMoney(s.shareWenya)}</b>
      <span>Raphael pagou</span><b>${formatMoney(s.paidRaphael)}</b><span>Wenya pagou</span><b>${formatMoney(s.paidWenya)}</b></div>
    <details class="card"><summary>Proporção deste mês</summary>
      <div class="field"><span>% do Raphael</span><input class="amt" type="text" inputmode="decimal" data-prop value="${(m.proportion * 100).toFixed(2).replace('.', ',')}"></div>
      <p class="mute">Copiada do mês anterior. Alterar aqui muda este mês e os meses novos que vierem depois.</p></details>
    ${investSection(m)}
    ${m.payments.length ? `<details class="card"><summary>Histórico de pagamentos deste mês</summary>${[...m.payments].reverse().map((p) => payRow(m.id, p, m)).join('')}</details>` : ''}
    ${hasContent(m) ? '<button class="btn sec danger" data-clear>Limpar mês inteiro</button>' : ''}`;
}

/* ───────────── Planejamento / Histórico / Exportar ───────────── */
function viewPlan(): string {
  const st = store.getSettings();
  const p = proportionFromSettings(st);
  const b = budgetSplit(st, p);
  const f = (label: string, key: string, val: string) => `<div class="field"><span>${label}</span><input class="amt" type="text" inputmode="decimal" data-set="${key}" value="${val}"></div>`;
  const names = { investments: 'Investimentos', house: 'Custos da casa', comfort: 'Conforto' } as const;
  return `<h1>Planejamento</h1>
    <div class="card">${f('Salário bruto Raphael', 'grossRaphael', toInput(st.grossRaphael))}${f('Salário bruto Wenya', 'grossWenya', toInput(st.grossWenya))}
    ${f('Fator líquido Raphael (%)', 'nfR', String(st.netFactorRaphael * 100).replace('.', ','))}${f('Fator líquido Wenya (%)', 'nfW', String(st.netFactorWenya * 100).replace('.', ','))}
    <div class="sum"><span>Salário líquido Raphael</span><b>${formatMoney(Math.round(st.grossRaphael * st.netFactorRaphael))}</b><span>Salário líquido Wenya</span><b>${formatMoney(Math.round(st.grossWenya * st.netFactorWenya))}</b></div>
    </div>
    <div class="settle">Proporção: Raphael ${pct(p)} · Wenya ${pct(1 - p)}<small>Líquido mensal do casal ${formatMoney(b.net)}</small></div>
    <h2>Divisão do orçamento</h2><div class="card">
    ${b.lines.map((l) => `${f(`${names[l.key]} (%)`, 'sp-' + l.key, String(+(st.split[l.key] * 100).toFixed(2)).replace('.', ','))}
      <div class="sum split"><span class="mute">Valor do mês</span><b>${formatMoney(l.total)}</b><span class="mute">Raphael / Wenya</span><span class="mute" style="text-align:right">${formatMoney(l.raphael)} / ${formatMoney(l.wenya)}</span></div>`).join('')}
    ${splitWarn(st.split)}</div>
    <h2>Dinheiro guardado (investimentos)</h2><div class="card">${f('Valor já guardado', 'savedAmount', toInput(st.savedAmount))}
    <div class="field"><span>Guardado até</span><div class="when"><select data-saved="m" aria-label="Mês"><option value="">mês</option>${SHORT.map((n, i) => { const v = String(i + 1).padStart(2, '0'); return `<option value="${v}" ${st.savedMonth.slice(5) === v ? 'selected' : ''}>${n}</option>`; }).join('')}</select>
    <select data-saved="y" aria-label="Ano">${Array.from({ length: new Date().getFullYear() + 5 - 2025 }, (_, i) => 2025 + i).map((y) => `<option ${(st.savedMonth.slice(0, 4) || currentMonthId().slice(0, 4)) === String(y) ? 'selected' : ''}>${y}</option>`).join('')}</select></div></div>
    <p class="mute">O site soma os investimentos a partir do mês seguinte.</p></div>
    <h2>Reserva de emergência</h2><div class="card">${f('Total da reserva', 'reserve', toInput(st.reserve))}
    <div class="sum"><span>Parte do Raphael</span><b>${formatMoney(b.reserve.raphael)}</b><span>Parte da Wenya</span><b>${formatMoney(b.reserve.wenya)}</b></div></div>`;
}

function splitWarn(split: Record<string, number>): string {
  const left = Math.round((1 - Object.values(split).reduce((a, v) => a + v, 0)) * 10000) / 100;
  if (!left) return `<p class="mute">Soma: 100% ✓</p>`;
  return `<p class="warnline" role="alert">⚠️ ${left > 0 ? 'Faltam' : 'Passou'} ${String(Math.abs(left)).replace('.', ',')}% para dar 100%.</p>`;
}

function viewHist(): string {
  const ms = store.listMonths().filter((m) => summarize(m).total > 0);
  const pays = store.listMonths().flatMap((m) => m.payments.map((p) => ({ m, p }))).sort((a, b) => b.p.paidAt - a.p.paidAt);
  const history = pays.length ? `<h2>Pagamentos</h2><div class="card">${pays.map(({ m, p }) => payRow(m.id, p, m)).join('')}</div>` : '';
  if (!ms.length) return `<h1>Histórico</h1><p class="mute">Nenhum mês registrado ainda.</p>${history}`;
  return `<h1>Histórico</h1>` + ms.map((m) => {
    const s = summarize(m);
    const t = !s.debtor ? 'Quites' : settledBy(m, 'conta', s.debtor) ? 'Pago ✓' : `${PAYER_NAME[s.debtor]} deve ${formatMoney(s.owed)}`;
    return `<button class="hist" data-go="${m.id}"><span>${cap(monthLabel(m.id))}</span><span style="text-align:right"><b>${formatMoney(s.total)}</b><br><span class="mute">${t}</span></span></button>`;
  }).join('') + history;
}

let persisted: boolean | null = null; // o aparelho aceitou não apagar os dados?
void navigator.storage?.persisted?.().then((v) => { persisted = v; });

function safetyCard(): string {
  const swOk = 'serviceWorker' in navigator;
  return `<h2>Segurança dos dados</h2><div class="card">
    <p>Última vez que o servidor confirmou tudo: <b>${clock(store.lastSync())}</b></p>
    <p class="mute">Proteção contra o aparelho apagar dados: ${persisted ? 'ativa ✓' : 'não garantida pelo aparelho. Abra o app todo dia ou exporte para Excel de vez em quando.'}</p>
    ${swOk ? '' : '<p class="mute"><b>Este navegador não guarda o app para abrir sem internet.</b> No iPhone, abra o endereço no Safari e use Compartilhar → Adicionar à Tela de Início.</p>'}</div>`;
}

function viewExp(): string {
  return `<h1>Exportar e compartilhar</h1>
    <div class="card"><p>Gera um arquivo Excel no mesmo formato da planilha de vocês (planejamento e acompanhamento mensal), com uma aba de pagamentos no final.</p><button class="btn sec" data-export>Exportar para Excel</button></div>
    <h2>Compartilhar com a Wenya</h2>
    <div class="card"><p class="mute">Abra o endereço do site no celular dela e cole o código secreto de vocês (só na primeira vez). Os dados são os mesmos e aparecem na hora.</p>
    <input type="text" readonly value="${location.origin}${location.pathname}" style="font-size:13px" data-select></div>
    ${safetyCard()}`;
}

/* ───────────── Render ───────────── */
// ícones de linha em degradê dourado; a cor quando não selecionado está no style.css
const ico = (id: string, d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><linearGradient id="au-${id}" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fbeebc"/><stop offset=".45" stop-color="#d4ad5a"/><stop offset="1" stop-color="#96702a"/></linearGradient><path d="${d}" fill="none" stroke="url(#au-${id})" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const TABS: Array<[Tab, string, string]> = [['home', ico('home', 'M3 11.3 12 4l9 7.3M5.6 9.8V20h12.8V9.8M10 20v-5.5h4V20'), 'Início'], ['mes', ico('mes', 'M6 5h12a2.5 2.5 0 0 1 2.5 2.5v10A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5v-10A2.5 2.5 0 0 1 6 5zM3.5 9.8h17M8 3v4M16 3v4M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 16.8h.01M12 16.8h.01'), 'Mês'], ['plan', '<img src="./coin.png" alt="">', 'Plano'], ['hist', ico('hist', 'M4 4.5h4v15H4zM9.5 4.5h4v15h-4zM4 8h4M9.5 16h4M15.2 5.6l3.6-.9 3 13.9-3.6.9z'), 'Histórico'], ['exp', ico('exp', 'M12 14.5V3.5M7.8 7.7 12 3.5l4.2 4.2M7.5 11H5v9.5h14V11h-2.5'), 'Exportar']];

function render() {
  const animate = animNext && !reduced; animNext = false;
  const err = store.error ? `<div class="settle warn" style="margin:12px">${esc(store.error)}<small>Confira a internet e tente de novo.</small><button class="pay" data-reload>Tentar de novo</button><button class="pay" data-forget>Digitar o código de novo</button></div>` : '';
  const wait = slow || !navigator.onLine ? 'Sem internet ou conexão lenta. Este aparelho ainda não guardou os dados: conecte à internet uma vez e depois ele abre sem internet.' : 'Conectando ao banco. Precisa de internet.';
  const v = !store.loaded
    ? store.error ? '' : `<div class="card"><b>Carregando seus dados…</b><p class="mute">${wait}</p></div>`
    : { home: () => viewHome(animate), mes: viewMes, plan: viewPlan, hist: viewHist, exp: viewExp }[tab]();
  const move = animate && slide ? 'from-' + slide : animate ? 'anim' : '';
  slide = null;
  app.innerHTML = `${err}<main class="${move}">${v}</main>
    ${store.loaded && (tab === 'home' || tab === 'mes') ? '<button class="fab" data-add aria-label="Novo gasto">+</button>' : ''}
    <nav class="tabs">${TABS.map(([k, i, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('')}</nav>`;
  if (animate) app.querySelectorAll<HTMLElement>('[data-count]').forEach(countUp);
}

function countUp(el: HTMLElement) {
  const target = Number(el.dataset.count), t0 = performance.now(), dur = 800;
  const step = (t: number) => {
    const k = Math.max(0, Math.min((t - t0) / dur, 1)), e = 1 - (1 - k) ** 3;
    el.textContent = formatMoney(Math.round(target * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ───────────── Novo gasto (bottom sheet) ───────────── */
let draft: { payer: Payer | null } = { payer: null };
function openSheet() {
  draft = { payer: null };
  const target = tab === 'mes' ? monthId : shownHome;
  sheetRoot.innerHTML = `<div class="scrim" data-close></div><div class="sheet" role="dialog" aria-label="Novo gasto" data-month="${target}">
    <h3>Novo gasto não planejado <span class="mute" style="font-weight:400">· ${cap(monthLabel(target))}</span></h3>
    <div class="g">${amountBox('id="sh-amt" placeholder="Valor (ex.: 45,90)"')}
      <input id="sh-note" type="text" placeholder="O que foi? (ex.: farmácia)">
      <div class="who" id="sh-who"><button data-sp="raphael">Raphael</button><button data-sp="wenya">Wenya</button></div>
      <div class="mute" id="sh-err" style="color:var(--bad);min-height:18px"></div></div>
    <button class="btn" data-save>Salvar gasto</button></div>`;
  (document.getElementById('sh-amt') as HTMLInputElement).focus();
}
let answer: ((ok: boolean) => void) | null = null;
/** Pergunta de confirmação dentro da própria página. */
function ask(question: string, ok: string): Promise<boolean> {
  sheetRoot.innerHTML = `<div class="scrim" data-close></div><div class="sheet" role="alertdialog" aria-label="Confirmar"><h3>${esc(question)}</h3>
    <button class="btn" data-ok>${ok}</button><button class="btn sec cancel" data-close>Cancelar</button></div>`;
  return new Promise((r) => (answer = r));
}
function closeSheet(ok = false) {
  answer?.(ok); answer = null;
  if (reduced) { sheetRoot.innerHTML = ''; return; }
  const old = [...sheetRoot.children];
  old.forEach((n) => n.classList.add('closing'));
  setTimeout(() => old.forEach((n) => n.remove()), 200);
}
function toast(msg: string, ms = 2200) {
  const t = Object.assign(document.createElement('div'), { className: ms > 3000 ? 'toast long' : 'toast', textContent: msg });
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}
sheetRoot.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('button,[data-close]') as HTMLElement | null;
  if (!el) return;
  if ('close' in el.dataset) return closeSheet();
  if ('ok' in el.dataset) return closeSheet(true);
  if (el.dataset.sp) {
    draft.payer = el.dataset.sp as Payer;
    sheetRoot.querySelectorAll<HTMLElement>('[data-sp]').forEach((b) => b.className = b.dataset.sp === draft.payer ? 'on ' + draft.payer : '');
    return;
  }
  if ('save' in el.dataset) {
    const amount = parseMoney((document.getElementById('sh-amt') as HTMLInputElement).value);
    const err = document.getElementById('sh-err')!;
    if (!amount || amount <= 0) { err.textContent = 'Informe o valor (ex.: 45,90).'; return; }
    if (!draft.payer) { err.textContent = 'Escolha quem pagou.'; return; }
    const id = (sheetRoot.querySelector('.sheet') as HTMLElement).dataset.month!;
    const m = store.getMonth(id);
    m.extras.push({ id: crypto.randomUUID(), amount, payer: draft.payer, note: (document.getElementById('sh-note') as HTMLInputElement).value.trim(), createdAt: Date.now() });
    store.saveMonth(m);
    closeSheet(); toast('Gasto lançado ✓'); render();
  }
});

const invalid = (msg = 'Valor inválido. Exemplo: 1.234,56') => toast(msg);
function gone() { toast('Esse gasto foi removido no outro celular.'); render(); }

/* ───────────── Limpar mês ───────────── */
async function clearWholeMonth(id: string) {
  const name = monthLabel(id);
  if (!(await ask(`Limpar tudo de ${name}? Apaga contas, gastos, comentários e investimentos deste mês.`, 'Continuar'))) return;
  if (!(await ask(`Tem certeza? Os valores de ${name} não voltam. Os pagamentos marcados neste mês também são apagados do histórico.`, 'Sim, limpar tudo'))) return;
  const m = store.getMonth(id); // relê: o outro celular pode ter mudado algo
  clearMonth(m);
  m.proportion = inheritedProportion(store.listMonths(), id, m.proportion); // mês limpo = mês novo
  store.saveMonth(m); toast('Mês limpo'); render();
}

/* ───────────── Pagar e estornar ───────────── */
async function registerPayment(key: string, undo: boolean) {
  const [kind, person, id] = key.split('|') as [PayKind, Payer, string];
  const value = (m: Month) => due(m, kind, person);
  const amount = value(store.getMonth(id));
  const what = `${formatMoney(amount)} de ${PAYER_NAME[person]} (${ORIGIN[kind].toLowerCase()}, ${monthLabel(id)})`;
  if (!(await ask(undo ? `Estornar ${what}? Volta a ficar pendente e o registro continua no histórico.` : `Marcar ${what} como pago?`, undo ? 'Estornar' : 'Marcar como pago'))) return;
  const m = store.getMonth(id); // relê: o outro celular pode ter mudado algo
  if (value(m) !== amount) { toast('O valor mudou. Confira de novo.'); return render(); }
  const now = Date.now();
  if (undo) m.payments = m.payments.map((p) => (p.kind === kind && p.person === person && !p.removedAt && p.amount === amount ? { ...p, removedAt: now } : p));
  else if (!settledBy(m, kind, person)) m.payments.push({ id: crypto.randomUUID(), kind, person, amount, paidAt: now });
  store.saveMonth(m); toast(undo ? 'Estornado' : 'Pagamento registrado ✓'); render();
}

/* ───────────── Dica dos gráficos ───────────── */
function showTip(pt: Element, x: number, y: number) {
  let d: { t: string; r: Array<[string, string, string]> };
  try { d = JSON.parse((pt as HTMLElement).dataset.tip!); } catch { return; }
  tipEl.replaceChildren();
  tipEl.append(Object.assign(document.createElement('div'), { className: 'tt', textContent: d.t }));
  for (const [name, val, color] of d.r) {
    const row = Object.assign(document.createElement('div'), { className: 'rw' });
    const left = document.createElement('span');
    if (color) { const k = document.createElement('i'); k.className = 'k'; k.style.background = `var(${color})`; left.append(k); }
    left.append(document.createTextNode(name));
    row.append(left, Object.assign(document.createElement('b'), { textContent: val }));
    tipEl.append(row);
  }
  tipEl.classList.add('on');
  const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.left = Math.max(8, Math.min(x - w / 2, innerWidth - w - 8)) + 'px';
  tipEl.style.top = Math.max(8, y - h - 16) + 'px';
  document.querySelectorAll('.pt.on').forEach((n) => n.classList.remove('on'));
  pt.classList.add('on');
}
const hideTip = () => { tipEl.classList.remove('on'); document.querySelectorAll('.pt.on').forEach((n) => n.classList.remove('on')); };
document.addEventListener('pointerover', (e) => { const pt = (e.target as Element).closest?.('.pt'); if (pt && e.pointerType === 'mouse') showTip(pt, e.clientX, e.clientY); });
document.addEventListener('pointermove', (e) => { const pt = (e.target as Element).closest?.('.pt'); if (pt && e.pointerType === 'mouse') showTip(pt, e.clientX, e.clientY); });
document.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse' && (e.target as Element).closest?.('.pt')) hideTip(); });
document.addEventListener('pointerdown', (e) => {
  const pt = (e.target as Element).closest?.('.pt');
  if (pt && e.pointerType !== 'mouse') showTip(pt, e.clientX, e.clientY); else if (!pt) hideTip();
});
document.addEventListener('focusin', (e) => { const pt = (e.target as Element).closest?.('.pt'); if (pt) { const r = pt.getBoundingClientRect(); showTip(pt, r.left + r.width / 2, r.top + 40); } });

/* ───────────── Eventos ───────────── */
// Com um campo aberto, o 1º toque num botão salvava e redesenhava a tela, e o toque se perdia.
app.addEventListener('pointerdown', (e) => { if ((e.target as Element).closest('button')) e.preventDefault(); });
app.addEventListener('click', async (e) => {
  const el = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!el) return;
  const d = el.dataset;
  if ('plus' in d) return;
  if ('reload' in d) return location.reload();
  if ('forget' in d) { forgetCode(); return location.reload(); }
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur(); // salva antes de agir
  if (d.home) { homeId = d.home; slide = d.dir as 'prev' | 'next'; animNext = true; hideTip(); return render(); }
  if ('copy' in d) {
    const m = store.getMonth(monthId);
    if (copyFixed(store.getMonth(shiftMonth(monthId, -1)), m)) { store.saveMonth(m); toast('Contas copiadas ✓'); }
    return render();
  }
  if ('clear' in d) return clearWholeMonth(monthId);
  if (d.pay) return registerPayment(d.pay, false);
  if (d.unpay) return registerPayment(d.unpay, true);
  if ('copyinv' in d) {
    const from = store.getMonth(shiftMonth(monthId, -1)), m = store.getMonth(monthId);
    if (!from.invest.raphael && !from.invest.wenya) return toast(`Não há investimento em ${monthLabel(from.id)}.`);
    if (!copyInvest(from, m)) return toast('Os campos já estão preenchidos.');
    store.saveMonth(m); toast('Investimentos copiados ✓'); return render();
  }
  if (d.tab) { tab = d.tab as Tab; animNext = true; hideTip(); window.scrollTo(0, 0); return render(); }
  if (d.go) { monthId = d.go; tab = 'mes'; animNext = true; return render(); }
  if (d.line) {
    if (d.line === 'all') hidden.clear();
    else if (d.line === 'none') CATEGORIES.forEach((c) => hidden.add(c.key));
    else if (!hidden.delete(d.line as CategoryKey)) hidden.add(d.line as CategoryKey);
    hideTip(); return render();
  }
  if (d.chip) { catKey = d.chip as CategoryKey | 'all'; animNext = true; return render(); }
  if ('add' in d) return openSheet();
  if ('export' in d) { exportXlsx(store.listMonths(), store.getSettings()).catch((err) => alert('Erro ao exportar: ' + err.message)); return; }
  if ('prev' in d) { monthId = shiftMonth(monthId, -1); slide = 'prev'; animNext = true; return render(); }
  if ('next' in d) { monthId = shiftMonth(monthId, 1); slide = 'next'; animNext = true; return render(); }
  const row = el.closest('[data-cat],[data-ex]') as HTMLElement | null;
  if (!row) return;
  const m = store.getMonth(monthId);
  if ('del' in d) {
    const item = m.extras.find((x) => x.id === row.dataset.ex);
    const id = monthId;
    if (!item || !(await ask(`Remover o gasto de ${formatMoney(item.amount)}${item.note ? ` (${item.note})` : ''}?`, 'Remover'))) return;
    app.querySelector(`[data-ex="${item.id}"]`)?.classList.add('leaving');
    setTimeout(() => {
      const fresh = store.getMonth(id); // relê: o outro celular pode ter mudado algo
      fresh.extras = fresh.extras.filter((x) => x.id !== item.id);
      store.saveMonth(fresh); render();
    }, reduced ? 0 : 200);
    return;
  }
  if (d.payer) {
    const target = row.dataset.cat ? m.categories[row.dataset.cat as CategoryKey] : m.extras.find((x) => x.id === row.dataset.ex);
    if (!target) return gone();
    target.payer = target.payer === d.payer ? null : (d.payer as Payer);
    store.saveMonth(m); render();
  }
});

// "+": segura o foco (senão o campo salva e a tela redesenha) e acrescenta o sinal.
document.addEventListener('pointerdown', (e) => { if ((e.target as Element).closest?.('[data-plus]')) e.preventDefault(); });
document.addEventListener('click', (e) => {
  const b = (e.target as Element).closest?.('[data-plus]');
  if (!b) return;
  let input = b.parentElement!.querySelector('input')!;
  const row = b.closest<HTMLElement>('[data-cat],[data-ex]');
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && active !== input) active.blur(); // salva o outro campo e redesenha
  if (!input.isConnected && row) input = app.querySelector<HTMLInputElement>(`[${Object.keys(row.dataset).map((k) => `data-${k}="${row.dataset[k]}"`)[0]}] input.amt`)!;
  input.focus();
  if (input.value && !input.value.endsWith('+')) input.value += '+';
  input.setSelectionRange(input.value.length, input.value.length);
});

app.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.saved) {
    const [mm, yy] = ['m', 'y'].map((k) => app.querySelector<HTMLSelectElement>(`[data-saved="${k}"]`)!.value);
    store.saveSettings({ ...store.getSettings(), savedMonth: mm ? `${yy}-${mm}` : '' });
    return render();
  }
  if (el.dataset.invest) {
    const c = el.value.trim() === '' ? 0 : parseMoney(el.value);
    if (c === null) invalid();
    else { const m = store.getMonth(monthId); m.invest[el.dataset.invest as Payer] = c; store.saveMonth(m); }
    return render();
  }
  if (el.dataset.prop !== undefined) {
    const v = parseMoney(el.value);
    if (v === null || v > 10000) invalid('Use um número de 0 a 100.');
    else { const m = store.getMonth(monthId); m.proportion = v / 10000; store.saveMonth(m); }
    return render();
  }
  if (el.dataset.set) {
    const st = { ...store.getSettings() };
    st.split = { ...st.split };
    const k = el.dataset.set, money = k === 'savedAmount' && !el.value.trim() ? 0 : parseMoney(el.value);
    const percent = k.startsWith('sp-') || k === 'nfR' || k === 'nfW';
    if (money === null || (percent && money > 10000)) invalid(percent ? 'Use um número de 0 a 100.' : undefined);
    else {
      if (k.startsWith('sp-')) st.split[k.slice(3) as keyof typeof st.split] = money / 10000;
      else if (k === 'grossRaphael') st.grossRaphael = money;
      else if (k === 'grossWenya') st.grossWenya = money;
      else if (k === 'reserve') st.reserve = money;
      else if (k === 'savedAmount') st.savedAmount = money;
      else if (k === 'nfR') st.netFactorRaphael = money / 10000;
      else if (k === 'nfW') st.netFactorWenya = money / 10000;
      store.saveSettings(st);
    }
    return render();
  }
  const row = el.closest('[data-cat],[data-ex]') as HTMLElement | null;
  if (!row || !el.dataset.f) return;
  const m = store.getMonth(monthId);
  const target = row.dataset.cat ? m.categories[row.dataset.cat as CategoryKey] : m.extras.find((x) => x.id === row.dataset.ex);
  if (!target) return gone();
  if (el.dataset.f === 'note') target.note = el.value;
  else { const c = el.value.trim() === '' ? 0 : parseMoney(el.value); if (c !== null) target.amount = c; else invalid(); }
  store.saveMonth(m); render();
});

// Campo de só leitura do link: um toque seleciona tudo.
app.addEventListener('click', (e) => { const i = e.target as HTMLInputElement; if (i.matches('[data-select]')) i.select(); });

// App aberto na virada do mês: a aba Mês acompanha quando ele volta para a tela.
let lastNow = currentMonthId();
document.addEventListener('visibilitychange', () => {
  const now = currentMonthId();
  if (document.hidden || now === lastNow) return;
  if (monthId === lastNow) monthId = now;
  lastNow = now; render();
});

store.subscribe(() => { if (!document.activeElement?.matches('input') && !sheetRoot.firstChild) render(); });
render();
