// Monta o .xlsx com o mesmo desenho da planilha do casal. O que é fixo vem de model.ts + styles.xml;
// os valores vêm do app. Nada aqui busca coisa de fora.
import { strToU8, zipSync } from 'fflate';
import { hasContent, inheritedProportion, newMonth, proportionFromSettings } from '../core/calc';
import { settledBy } from '../core/ledger';
import { PAYERS, PAYER_NAME, type Month, type Payer, type Settings } from '../core/types';
import { calculator, colName, colNumber, type Result } from './formula';
import { AUX, MONTH, PLAN, type FixedSheet } from './model';
import styles from './styles.xml?raw';
import theme from './theme1.xml?raw';

interface CellData { s: number; v?: Result; note?: string }

// '=SOMASES(' está escrito como texto na aba antiga: não é fórmula.
const isFormula = (v: unknown): v is string => typeof v === 'string' && v[0] === '=' && !v.endsWith('(');
const money = (cents: number) => cents / 100;
const esc = (s: string) => s
  .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]|\p{Cs}/gu, '') // um caractere inválido faz o Excel pedir reparo
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const splitRef = (ref: string) => {
  const [, c, r] = /^([A-Z]+)(\d+)$/.exec(ref)!;
  return { col: colNumber(c), row: +r };
};

class Sheet {
  cells = new Map<string, CellData>();
  heights: Record<string, number> = {};
  merges: string[] = [];
  validation?: { sqref: string; list: string };
  constructor(public name: string, public cols: string, public hidden = false) {}

  static fixed(name: string, src: FixedSheet, hidden = false): Sheet {
    const s = new Sheet(name, src.cols, hidden);
    for (const [ref, style, v] of src.cells) s.cells.set(ref, { s: style, v });
    s.heights = { ...src.rows };
    s.merges = [...src.merges];
    return s;
  }

  style(ref: string, s: number) { this.cells.set(ref, { ...this.cells.get(ref), s }); }
  set(ref: string, v: Result | undefined, note?: string) {
    const c = this.cells.get(ref) ?? { s: 0 };
    this.cells.set(ref, { s: c.s, v, note: note || c.note });
  }
}

/* ───────── Aba mensal ───────── */

interface Entry { cents: number[]; payer: Payer | null; notes: string[] }
interface Slots { labels: string[]; filled: (Entry | undefined)[]; overflow: Entry[] }

const FIXED_ROWS = [['energia', 'Energia'], ['internet', 'Internet'], ['gas', 'Gás'], ['condominio', 'Condominio'],
  ['aluguel', 'Aluguel '], ['iptu', 'IPTU'], ['limpeza', 'Limpeza da Casa']] as const;
const SUMMARY_LABELS = [...FIXED_ROWS.map((r) => r[1]), 'Cartão da Casa', 'Não Prevista 1', 'Não Prevista 2', 'Não Prevista 3'];
const MONTHS = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
const SHORT = ['jan', 'fev', 'Mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const NEW_CARDS_FROM = '2026-07'; // daí em diante a planilha tem Uniclass e Personallite em linhas próprias

/** Nomes das 4 linhas depois das contas fixas; dois meses de 2026 têm nomes próprios na planilha. */
const slotLabels = (id: string): string[] =>
  id === '2026-05' ? ['Cartão da Casa', 'Não Prevista 1', 'Não Prevista 2', 'Condominio PREV']
  : id === '2026-06' ? ['Cartão da Casa', 'Cartão da Casa 1 (Wenya)', 'Não Prevista 2', 'Cartão da Casa 2 (Rapha)']
  : id >= NEW_CARDS_FROM ? ['Cartão Uniclass', 'Cartão Personallite', 'Não Prevista 2', 'Não Prevista 3']
  : ['Cartão da Casa', 'Não Prevista 1', 'Não Prevista 2', 'Não Prevista 3'];

// ordem de preferência das vagas para os gastos extras de cada um
const PREFERRED: Record<string, number[]> = { raphael: [2, 1, 3, 0], wenya: [3, 1, 2, 0], null: [1, 2, 3, 0] };

const used = (i: { amount: number; payer: Payer | null; note: string }) => !!(i.amount || i.payer || i.note);
const entry = (items: { amount: number; payer: Payer | null; note: string }[]): Entry =>
  ({ cents: items.map((i) => i.amount).filter(Boolean), payer: items[0].payer, notes: items.map((i) => i.note).filter(Boolean) });

/** Distribui os dois cartões e os gastos extras nas 4 linhas. Nada é descartado: se faltar linha, vai para `overflow`. */
function slots(m: Month): Slots {
  const labels = slotLabels(m.id), filled: (Entry | undefined)[] = [undefined, undefined, undefined, undefined];
  const { cartao: uni, personalite: per } = m.categories;
  if (m.id === '2026-06') {
    if (used(uni)) filled[1] = entry([uni]);
    if (used(per)) filled[3] = entry([per]);
  } else if (m.id >= NEW_CARDS_FROM) {
    if (used(uni)) filled[0] = entry([uni]);
    if (used(per)) filled[1] = entry([per]);
  } else {
    // antes de julho a planilha tem uma linha só de cartão: junta os dois se a mesma pessoa pagou
    if (used(uni)) filled[0] = entry([uni]);
    if (used(per)) {
      if (!filled[0]) filled[0] = entry([per]);
      else if (uni.payer === per.payer) filled[0] = entry([uni, per]);
      else { filled[1] = entry([per]); labels[1] = 'Cartão Personallite'; }
    }
  }

  let rest = m.extras.filter(used);
  if (labels[3] === 'Condominio PREV') {
    const named = rest.filter((x) => x.note.startsWith(labels[3]));
    const group = named.filter((x) => x.payer === named[0]?.payer);
    if (group.length && !filled[3]) { filled[3] = entry(group); rest = rest.filter((x) => !group.includes(x)); }
  }
  const overflow: Entry[] = [];
  for (const payer of [...PAYERS, null]) {
    const mine = rest.filter((x) => x.payer === payer);
    if (!mine.length) continue;
    const at = PREFERRED[String(payer)].find((k) => !filled[k]);
    if (at === undefined) { overflow.push(entry(mine)); continue; }
    filled[at] = entry(mine);
    if (!labels[at].startsWith('Não Prevista')) labels[at] = `Não Prevista ${at || 1}`;
  }
  return { labels, filled, overflow };
}

/** Um número só vira número; vários viram a soma "=a+b+c", como o casal já fazia na planilha. */
const amount = (cents: number[]): Result | undefined =>
  cents.length > 1 ? '=' + cents.map(money).join('+') : cents.length ? money(cents[0]) : undefined;

interface Placed { valueCol: string; rows: number[]; extra: number[] }

function monthlySheet(months: Month[], settings: Settings) {
  const sheet = new Sheet('Acompanhamento Mensal', MONTH.cols);
  const byId = new Map(months.map((m) => [m.id, m]));
  const content = months.filter(hasContent).map((m) => m.id).sort();
  const yearsWithContent = new Set(content.map((id) => +id.slice(0, 4)));
  const firstYear = Math.min(2026, ...yearsWithContent);
  // no mínimo até março de 2027, como a planilha; depois, até o trimestre do último mês com dados
  const lastMonth = content.length && content[content.length - 1] > '2027-03' ? content[content.length - 1] : '2027-03';
  const [lastYear, lastQuarter] = [+lastMonth.slice(0, 4), Math.floor((+lastMonth.slice(5) - 1) / 3)];

  const dv: string[] = [];
  const placed = new Map<string, Placed>();
  const yearTops = new Map<number, number>();
  let top = 4, listRow = 0;

  for (let y = firstYear; y <= lastYear; y++) {
    for (let q = 0; q < 4 && !(y === lastYear && q > lastQuarter); q++) {
      const ids = [0, 1, 2].map((g) => `${y}-${String(q * 3 + g + 1).padStart(2, '0')}`);
      const data = ids.map((id) => byId.get(id) ?? newMonth(id, inheritedProportion(months, id, proportionFromSettings(settings))));
      const plan = data.map(slots);
      const extra = Math.max(...plan.map((p) => p.overflow.length));
      const row = (off: number) => top + off + (off >= 13 ? extra : 0);

      // estilos copiados do bloco correspondente; trimestres novos usam o de jan–mar/2027
      const index = (y - 2026) * 4 + q;
      const original = MONTH.blocks[index];
      for (const [offset, cells] of Object.entries(original ?? MONTH.blocks[MONTH.blocks.length - 1])) {
        const off = +offset;
        if (off === -2 && q !== 0 && !original) continue; // faixa do ano só no 1º trimestre
        for (const [col, s] of cells) sheet.style(colName(col) + row(off), s);
        if (off === 12) for (let e = 0; e < extra; e++) for (const [col, s] of cells) sheet.style(colName(col) + (top + 13 + e), s);
      }

      if (q === 0) {
        yearTops.set(y, top);
        sheet.set('B' + (top - 2), y);
        sheet.merges.push(`B${top - 2}:R${top - 2}`);
        listRow ||= top + 2;
      }

      data.forEach((m, g) => {
        const [label, value, payer, r, w] = [0, 1, 2, 3, 4].map((k) => colName(2 + g * 6 + k));
        const { labels, filled, overflow } = plan[g];
        const month = q * 3 + g;

        sheet.set(label + top, MONTHS[month]);
        sheet.merges.push(`${label}${top}:${w}${top}`);
        if (yearsWithContent.has(y)) sheet.set(r + (top + 1), m.proportion);
        sheet.set(w + (top + 1), `=1-${r}${top + 1}`);
        sheet.set(value + (top + 2), 'Valor Total');
        sheet.set(payer + (top + 2), 'Responsável');
        sheet.set(r + (top + 2), PAYER_NAME.raphael);
        sheet.set(w + (top + 2), PAYER_NAME.wenya);

        const first = top + 3, last = top + 13 + extra;
        const items: { row: number; label: string; e?: Entry }[] = FIXED_ROWS.map(([key, text], k) => {
          const c = m.categories[key];
          return { row: first + k, label: text, e: used(c) ? entry([c]) : undefined };
        });
        const slotRows = [top + 10, top + 11, top + 12, last];
        slotRows.forEach((at, k) => items.push({ row: at, label: labels[k], e: filled[k] }));
        for (let k = 0; k < extra; k++) items.push({ row: top + 13 + k, label: 'Não Prevista', e: overflow[k] });

        for (const it of items) {
          sheet.set(label + it.row, it.label);
          sheet.set(r + it.row, `=${value}${it.row}*${r}${top + 1}`);
          sheet.set(w + it.row, `=${value}${it.row}*${w}${top + 1}`);
          if (!it.e) continue;
          sheet.set(value + it.row, amount(it.e.cents), it.e.notes.join(' + '));
          if (it.e.payer) sheet.set(payer + it.row, PAYER_NAME[it.e.payer]);
        }

        const total = row(14), paidR = row(15), paidW = row(16), owes = row(17);
        sheet.set(label + total, 'Valor Total Pago');
        for (const c of [value, r, w]) sheet.set(c + total, `=SUM(${c}${first}:${c}${last})`);
        for (const [at, p] of [[paidR, 'raphael'], [paidW, 'wenya']] as const) {
          sheet.set(label + at, `Total Pago por ${PAYER_NAME[p]}`);
          // o intervalo somado menor é como está na planilha; o Excel soma o bloco inteiro
          sheet.set(value + at, `=SUMIF(${payer}${first}:${payer}${last},"${PAYER_NAME[p]}",${value}${first}:${value}${last - 3})`);
        }
        const test = `${r}${total}-${value}${paidR}<=0`;
        sheet.set(label + owes, `=IF(${test},"Wenya tem que pagar","Raphael tem que pagar")`);
        sheet.set(value + owes, `=IF(${test},${w}${total}-${value}${paidW},${r}${total}-${value}${paidR})`);

        sheet.set(r + paidW, 'Aportes para investimentos');
        sheet.merges.push(`${r}${paidW}:${w}${paidW}`);
        if (m.invest.raphael) sheet.set(r + owes, money(m.invest.raphael));
        if (m.invest.wenya) sheet.set(w + owes, money(m.invest.wenya));
        const investing = PAYERS.filter((p) => m.invest[p]);
        const done = (p: Payer) => !!settledBy(m, 'inv', p) || (!!settings.savedMonth && m.id <= settings.savedMonth);
        if (investing.length && investing.every(done)) sheet.set(payer + owes, 'Pago');

        dv.push(`${payer}${first}:${payer}${last}`);
        placed.set(m.id, { valueCol: value, rows: [...[0, 1, 2, 3, 4, 5, 6].map((k) => first + k), ...slotRows], extra: Array.from({ length: extra }, (_, k) => top + 13 + k) });
      });

      // conta avulsa que a planilha tem embaixo de outubro/2026 (acerto + aporte da Wenya)
      if (index === 3) sheet.set('D' + row(18), `=C${row(17)}+F${row(17)}`);
      top += 21 + extra;
    }
  }

  // resumo do ano (V:AH), ao lado do primeiro trimestre
  for (const [y, t] of yearTops) {
    if (y !== 2026 && !yearsWithContent.has(y)) continue;
    SHORT.forEach((name, k) => { const ref = colName(23 + k) + (t + 1); sheet.style(ref, 146); sheet.set(ref, name); });
    SUMMARY_LABELS.forEach((name, line) => {
      const row = t + 2 + line;
      sheet.style('V' + row, 145); sheet.set('V' + row, name);
      SHORT.forEach((_, month) => {
        const ref = colName(23 + month) + row;
        sheet.style(ref, 9);
        const p = placed.get(`${y}-${String(month + 1).padStart(2, '0')}`);
        if (!p) return;
        const refs = [p.rows[line], ...(line === 9 ? p.extra : [])].map((n) => p.valueCol + n);
        sheet.set(ref, '=' + refs.join('+'));
      });
    });
  }

  for (let row = 1; row <= top - 3; row++) sheet.heights[row] = 21; // até a última linha do último bloco
  sheet.validation = { sqref: dv.join(' '), list: `$E$${listRow}:$F$${listRow}` };
  return sheet;
}

/* ───────── Planejamento, aba antiga e pagamentos ───────── */

function planSheet(st: Settings): Sheet {
  const s = Sheet.fixed('Planejamento', PLAN);
  const nr = st.netFactorRaphael, nw = st.netFactorWenya;
  const fill: Record<string, Result> = {
    C3: money(st.grossRaphael), E3: money(st.grossWenya),
    C4: `=${nr}*C3`, E4: `=E3*${nw}`, C6: `=C3*C5*${nr}`,
    E5: 13.3333333333333, // 12 salários + 13º + 1/3 de férias
    D15: st.split.investments, D16: st.split.house, D17: st.split.comfort,
    N15: st.reserveMonths, L17: money(st.reserve),
  };
  for (const [ref, v] of Object.entries(fill)) s.set(ref, v);
  return s;
}

function auxSheet(): Sheet {
  const s = Sheet.fixed('Acompanhamento Mensal (2)', AUX, true);
  s.validation = { sqref: 'I26:I36 X6:X17 V6:V17 T6:T17 R6:R17 P6:P17 N6:N17 L6:L17 J6:J17 H6:H17 F6:F17 Z6:Z17', list: '$J$25:$K$25' };
  return s;
}

/** O que a planilha não tem, mas o app guarda: pagamentos, estornos e o dinheiro já guardado. */
function paymentsSheet(months: Month[], st: Settings): Sheet {
  const widths = [28, 18, 12, 14, 14, 24];
  const s = new Sheet('Pagamentos', `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`);
  const day = (t: number) => new Date(t).toLocaleDateString('pt-BR');
  let row = 0;
  const line = (values: Result[], styleIds: number[]) => {
    row++;
    values.forEach((v, i) => { const ref = colName(i + 1) + row; s.style(ref, styleIds[i]); s.set(ref, v); });
  };
  const header = [141, 141, 141, 141, 141, 141], plain = [93, 93, 93, 90, 93, 93];
  line(['Mês', 'Origem', 'Pessoa', 'Valor', 'Pago em', 'Situação'], header);
  for (const m of [...months].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const p of m.payments) {
      line([m.id, p.kind === 'conta' ? 'Conta do mês' : 'Investimento', PAYER_NAME[p.person], money(p.amount), day(p.paidAt),
        p.removedAt ? 'Estornado em ' + day(p.removedAt) : settledBy(m, p.kind, p.person)?.id === p.id ? 'Válido' : 'Valor mudou depois'], plain);
    }
  }
  row++;
  line(['Dinheiro já guardado até', st.savedMonth, '', money(st.savedAmount)], [141, 93, 93, 90]);
  return s;
}

/* ───────── Arquivo ───────── */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument';

function sheetXml(s: Sheet, shared: (t: string) => number, selected: boolean): { xml: string; notes: [string, string][] } {
  const calc = calculator((ref) => s.cells.get(ref)?.v, isFormula);
  const rows = new Map<number, [number, string][]>();
  const notes: [string, string][] = [];
  for (const [ref, c] of s.cells) {
    const { col, row } = splitRef(ref);
    let xml = `<c r="${ref}" s="${c.s}"`;
    if (isFormula(c.v)) {
      const v = calc(ref);
      const kind = typeof v === 'number' ? '' : v[0] === '#' ? ' t="e"' : ' t="str"';
      xml += `${kind}><f>${esc(c.v.slice(1))}</f><v>${esc(String(v))}</v></c>`;
    } else if (typeof c.v === 'number') xml += `><v>${c.v}</v></c>`;
    else if (c.v) xml += ` t="s"><v>${shared(c.v)}</v></c>`;
    else xml += '/>';
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row)!.push([col, xml]);
    if (c.note) notes.push([ref, c.note]);
  }
  for (const r of Object.keys(s.heights)) if (!rows.has(+r)) rows.set(+r, []);
  const data = [...rows].sort((a, b) => a[0] - b[0]).map(([r, cells]) =>
    `<row r="${r}"${s.heights[r] ? ` ht="${s.heights[r]}" customHeight="1"` : ''}>${cells.sort((a, b) => a[0] - b[0]).map((c) => c[1]).join('')}</row>`).join('');
  const merges = s.merges.length ? `<mergeCells count="${s.merges.length}">${s.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  const dv = s.validation ? `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="${s.validation.sqref}"><formula1>${s.validation.list}</formula1></dataValidation></dataValidations>` : '';
  return {
    notes,
    xml: `${XML}<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetViews><sheetView${selected ? ' tabSelected="1"' : ''} workbookViewId="0"/></sheetViews>`
      + `<sheetFormatPr defaultRowHeight="15"/>${s.cols}<sheetData>${data}</sheetData>${merges}${dv}`
      + `<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>`
      + `${notes.length ? '<legacyDrawing r:id="rId2"/>' : ''}</worksheet>`,
  };
}

const commentsXml = (notes: [string, string][]) =>
  `${XML}<comments xmlns="${NS}"><authors><author>Finanças RW$</author></authors><commentList>${notes.map(([ref, text]) =>
    `<comment ref="${ref}" authorId="0"><text><r><rPr><sz val="11"/><color theme="1"/><rFont val="Aptos Narrow"/><family val="2"/><scheme val="minor"/></rPr><t xml:space="preserve">${esc(text)}</t></r></text></comment>`).join('')}</commentList></comments>`;

// o Excel só mostra o comentário se houver também este desenho antigo (VML) para cada um
const vmlXml = (notes: [string, string][]) =>
  `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">`
  + `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>`
  + `<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>`
  + notes.map(([ref], i) => {
    const { col, row } = splitRef(ref);
    return `<v:shape id="_x0000_s${1025 + i}" type="#_x0000_t202" style="position:absolute;margin-left:0;margin-top:0;width:160pt;height:80pt;z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">`
      + `<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>`
      + `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${col}, 15, ${Math.max(row - 2, 0)}, 2, ${col + 3}, 15, ${row + 3}, 16</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${row - 1}</x:Row><x:Column>${col - 1}</x:Column></x:ClientData></v:shape>`;
  }).join('') + '</xml>';

export function buildXlsx(months: Month[], settings: Settings): Uint8Array {
  const sheets = [planSheet(settings), monthlySheet(months, settings), auxSheet(), paymentsSheet(months, settings)];
  const strings = new Map<string, number>();
  const shared = (t: string) => { let i = strings.get(t); if (i === undefined) strings.set(t, (i = strings.size)); return i; };
  const files: Record<string, string> = {};
  const overrides: string[] = [];
  const part = (path: string, type: string, xml: string) => { files[path] = xml; overrides.push(`<Override PartName="/${path}" ContentType="${TYPE}.${type}+xml"/>`); };

  sheets.forEach((s, i) => {
    const n = i + 1, { xml, notes } = sheetXml(s, shared, i === 1);
    part(`xl/worksheets/sheet${n}.xml`, 'spreadsheetml.worksheet', xml);
    if (!notes.length) return;
    part(`xl/comments${n}.xml`, 'spreadsheetml.comments', commentsXml(notes));
    files[`xl/drawings/vmlDrawing${n}.vml`] = vmlXml(notes);
    files[`xl/worksheets/_rels/sheet${n}.xml.rels`] = `${XML}<Relationships xmlns="${PKG}/relationships">`
      + `<Relationship Id="rId1" Type="${REL}/comments" Target="../comments${n}.xml"/>`
      + `<Relationship Id="rId2" Type="${REL}/vmlDrawing" Target="../drawings/vmlDrawing${n}.vml"/></Relationships>`;
  });

  part('xl/workbook.xml', 'spreadsheetml.sheet.main', `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><workbookPr/><bookViews><workbookView activeTab="1"/></bookViews><sheets>`
    + sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')
    + '</sheets><calcPr calcId="191028" fullCalcOnLoad="1"/></workbook>');
  part('xl/styles.xml', 'spreadsheetml.styles', styles);
  part('xl/theme/theme1.xml', 'theme', theme);
  part('xl/sharedStrings.xml', 'spreadsheetml.sharedStrings', `${XML}<sst xmlns="${NS}" uniqueCount="${strings.size}">`
    + [...strings.keys()].map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('') + '</sst>');
  part('docProps/app.xml', 'extended-properties', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>`);
  files['docProps/core.xml'] = `${XML}<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"/>`;
  overrides.push('<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>');

  files['xl/_rels/workbook.xml.rels'] = `${XML}<Relationships xmlns="${PKG}/relationships">`
    + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId11" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId12" Type="${REL}/theme" Target="theme/theme1.xml"/>`
    + `<Relationship Id="rId13" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  files['_rels/.rels'] = `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>`
    + `<Relationship Id="rId2" Type="${PKG}/relationships/metadata/core-properties" Target="docProps/core.xml"/>`
    + `<Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`;
  files['[Content_Types].xml'] = `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
    + `<Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="${TYPE}.vmlDrawing"/>${overrides.join('')}</Types>`;

  return zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])));
}
