/** Valores em centavos (inteiros) para evitar erro de ponto flutuante. */
export type Cents = number;
/** R$ 100 milhões: acima disso é erro de digitação ou dado falso. */
export const MAX_CENTS = 100_000_000_00;

/** Converte "1.234,56", "100,10+200,20+300" ou "12.5" em centavos. Sem eval. Retorna null se inválido. */
export function parseMoney(input: string): Cents | null {
  const s = input.replace(/R\$/gi, '').replace(/\s/g, '');
  if (!s) return null;
  const parts = s.replace(/\+$/, '').split('+'); // "20+" conta como 20
  let total = 0;
  for (const p of parts) {
    const c = parseOne(p);
    if (c === null) return null;
    total += c;
  }
  return total <= MAX_CENTS ? total : null;
}

function parseOne(p: string): Cents | null {
  if (!p) return null;
  let n = p;
  if (n.includes(',')) n = n.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(n)) n = n.replace(/\./g, ''); // "1.500" é mil e quinhentos
  if (!/^\d+(\.\d{1,2})?$/.test(n)) return null;
  return Math.round(parseFloat(n) * 100);
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatMoney = (c: Cents): string => brl.format(c / 100);
/** Para preencher campos de edição: 123456 -> "1234,56" */
export const toInput = (c: Cents): string => (c ? (c / 100).toFixed(2).replace('.', ',') : '');
