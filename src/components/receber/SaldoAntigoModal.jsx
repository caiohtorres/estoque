import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import Modal from '../Modal'
import ParcelasForm from './ParcelasForm'
import { ErrorAlert } from '../States'
import { registrarSaldoVendaExistente } from '../../lib/stock'
import { validarParcelas } from '../../lib/parcelas'
import { brl, centavos, dataBR, friendlyError, parseValor } from '../../lib/format'
import { addMonths, todayInput } from '../../lib/date'

/**
 * Cadastra o saldo que um cliente ainda deve de uma venda JÁ registrada.
 * A venda não é alterada (valor, lucro e estoque continuam iguais):
 * apenas são criadas as parcelas do que falta receber.
 */
export default function SaldoAntigoModal({ vendas, vendaInicial, onClose, onSaved }) {
  const elegiveis = useMemo(
    () => vendas.filter((v) => v.status !== 'Cancelada' && Number(v.qtd_parcelas) === 0),
    [vendas],
  )
  const [vendaId, setVendaId] = useState(vendaInicial?.id || '')
  const [busca, setBusca] = useState('')
  const venda = elegiveis.find((v) => v.id === vendaId)
  const [saldo, setSaldo] = useState('')
  const [parc, setParc] = useState({ quantidade: '1', primeiroVencimento: addMonths(todayInput(), 1), datasPersonalizadas: null })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return (q ? elegiveis.filter((v) => v.cliente.toLowerCase().includes(q) || (v.produto || '').toLowerCase().includes(q)) : elegiveis).slice(0, 50)
  }, [elegiveis, busca])

  const valor = parseValor(saldo)

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (!venda) return setError('Selecione a venda.')
    if (!Number.isFinite(valor) || valor <= 0) return setError('Informe quanto o cliente ainda deve.')
    if (centavos(valor) !== valor) return setError('Use no máximo 2 casas decimais.')
    if (valor > Number(venda.total)) return setError(`O saldo não pode ser maior que o total da venda (${brl(venda.total)}).`)
    const erroParc = validarParcelas(valor, parc)
    if (erroParc) return setError(erroParc)
    setSaving(true)
    const r = await registrarSaldoVendaExistente({
      p_venda_id: venda.id,
      p_saldo_devedor: valor,
      p_num_parcelas: Number.parseInt(parc.quantidade, 10),
      p_primeiro_vencimento: parc.datasPersonalizadas ? null : parc.primeiroVencimento,
      p_vencimentos: parc.datasPersonalizadas,
      p_cliente_id: null,
    })
    setSaving(false)
    if (r.error) return setError(friendlyError(r.error))
    onSaved(`Saldo de ${brl(valor)} registrado para ${venda.cliente}.`)
  }

  return (
    <Modal
      title="Registrar saldo em aberto de venda já feita"
      onClose={onClose}
      onSubmit={submit}
      wide
      footer={(
        <>
          <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={saving || !venda}>{saving ? 'Salvando...' : 'Registrar saldo'}</button>
        </>
      )}
    >
      <p className="hint" style={{ marginTop: 0, marginBottom: 14 }}>
        Use para vendas antigas que o cliente ainda está pagando. A venda continua exatamente como está:
        faturamento, lucro e estoque não mudam. O que já foi pago antes conta como recebido na data da venda.
      </p>

      {!venda ? (
        <>
          <div className="search" style={{ maxWidth: 'none', marginBottom: 10 }}>
            <Search size={17} />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar venda por cliente ou produto" autoFocus />
          </div>
          <div className="pick-list">
            {lista.map((v) => (
              <button type="button" key={v.id} className="pick-item" onClick={() => { setVendaId(v.id); setSaldo(String(v.total)) }}>
                <span><strong>{v.cliente}</strong><small>{v.produto || '—'} · {dataBR(v.data)}</small></span>
                <strong>{brl(v.total)}</strong>
              </button>
            ))}
            {!lista.length && <p className="muted" style={{ padding: 12 }}>Nenhuma venda sem parcelamento encontrada.</p>}
          </div>
        </>
      ) : (
        <>
          <div className="info-box">
            <div><span>Cliente</span><strong>{venda.cliente}</strong></div>
            <div><span>Venda</span><strong>{venda.produto || '—'} · {dataBR(venda.data)}</strong></div>
            <div><span>Total da venda</span><strong>{brl(venda.total)}</strong></div>
            {!vendaInicial && <button type="button" className="link-btn inline" onClick={() => setVendaId('')}>Trocar venda</button>}
          </div>
          <div className="form-group">
            <label htmlFor="sa-saldo">Quanto o cliente ainda deve (R$) *</label>
            <input id="sa-saldo" inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value)} />
            {Number.isFinite(valor) && valor > 0 && valor <= Number(venda.total) && (
              <span className="hint">Já pago antes: {brl(centavos(Number(venda.total) - valor))}</span>
            )}
          </div>
          <ParcelasForm valorParcelado={Number.isFinite(valor) ? valor : 0} value={parc} onChange={setParc} />
        </>
      )}
      <ErrorAlert>{error}</ErrorAlert>
    </Modal>
  )
}
