import { useEffect, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import Modal from '../Modal'
import { Badge, ErrorAlert, Loading } from '../States'
import { supabase } from '../../lib/supabase'
import { brl, dataBR, friendlyError, pct } from '../../lib/format'
import { situacaoEstoque } from '../../lib/estoque'

/** Detalhes de um produto + histórico de compras, vendas e movimentações (somente leitura). */
export default function ProdutoDetalhe({ produto: p, onClose, onAjustar }) {
  const [aba, setAba] = useState('vendas')
  const [dados, setDados] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let ativo = true
    Promise.all([
      supabase.from('venda_itens').select('id, quantidade, preco_unitario, custo_unitario, total, vendas(id, data, cliente, status, lucro)').eq('produto_id', p.id),
      supabase.from('compra_itens').select('id, quantidade, custo_unitario, total, compras(id, data, fornecedor, status)').eq('produto_id', p.id),
      supabase.from('movimentacoes_estoque').select('*').eq('produto_id', p.id).order('created_at', { ascending: false }),
    ]).then(([v, c, m]) => {
      if (!ativo) return
      const err = v.error || c.error || m.error
      if (err) return setError(friendlyError(err))
      const porData = (campo) => (a, b) => (b[campo]?.data || '').localeCompare(a[campo]?.data || '')
      setDados({ vendas: v.data.sort(porData('vendas')), compras: c.data.sort(porData('compras')), movs: m.data })
    })
    return () => { ativo = false }
  }, [p.id])

  const s = situacaoEstoque(p)
  const vendidas = dados?.vendas.filter((v) => v.vendas?.status !== 'Cancelada') || []
  const compradas = dados?.compras.filter((c) => c.compras?.status === 'Recebido') || []

  return (
    <Modal title={p.nome} onClose={onClose} wide
      footer={p.ativo !== false && <button type="button" className="btn ghost" onClick={onAjustar}><SlidersHorizontal size={16} /> Ajustar estoque</button>}>
      <div className="info-box">
        <div><span>Quantidade</span><strong>{p.estoque_atual} <Badge tone={s.tone}>{s.texto}</Badge></strong></div>
        <div><span>Estoque mínimo</span><strong>{p.estoque_minimo}</strong></div>
        <div><span>Custo médio</span><strong>{p.semCusto ? '— (sem estoque)' : brl(p.preco_custo)}</strong></div>
        <div><span>Preço de venda</span><strong>{brl(p.preco_venda)}</strong></div>
        <div><span>Margem</span><strong>{p.margem === null ? '—' : pct(p.margem)}</strong></div>
        <div><span>Valor investido</span><strong>{brl(p.investido)}</strong></div>
        <div><span>Valor potencial</span><strong>{brl(p.potencial)}</strong></div>
        <div><span>SKU / Categoria</span><strong>{p.sku || '—'} / {p.categoria || '—'}</strong></div>
      </div>
      {dados && (
        <div className="info-box">
          <div><span>Unidades compradas (recebidas)</span><strong>{compradas.reduce((a, c) => a + c.quantidade, 0)}</strong></div>
          <div><span>Unidades vendidas</span><strong>{vendidas.reduce((a, v) => a + v.quantidade, 0)}</strong></div>
          <div><span>Faturamento com o produto</span><strong>{brl(vendidas.reduce((a, v) => a + Number(v.total), 0))}</strong></div>
          <div><span>Lucro com o produto</span><strong>{brl(vendidas.reduce((a, v) => a + Number(v.total) - Number(v.custo_unitario) * v.quantidade, 0))}</strong></div>
        </div>
      )}

      <div className="tabs small" role="tablist">
        {[['vendas', 'Vendas'], ['compras', 'Compras'], ['movs', 'Movimentações']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? 'active' : ''} onClick={() => setAba(id)}>{label}</button>
        ))}
      </div>
      <ErrorAlert>{error}</ErrorAlert>
      {!dados && !error ? <Loading /> : dados && (
        <div className="table-wrap">
          {aba === 'vendas' && (
            <table className="table compact">
              <thead><tr><th>Data</th><th>Cliente</th><th className="num">Qtd.</th><th className="num">Preço</th><th className="num">Total</th><th>Status</th></tr></thead>
              <tbody>{dados.vendas.map((v) => (
                <tr key={v.id} className={v.vendas?.status === 'Cancelada' ? 'riscado' : ''}>
                  <td data-label="Data">{dataBR(v.vendas?.data)}</td><td data-label="Cliente">{v.vendas?.cliente}</td>
                  <td data-label="Qtd." className="num">{v.quantidade}</td><td data-label="Preço" className="num">{brl(v.preco_unitario)}</td>
                  <td data-label="Total" className="num">{brl(v.total)}</td><td data-label="Status">{v.vendas?.status}</td>
                </tr>))}
                {!dados.vendas.length && <tr><td colSpan="6" className="muted">Nenhuma venda.</td></tr>}
              </tbody>
            </table>
          )}
          {aba === 'compras' && (
            <table className="table compact">
              <thead><tr><th>Data</th><th>Fornecedor</th><th className="num">Qtd.</th><th className="num">Custo un.</th><th className="num">Total</th><th>Status</th></tr></thead>
              <tbody>{dados.compras.map((c) => (
                <tr key={c.id} className={c.compras?.status === 'Cancelada' ? 'riscado' : ''}>
                  <td data-label="Data">{dataBR(c.compras?.data)}</td><td data-label="Fornecedor">{c.compras?.fornecedor}</td>
                  <td data-label="Qtd." className="num">{c.quantidade}</td><td data-label="Custo" className="num">{brl(c.custo_unitario)}</td>
                  <td data-label="Total" className="num">{brl(c.total)}</td><td data-label="Status">{c.compras?.status}</td>
                </tr>))}
                {!dados.compras.length && <tr><td colSpan="6" className="muted">Nenhuma compra.</td></tr>}
              </tbody>
            </table>
          )}
          {aba === 'movs' && (
            <table className="table compact">
              <thead><tr><th>Data</th><th>Tipo</th><th className="num">Qtd.</th><th className="num">Antes → Depois</th><th>Motivo</th></tr></thead>
              <tbody>{dados.movs.map((m) => (
                <tr key={m.id}>
                  <td data-label="Data">{dataBR(m.data)}</td>
                  <td data-label="Tipo"><Badge tone={m.tipo === 'Entrada' ? 'ok' : m.tipo === 'Saída' ? 'warn' : 'info'}>{m.tipo}</Badge></td>
                  <td data-label="Qtd." className="num">{m.quantidade > 0 ? `+${m.quantidade}` : m.quantidade}</td>
                  <td data-label="Saldo" className="num">{m.estoque_anterior} → {m.estoque_novo}</td><td data-label="Motivo">{m.motivo}</td>
                </tr>))}
                {!dados.movs.length && <tr><td colSpan="5" className="muted">Nenhuma movimentação.</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Modal>
  )
}
