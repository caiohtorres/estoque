import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/format'

const PAGINA = 1000 // limite padrão de linhas por consulta no Supabase

/**
 * Busca todas as linhas de uma consulta, página por página.
 * Evita que listas e totais fiquem incompletos quando passarem de 1000 registros.
 */
export async function fetchAll(buildQuery) {
  const linhas = []
  for (let inicio = 0; ; inicio += PAGINA) {
    const { data, error } = await buildQuery().range(inicio, inicio + PAGINA - 1)
    if (error) return { data: null, error }
    linhas.push(...(data || []))
    if (!data || data.length < PAGINA) return { data: linhas, error: null }
  }
}

/** Hook genérico de leitura. `order` = lista de [coluna, ascendente]. */
export function useQuery(table, select = '*', { order = [['created_at', false]], tiebreak = 'id', enabled = true } = {}) {
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const orderKey = JSON.stringify(order)

  const reload = useCallback(async () => {
    if (!enabled) return
    setLoading(true)
    const ordem = JSON.parse(orderKey)
    const r = await fetchAll(() => {
      let q = supabase.from(table).select(select)
      for (const [col, asc] of ordem) q = q.order(col, { ascending: asc })
      return q.order(tiebreak, { ascending: true }) // ordem estável entre páginas
    })
    if (r.error) setError(friendlyError(r.error))
    else { setError(''); setData(r.data) }
    setLoading(false)
  }, [table, select, orderKey, tiebreak, enabled])

  useEffect(() => { reload() }, [reload])
  return { data, loading, error, reload }
}

const ORDEM_DATA = [['data', false], ['created_at', false]]

export const useVendas = () => useQuery('vendas', '*, venda_itens(*, produtos(nome, sku, categoria, ativo))', { order: ORDEM_DATA })
export const useCompras = () => useQuery('compras', '*, compra_itens(*, produtos(nome, sku, categoria, ativo))', { order: ORDEM_DATA })
export const useMovimentacoes = () => useQuery('movimentacoes_estoque', '*, produtos(nome, sku)', { order: ORDEM_DATA })
export const useMetas = () => useQuery('metas', '*')

// --- Contas a receber ---
export const useVendasFinanceiro = () => useQuery('vw_vendas_financeiro', '*', { order: ORDEM_DATA })
export const useParcelas = () => useQuery('vw_parcelas', '*', { order: [['vencimento', true], ['numero', true]] })
export const useClientesSaldo = () => useQuery('vw_clientes_saldo', '*', { order: [['saldo_devedor', false]], tiebreak: 'chave' })
export const useRecebimentos = () => useQuery('recebimentos', '*', { order: [['data', false], ['created_at', false]] })
export const useClientes = () => useQuery('clientes', '*', { order: [['nome', true]] })
