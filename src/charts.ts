import { formatMoney } from './core/money';

export interface Pt { short: string; long: string; v: number; v2?: number }

const W = 340, H = 190, L = 46, R = 14, T = 14, B = 26;
const IW = W - L - R, IH = H - T - B;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Eixo Y com 4 intervalos em números redondos (em reais). */
function niceTicks(maxCents: number) {
  const max = Math.max(maxCents / 100, 1);
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)) ?? raw;
  return { top: step * 4, ticks: [0, 1, 2, 3, 4].map((i) => i * step) };
}
/** Teto colado no maior valor visível, para contas pequenas não sumirem. */
export function tightTicks(maxCents: number) {
  const max = Math.max(maxCents / 100, 1);
  const raw = max / 12, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const top = Math.ceil(max / step - 1e-9) * step;
  return { top, ticks: [0, 1, 2, 3, 4, 5].map((i) => (i * top) / 5) };
}
const tick = (r: number) => (r >= 1000 ? `${(r / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mil` : String(Math.round(r)));

function frame(top: number, ticks: number[], pts: Pt[], xs: number[], every = pts.length > 8 ? 2 : 1) {
  const y = (r: number) => T + IH - (r / top) * IH;
  const grid = ticks.map((r) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(r)}" y2="${y(r)}"/><text class="ax" x="${L - 6}" y="${y(r) + 4}" text-anchor="end">${tick(r)}</text>`).join('');
  const labels = pts.map((p, i) => (i % every === (pts.length - 1) % every ? `<text class="ax" x="${xs[i]}" y="${H - 6}" text-anchor="middle">${esc(p.short)}</text>` : '')).join('');
  return { y, base: `${grid}<line class="axis" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/>${labels}` };
}

const tip = (title: string, rows: Array<[string, number, string?]>) =>
  esc(JSON.stringify({ t: title, r: rows.map(([n, v, c]) => [n, formatMoney(v), c ?? '']) }));

/** Linha de uma série, com área suave, ponto final e dica ao tocar. */
export function lineChart(pts: Pt[], series: string, animate: boolean, name: string): string {
  if (!pts.length) return '';
  const { top, ticks } = niceTicks(Math.max(...pts.map((p) => p.v)));
  const n = pts.length, slot = IW / n;
  const xs = pts.map((_, i) => (n === 1 ? L + IW / 2 : L + (i * IW) / (n - 1)));
  const { y, base } = frame(top, ticks, pts, xs);
  const ys = pts.map((p) => y(p.v / 100));
  const line = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join('');
  const area = `${line}L${xs[n - 1]} ${y(0)}L${xs[0]} ${y(0)}Z`;
  const hits = pts.map((p, i) => `<g class="pt" tabindex="0" data-tip="${tip(p.long, [[name, p.v, series]])}">
      <rect class="hit" x="${xs[i] - slot / 2}" y="${T}" width="${slot}" height="${IH}"/>
      <line class="cross" x1="${xs[i]}" x2="${xs[i]}" y1="${T}" y2="${y(0)}"/>
      <circle class="dot" cx="${xs[i]}" cy="${ys[i]}" r="4" fill="var(${series})"/></g>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de linha: ${esc(name)} por mês">${base}
    <path d="${area}" fill="var(${series})" opacity=".1"/>
    <path class="${animate ? 'draw' : ''}" pathLength="1" d="${line}" fill="none" stroke="var(${series})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle class="end" cx="${xs[n - 1]}" cy="${ys[n - 1]}" r="4" fill="var(${series})"/>
    <text class="endlabel" x="${Math.min(xs[n - 1], W - R - 2)}" y="${Math.max(ys[n - 1] - 10, 12)}" text-anchor="end">${formatMoney(pts[n - 1].v)}</text>
    ${hits}</svg>`;
}

/** Várias linhas no mesmo eixo; valor 0 = mês sem a conta. Um toque no mês lista todas. */
export function multiLineChart(months: Array<{ short: string; long: string }>, series: Array<{ name: string; color: string; values: number[] }>, animate: boolean): string {
  if (!months.length) return '';
  const { top, ticks } = tightTicks(Math.max(...series.flatMap((s) => s.values)));
  const n = months.length, slot = IW / n;
  const xs = months.map((_, i) => (n === 1 ? L + IW / 2 : L + (i * IW) / (n - 1)));
  const { y, base } = frame(top, ticks, months.map((m) => ({ ...m, v: 0 })), xs);
  const lines = series.map((s) => {
    const at = s.values.flatMap((v, i) => (v > 0 ? [[xs[i], y(v / 100)]] : []));
    const d = at.map(([x, py], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${py.toFixed(1)}`).join('');
    return `<path class="${animate ? 'draw' : ''}" pathLength="1" d="${d}" fill="none" stroke="var(${s.color})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` +
      at.map(([x, py]) => `<circle cx="${x}" cy="${py}" r="2.5" fill="var(${s.color})"/>`).join('');
  }).join('');
  const hits = months.map((m, i) => `<g class="pt" tabindex="0" data-tip="${tip(m.long, series.filter((s) => s.values[i] > 0).map((s) => [s.name, s.values[i], s.color]))}">
      <rect class="hit" x="${xs[i] - slot / 2}" y="${T}" width="${slot}" height="${IH}"/>
      <line class="cross" x1="${xs[i]}" x2="${xs[i]}" y1="${T}" y2="${y(0)}"/></g>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico de linhas: todas as contas por mês">${base}${lines}${hits}</svg>`;
}

function topRounded(x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, h, w / 2);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
}

/** Colunas empilhadas: a primeira série fica embaixo. */
export function stackedColumns(pts: Array<{ short: string; long: string; values: number[] }>, series: Array<{ name: string; color: string }>, animate: boolean): string {
  if (!pts.length) return '';
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
  const { top, ticks } = niceTicks(Math.max(...pts.map((p) => sum(p.values))));
  const n = pts.length, slot = IW / n, bw = Math.min(24, slot * 0.6);
  const xs = pts.map((_, i) => L + slot * i + slot / 2);
  const { y, base } = frame(top, ticks, pts.map((p) => ({ ...p, v: 0 })), xs, 1); // 12 meses: todos com nome
  const cols = pts.map((p, i) => {
    const x = xs[i] - bw / 2;
    const parts = p.values.map((v, k) => ({ h: (v / 100 / top) * IH, color: series[k].color })).filter((s) => s.h > 0);
    let edge = y(0);
    const segs = parts.map((s, k) => {
      const h = Math.max(s.h - (k && s.h > 2 ? 2 : 0), 1); // 2px de folga entre os pedaços
      edge -= s.h;
      return k === parts.length - 1 ? `<path d="${topRounded(x, edge, bw, h, 4)}" fill="var(${s.color})"/>` : `<rect x="${x}" y="${edge}" width="${bw}" height="${h}" fill="var(${s.color})"/>`;
    }).join('');
    const rows: Array<[string, number, string?]> = [...series.map((s, k): [string, number, string] => [s.name, p.values[k], s.color]), ['Total', sum(p.values)]];
    return `<g class="pt col ${animate ? 'grow' : ''}" style="--d:${i * 40}ms" tabindex="0" data-tip="${tip(p.long, rows)}">
      <rect class="hit" x="${xs[i] - slot / 2}" y="${T}" width="${slot}" height="${IH}"/><g class="bars">${segs}</g></g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Colunas: gasto mensal em ${series.map((s) => esc(s.name)).join(', ')}">${base}${cols}</svg>`;
}

export function tableView(title: string, head: string[], rows: string[][]): string {
  return `<details class="tbl"><summary>Ver como tabela</summary><table><caption>${esc(title)}</caption><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></details>`;
}
