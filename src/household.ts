/** Código secreto do casal: é o endereço dos dados no banco. Fica só no aparelho, nunca aqui (o repositório é público). */
const KEY = 'financas:codigo';
export const CODE_FORMAT = /^[a-z0-9-]{24,80}$/;
// colar costuma trazer espaços, e o teclado do iPhone troca hífen por travessão
export const cleanCode = (s: string) => s.toLowerCase().replace(/\s+/g, '').replace(/[\u2010-\u2015]/g, '-');
export const householdCode = (): string => localStorage.getItem(KEY) ?? '';
export const saveCode = (code: string) => localStorage.setItem(KEY, code);
export const forgetCode = () => localStorage.removeItem(KEY);
