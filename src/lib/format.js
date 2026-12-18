export const brl = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export const num = (v, casas = 0) =>
  Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })

export const pct = (v) => `${num(v, 1)}%`

/** Converte "1.234,56", "1234,56" ou "1234.56" em número. Retorna NaN se inválido. */
export function parseValor(texto) {
  if (typeof texto === 'number') return texto
  const s = String(texto ?? '').trim().replace(/\s|R\$/g, '')
  if (!s) return NaN
  const normalizado = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s
  return /^-?\d+(\.\d+)?$/.test(normalizado) ? Number(normalizado) : NaN
}

/** Arredonda para centavos evitando erro de ponto flutuante. */
export const centavos = (v) => Math.round(Number(v) * 100) / 100

/** Data "AAAA-MM-DD" -> "DD/MM/AAAA" sem problema de fuso. */
export function dataBR(iso) {
  if (!iso) return '—'
  const [y, m, d] = String(iso).slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export function dataHoraBR(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

// Traduz erros do Supabase para mensagens que o usuário entende.
export function friendlyError(err) {
  if (!err) return ''
  const code = err.code
  const msg = err.message || ''
  if (code === '42P01' || msg.includes('schema cache'))
    return 'O banco ainda não tem a estrutura necessária para esta tela. Aplique a migration pendente (veja o README).'
  if (code === '42501' || msg.toLowerCase().includes('row-level security') || msg.toLowerCase().includes('permission denied'))
    return 'Sem permissão para esta operação. Verifique se você está logado.'
  if (code === '23505') return 'Já existe um registro com esse nome ou código.'
  if (code === '23502') return 'Preencha todos os campos obrigatórios.'
  if (code === '23514') return 'Algum valor informado não é permitido.'
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError'))
    return 'Não foi possível conectar ao servidor. Verifique sua internet e tente de novo.'
  if (msg.toLowerCase().includes('invalid api key'))
    return 'Chave do Supabase inválida. Confira VITE_SUPABASE_PUBLISHABLE_KEY no .env.'
  if (msg.toLowerCase().includes('jwt expired')) return 'Sua sessão expirou. Entre novamente.'
  return msg || 'Ocorreu um erro inesperado.'
}
