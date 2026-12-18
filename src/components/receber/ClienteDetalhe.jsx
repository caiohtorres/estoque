import { useMemo } from 'react'
import { HandCoins } from 'lucide-react'
import Modal from '../Modal'
import { Badge } from '../States'
import { chaveDe, toneSituacao } from '../../lib/parcelas'
import { brl, dataBR } from '../../lib/format'

/** Histórico completo de um cliente: vendas parceladas, parcelas e pagamentos. */
export default function ClienteDetalhe({ cliente, parcelas, recebimentos, onClose, onReceber, onEstornar }) {
  const minhas = useMemo(() => parcelas.filter((p) => chaveDe(p) === cliente.chave), [parcelas, cliente.chave])
  const vendaIds = useMemo(() => new Set(minhas.map((p) => p.venda_id)), [minhas])
  const pagamentos = useMemo(() => recebimentos.filter((r) => vendaIds.has(r.venda_id)), [recebimentos, vendaIds])

  const porVenda = useMemo(() => {
    const m = new Map()
    for (const p of minhas) {
      if (!m.has(p.venda_id)) m.set(p.venda_id, { venda_id: p.venda_id, data: p.data_venda, total: p.total_venda, status: p.status_venda, cliente_nome: p.cliente_nome, parcelas: [] })
      m.get(p.venda_id).parcelas.push(p)
    }
    return [...m.values()].sort((a, b) => b.data.localeCompare(a.data))
  }, [minhas])

  return (
    <Modal title={cliente.cliente_nome} onClose={onClose} wide>
      <div className="info-box">
        <div><span>Total parcelado</span><strong>{brl(cliente.total_parcelado)}</strong></div>
        <div><span>Pago</span><strong className="text-ok">{brl(cliente.total_pago)}</strong></div>
        <div><span>Saldo devedor</span><strong className="text-danger">{brl(cliente.saldo_devedor)}</strong></div>
        <div><span>Vencido</span><strong className={Number(cliente.saldo_vencido) > 0 ? 'text-danger' : ''}>{brl(cliente.saldo_vencido)}</strong></div>
      </div>

      {porVenda.map((v) => {
        const saldo = v.parcelas.reduce((s, p) => s + Number(p.saldo), 0)
        return (
          <div key={v.venda_id} className="sub-card">
            <div className="sub-card-head">
              <div>
                <strong>Venda de {dataBR(v.data)} · {brl(v.total)}</strong>
                {v.status === 'Cancelada' && <Badge tone="muted">Venda cancelada</Badge>}
              </div>
              {saldo > 0 && v.status !== 'Cancelada' && (
                <button type="button" className="btn primary sm" onClick={() => onReceber({ id: v.venda_id, data: v.data, total: v.total, cliente_nome: v.cliente_nome })}>
                  <HandCoins size={15} /> Receber
                </button>
              )}
            </div>
            <div className="table-wrap">
              <table className="table compact">
                <thead><tr><th>Parcela</th><th>Vencimento</th><th className="num">Valor</th><th className="num">Pago</th><th className="num">Saldo</th><th>Situação</th></tr></thead>
                <tbody>
                  {v.parcelas.sort((a, b) => a.numero - b.numero).map((p) => (
                    <tr key={p.id}>
                      <td data-label="Parcela">{p.numero}/{p.total_parcelas}</td>
                      <td data-label="Vencimento">{dataBR(p.vencimento)}</td>
                      <td data-label="Valor" className="num">{brl(p.valor)}</td>
                      <td data-label="Pago" className="num">{brl(p.valor_pago)}</td>
                      <td data-label="Saldo" className="num"><strong>{brl(p.saldo)}</strong></td>
                      <td data-label="Situação">
                        <Badge tone={toneSituacao(p.situacao)}>{p.situacao}</Badge>
                        {p.dias_atraso > 0 && <small className="text-danger"> {p.dias_atraso} dia(s) de atraso</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}

      <h4 className="section-title">Histórico de pagamentos</h4>
      {!pagamentos.length ? <p className="muted">Nenhum pagamento registrado.</p> : (
        <div className="table-wrap">
          <table className="table compact">
            <thead><tr><th>Data</th><th>Forma</th><th className="num">Valor</th><th>Observação</th><th /></tr></thead>
            <tbody>
              {pagamentos.map((r) => (
                <tr key={r.id} className={r.estornado ? 'riscado' : ''}>
                  <td data-label="Data">{dataBR(r.data)}</td>
                  <td data-label="Forma">{r.forma_pagamento}</td>
                  <td data-label="Valor" className="num"><strong>{brl(r.valor)}</strong></td>
                  <td data-label="Obs.">{r.estornado ? <Badge tone="muted">Estornado: {r.motivo_estorno}</Badge> : (r.observacao || '—')}</td>
                  <td className="actions">{!r.estornado && <button type="button" className="btn ghost sm" onClick={() => onEstornar(r)}>Estornar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  )
}

