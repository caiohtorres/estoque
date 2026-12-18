import { addMonths } from './date'

export const FORMAS_PAGAMENTO = ['Dinheiro', 'Pix', 'Cartão de débito', 'Cartão de crédito', 'Transferência', 'Boleto', 'Outro']
export const FORMAS_VENDA = [...FORMAS_PAGAMENTO, 'Crediário']

/**
 * Prévia das parcelas, com a mesma regra do banco:
 * valor dividido igualmente, e a diferença de centavos vai para a última parcela.
 * Trabalha em centavos inteiros para não ter erro de arredondamento.
 */
export function previaParcelas(valorTotal, quantidade, primeiroVencimento, vencimentos = null) {
  const n = Number.parseInt(quantidade, 10)
  const totalCent = Math.round(Number(valorTotal) * 100)
  if (!Number.isInteger(n) || n < 1 || !Number.isFinite(totalCent) || totalCent < n) return []
  const base = Math.floor(totalCent / n)
  const resto = totalCent - base * n
  return Array.from({ length: n }, (_, i) => ({
    numero: i + 1,
    valor: (i === n - 1 ? base + resto : base) / 100,
    vencimento: vencimentos?.[i] || (primeiroVencimento ? addMonths(primeiroVencimento, i) : ''),
  }))
}

export const SITUACOES = ['Pendente', 'Parcialmente paga', 'Vencida', 'Paga', 'Cancelada']

export function toneSituacao(s) {
  return { Paga: 'ok', Pendente: 'info', 'Parcialmente paga': 'warn', Vencida: 'danger', Cancelada: 'muted' }[s] || 'info'
}

/** Validação compartilhada dos campos de parcelamento. Retorna mensagem de erro ou ''. */
export function validarParcelas(valorParcelado, { quantidade, primeiroVencimento, datasPersonalizadas }) {
  const n = Number.parseInt(quantidade, 10)
  if (!Number.isInteger(n) || n < 1 || n > 120) return 'Informe de 1 a 120 parcelas.'
  if (!(valorParcelado > 0)) return 'O valor parcelado deve ser maior que zero.'
  if (Math.round(valorParcelado * 100) < n) return 'Valor pequeno demais para essa quantidade de parcelas.'
  if (datasPersonalizadas) {
    if (datasPersonalizadas.length !== n || datasPersonalizadas.some((d) => !d)) return 'Preencha a data de todas as parcelas.'
  } else if (!primeiroVencimento) return 'Informe o primeiro vencimento.'
  return ''
}

/** Mesma chave usada na view vw_clientes_saldo para agrupar por cliente. */
export const chaveDe = (p) => (p.cliente_id ? p.cliente_id : `nome:${(p.cliente_nome || '').trim().toLowerCase()}`)
